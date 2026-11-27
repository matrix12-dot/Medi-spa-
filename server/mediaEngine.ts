import { execFile, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import EventEmitter from 'node:events';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type {
  BotSettings,
  DownloadJob,
  JobSource,
  MediaInfo,
  MediaPresetOption,
  QualityPreset,
  SupportedPlatform,
} from '../src/types/bot.ts';

const execFileAsync = promisify(execFile);

export const DOWNLOADS_DIR = path.resolve(os.tmpdir(), 'tg-swift-downloader');
const LOCAL_YT_DLP_PATH = path.resolve(process.cwd(), 'bin', 'yt-dlp');
const MAX_STORED_JOBS = 100;
const FILE_TTL_MS = 30 * 60 * 1000;

export const engineEvents = new EventEmitter();

interface InternalJobRecord extends DownloadJob {
  filePath: string | null;
}

const jobsMap = new Map<string, InternalJobRecord>();
const cacheMap = new Map<string, { jobId: string; createdAt: number }>();

let ytDlpBinaryPath: string | null = null;
let ytDlpVersion: string | null = null;
let ffmpegReady = false;

export const botSettings: BotSettings = {
  defaultPreset: '1080p',
  autoWatermarkFree: true,
  concurrentFragments: 8,
  telegramCompatCodec: true,
  maxDirectSendMb: 50,
};

export function ensureDownloadsDir(): void {
  if (!fs.existsSync(DOWNLOADS_DIR)) {
    fs.mkdirSync(DOWNLOADS_DIR, { recursive: true });
  }
}

export async function initMediaEngine(): Promise<void> {
  ensureDownloadsDir();

  // Check ffmpeg
  try {
    await execFileAsync('ffmpeg', ['-version'], { timeout: 5000 });
    ffmpegReady = true;
  } catch {
    ffmpegReady = false;
  }

  // Check yt-dlp (local ./bin/yt-dlp first, then global PATH)
  const candidates = [LOCAL_YT_DLP_PATH, 'yt-dlp'];
  for (const candidate of candidates) {
    try {
      const { stdout } = await execFileAsync(candidate, ['--version'], { timeout: 8000 });
      ytDlpBinaryPath = candidate;
      ytDlpVersion = stdout.trim();
      break;
    } catch {
      // try next candidate
    }
  }

  // Auto-download standalone yt-dlp binary if missing
  if (!ytDlpBinaryPath) {
    try {
      const binDir = path.dirname(LOCAL_YT_DLP_PATH);
      if (!fs.existsSync(binDir)) {
        fs.mkdirSync(binDir, { recursive: true });
      }
      const { default: YTDlpWrap } = await import('yt-dlp-wrap');
      await YTDlpWrap.downloadFromGithub(LOCAL_YT_DLP_PATH);
      fs.chmodSync(LOCAL_YT_DLP_PATH, 0o755);
      const { stdout } = await execFileAsync(LOCAL_YT_DLP_PATH, ['--version'], { timeout: 8000 });
      ytDlpBinaryPath = LOCAL_YT_DLP_PATH;
      ytDlpVersion = stdout.trim();
    } catch {
      ytDlpBinaryPath = null;
    }
  }

  // Periodic temp cleanup every 10 minutes
  setInterval(() => {
    cleanupExpiredFiles();
  }, 10 * 60 * 1000).unref();
}

function cleanupExpiredFiles(): void {
  const now = Date.now();
  for (const [id, job] of jobsMap.entries()) {
    if (job.filePath && now - job.createdAt > FILE_TTL_MS) {
      try {
        if (fs.existsSync(job.filePath)) {
          fs.unlinkSync(job.filePath);
        }
      } catch {
        // ignore cleanup error
      }
      job.filePath = null;
      job.downloadUrl = null;
    }
    if (jobsMap.size > MAX_STORED_JOBS && now - job.createdAt > FILE_TTL_MS) {
      jobsMap.delete(id);
    }
  }
  for (const [key, entry] of cacheMap.entries()) {
    if (now - entry.createdAt > FILE_TTL_MS) {
      cacheMap.delete(key);
    }
  }
}

export function getEngineCapabilities(): {
  ytDlpReady: boolean;
  ytDlpVersion: string | null;
  ffmpegReady: boolean;
} {
  return {
    ytDlpReady: Boolean(ytDlpBinaryPath),
    ytDlpVersion,
    ffmpegReady,
  };
}

function isPrivateOrBlockedHost(hostname: string): boolean {
  const lower = hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (
    lower === 'localhost' ||
    lower === '0.0.0.0' ||
    lower === '::1' ||
    lower.endsWith('.local') ||
    lower.endsWith('.internal') ||
    lower.endsWith('.localhost')
  ) {
    return true;
  }

  if (net.isIPv4(lower)) {
    const parts = lower.split('.').map(Number);
    const [a, b] = parts;
    if (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127)
    ) {
      return true;
    }
  }

  if (net.isIPv6(lower)) {
    if (lower === '::' || lower === '::1' || lower.startsWith('fe80:') || lower.startsWith('fc') || lower.startsWith('fd')) {
      return true;
    }
  }

  return false;
}

export function detectPlatform(urlObj: URL): SupportedPlatform {
  const host = urlObj.hostname.toLowerCase().replace(/^www\./, '');
  if (host.includes('youtube.com') || host === 'youtu.be' || host.includes('music.youtube.com')) {
    return 'YouTube';
  }
  if (host.includes('tiktok.com')) return 'TikTok';
  if (host.includes('instagram.com') || host === 'instagr.am') return 'Instagram';
  if (host === 'x.com' || host.includes('twitter.com') || host === 't.co') return 'X (Twitter)';
  if (host.includes('facebook.com') || host === 'fb.watch' || host === 'fb.com') return 'Facebook';
  if (host.includes('snapchat.com')) return 'Snapchat';
  if (host.includes('reddit.com') || host === 'redd.it') return 'Reddit';
  if (host.includes('vimeo.com')) return 'Vimeo';
  if (host.includes('soundcloud.com')) return 'SoundCloud';
  if (host.includes('pinterest.com') || host === 'pin.it') return 'Pinterest';
  if (host.includes('twitch.tv')) return 'Twitch';
  return 'Web';
}

export function validatePublicUrl(rawUrl: string): {
  valid: boolean;
  normalizedUrl?: string;
  platform?: SupportedPlatform;
  error?: string;
} {
  const trimmed = rawUrl.trim();
  if (!trimmed || trimmed.length > 2048) {
    return { valid: false, error: 'الرابط غير صالح أو طويل جداً.' };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { valid: false, error: 'صيغة الرابط غير صحيحة. يرجى إدخال رابط يبدأ بـ https://' };
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return { valid: false, error: 'يُسمح فقط بروابط HTTP و HTTPS العامة.' };
  }

  if (isPrivateOrBlockedHost(parsed.hostname)) {
    return { valid: false, error: 'غير مسموح بالوصول إلى عناوين الشبكة الداخلية.' };
  }

  return {
    valid: true,
    normalizedUrl: parsed.toString(),
    platform: detectPlatform(parsed),
  };
}

export function isValidPreset(preset: string): preset is QualityPreset {
  return ['best_4k', '1080p', '720p', '480p', 'audio_mp3', 'audio_m4a'].includes(preset);
}

export function getPresetMeta(preset: QualityPreset): {
  label: string;
  resolution: string;
  format: 'MP4' | 'MP3' | 'M4A';
} {
  switch (preset) {
    case 'best_4k':
      return { label: 'أعلى جودة (4K / الأصلية)', resolution: '2160p+', format: 'MP4' };
    case '1080p':
      return { label: 'دقة فائقة Full HD', resolution: '1080p', format: 'MP4' };
    case '720p':
      return { label: 'دقة عالية HD (سريع لتيليجرام)', resolution: '720p', format: 'MP4' };
    case '480p':
      return { label: 'حجم خفيف سريع', resolution: '480p', format: 'MP4' };
    case 'audio_mp3':
      return { label: 'صوت نقي MP3', resolution: '320kbps', format: 'MP3' };
    case 'audio_m4a':
      return { label: 'صوت أصلي M4A', resolution: 'AAC', format: 'M4A' };
  }
}

interface RawYtDlpFormat {
  height?: number;
  filesize?: number;
  filesize_approx?: number;
  vcodec?: string;
  acodec?: string;
}

interface RawYtDlpInfo {
  title?: string;
  uploader?: string;
  channel?: string;
  duration?: number;
  thumbnail?: string;
  webpage_url?: string;
  filesize_approx?: number;
  formats?: RawYtDlpFormat[];
}

function estimateSizeForHeight(formats: RawYtDlpFormat[], maxHeight: number): number | null {
  const videoMatches = formats.filter(
    (f) => f.vcodec && f.vcodec !== 'none' && (f.height ?? 0) <= maxHeight && (f.filesize || f.filesize_approx)
  );
  const audioMatches = formats.filter(
    (f) => (!f.vcodec || f.vcodec === 'none') && f.acodec && f.acodec !== 'none' && (f.filesize || f.filesize_approx)
  );

  const bestVideo = videoMatches.sort((a, b) => (b.height ?? 0) - (a.height ?? 0))[0];
  const bestAudio = audioMatches[0];

  if (!bestVideo) return null;
  const vSize = bestVideo.filesize ?? bestVideo.filesize_approx ?? 0;
  const aSize = bestVideo.acodec && bestVideo.acodec !== 'none' ? 0 : (bestAudio?.filesize ?? bestAudio?.filesize_approx ?? 0);
  const total = vSize + aSize;
  return total > 0 ? total : null;
}

export async function extractMediaInfo(rawUrl: string): Promise<MediaInfo> {
  const check = validatePublicUrl(rawUrl);
  if (!check.valid || !check.normalizedUrl || !check.platform) {
    throw new Error(check.error || 'رابط غير صالح');
  }

  if (!ytDlpBinaryPath) {
    throw new Error('محرك التنزيل yt-dlp غير جاهز حالياً على الخادم.');
  }

  const args = [
    '--dump-single-json',
    '--no-warnings',
    '--no-playlist',
    '--socket-timeout',
    '15',
    '--skip-download',
    check.normalizedUrl,
  ];

  let stdout = '';
  try {
    const result = await execFileAsync(ytDlpBinaryPath, args, {
      timeout: 25000,
      maxBuffer: 15 * 1024 * 1024,
    });
    stdout = result.stdout;
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    if (message.includes('Private video') || message.includes('Sign in')) {
      throw new Error('هذا المحتوى خاص أو يتطلب تسجيل دخول على المنصة المصدر.');
    }
    throw new Error('تعذر استخراج بيانات الفيديو من هذا الرابط. تأكد أن الرابط عام وصالح.');
  }

  const parsed = JSON.parse(stdout) as RawYtDlpInfo;
  const formats = Array.isArray(parsed.formats) ? parsed.formats : [];
  const maxAvailableHeight = formats.reduce((max, f) => Math.max(max, f.height ?? 0), 0);

  const candidatePresets: QualityPreset[] = [];
  if (maxAvailableHeight >= 1440 || maxAvailableHeight === 0) {
    candidatePresets.push('best_4k');
  }
  if (maxAvailableHeight >= 1080 || maxAvailableHeight === 0) {
    candidatePresets.push('1080p');
  }
  candidatePresets.push('720p', '480p', 'audio_mp3', 'audio_m4a');

  const presets: MediaPresetOption[] = candidatePresets.map((preset) => {
    const meta = getPresetMeta(preset);
    let estBytes: number | null = null;
    if (preset === 'best_4k') estBytes = estimateSizeForHeight(formats, 4320) ?? parsed.filesize_approx ?? null;
    if (preset === '1080p') estBytes = estimateSizeForHeight(formats, 1080);
    if (preset === '720p') estBytes = estimateSizeForHeight(formats, 720);
    if (preset === '480p') estBytes = estimateSizeForHeight(formats, 480);
    if (preset === 'audio_mp3' || preset === 'audio_m4a') {
      const audio = formats.find((f) => (!f.vcodec || f.vcodec === 'none') && (f.filesize || f.filesize_approx));
      estBytes = audio ? (audio.filesize ?? audio.filesize_approx ?? null) : null;
    }
    const under50 = estBytes === null ? true : estBytes <= botSettings.maxDirectSendMb * 1024 * 1024;
    return {
      preset,
      label: meta.label,
      resolution: meta.resolution,
      format: meta.format,
      estimatedSizeBytes: estBytes,
      telegramCompatible: under50,
    };
  });

  const safeThumbnail =
    parsed.thumbnail && (parsed.thumbnail.startsWith('https://') || parsed.thumbnail.startsWith('http://'))
      ? parsed.thumbnail
      : null;

  return {
    url: check.normalizedUrl,
    platform: check.platform,
    title: parsed.title?.trim() || 'ملف وسائط',
    uploader: parsed.uploader?.trim() || parsed.channel?.trim() || check.platform,
    durationSeconds: typeof parsed.duration === 'number' ? Math.round(parsed.duration) : null,
    thumbnail: safeThumbnail,
    presets,
  };
}

function buildYtDlpFormatSelector(preset: QualityPreset): string {
  const compat = botSettings.telegramCompatCodec;
  switch (preset) {
    case 'best_4k':
      return compat
        ? 'bestvideo[vcodec^=avc1]+bestaudio[acodec^=mp4a]/bestvideo+bestaudio/best'
        : 'bestvideo+bestaudio/best';
    case '1080p':
      return compat
        ? 'bestvideo[height<=1080][vcodec^=avc1]+bestaudio[acodec^=mp4a]/bestvideo[height<=1080]+bestaudio/best[height<=1080]/best'
        : 'bestvideo[height<=1080]+bestaudio/best[height<=1080]/best';
    case '720p':
      return compat
        ? 'bestvideo[height<=720][vcodec^=avc1]+bestaudio[acodec^=mp4a]/bestvideo[height<=720]+bestaudio/best[height<=720]/best'
        : 'bestvideo[height<=720]+bestaudio/best[height<=720]/best';
    case '480p':
      return 'bestvideo[height<=480]+bestaudio/best[height<=480]/best';
    case 'audio_mp3':
    case 'audio_m4a':
      return 'bestaudio/best';
  }
}

function toPublicJob(job: InternalJobRecord): DownloadJob {
  const { filePath: _hidden, ...publicFields } = job;
  return publicFields;
}

function emitJobUpdate(job: InternalJobRecord): void {
  engineEvents.emit('job', toPublicJob(job));
}

export function getPublicJobs(): DownloadJob[] {
  return Array.from(jobsMap.values())
    .sort((a, b) => b.createdAt - a.createdAt)
    .map(toPublicJob);
}

export function getJobById(jobId: string): DownloadJob | null {
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(jobId)) return null;
  const record = jobsMap.get(jobId);
  return record ? toPublicJob(record) : null;
}

export function getJobFileRecord(jobId: string): { filePath: string; fileName: string; format: string } | null {
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(jobId)) return null;
  const record = jobsMap.get(jobId);
  if (!record || !record.filePath || !record.fileName) return null;
  const resolved = path.resolve(record.filePath);
  if (!resolved.startsWith(DOWNLOADS_DIR + path.sep)) {
    return null;
  }
  if (!fs.existsSync(resolved)) {
    return null;
  }
  return {
    filePath: resolved,
    fileName: record.fileName,
    format: record.format,
  };
}

export function deleteJob(jobId: string): boolean {
  if (!/^[a-zA-Z0-9_-]{6,64}$/.test(jobId)) return false;
  const record = jobsMap.get(jobId);
  if (!record) return false;
  if (record.filePath) {
    const resolved = path.resolve(record.filePath);
    if (resolved.startsWith(DOWNLOADS_DIR + path.sep) && fs.existsSync(resolved)) {
      try {
        fs.unlinkSync(resolved);
      } catch {
        // ignore
      }
    }
  }
  jobsMap.delete(jobId);
  engineEvents.emit('jobs_reset');
  return true;
}

export function getEngineMetrics(): {
  totalJobs: number;
  completedJobs: number;
  activeJobs: number;
  totalBytesServed: number;
} {
  let completedJobs = 0;
  let activeJobs = 0;
  let totalBytesServed = 0;
  for (const job of jobsMap.values()) {
    if (job.status === 'completed') {
      completedJobs += 1;
      totalBytesServed += job.fileSizeBytes ?? 0;
    } else if (job.status !== 'error') {
      activeJobs += 1;
    }
  }
  return {
    totalJobs: jobsMap.size,
    completedJobs,
    activeJobs,
    totalBytesServed,
  };
}

export async function startDownloadJob(params: {
  url: string;
  preset: QualityPreset;
  source: JobSource;
  chatLabel?: string;
  titleHint?: string;
}): Promise<DownloadJob> {
  const check = validatePublicUrl(params.url);
  if (!check.valid || !check.normalizedUrl || !check.platform) {
    throw new Error(check.error || 'رابط غير صالح');
  }
  if (!ytDlpBinaryPath) {
    throw new Error('محرك التنزيل yt-dlp غير متاح على الخادم.');
  }

  ensureDownloadsDir();

  // Check instant cache
  const cacheKey = `${check.normalizedUrl}::${params.preset}`;
  const cached = cacheMap.get(cacheKey);
  if (cached) {
    const cachedJob = jobsMap.get(cached.jobId);
    if (cachedJob && cachedJob.status === 'completed' && cachedJob.filePath && fs.existsSync(cachedJob.filePath)) {
      return toPublicJob(cachedJob);
    }
  }

  const jobId = `job_${crypto.randomBytes(6).toString('hex')}`;
  const meta = getPresetMeta(params.preset);
  const record: InternalJobRecord = {
    id: jobId,
    url: check.normalizedUrl,
    title: params.titleHint?.trim() || 'جاري جلب عنوان الوسائط...',
    platform: check.platform,
    preset: params.preset,
    presetLabel: meta.label,
    format: meta.format,
    source: params.source,
    chatLabel: params.chatLabel || (params.source === 'web' ? 'لوحة التنزيل المباشر' : 'محادثة تيليجرام'),
    status: 'extracting',
    progress: 0,
    speedText: '—',
    etaText: '—',
    fileSizeBytes: null,
    fileName: null,
    downloadUrl: null,
    telegramUnder50MB: true,
    errorMessage: null,
    createdAt: Date.now(),
    completedAt: null,
    durationMs: null,
    filePath: null,
  };

  jobsMap.set(jobId, record);
  emitJobUpdate(record);

  // Run asynchronous download pipeline
  void executeYtDlpDownload(record, cacheKey);

  return toPublicJob(record);
}

export async function waitForJobCompletion(jobId: string, timeoutMs = 180_000): Promise<DownloadJob> {
  const initial = jobsMap.get(jobId);
  if (!initial) throw new Error('المهمة غير موجودة');
  if (initial.status === 'completed' || initial.status === 'error') {
    return toPublicJob(initial);
  }

  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      engineEvents.off('job', onUpdate);
      reject(new Error('انتهت مهلة التنزيل (Timeout)'));
    }, timeoutMs);

    function onUpdate(updated: DownloadJob) {
      if (updated.id !== jobId) return;
      if (updated.status === 'completed' || updated.status === 'error') {
        clearTimeout(timer);
        engineEvents.off('job', onUpdate);
        resolve(updated);
      }
    }

    engineEvents.on('job', onUpdate);
  });
}

async function executeYtDlpDownload(record: InternalJobRecord, cacheKey: string): Promise<void> {
  if (!ytDlpBinaryPath) return;

  const outputTemplate = path.join(DOWNLOADS_DIR, `${record.id}.%(ext)s`);
  const isAudio = record.preset === 'audio_mp3' || record.preset === 'audio_m4a';
  const formatSelector = buildYtDlpFormatSelector(record.preset);

  const args: string[] = [
    '--no-warnings',
    '--no-playlist',
    '--newline',
    '--progress',
    '--concurrent-fragments',
    String(Math.min(16, Math.max(1, botSettings.concurrentFragments))),
    '--socket-timeout',
    '15',
    '--retries',
    '3',
    '-f',
    formatSelector,
    '--print',
    'before_dl:%(title)s',
    '-o',
    outputTemplate,
  ];

  if (isAudio) {
    args.push('-x', '--audio-format', record.preset === 'audio_mp3' ? 'mp3' : 'm4a', '--audio-quality', '0');
  } else {
    args.push('--merge-output-format', 'mp4');
    if (botSettings.telegramCompatCodec) {
      args.push('--postprocessor-args', 'Merger:-movflags +faststart');
    }
  }

  args.push(record.url);

  record.status = 'downloading';
  emitJobUpdate(record);

  const child = spawn(ytDlpBinaryPath, args, {
    shell: false,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stderrBuffer = '';
  let stdoutBuffer = '';

  const parseLine = (line: string) => {
    const trimmed = line.trim();
    if (!trimmed) return;

    // Capture printed title
    if (!trimmed.startsWith('[') && record.title === 'جاري جلب عنوان الوسائط...' && trimmed.length < 220) {
      record.title = trimmed;
      emitJobUpdate(record);
      return;
    }

    // Parse [download]  45.2% of ~24.15MiB at  12.40MiB/s ETA 00:01
    const pctMatch = trimmed.match(/\[download\]\s+(\d+(?:\.\d+)?)%(?:\s+of\s+~?(\S+))?(?:\s+at\s+(\S+))?(?:\s+ETA\s+(\S+))?/);
    if (pctMatch) {
      const pct = Number.parseFloat(pctMatch[1]);
      if (!Number.isNaN(pct)) {
        record.progress = Math.min(99, Math.round(pct));
      }
      if (pctMatch[3] && pctMatch[3] !== 'Unknown') {
        record.speedText = pctMatch[3];
      }
      if (pctMatch[4] && pctMatch[4] !== 'Unknown') {
        record.etaText = pctMatch[4];
      }
      emitJobUpdate(record);
      return;
    }

    if (trimmed.includes('[Merger]') || trimmed.includes('[ExtractAudio]')) {
      record.status = 'merging';
      record.progress = 99;
      record.etaText = '00:00';
      emitJobUpdate(record);
    }
  };

  child.stdout.on('data', (chunk: Buffer) => {
    stdoutBuffer += chunk.toString('utf8');
    const lines = stdoutBuffer.split(/\r?\n/);
    stdoutBuffer = lines.pop() ?? '';
    for (const line of lines) parseLine(line);
  });

  child.stderr.on('data', (chunk: Buffer) => {
    const text = chunk.toString('utf8');
    stderrBuffer += text;
    const lines = text.split(/\r?\n/);
    for (const line of lines) parseLine(line);
  });

  child.on('error', (err) => {
    record.status = 'error';
    record.errorMessage = `خطأ في تشغيل المحرك: ${err.message}`;
    emitJobUpdate(record);
  });

  child.on('close', (code) => {
    if (stdoutBuffer) parseLine(stdoutBuffer);

    if (code !== 0) {
      record.status = 'error';
      const lower = stderrBuffer.toLowerCase();
      if (lower.includes('private') || lower.includes('sign in') || lower.includes('login')) {
        record.errorMessage = 'المحتوى محمي أو يتطلب تسجيل دخول على المنصة.';
      } else if (lower.includes('unsupported url')) {
        record.errorMessage = 'هذا الرابط غير مدعوم أو لا يحتوي على وسائط مرئية.';
      } else {
        record.errorMessage = 'فشل التنزيل من المصدر. تحقق من صحة الرابط أو جرب جودة أخرى.';
      }
      emitJobUpdate(record);
      return;
    }

    // Locate the final generated file inside DOWNLOADS_DIR
    const files = fs.readdirSync(DOWNLOADS_DIR).filter((name) => name.startsWith(`${record.id}.`));
    if (files.length === 0) {
      record.status = 'error';
      record.errorMessage = 'اكتملت المعالجة ولكن لم يتم العثور على الملف الناتج.';
      emitJobUpdate(record);
      return;
    }

    // Prefer mp4/mp3/m4a over temp .part files
    const finalFile =
      files.find((f) => f.endsWith('.mp4') || f.endsWith('.mp3') || f.endsWith('.m4a')) ?? files[0];
    const fullPath = path.resolve(DOWNLOADS_DIR, finalFile);
    if (!fullPath.startsWith(DOWNLOADS_DIR + path.sep)) {
      record.status = 'error';
      record.errorMessage = 'مسار ملف غير صالح.';
      emitJobUpdate(record);
      return;
    }

    const stat = fs.statSync(fullPath);
    const ext = path.extname(finalFile).replace('.', '').toUpperCase() || record.format;
    const safeBaseTitle = record.title
      .replace(/[^\p{L}\p{N}\s_-]/gu, '')
      .trim()
      .slice(0, 60) || record.id;

    record.filePath = fullPath;
    record.fileName = `${safeBaseTitle}.${ext.toLowerCase()}`;
    record.fileSizeBytes = stat.size;
    record.telegramUnder50MB = stat.size <= botSettings.maxDirectSendMb * 1024 * 1024;
    record.downloadUrl = `/api/files/${record.id}`;
    record.status = 'completed';
    record.progress = 100;
    record.etaText = '00:00';
    record.completedAt = Date.now();
    record.durationMs = record.completedAt - record.createdAt;

    cacheMap.set(cacheKey, { jobId: record.id, createdAt: Date.now() });
    emitJobUpdate(record);
  });
}
