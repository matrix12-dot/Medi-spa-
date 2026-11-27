import type { JobStatus } from '../types/bot';

export function formatBytes(bytes: number | null): string {
  if (bytes === null || bytes <= 0) return '—';
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

export function formatDuration(seconds: number | null): string {
  if (seconds === null || seconds <= 0) return '—';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) {
    return `${hrs}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function formatTimeShort(timestamp: number): string {
  try {
    return new Intl.DateTimeFormat('ar-EG', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    }).format(new Date(timestamp));
  } catch {
    return '';
  }
}

export function getStatusDisplay(status: JobStatus): {
  label: string;
  textClass: string;
} {
  switch (status) {
    case 'queued':
      return { label: 'في الانتظار', textClass: 'text-slate-600' };
    case 'extracting':
      return { label: 'فحص الرابط', textClass: 'text-sky-700' };
    case 'downloading':
      return { label: 'جاري التنزيل', textClass: 'text-sky-700' };
    case 'merging':
      return { label: 'معالجة ودمج', textClass: 'text-amber-700' };
    case 'completed':
      return { label: 'مكتمل', textClass: 'text-emerald-700' };
    case 'error':
      return { label: 'تعذر التنزيل', textClass: 'text-red-700' };
  }
}
