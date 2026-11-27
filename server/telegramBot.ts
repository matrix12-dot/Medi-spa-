import crypto from 'node:crypto';
import { Bot, InlineKeyboard, InputFile } from 'grammy';
import type {
  QualityPreset,
  SandboxMessage,
} from '../src/types/bot.ts';
import {
  botSettings,
  extractMediaInfo,
  getJobFileRecord,
  getPresetMeta,
  isValidPreset,
  startDownloadJob,
  validatePublicUrl,
  waitForJobCompletion,
} from './mediaEngine.ts';

let botInstance: Bot | null = null;
let botRunning = false;
let botUsername: string | null = null;
let botFirstName: string | null = null;
let botLastError: string | null = null;

// Short-token registry for Telegram 64-byte callback_data limit
const urlTokenMap = new Map<string, { url: string; title: string; createdAt: number }>();

function registerUrlToken(url: string, title: string): string {
  const token = crypto.randomBytes(5).toString('hex');
  urlTokenMap.set(token, { url, title, createdAt: Date.now() });
  // Prune old tokens > 1h
  const now = Date.now();
  for (const [k, v] of urlTokenMap.entries()) {
    if (now - v.createdAt > 3600_000) urlTokenMap.delete(k);
  }
  return token;
}

function extractFirstUrlFromText(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0] : null;
}

function formatBytesAr(bytes: number | null): string {
  if (!bytes || bytes <= 0) return 'غير محدد';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
  return `${mb.toFixed(1)} MB`;
}

function formatDurationAr(seconds: number | null): string {
  if (!seconds || seconds <= 0) return '—';
  const mins = Math.floor(seconds / 60);
  const secs = seconds % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function getTelegramBotState() {
  const configured = Boolean(process.env.TELEGRAM_BOT_TOKEN?.trim());
  return {
    telegramBotConfigured: configured,
    telegramBotRunning: botRunning,
    botUsername,
    botFirstName,
    botLastError,
  };
}

export async function startTelegramBot(): Promise<{ started: boolean; error?: string }> {
  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) {
    botRunning = false;
    botLastError = null;
    return { started: false, error: 'لم يتم ضبط متغير TELEGRAM_BOT_TOKEN في إعدادات الخادم.' };
  }

  if (botRunning && botInstance) {
    return { started: true };
  }

  try {
    const bot = new Bot(token);
    const me = await bot.api.getMe();
    botUsername = me.username ?? null;
    botFirstName = me.first_name ?? 'Swift Media Bot';
    botLastError = null;

    bot.command('start', async (ctx) => {
      const keyboard = new InlineKeyboard()
        .text('إعداد جودة 1080p', 'pref|1080p')
        .text('إعداد جودة 720p', 'pref|720p')
        .row()
        .text('أعلى جودة 4K', 'pref|best_4k')
        .text('صوت MP3 فقط', 'pref|audio_mp3');

      await ctx.reply(
        [
          'أهلاً بك في بوت التنزيل السريع عالي الجودة.',
          '',
          'أرسل لي أي رابط من:',
          'YouTube · TikTok · Instagram · X · Facebook · Snapchat · Reddit · SoundCloud',
          '',
          `الجودة الافتراضية الحالية: ${getPresetMeta(botSettings.defaultPreset).label}`,
          'سأستخرج لك الجودات فوراً وأرسل الملف بأقصى سرعة.',
        ].join('\n'),
        { reply_markup: keyboard }
      );
    });

    bot.command('help', async (ctx) => {
      await ctx.reply(
        [
          'طريقة الاستخدام:',
          '1. انسخ رابط الفيديو أو المقطع الصوتي من أي منصة تواصل.',
          '2. الصق الرابط هنا مباشرة.',
          '3. اختر الجودة المطلوبة (4K / 1080p / 720p / MP3).',
          '',
          'الأوامر المتاحة:',
          '/start - القائمة الرئيسية',
          '/quality - تغيير الجودة الافتراضية',
          '/help - عرض المساعدة',
        ].join('\n')
      );
    });

    bot.command('quality', async (ctx) => {
      const keyboard = new InlineKeyboard()
        .text('4K / أعلى جودة', 'pref|best_4k')
        .text('1080p Full HD', 'pref|1080p')
        .row()
        .text('720p سريع', 'pref|720p')
        .text('MP3 صوت 320kbps', 'pref|audio_mp3');

      await ctx.reply(
        `اختر الجودة الافتراضية المفضلة (الحالية: ${getPresetMeta(botSettings.defaultPreset).resolution}):`,
        { reply_markup: keyboard }
      );
    });

    bot.on('message:text', async (ctx) => {
      const rawUrl = extractFirstUrlFromText(ctx.message.text);
      if (!rawUrl) {
        await ctx.reply('أرسل رابط فيديو أو صوت صالح وسأقوم بتنزيله فوراً بأعلى جودة.');
        return;
      }

      const check = validatePublicUrl(rawUrl);
      if (!check.valid) {
        await ctx.reply(check.error || 'الرابط غير صالح.');
        return;
      }

      const statusMsg = await ctx.reply('جاري فحص الرابط واستخراج الجودات المتاحة...');
      try {
        const info = await extractMediaInfo(rawUrl);
        const tokenKey = registerUrlToken(info.url, info.title);

        const kb = new InlineKeyboard();
        info.presets.forEach((p, idx) => {
          const sizeTag = p.estimatedSizeBytes ? ` (${formatBytesAr(p.estimatedSizeBytes)})` : '';
          kb.text(`${p.resolution} ${p.format}${sizeTag}`, `dl|${tokenKey}|${p.preset}`);
          if (idx % 2 === 1) kb.row();
        });

        await ctx.api.editMessageText(
          ctx.chat.id,
          statusMsg.message_id,
          [
            info.title,
            `المنصة: ${info.platform} · المدة: ${formatDurationAr(info.durationSeconds)} · الناشر: ${info.uploader}`,
            '',
            'اختر الجودة المطلوبة للتنزيل الفوري:',
          ].join('\n'),
          { reply_markup: kb }
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'تعذر تحليل الرابط.';
        await ctx.api.editMessageText(ctx.chat.id, statusMsg.message_id, msg);
      }
    });

    bot.on('callback_query:data', async (ctx) => {
      const data = ctx.callbackQuery.data;
      if (data.startsWith('pref|')) {
        const preset = data.split('|')[1];
        if (isValidPreset(preset)) {
          botSettings.defaultPreset = preset;
          await ctx.answerCallbackQuery({ text: `تم ضبط الجودة إلى ${getPresetMeta(preset).resolution}` });
          await ctx.editMessageText(`تم تحديث الجودة الافتراضية إلى: ${getPresetMeta(preset).label}`);
        } else {
          await ctx.answerCallbackQuery({ text: 'خيار غير صالح' });
        }
        return;
      }

      if (data.startsWith('dl|')) {
        const [, tokenKey, presetRaw] = data.split('|');
        const entry = urlTokenMap.get(tokenKey);
        if (!entry || !isValidPreset(presetRaw)) {
          await ctx.answerCallbackQuery({ text: 'انتهت صلاحية الجلسة، أرسل الرابط مجدداً.' });
          return;
        }

        await ctx.answerCallbackQuery({ text: 'بدأ التنزيل بأقصى سرعة...' });
        await ctx.editMessageText(`جاري التنزيل والمعالجة (${getPresetMeta(presetRaw).resolution})...\n${entry.title}`);

        try {
          const chatLabel = ctx.from?.username ? `@${ctx.from.username}` : `Telegram #${ctx.chat?.id ?? ''}`;
          const job = await startDownloadJob({
            url: entry.url,
            preset: presetRaw,
            source: 'telegram',
            chatLabel,
            titleHint: entry.title,
          });

          const finished = await waitForJobCompletion(job.id);
          if (finished.status !== 'completed') {
            await ctx.editMessageText(`تعذر إكمال التنزيل: ${finished.errorMessage || 'خطأ غير متوقع'}`);
            return;
          }

          const fileRec = getJobFileRecord(finished.id);
          if (!fileRec) {
            await ctx.editMessageText('انتهت صلاحية الملف المؤقت.');
            return;
          }

          const maxBytes = botSettings.maxDirectSendMb * 1024 * 1024;
          if ((finished.fileSizeBytes ?? 0) <= maxBytes) {
            await ctx.editMessageText(`اكتمل التنزيل (${formatBytesAr(finished.fileSizeBytes)}). جاري الإرسال إلى تيليجرام...`);
            const input = new InputFile(fileRec.filePath, fileRec.fileName);
            const caption = `${finished.title}\n${finished.platform} · ${finished.presetLabel}`;
            if (finished.format === 'MP3' || finished.format === 'M4A') {
              await ctx.replyWithAudio(input, { caption, title: finished.title });
            } else {
              await ctx.replyWithVideo(input, { caption, supports_streaming: true });
            }
          } else {
            const baseUrl = (process.env.APP_URL || '').replace(/\/$/, '');
            const directLink = baseUrl ? `${baseUrl}/api/files/${finished.id}` : `/api/files/${finished.id}`;
            await ctx.editMessageText(
              [
                `اكتمل التنزيل بجودة عالية (${formatBytesAr(finished.fileSizeBytes)}).`,
                `بما أن حجم الملف يتجاوز حد الإرسال المباشر (${botSettings.maxDirectSendMb} MB)، يمكنك تحميله مباشرة بأقصى سرعة من الرابط التالي:`,
                directLink,
              ].join('\n')
            );
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'حدث خطأ أثناء التنزيل.';
          await ctx.editMessageText(`فشل التنزيل: ${msg}`);
        }
      }
    });

    bot.catch((err) => {
      botLastError = err.message;
    });

    botInstance = bot;
    botRunning = true;
    // Non-blocking long polling start
    void bot.start({
      onStart: () => {
        botRunning = true;
      },
    }).catch((err: unknown) => {
      botRunning = false;
      botLastError = err instanceof Error ? err.message : 'توقف اتصال تيليجرام';
    });

    return { started: true };
  } catch (err) {
    botRunning = false;
    botLastError = err instanceof Error ? err.message : 'فشل التحقق من توكن البوت';
    return { started: false, error: botLastError };
  }
}

export async function stopTelegramBot(): Promise<void> {
  if (botInstance) {
    try {
      await botInstance.stop();
    } catch {
      // ignore stop errors
    }
  }
  botInstance = null;
  botRunning = false;
}

// Shared Sandbox Handler so users can test the real bot flow directly in the web UI
export async function handleSandboxMessage(text: string): Promise<SandboxMessage[]> {
  const trimmed = text.trim();
  const now = Date.now();

  if (trimmed === '/start') {
    return [
      {
        id: `msg_${crypto.randomBytes(4).toString('hex')}`,
        sender: 'bot',
        timestamp: now,
        text: [
          'أهلاً بك في بوت التنزيل السريع عالي الجودة.',
          'أرسل لي رابط فيديو أو مقطع صوتي من YouTube أو TikTok أو Instagram أو X أو Facebook وسأجهزه لك فوراً.',
        ].join('\n'),
        metaLine: `الجودة الافتراضية: ${getPresetMeta(botSettings.defaultPreset).resolution}`,
        buttons: [
          [
            { text: 'ضبط 1080p HD', callbackData: 'pref|1080p' },
            { text: 'ضبط 720p سريع', callbackData: 'pref|720p' },
          ],
          [
            { text: 'أعلى جودة 4K', callbackData: 'pref|best_4k' },
            { text: 'صوت MP3 320kbps', callbackData: 'pref|audio_mp3' },
          ],
        ],
      },
    ];
  }

  if (trimmed === '/help') {
    return [
      {
        id: `msg_${crypto.randomBytes(4).toString('hex')}`,
        sender: 'bot',
        timestamp: now,
        text: 'الصق أي رابط وسائط عام من منصات التواصل الاجتماعي، ثم اختر الدقة المناسبة من الأزرار التفاعلية لتنزيل الملف مباشرة.',
        metaLine: 'الأوامر: /start · /quality · /help',
      },
    ];
  }

  if (trimmed === '/quality') {
    return [
      {
        id: `msg_${crypto.randomBytes(4).toString('hex')}`,
        sender: 'bot',
        timestamp: now,
        text: 'اختر الجودة الافتراضية المفضلة لديك عند التنزيل التلقائي:',
        metaLine: `الحالية: ${getPresetMeta(botSettings.defaultPreset).label}`,
        buttons: [
          [
            { text: 'أعلى جودة 4K', callbackData: 'pref|best_4k' },
            { text: '1080p Full HD', callbackData: 'pref|1080p' },
          ],
          [
            { text: '720p متوافق', callbackData: 'pref|720p' },
            { text: 'MP3 صوت', callbackData: 'pref|audio_mp3' },
          ],
        ],
      },
    ];
  }

  const rawUrl = extractFirstUrlFromText(trimmed);
  if (!rawUrl) {
    return [
      {
        id: `msg_${crypto.randomBytes(4).toString('hex')}`,
        sender: 'bot',
        timestamp: now,
        text: 'أرسل رابط فيديو أو صوت صالح (يبدأ بـ https://) وسأقوم بتحليله وتجهيز خيارات التنزيل فوراً.',
      },
    ];
  }

  const info = await extractMediaInfo(rawUrl);
  const tokenKey = registerUrlToken(info.url, info.title);

  const rows: { text: string; callbackData: string }[][] = [];
  for (let i = 0; i < info.presets.length; i += 2) {
    const row = info.presets.slice(i, i + 2).map((p) => {
      const sizeStr = p.estimatedSizeBytes ? ` · ${formatBytesAr(p.estimatedSizeBytes)}` : '';
      return {
        text: `${p.resolution} ${p.format}${sizeStr}`,
        callbackData: `dl|${tokenKey}|${p.preset}`,
      };
    });
    rows.push(row);
  }

  return [
    {
      id: `msg_${crypto.randomBytes(4).toString('hex')}`,
      sender: 'bot',
      timestamp: Date.now(),
      text: info.title,
      thumbnail: info.thumbnail,
      metaLine: `${info.platform} · ${formatDurationAr(info.durationSeconds)} · ${info.uploader}`,
      buttons: rows,
    },
  ];
}

export async function handleSandboxCallback(callbackData: string): Promise<SandboxMessage> {
  const now = Date.now();

  if (callbackData.startsWith('pref|')) {
    const preset = callbackData.split('|')[1];
    if (isValidPreset(preset)) {
      botSettings.defaultPreset = preset;
      return {
        id: `msg_${crypto.randomBytes(4).toString('hex')}`,
        sender: 'bot',
        timestamp: now,
        text: `تم تحديث الجودة الافتراضية إلى ${getPresetMeta(preset).label}.`,
      };
    }
    throw new Error('خيار غير صالح');
  }

  if (callbackData.startsWith('dl|')) {
    const [, tokenKey, presetRaw] = callbackData.split('|');
    const entry = urlTokenMap.get(tokenKey);
    if (!entry || !isValidPreset(presetRaw)) {
      throw new Error('انتهت صلاحية الجلسة، يرجى إرسال الرابط مرة أخرى.');
    }

    const job = await startDownloadJob({
      url: entry.url,
      preset: presetRaw,
      source: 'sandbox',
      chatLabel: 'محاكي تيليجرام التفاعلي',
      titleHint: entry.title,
    });

    const finished = await waitForJobCompletion(job.id);
    if (finished.status !== 'completed' || !finished.downloadUrl || !finished.fileName) {
      throw new Error(finished.errorMessage || 'تعذر إكمال التنزيل');
    }

    return {
      id: `msg_${crypto.randomBytes(4).toString('hex')}`,
      sender: 'bot',
      timestamp: Date.now(),
      text: `${finished.title}`,
      metaLine: `${finished.platform} · ${finished.presetLabel} · ${formatBytesAr(finished.fileSizeBytes)} · ${(
        (finished.durationMs ?? 0) / 1000
      ).toFixed(1)}s`,
      attachment: {
        jobId: finished.id,
        fileName: finished.fileName,
        fileSizeBytes: finished.fileSizeBytes,
        format: finished.format,
        downloadUrl: finished.downloadUrl,
        platform: finished.platform,
        durationMs: finished.durationMs,
      },
    };
  }

  throw new Error('إجراء غير معروف');
}

export function getExportableBotCode(): string {
  return `import { Bot, InlineKeyboard, InputFile } from 'grammy';
import { execFile, spawn } from 'node:child_process';
import { promisify } from 'node:util';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const execFileAsync = promisify(execFile);
const token = process.env.TELEGRAM_BOT_TOKEN;
if (!token) throw new Error('Set TELEGRAM_BOT_TOKEN in environment variables');

const bot = new Bot(token);
const tempDir = path.join(os.tmpdir(), 'tg-swift-bot');
fs.mkdirSync(tempDir, { recursive: true });

bot.command('start', (ctx) =>
  ctx.reply('أهلاً بك! أرسل أي رابط من يوتيوب، تيك توك، إنستغرام أو X لتنزيله فوراً بأعلى جودة.')
);

bot.on('message:text', async (ctx) => {
  const match = ctx.message.text.match(/https?:\\/\\/[^\\s]+/i);
  if (!match) return ctx.reply('أرسل رابط فيديو صالح.');
  const url = match[0];

  const status = await ctx.reply('جاري استخراج الجودات...');
  const { stdout } = await execFileAsync('yt-dlp', ['--dump-single-json', '--no-playlist', url]);
  const info = JSON.parse(stdout);

  const kb = new InlineKeyboard()
    .text('1080p HD', \`dl|1080p|\${Buffer.from(url).toString('base64url').slice(0, 48)}\`)
    .text('720p سريع', \`dl|720p|\${Buffer.from(url).toString('base64url').slice(0, 48)}\`)
    .row()
    .text('MP3 صوت', \`dl|mp3|\${Buffer.from(url).toString('base64url').slice(0, 48)}\`);

  await ctx.api.editMessageText(ctx.chat.id, status.message_id, info.title || 'اختر الجودة:', {
    reply_markup: kb,
  });
});

bot.start();
`;
}
