export type DownloadStatus = 'queued' | 'downloading' | 'paused' | 'completed' | 'error' | 'converting' | 'seeding';
export type DownloadType = 'http' | 'youtube' | 'torrent' | 'magnet' | 'convert';

export interface Download {
  id: string;
  filename: string;
  url: string;
  type: DownloadType;
  status: DownloadStatus;
  progress: number;
  size: number;
  downloaded: number;
  speed: number;
  speedHistory: number[];
  torrentDownloadLimit?: number;
  torrentUploadLimit?: number;
  uploadSpeed?: number;
  uploadHistory?: number[];
  importedTorrent?: boolean;
  connections: number;
  eta: string;
  createdAt: string;
  completedAt?: string;
  priority: 'highest' | 'high' | 'normal' | 'low' | 'lowest';
  category: string;
  error?: string;
  sourceFormat?: string;
  quality?: string;
  format?: string;
  outputPath?: string;
  cookiesFromBrowser?: string;
  referer?: string;
  userAgent?: string;
  proxy?: string;
  useTor?: boolean;
  seedTime?: number;
  thumbnailPath?: string;
  seeds?: number;
  leechers?: number;
  peers?: number;
  retries?: number;
  detectMedia?: boolean;
  mediaTemplate?: number;
  discoverFilename?: boolean;
  mediaTitle?: string;
}

export interface BrowserCookie {
  name: string;
  value: string;
  path: string;
  secure: boolean;
}

export interface DownloadCreateInput {
  expectMedia?: boolean;
  browserCookies?: BrowserCookie[];
  url: string;
  filename?: string;
  type?: DownloadType;
  priority?: Download['priority'];
  category?: string;
  sourceFormat?: string;
  quality?: string;
  format?: string;
  cookiesFromBrowser?: string;
  referer?: string;
  userAgent?: string;
  proxy?: string;
  useTor?: boolean;
  seedTime?: number;
}

export interface DownloadUpdateInput {
  status?: DownloadStatus;
  progress?: number;
  downloaded?: number;
  speed?: number;
  error?: string;
  outputPath?: string;
}

/** A transfer as lists show it: everything except the speed histories, which only the inspector draws. */
export function listed(download: Download): Omit<Download, 'speedHistory' | 'uploadHistory'> {
  const { speedHistory: _speed, uploadHistory: _upload, ...rest } = download;
  return rest;
}
