import { useMemo, useState } from 'react';
import { AlertCircle, CheckCircle2, Download, Loader2, Search, Trash2 } from 'lucide-react';
import type { DownloadJob, EngineStatus } from '../types/bot';
import { formatBytes, formatTimeShort, getStatusDisplay } from '../utils/formatters';

interface JobsHistoryViewProps {
  jobs: DownloadJob[];
  metrics: EngineStatus['metrics'];
  onDeleteJob: (jobId: string) => void;
}

type FilterTab = 'all' | 'completed' | 'active' | 'error';

export function JobsHistoryView({ jobs, metrics, onDeleteJob }: JobsHistoryViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [filter, setFilter] = useState<FilterTab>('all');

  const filteredJobs = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return jobs.filter((job) => {
      if (filter === 'completed' && job.status !== 'completed') return false;
      if (filter === 'error' && job.status !== 'error') return false;
      if (filter === 'active' && (job.status === 'completed' || job.status === 'error')) return false;
      if (!q) return true;
      return (
        job.title.toLowerCase().includes(q) ||
        job.platform.toLowerCase().includes(q) ||
        job.chatLabel.toLowerCase().includes(q)
      );
    });
  }, [jobs, searchQuery, filter]);

  return (
    <div className="space-y-6">
      {/* Compact Tabular Summary Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200">
        <div className="p-5">
          <div className="text-xs text-slate-500">إجمالي الطلبات</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1">
            {metrics.totalJobs}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">عمليات مكتملة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-1">
            {metrics.completedJobs}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">قيد التنزيل الآن</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-sky-700 mt-1">
            {metrics.activeJobs}
          </div>
        </div>
        <div className="p-5">
          <div className="text-xs text-slate-500">إجمالي البيانات المعالجة</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-1" dir="ltr">
            {formatBytes(metrics.totalBytesServed)}
          </div>
        </div>
      </div>

      {/* Table Container */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="p-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
            {(
              [
                { id: 'all', label: 'الكل' },
                { id: 'completed', label: 'مكتمل' },
                { id: 'active', label: 'نشط' },
                { id: 'error', label: 'أخطاء' },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setFilter(tab.id)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap cursor-pointer ${
                  filter === tab.id
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="بحث بالعنوان أو المنصة..."
              className="w-full h-9 pr-9 pl-3 text-xs bg-slate-50 border border-slate-200 rounded-lg text-slate-900 placeholder:text-slate-400 focus:outline-none focus:border-sky-600 focus:bg-white"
            />
          </div>
        </div>

        {filteredJobs.length === 0 ? (
          <div className="px-6 py-12 text-center text-sm text-slate-500">
            لا توجد سجلات مطابقة لمعايير البحث الحالية.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-right">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-600">
                <tr>
                  <th className="py-2.5 px-4 font-medium">الوقت</th>
                  <th className="py-2.5 px-4 font-medium">المحتوى</th>
                  <th className="py-2.5 px-4 font-medium">المصدر</th>
                  <th className="py-2.5 px-4 font-medium">الصيغة</th>
                  <th className="py-2.5 px-4 font-medium">الحجم</th>
                  <th className="py-2.5 px-4 font-medium">الحالة</th>
                  <th className="py-2.5 px-4 font-medium text-left">إجراء</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredJobs.map((job) => {
                  const statusInfo = getStatusDisplay(job.status);
                  const isWorking =
                    job.status === 'extracting' || job.status === 'downloading' || job.status === 'merging';
                  return (
                    <tr key={job.id} className="hover:bg-slate-50 h-11">
                      <td className="py-2 px-4 font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
                        {formatTimeShort(job.createdAt)}
                      </td>
                      <td className="py-2 px-4 max-w-xs">
                        <div className="font-medium text-slate-900 truncate">{job.title}</div>
                      </td>
                      <td className="py-2 px-4 text-xs text-slate-600 whitespace-nowrap">
                        {job.platform} · {job.chatLabel}
                      </td>
                      <td className="py-2 px-4 font-mono text-xs text-slate-700 whitespace-nowrap" dir="ltr">
                        {job.preset} / {job.format}
                      </td>
                      <td className="py-2 px-4 font-mono text-xs text-slate-700 tabular-nums whitespace-nowrap" dir="ltr">
                        {formatBytes(job.fileSizeBytes)}
                      </td>
                      <td className="py-2 px-4 whitespace-nowrap">
                        <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${statusInfo.textClass}`}>
                          {job.status === 'completed' && <CheckCircle2 className="w-3.5 h-3.5" />}
                          {job.status === 'error' && <AlertCircle className="w-3.5 h-3.5" />}
                          {isWorking && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>{statusInfo.label}</span>
                        </span>
                      </td>
                      <td className="py-2 px-4 text-left whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {job.status === 'completed' && job.downloadUrl && (
                            <a
                              href={job.downloadUrl}
                              download={job.fileName || undefined}
                              className="text-sky-700 hover:text-sky-800 text-xs font-semibold inline-flex items-center gap-1"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>تحميل</span>
                            </a>
                          )}
                          <button
                            type="button"
                            onClick={() => onDeleteJob(job.id)}
                            aria-label="حذف"
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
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
