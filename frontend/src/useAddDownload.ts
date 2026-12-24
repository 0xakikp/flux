// New download's state and actions, shared by the current dialog (Dialogs.tsx) and Direction D's
// layout of it (explore/NewDownloadD.tsx, review builds only): the links, the engine's inspection
// of a single link, the options, and adding. Both layouts read and change this one state.
import { useEffect, useState, type FormEvent } from 'react';
import { importTorrent, request } from './api';
import type { Job } from './downloads';

export interface SourceInfo {
  kind: 'video' | 'file';
  filename: string;
  title: string;
  size?: number;
  duration?: number;
  qualities?: { value: string; label: string }[];
  hasAudio?: boolean;
}

export interface AddDownloadProps {
  close: () => void;
  notify: (message: string) => void;
  tor: boolean | null;
  /** The engine's "Use Tor for new downloads" setting: the starting choice here. */
  torDefault: boolean;
  shortLink?: boolean;
  canImport: boolean;
  canInspect: boolean;
  added: (id: string) => void;
  source?: Job | null;
  /** Links or a .torrent file dropped on the window (FLUX Capture). */
  dropped?: { links?: string; torrent?: File } | null;
}

export function useAddDownload({ close, notify, tor, torDefault, shortLink, canInspect, added, source, dropped }: AddDownloadProps) {
  const [url, setUrl] = useState(dropped?.links ?? source?.url ?? '');
  const [mode, setMode] = useState(
    dropped?.torrent ? 'local' : shortLink || source?.type === 'youtube' ? 'youtube' : 'auto',
  );
  const [remaining, setRemaining] = useState<string[]>([]);
  // Closing while links are still waiting for review asks first instead of dropping them.
  const [leaving, setLeaving] = useState(false);
  const dismiss = () => (remaining.length ? setLeaving(true) : close());
  const [torrent, setTorrent] = useState<File | null>(dropped?.torrent ?? null);
  // A dropped file is not shown by the file field itself, so its name is shown beside it.
  const [droppedFile, setDroppedFile] = useState(!!dropped?.torrent);
  const [quality, setQuality] = useState('best');
  const [format, setFormat] = useState('');
  const [route, setRoute] = useState(source ? !!source.useTor : torDefault);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ key: string; info?: SourceInfo; error?: string }>();
  const [retry, setRetry] = useState(0);
  const single = url.trim();
  // aria2 cannot send peer traffic through Tor, so torrents never offer it.
  const torrentLink =
    mode === 'torrent' ||
    mode === 'local' ||
    /^magnet:/i.test(single) ||
    (URL.canParse(single) && /\.torrent$/i.test(new URL(single).pathname));
  const inspectable =
    canInspect &&
    ['auto', 'youtube', 'http'].includes(mode) &&
    /^https?:\/\//i.test(single) &&
    !/\s/.test(single) &&
    URL.canParse(single) &&
    !/\.torrent$/i.test(new URL(single).pathname) &&
    (!route || tor !== false);
  const key = JSON.stringify([single, mode, route, retry]);
  const resolved = result?.key === key ? result : undefined;
  const info = resolved?.info;
  const waiting = inspectable && !resolved;
  useEffect(() => {
    if (!inspectable) return;
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const info = await request<SourceInfo>(
          '/downloads/inspect',
          'POST',
          { url: single, type: mode === 'auto' ? undefined : mode, useTor: route },
          controller.signal,
        );
        if (!controller.signal.aborted) setResult({ key, info });
      } catch (err) {
        if (!controller.signal.aborted) setResult({ key, error: (err as Error).message });
      }
    }, 300);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [key, inspectable, single, mode, route]);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (busy || waiting) return;
    setError('');
    try {
      if (mode === 'local') {
        if (!torrent) return;
        if (torrent.size > 8 * 1024 * 1024) throw new Error('Choose a .torrent file up to 8 MB.');
        setBusy(true);
        const result = await importTorrent(torrent);
        added(result.download.id);
        notify(result.duplicate ? 'This torrent is already in your queue.' : 'Torrent added to the queue.');
        close();
        return;
      }
      const links = url.trim().split(/\s+/);
      if (
        links.some((link) => {
          try {
            return !['http:', 'https:', 'magnet:'].includes(new URL(link).protocol);
          } catch {
            return true;
          }
        })
      )
        throw new Error('Enter a complete HTTP, HTTPS or magnet link on each line.');
      setBusy(true);
      const data = await request<{
        duplicate?: boolean;
        count?: number;
        skippedDuplicates?: number;
        id?: string;
        download?: { id: string };
        downloads?: { id: string }[];
      }>('/downloads', 'POST', {
        url,
        type: info?.kind === 'video' ? 'youtube' : mode !== 'auto' ? mode : undefined,
        filename: info?.filename,
        sourceFormat: info?.qualities?.some((q) => q.value === quality) ? quality : undefined,
        // Explicit either way, so the engine's default never overrides what is shown here.
        useTor: torrentLink ? undefined : route,
        quality:
          (mode === 'auto' || mode === 'youtube') && (quality === 'audio' || (!info && quality !== 'best'))
            ? quality
            : undefined,
        format: (mode === 'auto' || mode === 'youtube') && format ? format : undefined,
      });
      const id = data.id || data.download?.id || data.downloads?.[0]?.id;
      if (id) added(id);
      notify(
        data.duplicate
          ? 'This download is already in your queue.'
          : data.count !== undefined
            ? data.count + ' added · ' + data.skippedDuplicates + ' already queued'
            : 'Download added to the queue.',
      );
      if (remaining.length) {
        setUrl(remaining[0]);
        setRemaining(remaining.slice(1));
        setMode('auto');
        setQuality('best');
        setFormat('');
      } else close();
    } catch (err) {
      setError(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  }
  async function addRest() {
    setBusy(true);
    setError('');
    try {
      const data = await request<{ count?: number; skippedDuplicates?: number; id?: string }>('/downloads', 'POST', {
        url: remaining.join('\n'),
      });
      notify(
        data.count !== undefined
          ? data.count + ' added · ' + data.skippedDuplicates + ' already queued'
          : 'Download added to the queue.',
      );
      close();
    } catch (err) {
      setLeaving(false);
      setError(String((err as Error).message));
    } finally {
      setBusy(false);
    }
  }
  return {
    url,
    mode,
    remaining,
    leaving,
    torrent,
    droppedFile,
    quality,
    format,
    route,
    busy,
    error,
    resolved,
    info,
    waiting,
    inspectable,
    torrentLink,
    single,
    setLeaving,
    setRoute,
    setFormat,
    dismiss,
    submit,
    addRest,
    /** Nothing to add yet, or the route it needs is not there. */
    blocked: busy || waiting || (mode === 'local' ? !torrent : !url.trim() || (route && !torrentLink && tor === false)),
    changeUrl(text: string) {
      setUrl(text);
      setQuality('best');
      setFormat('');
    },
    changeMode(next: string) {
      setMode(next);
      setQuality('best');
      setFormat('');
      setError('');
      setTorrent(null);
    },
    changeQuality(next: string) {
      setQuality(next);
      setFormat(next === 'audio' ? 'mp3' : '');
    },
    /** A file from the file field (dropped: false) or dropped on the dialog. */
    chooseTorrent(file: File | null, wasDropped = false) {
      setTorrent(file);
      setDroppedFile(wasDropped);
    },
    /** Direction D: a .torrent file chosen or dropped while links were showing. */
    openTorrent(file: File, wasDropped: boolean) {
      setMode('local');
      setQuality('best');
      setFormat('');
      setError('');
      setTorrent(file);
      setDroppedFile(wasDropped);
    },
    /** Takes the first link now and keeps the rest to review one at a time. */
    reviewEach() {
      const [first, ...rest] = single.split(/\s+/);
      setUrl(first);
      setRemaining(rest);
      setQuality('best');
      setFormat('');
    },
    checkAgain: () => setRetry(retry + 1),
    fail: setError,
  };
}
export type AddDownloadState = ReturnType<typeof useAddDownload>;
