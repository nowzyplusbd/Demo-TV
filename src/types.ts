export type StreamKind = 'hls' | 'ts' | 'mp4' | 'other';

export interface Channel {
  id: string;
  index: number;
  chno: number;
  name: string;
  logo: string;
  group: string;
  url: string;
  country: string;
  language: string;
  streamKind: StreamKind;
  isHttps: boolean;
  relayUrl: string;
}

export interface CategorySummary {
  name: string;
  count: number;
  isSecondary: boolean;
}

export interface PlaylistResponse {
  channels: Channel[];
  categories: CategorySummary[];
  updatedAt: string;
  sourceUrl: string;
}

export type PlaybackMode = 'direct' | 'relay';

export type PlayerStatus = 'idle' | 'loading' | 'playing' | 'paused' | 'error';

export interface QualityLevel {
  index: number;
  label: string;
  height: number;
  bitrate: number;
}
