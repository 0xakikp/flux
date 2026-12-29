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
  /**
   * The proxy address, without a login (state version 6). A login lives in the credential store
   * under `proxyCredential` and is added only in memory, when a tool needs it.
   */
  proxy?: string;
  /** The credential-store key of the proxy's login (`flux-proxy:<uuid>`). */
  proxyCredential?: string;
  /** true: through Tor. false: chosen direct (stored for torrents, which refuse the Tor default). */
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
  /**
   * Set while the transfer waits for its network to come back (docs/design/NETWORK_RECOVERY.md).
   * Its status stays 'queued' between checks and is 'downloading' while a check runs, so clients
   * that do not know this field still show it sensibly. Cleared once data arrives again.
   */
  waiting?: 'network';
  /** When the current wait began (ISO time). */
  waitingSince?: string;
  /** When FLUX stops waiting and fails the transfer, if the network is still down (ISO time). */
  waitingUntil?: string;
  /** When the next check is due (ISO time). Absent while a check is running. */
  nextAttemptAt?: string;
  /** A sentence for the person about how the transfer ended, e.g. why a torrent file was saved but not started. */
  note?: string;
  /**
   * Set on a transfer FLUX added on its own (a feed's item): where it, its redirects, a torrent
   * file it leads to and that torrent's HTTP trackers may connect (utils/destinations.ts). Absent
   * for a transfer the person added, which goes wherever its address points.
   */
  automated?: { private: boolean; origin?: string };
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
  /** A proxy URL. A login in it is moved to the credential store; the job keeps only the address. */
  proxy?: string;
  /**
   * The stored login of an existing job's proxy (Download again). Only full-scope callers may name
   * one, and only with that job's proxy address.
   */
  proxyCredential?: string;
  useTor?: boolean;
  seedTime?: number;
  /** For FLUX's own callers only (RSS): where the transfer may connect. The API never sets it. */
  automated?: { private: boolean; origin?: string };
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
