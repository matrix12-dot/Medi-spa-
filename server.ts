import 'dotenv/config';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import type { Request, Response } from 'express';
import {
  botSettings,
  deleteJob,
  engineEvents,
  extractMediaInfo,
  getEngineCapabilities,
  getEngineMetrics,
  getJobById,
  getJobFileRecord,
  getPublicJobs,
  initMediaEngine,
  isValidPreset,
  startDownloadJob,
} from './server/mediaEngine.ts';
import {
  getExportableBotCode,
  getTelegramBotState,
  handleSandboxCallback,
  handleSandboxMessage,
  startTelegramBot,
  stopTelegramBot,
} from './server/telegramBot.ts';
import type { DownloadJob } from './src/types/bot.ts';

const PORT = 3000;

async function bootstrap() {
  await initMediaEngine();

  // Auto-start Telegram Bot if TELEGRAM_BOT_TOKEN is configured in Secrets / env
  if (process.env.TELEGRAM_BOT_TOKEN?.trim()) {
    await startTelegramBot();
  }

  const app = express();
  app.use(express.json({ limit: '256kb' }));

  // System & Bot Status
  app.get('/api/status', (_req: Request, res: Response) => {
    const capabilities = getEngineCapabilities();
    const botState = getTelegramBotState();
    const metrics = getEngineMetrics();
    res.json({
      ...capabilities,
      ...botState,
      settings: botSettings,
      metrics,
    });
  });

  // Update Bot Engine Settings
  app.patch('/api/settings', (req: Request, res: Response) => {
    const body = req.body as Record<string, unknown>;
    if (typeof body.defaultPreset === 'string' && isValidPreset(body.defaultPreset)) {
      botSettings.defaultPreset = body.defaultPreset;
    }
    if (typeof body.autoWatermarkFree === 'boolean') {
      botSettings.autoWatermarkFree = body.autoWatermarkFree;
    }
    if (typeof body.telegramCompatCodec === 'boolean') {
      botSettings.telegramCompatCodec = body.telegramCompatCodec;
    }
    if (typeof body.concurrentFragments === 'number') {
      botSettings.concurrentFragments = Math.min(16, Math.max(1, Math.round(body.concurrentFragments)));
    }
    res.json({ settings: botSettings });
  });

  // Toggle live Telegram Bot worker (only if token exists in env)
  app.post('/api/bot/toggle', async (req: Request, res: Response) => {
    const action = (req.body as { action?: string })?.action;
    if (action === 'stop') {
      await stopTelegramBot();
      res.json(getTelegramBotState());
      return;
    }
    const result = await startTelegramBot();
    res.status(result.started ? 200 : 400).json({
      ...getTelegramBotState(),
      error: result.error ?? null,
    });
  });

  // Extract metadata & available high-quality presets
  app.post('/api/extract', async (req: Request, res: Response) => {
    const url = (req.body as { url?: unknown })?.url;
    if (typeof url !== 'string' || !url.trim()) {
      res.status(400).json({ error: 'يرجى إدخال رابط وسائط صحيح.' });
      return;
    }

    try {
      const info = await extractMediaInfo(url);
      res.json(info);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر تحليل الرابط.';
      res.status(400).json({ error: message });
    }
  });

  // Start ultra-fast download job
  app.post('/api/download', async (req: Request, res: Response) => {
    const body = req.body as { url?: unknown; preset?: unknown; titleHint?: unknown };
    if (typeof body.url !== 'string' || !body.url.trim()) {
      res.status(400).json({ error: 'الرابط مطلوب.' });
      return;
    }
    const preset = typeof body.preset === 'string' && isValidPreset(body.preset)
      ? body.preset
      : botSettings.defaultPreset;

    try {
      const job = await startDownloadJob({
        url: body.url,
        preset,
        source: 'web',
        titleHint: typeof body.titleHint === 'string' ? body.titleHint : undefined,
      });
      res.status(202).json(job);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'تعذر بدء التنزيل.';
      res.status(400).json({ error: message });
    }
  });

  // List jobs
  app.get('/api/jobs', (_req: Request, res: Response) => {
    res.json({ jobs: getPublicJobs(), metrics: getEngineMetrics() });
  });

  // Real-time Server-Sent Events for live progress & speed updates
  app.get('/api/jobs/stream', (req: Request, res: Response) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    sendEvent('snapshot', { jobs: getPublicJobs(), metrics: getEngineMetrics() });

    const onJob = (job: DownloadJob) => {
      sendEvent('job', { job, metrics: getEngineMetrics() });
    };
    const onReset = () => {
      sendEvent('snapshot', { jobs: getPublicJobs(), metrics: getEngineMetrics() });
    };

    engineEvents.on('job', onJob);
    engineEvents.on('jobs_reset', onReset);

    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 20000);

    req.on('close', () => {
      clearInterval(keepAlive);
      engineEvents.off('job', onJob);
      engineEvents.off('jobs_reset', onReset);
    });
  });

  // Get single job status
  app.get('/api/jobs/:jobId', (req: Request, res: Response) => {
    const job = getJobById(req.params.jobId);
    if (!job) {
      res.status(404).json({ error: 'المهمة غير موجودة.' });
      return;
    }
    res.json(job);
  });

  // Delete job & cleanup temp file
  app.delete('/api/jobs/:jobId', (req: Request, res: Response) => {
    const deleted = deleteJob(req.params.jobId);
    res.status(deleted ? 200 : 404).json({ deleted });
  });

  // Securely stream completed media file
  app.get('/api/files/:jobId', (req: Request, res: Response) => {
    const fileRec = getJobFileRecord(req.params.jobId);
    if (!fileRec) {
      res.status(404).json({ error: 'الملف غير موجود أو انتهت صلاحيته المؤقتة.' });
      return;
    }

    const encodedName = encodeURIComponent(fileRec.fileName);
    const mime =
      fileRec.format === 'MP3'
        ? 'audio/mpeg'
        : fileRec.format === 'M4A'
          ? 'audio/mp4'
          : 'video/mp4';

    const stat = fs.statSync(fileRec.filePath);
    res.setHeader('Content-Type', mime);
    res.setHeader('Content-Length', String(stat.size));
    res.setHeader('Content-Disposition', `attachment; filename*=UTF-8''${encodedName}`);

    const stream = fs.createReadStream(fileRec.filePath);
    stream.pipe(res);
  });

  // Interactive Telegram Bot Sandbox API
  app.post('/api/sandbox/message', async (req: Request, res: Response) => {
    const text = (req.body as { text?: unknown })?.text;
    if (typeof text !== 'string' || !text.trim()) {
      res.status(400).json({ error: 'الرسالة فارغة.' });
      return;
    }
    try {
      const messages = await handleSandboxMessage(text);
      res.json({ messages });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر معالجة الرسالة.';
      res.status(400).json({ error: msg });
    }
  });

  app.post('/api/sandbox/callback', async (req: Request, res: Response) => {
    const callbackData = (req.body as { callbackData?: unknown })?.callbackData;
    if (typeof callbackData !== 'string' || !callbackData.trim()) {
      res.status(400).json({ error: 'بيانات الزر غير صالحة.' });
      return;
    }
    try {
      const message = await handleSandboxCallback(callbackData);
      res.json({ message });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر تنفيذ الطلب.';
      res.status(400).json({ error: msg });
    }
  });

  // Export clean standalone bot source code
  app.get('/api/bot/export-code', (_req: Request, res: Response) => {
    res.json({ code: getExportableBotCode() });
  });

  // Serve Vite dev middleware in development or static dist/ in production
  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server listening on http://0.0.0.0:${PORT}`);
  });
}

void bootstrap();
