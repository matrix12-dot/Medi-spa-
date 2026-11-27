export type QualityPreset =
  | 'best_4k'
  | '1080p'
  | '720p'
  | '480p'
  | 'audio_mp3'
  | 'audio_m4a';

export type JobSource = 'web' | 'telegram' | 'sandbox';

export type JobStatus =
  | 'queued'
  | 'extracting'
  | 'downloading'
  | 'merging'
  | 'completed'
  | 'error';

export type SupportedPlatform =
  | 'YouTube'
  | 'TikTok'
  | 'Instagram'
  | 'X (Twitter)'
  | 'Facebook'
  | 'Snapchat'
  | 'Reddit'
  | 'Vimeo'
  | 'SoundCloud'
  | 'Pinterest'
  | 'Twitch'
  | 'Web';

export interface MediaPresetOption {
  preset: QualityPreset;
  label: string;
  resolution: string;
  format: 'MP4' | 'MP3' | 'M4A';
  estimatedSizeBytes: number | null;
  telegramCompatible: boolean;
}

export interface MediaInfo {
  url: string;
  platform: SupportedPlatform;
  title: string;
  uploader: string;
  durationSeconds: number | null;
  thumbnail: string | null;
  presets: MediaPresetOption[];
}

export interface DownloadJob {
  id: string;
  url: string;
  title: string;
  platform: SupportedPlatform;
  preset: QualityPreset;
  presetLabel: string;
  format: 'MP4' | 'MP3' | 'M4A';
  source: JobSource;
  chatLabel: string;
  status: JobStatus;
  progress: number;
  speedText: string;
  etaText: string;
  fileSizeBytes: number | null;
  fileName: string | null;
  downloadUrl: string | null;
  telegramUnder50MB: boolean;
  errorMessage: string | null;
  createdAt: number;
  completedAt: number | null;
  durationMs: number | null;
}

export interface BotSettings {
  defaultPreset: QualityPreset;
  autoWatermarkFree: boolean;
  concurrentFragments: number;
  telegramCompatCodec: boolean;
  maxDirectSendMb: number;
}

export interface EngineStatus {
  ytDlpReady: boolean;
  ytDlpVersion: string | null;
  ffmpegReady: boolean;
  telegramBotConfigured: boolean;
  telegramBotRunning: boolean;
  botUsername: string | null;
  botFirstName: string | null;
  botLastError: string | null;
  settings: BotSettings;
  metrics: {
    totalJobs: number;
    completedJobs: number;
    activeJobs: number;
    totalBytesServed: number;
  };
}

export interface SandboxInlineButton {
  text: string;
  callbackData: string;
}

export interface SandboxMessage {
  id: string;
  sender: 'user' | 'bot';
  text: string;
  timestamp: number;
  thumbnail?: string | null;
  metaLine?: string;
  buttons?: SandboxInlineButton[][];
  attachment?: {
    jobId: string;
    fileName: string;
    fileSizeBytes: number | null;
    format: 'MP4' | 'MP3' | 'M4A';
    downloadUrl: string;
    platform: SupportedPlatform;
    durationMs: number | null;
  } | null;
}
