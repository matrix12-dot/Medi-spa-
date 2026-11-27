import { useCallback, useEffect, useState } from 'react';
import {
  Activity,
  CheckCircle2,
  Download,
  History,
  MessageSquare,
  Send,
  Settings,
  XCircle,
} from 'lucide-react';
import { BotSettingsView } from './components/BotSettingsView';
import { DownloaderView } from './components/DownloaderView';
import { JobsHistoryView } from './components/JobsHistoryView';
import { TelegramSandboxView } from './components/TelegramSandboxView';
import type { DownloadJob, EngineStatus } from './types/bot';

type ActiveTab = 'downloader' | 'sandbox' | 'history' | 'settings';

const NAV_ITEMS: { id: ActiveTab; label: string; icon: typeof Download }[] = [
  { id: 'downloader', label: 'التنزيل السريع', icon: Download },
  { id: 'sandbox', label: 'محاكي بوت تيليجرام', icon: MessageSquare },
  { id: 'history', label: 'سجل المهام', icon: History },
  { id: 'settings', label: 'تشغيل البوت والإعدادات', icon: Settings },
];

const DEFAULT_STATUS: EngineStatus = {
  ytDlpReady: false,
  ytDlpVersion: null,
  ffmpegReady: false,
  telegramBotConfigured: false,
  telegramBotRunning: false,
  botUsername: null,
  botFirstName: null,
  botLastError: null,
  settings: {
    defaultPreset: '1080p',
    autoWatermarkFree: true,
    concurrentFragments: 8,
    telegramCompatCodec: true,
    maxDirectSendMb: 50,
  },
  metrics: {
    totalJobs: 0,
    completedJobs: 0,
    activeJobs: 0,
    totalBytesServed: 0,
  },
};

const BOT_AVATAR_URL = '/src/assets/images/bot_emblem_avatar_1795808731805.jpg';

export default function App() {
  const [activeTab, setActiveTab] = useState<ActiveTab>('downloader');
  const [status, setStatus] = useState<EngineStatus>(DEFAULT_STATUS);
  const [jobs, setJobs] = useState<DownloadJob[]>([]);
  const [sandboxPrefillUrl, setSandboxPrefillUrl] = useState<string | null>(null);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const fetchStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/status');
      if (res.ok) {
        const data = (await res.json()) as EngineStatus;
        setStatus(data);
      }
    } catch {
      // ignore transient startup poll error
    }
  }, []);

  useEffect(() => {
    void fetchStatus();
    const timer = setInterval(() => {
      void fetchStatus();
    }, 15000);
    return () => clearInterval(timer);
  }, [fetchStatus]);

  // Real-time SSE subscription for live progress & speed updates
  useEffect(() => {
    const es = new EventSource('/api/jobs/stream');

    es.addEventListener('snapshot', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          jobs: DownloadJob[];
          metrics: EngineStatus['metrics'];
        };
        setJobs(payload.jobs);
        setStatus((prev) => ({ ...prev, metrics: payload.metrics }));
      } catch {
        // ignore parse error
      }
    });

    es.addEventListener('job', (event) => {
      try {
        const payload = JSON.parse((event as MessageEvent).data) as {
          job: DownloadJob;
          metrics: EngineStatus['metrics'];
        };
        setJobs((prev) => {
          const exists = prev.some((j) => j.id === payload.job.id);
          if (exists) {
            return prev.map((j) => (j.id === payload.job.id ? payload.job : j));
          }
          return [payload.job, ...prev];
        });
        setStatus((prev) => ({ ...prev, metrics: payload.metrics }));
      } catch {
        // ignore parse error
      }
    });

    return () => {
      es.close();
    };
  }, []);

  async function handleDeleteJob(jobId: string) {
    try {
      await fetch(`/api/jobs/${jobId}`, { method: 'DELETE' });
      setJobs((prev) => prev.filter((j) => j.id !== jobId));
    } catch {
      // ignore
    }
  }

  function handleJobStarted(job: DownloadJob) {
    setJobs((prev) => {
      if (prev.some((j) => j.id === job.id)) return prev;
      return [job, ...prev];
    });
  }

  const currentTabLabel = NAV_ITEMS.find((n) => n.id === activeTab)?.label ?? '';

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col lg:flex-row">
      {/* Sidebar Navigation */}
      <aside className="w-full lg:w-64 bg-white border-b lg:border-b-0 lg:border-l border-slate-200 flex flex-col shrink-0">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center gap-3">
          <div className="w-9 h-9 rounded-lg overflow-hidden bg-slate-800 border border-slate-200 shrink-0 flex items-center justify-center">
            {!avatarFailed ? (
              <img
                src={BOT_AVATAR_URL}
                alt="شعار سريع ميديا"
                referrerPolicy="no-referrer"
                onError={() => setAvatarFailed(true)}
                className="w-full h-full object-cover"
              />
            ) : (
              <Send className="w-4 h-4 text-white" />
            )}
          </div>
          <span className="font-display font-bold text-base text-slate-900 whitespace-nowrap">
            سريع ميديا بوت
          </span>
        </div>

        <nav className="p-3 flex lg:flex-col gap-1 overflow-x-auto">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`flex items-center gap-2.5 px-3 py-2.5 text-sm font-medium rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-sky-50 text-sky-700'
                    : 'text-slate-600 hover:text-slate-900 hover:bg-slate-50'
                }`}
              >
                <Icon className={`w-4 h-4 shrink-0 ${active ? 'text-sky-600' : 'text-slate-400'}`} />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Quiet Server Engine Summary in Sidebar Footer */}
        <div className="hidden lg:block mt-auto p-4 border-t border-slate-200 space-y-2 text-xs text-slate-600">
          <div className="flex items-center justify-between">
            <span>محرك التنزيل</span>
            <span className="inline-flex items-center gap-1 font-medium text-slate-800">
              {status.ytDlpReady ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>جاهز</span>
                </>
              ) : (
                <>
                  <Activity className="w-3.5 h-3.5 text-amber-600" />
                  <span>قيد التهيئة</span>
                </>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span>بوت تيليجرام</span>
            <span className="inline-flex items-center gap-1 font-medium text-slate-800">
              {status.telegramBotRunning ? (
                <>
                  <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                  <span>متصل</span>
                </>
              ) : (
                <>
                  <XCircle className="w-3.5 h-3.5 text-slate-400" />
                  <span>غير مربوط</span>
                </>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between font-mono tabular-nums pt-1 text-slate-500">
            <span>المسارات</span>
            <span dir="ltr">{status.settings.concurrentFragments}x</span>
          </div>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top Bar Contract: Breadcrumb on right (RTL) + 1 primary action on left */}
        <header className="h-14 px-6 bg-white border-b border-slate-200 flex items-center justify-between gap-8 shrink-0">
          <div className="flex items-center gap-2 text-sm text-slate-500 whitespace-nowrap truncate">
            <span>لوحة البوت</span>
            <span aria-hidden="true">/</span>
            <span className="font-semibold text-slate-900">{currentTabLabel}</span>
          </div>

          <button
            type="button"
            onClick={() => setActiveTab(activeTab === 'sandbox' ? 'downloader' : 'sandbox')}
            className="px-4 py-2 text-xs font-semibold text-white bg-sky-600 hover:bg-sky-700 rounded-lg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {activeTab === 'sandbox' ? 'لوحة التنزيل المباشر' : 'فتح محاكي تيليجرام'}
          </button>
        </header>

        <main className="flex-1 p-6 max-w-6xl w-full mx-auto">
          {activeTab === 'downloader' && (
            <DownloaderView
              jobs={jobs}
              defaultPreset={status.settings.defaultPreset}
              onJobStarted={handleJobStarted}
              onDeleteJob={handleDeleteJob}
              onOpenSandboxWithUrl={(url) => {
                setSandboxPrefillUrl(url);
                setActiveTab('sandbox');
              }}
            />
          )}

          {activeTab === 'sandbox' && (
            <TelegramSandboxView
              prefillUrl={sandboxPrefillUrl}
              onClearPrefill={() => setSandboxPrefillUrl(null)}
              botDisplayName={status.botFirstName || 'سريع ميديا بوت'}
            />
          )}

          {activeTab === 'history' && (
            <JobsHistoryView
              jobs={jobs}
              metrics={status.metrics}
              onDeleteJob={handleDeleteJob}
            />
          )}

          {activeTab === 'settings' && (
            <BotSettingsView status={status} onRefreshStatus={() => void fetchStatus()} />
          )}
        </main>
      </div>
    </div>
  );
}
