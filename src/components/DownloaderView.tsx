import { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  Film,
  Link2,
  Loader2,
  Music,
  Search,
  Trash2,
  Zap,
} from 'lucide-react';
import type { DownloadJob, MediaInfo, QualityPreset } from '../types/bot';
import { formatBytes, formatDuration, getStatusDisplay } from '../utils/formatters';

interface DownloaderViewProps {
  jobs: DownloadJob[];
  defaultPreset: QualityPreset;
  onJobStarted: (job: DownloadJob) => void;
  onDeleteJob: (jobId: string) => void;
  onOpenSandboxWithUrl: (url: string) => void;
}

const SUPPORTED_PLATFORMS = [
  'YouTube',
  'TikTok',
  'Instagram',
  'X (Twitter)',
  'Facebook',
  'Snapchat',
  'Reddit',
  'SoundCloud',
  'Vimeo',
];

export function DownloaderView({
  jobs,
  defaultPreset,
  onJobStarted,
  onDeleteJob,
  onOpenSandboxWithUrl,
}: DownloaderViewProps) {
  const [urlInput, setUrlInput] = useState('');
  const [extracting, setExtracting] = useState(false);
  const [extractError, setExtractError] = useState<string | null>(null);
  const [mediaInfo, setMediaInfo] = useState<MediaInfo | null>(null);
  const [startingPreset, setStartingPreset] = useState<QualityPreset | null>(null);
  const [thumbFailed, setThumbFailed] = useState(false);

  async function handleInspect(e: React.FormEvent) {
    e.preventDefault();
    const trimmed = urlInput.trim();
    if (!trimmed) {
      setExtractError('أدخل رابط الفيديو أو المقطع الصوتي أولاً.');
      return;
    }

    setExtracting(true);
    setExtractError(null);
    setMediaInfo(null);
    setThumbFailed(false);

    try {
      const res = await fetch('/api/extract', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: trimmed }),
      });
      const data = await res.json();
      if (!res.ok) {
        setExtractError(data.error || 'تعذر قراءة الرابط.');
      } else {
        setMediaInfo(data as MediaInfo);
      }
    } catch {
      setExtractError('تعذر الاتصال بالخادم. حاول مجدداً.');
    } finally {
      setExtracting(false);
    }
  }

  async function handleStartDownload(preset: QualityPreset, targetUrl: string, titleHint?: string) {
    setStartingPreset(preset);
    setExtractError(null);
    try {
      const res = await fetch('/api/download', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: targetUrl,
          preset,
          titleHint,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setExtractError(data.error || 'فشل بدء التنزيل.');
      } else {
        onJobStarted(data as DownloadJob);
      }
    } catch {
      setExtractError('تعذر بدء عملية التنزيل.');
    } finally {
      setStartingPreset(null);
    }
  }

  const recentJobs = jobs.slice(0, 8);

  return (
    <div className="space-y-8">
      {/* Primary Extraction Workspace */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-baseline justify-between gap-4">
          <div>
            <h1 className="text-xl font-bold text-slate-900">التنزيل الفوري فائق السرعة</h1>
            <p className="text-sm text-slate-600 mt-1">
              الصق رابط الفيديو أو الصوت لاستخراج أعلى الجودات المتاحة وتنزيلها بمسارات متوازية متوافقة مع تيليجرام.
            </p>
          </div>
          <div className="text-xs text-slate-500">
            {SUPPORTED_PLATFORMS.join(' · ')}
          </div>
        </div>

        <form onSubmit={handleInspect} className="flex flex-col sm:flex-row gap-3">
          <div className="relative flex-1">
            <Link2 className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="url"
              dir="ltr"
              value={urlInput}
              onChange={(e) => setUrlInput(e.target.value)}
              placeholder="https://www.youtube.com/watch?v=... أو رابط TikTok / Instagram / X"
              className="w-full h-11 pr-10 pl-4 text-sm font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:bg-white transition-colors"
            />
          </div>
          <div className="flex items-center gap-2 shrink-0">
            <button
              type="submit"
              disabled={extracting}
              className="h-11 px-5 text-sm font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {extracting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
              <span>{extracting ? 'جاري الفحص...' : 'فحص الجودات'}</span>
            </button>
            <button
              type="button"
              disabled={startingPreset !== null || !urlInput.trim()}
              onClick={() => void handleStartDownload(defaultPreset, urlInput.trim())}
              className="h-11 px-4 text-sm font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 disabled:opacity-50 rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Zap className="w-4 h-4 text-sky-600" />
              <span>تنزيل مباشر</span>
            </button>
          </div>
        </form>

        {extractError && (
          <div className="flex items-center gap-2.5 px-4 py-3 text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{extractError}</span>
          </div>
        )}

        {/* Extracted Media Preview & Quality Matrix */}
        {mediaInfo && (
          <div className="pt-5 border-t border-slate-200 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            <div className="lg:col-span-4 space-y-3">
              <div className="aspect-video w-full rounded-lg overflow-hidden bg-slate-100 border border-slate-200 flex items-center justify-center">
                {mediaInfo.thumbnail && !thumbFailed ? (
                  <img
                    src={mediaInfo.thumbnail}
                    alt={mediaInfo.title}
                    referrerPolicy="no-referrer"
                    onError={() => setThumbFailed(true)}
                    className="w-full h-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-2 text-slate-400">
                    <Film className="w-8 h-8" />
                    <span className="text-xs">{mediaInfo.platform}</span>
                  </div>
                )}
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-bold text-slate-900 leading-snug">{mediaInfo.title}</h2>
                <div className="text-xs text-slate-500 flex flex-wrap items-center gap-1.5 tabular-nums">
                  <span>{mediaInfo.platform}</span>
                  <span aria-hidden="true">·</span>
                  <span>{mediaInfo.uploader}</span>
                  <span aria-hidden="true">·</span>
                  <span>المدة: {formatDuration(mediaInfo.durationSeconds)}</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => onOpenSandboxWithUrl(mediaInfo.url)}
                className="text-xs font-medium text-sky-700 hover:text-sky-800 hover:underline cursor-pointer"
              >
                اختبار نفس الرابط في محاكي بوت تيليجرام
              </button>
            </div>

            <div className="lg:col-span-8">
              <div className="border border-slate-200 rounded-lg overflow-hidden">
                <table className="w-full text-sm text-right">
                  <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                    <tr>
                      <th className="py-2.5 px-4 font-medium">الجودة والصيغة</th>
                      <th className="py-2.5 px-4 font-medium">الدقة</th>
                      <th className="py-2.5 px-4 font-medium">الحجم التقديري</th>
                      <th className="py-2.5 px-4 font-medium">توافق تيليجرام</th>
                      <th className="py-2.5 px-4 font-medium text-left">إجراء</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {mediaInfo.presets.map((item) => {
                      const isAudio = item.format === 'MP3' || item.format === 'M4A';
                      const isStarting = startingPreset === item.preset;
                      return (
                        <tr key={item.preset} className="hover:bg-slate-50 transition-colors">
                          <td className="py-2.5 px-4 font-medium text-slate-900">
                            <div className="flex items-center gap-2">
                              {isAudio ? (
                                <Music className="w-4 h-4 text-slate-500 shrink-0" />
                              ) : (
                                <Film className="w-4 h-4 text-slate-500 shrink-0" />
                              )}
                              <span>{item.label}</span>
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums" dir="ltr">
                            {item.resolution} · {item.format}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-xs text-slate-700 tabular-nums" dir="ltr">
                            {formatBytes(item.estimatedSizeBytes)}
                          </td>
                          <td className="py-2.5 px-4 text-xs text-slate-600">
                            {item.telegramCompatible ? 'إرسال مباشر (≤ 50 MB)' : 'رابط تنزيل سريع'}
                          </td>
                          <td className="py-2.5 px-4 text-left">
                            <button
                              type="button"
                              disabled={isStarting}
                              onClick={() => void handleStartDownload(item.preset, mediaInfo.url, mediaInfo.title)}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 disabled:opacity-60 rounded-md transition-colors inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                            >
                              {isStarting ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <Download className="w-3.5 h-3.5" />
                              )}
                              <span>تنزيل</span>
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}
      </section>

      {/* Active & Recent Queue */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">قائمة التنزيلات النشطة والأخيرة</h2>
            <p className="text-xs text-slate-500 mt-0.5">تحديث لحظي للسرعة والتقدم وحجم الملفات الجاهزة</p>
          </div>
          <span className="text-xs font-mono text-slate-500 tabular-nums">
            {jobs.length} مهام مسجلة
          </span>
        </div>

        {recentJobs.length === 0 ? (
          <div className="px-6 py-12 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700">لا توجد عمليات تنزيل حالياً</p>
            <p className="text-xs text-slate-500">
              أدخل رابطاً من يوتيوب أو تيك توك أو إنستغرام بالأعلى أو اختبر البوت عبر محاكي تيليجرام.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-medium">العنوان والمنصة</th>
                  <th className="py-2.5 px-4 font-medium">الجودة</th>
                  <th className="py-2.5 px-4 font-medium">التقدم والسرعة</th>
                  <th className="py-2.5 px-4 font-medium">الحجم</th>
                  <th className="py-2.5 px-4 font-medium">الحالة</th>
                  <th className="py-2.5 px-4 font-medium text-left">الملف</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {recentJobs.map((job) => {
                  const statusInfo = getStatusDisplay(job.status);
                  const isWorking = job.status === 'extracting' || job.status === 'downloading' || job.status === 'merging';
                  return (
                    <tr key={job.id} className="hover:bg-slate-50 transition-colors">
                      <td className="py-3 px-4 max-w-xs">
                        <div className="font-medium text-slate-900 truncate" title={job.title}>
                          {job.title}
                        </div>
                        <div className="text-xs text-slate-500 mt-0.5">
                          {job.platform} · {job.chatLabel}
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 whitespace-nowrap" dir="ltr">
                        {job.preset} · {job.format}
                      </td>
                      <td className="py-3 px-4 w-48">
                        <div className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-700 mb-1" dir="ltr">
                          <span>{job.progress}%</span>
                          <span className="text-slate-500">{isWorking ? job.speedText : job.durationMs ? `${(job.durationMs / 1000).toFixed(1)}s` : '—'}</span>
                        </div>
                        <div className="h-1.5 w-full bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className={`h-full transition-all duration-200 ${
                              job.status === 'error'
                                ? 'bg-red-600'
                                : job.status === 'completed'
                                  ? 'bg-emerald-600'
                                  : 'bg-sky-600'
                            }`}
                            style={{ width: `${job.progress}%` }}
                          />
                        </div>
                      </td>
                      <td className="py-3 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap" dir="ltr">
                        {formatBytes(job.fileSizeBytes)}
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusInfo.textClass}`}>
                          {job.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />}
                          {job.status === 'error' && <AlertCircle className="w-3.5 h-3.5 shrink-0" />}
                          {isWorking && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
                          <span>{statusInfo.label}</span>
                        </div>
                        {job.errorMessage && (
                          <div className="text-xs text-red-600 mt-0.5 max-w-[200px] truncate" title={job.errorMessage}>
                            {job.errorMessage}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {job.status === 'completed' && job.downloadUrl && (
                            <a
                              href={job.downloadUrl}
                              download={job.fileName || undefined}
                              className="px-3 py-1.5 text-xs font-semibold text-white bg-slate-900 hover:bg-slate-800 rounded-md transition-colors inline-flex items-center gap-1.5"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>حفظ</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteJob(job.id)}
                            aria-label="حذف المهمة"
                            className="p-1.5 text-slate-400 hover:text-red-600 rounded-md hover:bg-red-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
