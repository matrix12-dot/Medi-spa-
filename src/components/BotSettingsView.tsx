import { useEffect, useState } from 'react';
import { Check, CheckCircle2, Copy, Power, Server, ShieldCheck, Sliders, XCircle } from 'lucide-react';
import type { BotSettings, EngineStatus, QualityPreset } from '../types/bot';

interface BotSettingsViewProps {
  status: EngineStatus;
  onRefreshStatus: () => void;
}

export function BotSettingsView({ status, onRefreshStatus }: BotSettingsViewProps) {
  const [settings, setSettings] = useState<BotSettings>(status.settings);
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState(false);
  const [togglingBot, setTogglingBot] = useState(false);
  const [exportCode, setExportCode] = useState('');
  const [copiedCode, setCopiedCode] = useState(false);

  useEffect(() => {
    setSettings(status.settings);
  }, [status.settings]);

  useEffect(() => {
    void fetch('/api/bot/export-code')
      .then((r) => r.json())
      .then((data: { code?: string }) => {
        if (data.code) setExportCode(data.code);
      })
      .catch(() => {});
  }, []);

  async function saveSettings(next: BotSettings) {
    setSettings(next);
    setSaving(true);
    setSavedNotice(false);
    try {
      await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(next),
      });
      setSavedNotice(true);
      onRefreshStatus();
      setTimeout(() => setSavedNotice(false), 2000);
    } finally {
      setSaving(false);
    }
  }

  async function handleToggleBot(action: 'start' | 'stop') {
    setTogglingBot(true);
    try {
      await fetch('/api/bot/toggle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action }),
      });
      onRefreshStatus();
    } finally {
      setTogglingBot(false);
    }
  }

  async function handleCopyCode() {
    if (!exportCode) return;
    await navigator.clipboard.writeText(exportCode);
    setCopiedCode(true);
    setTimeout(() => setCopiedCode(false), 2000);
  }

  return (
    <div className="space-y-8">
      {/* Telegram Bot Connection & Engine Readiness */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">اتصال بوت تيليجرام الفعلي</h2>
            <p className="text-sm text-slate-600 mt-1">
              يعمل البوت تلقائياً على الخادم عبر مكتبة grammy بمجرد ضبط متغير TELEGRAM_BOT_TOKEN في إعدادات الأسرار (Secrets).
            </p>
          </div>
          {status.telegramBotConfigured && (
            <button
              type="button"
              disabled={togglingBot}
              onClick={() => void handleToggleBot(status.telegramBotRunning ? 'stop' : 'start')}
              className={`px-4 py-2 text-xs font-semibold rounded-lg transition-colors inline-flex items-center gap-2 whitespace-nowrap cursor-pointer ${
                status.telegramBotRunning
                  ? 'bg-slate-100 text-slate-800 hover:bg-slate-200'
                  : 'bg-sky-600 text-white hover:bg-sky-700'
              }`}
            >
              <Power className="w-3.5 h-3.5" />
              <span>{status.telegramBotRunning ? 'إيقاف البوت مؤقتاً' : 'تشغيل البوت الآن'}</span>
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 pt-2">
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <Server className="w-3.5 h-3.5" />
              <span>محرك التنزيل yt-dlp</span>
            </div>
            <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              {status.ytDlpReady ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>جاهز ({status.ytDlpVersion})</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-red-600" />
                  <span>غير متوفر</span>
                </>
              )}
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <Sliders className="w-3.5 h-3.5" />
              <span>معالج الفيديو FFmpeg</span>
            </div>
            <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              {status.ffmpegReady ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span>مفعّل لدمج 4K/1080p</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-red-600" />
                  <span>غير متوفر</span>
                </>
              )}
            </div>
          </div>

          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 space-y-1">
            <div className="text-xs text-slate-500 flex items-center gap-1.5">
              <ShieldCheck className="w-3.5 h-3.5" />
              <span>حالة بوت تيليجرام</span>
            </div>
            <div className="text-sm font-semibold text-slate-900 flex items-center gap-1.5">
              {status.telegramBotRunning ? (
                <>
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                  <span dir="ltr">{status.botUsername ? `@${status.botUsername}` : 'متصل'}</span>
                </>
              ) : (
                <>
                  <XCircle className="w-4 h-4 text-amber-600" />
                  <span>{status.telegramBotConfigured ? 'متوقف' : 'بانتظار TELEGRAM_BOT_TOKEN'}</span>
                </>
              )}
            </div>
          </div>
        </div>

        {!status.telegramBotConfigured && (
          <div className="p-4 rounded-lg bg-slate-50 border border-slate-200 text-sm text-slate-700 space-y-2">
            <div className="font-semibold text-slate-900">خطوات ربط البوت بحسابك على تيليجرام:</div>
            <ol className="list-decimal list-inside space-y-1 text-xs text-slate-600 leading-relaxed">
              <li>افتح <span className="font-mono" dir="ltr">@BotFather</span> في تيليجرام وأرسل الأمر <span className="font-mono" dir="ltr">/newbot</span> للحصول على رمز التوكن.</li>
              <li>أضف الرمز في لوحة الأسرار (Secrets) باسم <span className="font-mono" dir="ltr">TELEGRAM_BOT_TOKEN</span> لحمايته على الخادم.</li>
              <li>سيبدأ البوت بالاستجابة فوراً لأي رسالة أو رابط على تيليجرام بأقصى سرعة.</li>
            </ol>
          </div>
        )}
      </section>

      {/* Speed & Quality Tuning */}
      <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
        <div className="flex items-center justify-between gap-4">
          <div>
            <h2 className="text-lg font-bold text-slate-900">إعدادات السرعة والجودة</h2>
            <p className="text-xs text-slate-500 mt-0.5">تطبق هذه الإعدادات مباشرة على البوت ولوحة التنزيل</p>
          </div>
          {savedNotice && (
            <span className="text-xs font-medium text-emerald-700 inline-flex items-center gap-1">
              <Check className="w-3.5 h-3.5" />
              <span>تم الحفظ</span>
            </span>
          )}
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="space-y-2">
            <label className="block text-sm font-medium text-slate-800">الجودة الافتراضية للتنزيل السريع</label>
            <select
              value={settings.defaultPreset}
              disabled={saving}
              onChange={(e) =>
                void saveSettings({ ...settings, defaultPreset: e.target.value as QualityPreset })
              }
              className="w-full h-10 px-3 text-sm bg-slate-50 border border-slate-200 rounded-lg text-slate-900 focus:outline-none focus:border-sky-600"
            >
              <option value="best_4k">أعلى جودة متاحة (4K / 2160p+)</option>
              <option value="1080p">دقة فائقة Full HD (1080p)</option>
              <option value="720p">دقة عالية متوازنة (720p)</option>
              <option value="480p">حجم سريع خفيف (480p)</option>
              <option value="audio_mp3">استخراج صوت MP3 320kbps</option>
            </select>
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <label className="text-sm font-medium text-slate-800">المسارات المتوازية للتنزيل</label>
              <span className="text-xs font-mono tabular-nums text-sky-700 font-semibold" dir="ltr">
                {settings.concurrentFragments}x threads
              </span>
            </div>
            <input
              type="range"
              min={1}
              max={16}
              value={settings.concurrentFragments}
              onChange={(e) =>
                void saveSettings({ ...settings, concurrentFragments: Number(e.target.value) })
              }
              className="w-full accent-sky-600 cursor-pointer"
            />
            <p className="text-xs text-slate-500">
              رفع عدد المسارات المتوازية يضاعف سرعة سحب مقاطع HLS/DASH عالية الدقة.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4 pt-2">
          <label className="flex items-start gap-3 p-4 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.telegramCompatCodec}
              onChange={(e) =>
                void saveSettings({ ...settings, telegramCompatCodec: e.target.checked })
              }
              className="mt-1 accent-sky-600"
            />
            <div>
              <div className="text-sm font-medium text-slate-900">تفضيل ترميز H.264 + AAC (Faststart)</div>
              <div className="text-xs text-slate-500 mt-0.5">
                يضمن تشغيل الفيديو فوراً داخل تطبيق تيليجرام على iOS و Android دون إعادة ترميز.
              </div>
            </div>
          </label>

          <label className="flex items-start gap-3 p-4 rounded-lg border border-slate-200 hover:bg-slate-50 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.autoWatermarkFree}
              onChange={(e) =>
                void saveSettings({ ...settings, autoWatermarkFree: e.target.checked })
              }
              className="mt-1 accent-sky-600"
            />
            <div>
              <div className="text-sm font-medium text-slate-900">تنزيل بدون علامة مائية تلقائياً</div>
              <div className="text-xs text-slate-500 mt-0.5">
                اختيار البث الأصلي الخالي من الشعارات في TikTok و Reels عند توفره.
              </div>
            </div>
          </label>
        </div>
      </section>

      {/* Exportable Standalone Bot Code */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900">نسخة الكود المستقلة للبوت (bot.ts)</h2>
            <p className="text-xs text-slate-500 mt-0.5">ملف TypeScript جاهز للتشغيل على أي خادم Node.js خارجي</p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyCode()}
            className="px-3.5 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            {copiedCode ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
            <span>{copiedCode ? 'تم النسخ' : 'نسخ الكود'}</span>
          </button>
        </div>
        <pre
          dir="ltr"
          className="p-5 text-xs font-mono text-slate-800 bg-slate-50 overflow-x-auto leading-relaxed max-h-72"
        >
          <code>{exportCode || '// جاري تحميل الكود...'}</code>
        </pre>
      </section>
    </div>
  );
}
