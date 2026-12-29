// Media Studio's state and actions. MediaStudio.tsx renders them; the state lives here so the
// Studio keeps the source, the settings and the export in progress while it is hidden.
import { useEffect, useRef, useState } from 'react';
import { apiUrl, authHeaders, mediaUrl as ticketedUrl } from './api';
import { studioRequest as request } from './studioApi';
import { kind, type Job } from './downloads';
import {
  allowedFormats,
  boundaryValue,
  canExport,
  clipValid,
  cropBox,
  exportBody,
  firstKept,
  inAtPlayhead,
  lastKept,
  minClip,
  outAtPlayhead,
  presetPlan,
  selectedFormat,
  stepFrom,
  stepRate,
  stillEncoding,
  toolFits,
  trimIn,
  trimOut,
  type Format,
  type Plan,
  type Preset,
  type Quality,
  type QualityTable,
  type Source,
  type Tool,
  type Trim,
} from './studioModel';

function release(id?: string) {
  if (id) void request('/convert/source/' + encodeURIComponent(id), 'DELETE').catch(() => {});
}
const noStudio = 'This engine version has no Media Studio. Close the older engine and reopen FLUX.';
/** What a message offers as its next step. */
export type Recovery = 'reopen' | 'choose' | 'formats' | '';
export type Problem = { message: string; recovery: Recovery };
const none: Problem = { message: '', recovery: '' };
/** The engine has forgotten the source (it restarted), or the file is gone, damaged or unreadable. */
export const forgotten = (message: string) => /no longer has this source open/i.test(message);
const unreadable = (message: string) =>
  /no longer where it was|cannot read|no audio or video to play|Choose a media file/i.test(message);
/** An error as the Studio shows it: plain words, and the action that gets past it. */
export function problem(err: unknown): Problem {
  const e = err as Error;
  // fetch itself failed: Chrome says "Failed to fetch", WebKit "Load failed", Firefox "NetworkError".
  if (e?.name === 'TypeError' || /Failed to fetch|Load failed|NetworkError/i.test(e?.message || ''))
    return { message: 'FLUX cannot reach its engine. It restarts on its own: try again in a moment.', recovery: '' };
  const message = e?.message || String(err);
  if (forgotten(message)) return { message, recovery: 'reopen' };
  if (unreadable(message)) return { message, recovery: 'choose' };
  if (/FFmpeg is not installed|Install FFmpeg/i.test(message)) return { message, recovery: 'formats' };
  return { message, recovery: '' };
}
type Body = ReturnType<typeof exportBody>;
/** An export this Studio started: what it asked for and the name it was to have. */
export type Sent = { body: Body; name: string; from?: File | Job };

export function useStudio({
  jobs,
  folder,
  seed,
  active,
  online,
}: {
  jobs: Job[];
  folder?: string;
  seed?: Job;
  active: boolean;
  /** Whether the app is connected to its engine. */
  online: boolean;
}) {
  const [tool, setTool] = useState<Tool>('Convert');
  const [source, setSource] = useState<Source>();
  const [mediaUrl, setMediaUrl] = useState('');
  const [formats, setFormats] = useState<Format[]>([]);
  const [qualities, setQualities] = useState<QualityTable>();
  const [format, setFormat] = useState('mp4');
  const [quality, setQuality] = useState<Quality>('medium');
  const [ratio, setRatio] = useState('9:16'),
    [zoom, setZoom] = useState(1),
    [x, setX] = useState(0.5),
    [y, setY] = useState(0.5);
  const [scale, setScale] = useState<number | null>(null);
  const [at, setAt] = useState(0),
    [frameAt, setFrameAt] = useState(0);
  const [start, setStart] = useState('0'),
    [end, setEnd] = useState('0');
  const [busy, setBusy] = useState(''),
    [issue, setIssue] = useState<Problem>(none),
    [catalogError, setCatalogError] = useState(''),
    [catalogTry, setCatalogTry] = useState(0);
  const [sent, setSent] = useState<Record<string, Sent>>({});
  const input = useRef<File | Job | undefined>(undefined);
  const [dragging, setDragging] = useState(false),
    [last, setLast] = useState(''),
    [playError, setPlayError] = useState(false);
  const picker = useRef<HTMLInputElement>(null),
    player = useRef<HTMLMediaElement | null>(null);
  const current = useRef<{ id?: string; blob?: string }>({});
  const ticket = useRef(0),
    abort = useRef<AbortController | undefined>(undefined);
  const latestJob = jobs.find((j) => j.id === last);
  // The list as it is now, for a Stop's answer that arrives after a later render.
  const latestJobs = useRef(jobs);
  useEffect(() => {
    latestJobs.current = jobs;
  });
  const eligible = jobs.filter(
    (j) => j.status === 'completed' && j.outputPath && ['Audio', 'Videos'].includes(kind(j)),
  );

  useEffect(() => {
    if (!active) {
      player.current?.pause();
      return;
    }
    if (!online) return;
    const ctl = new AbortController();
    request<{ formats: Format[]; qualities?: QualityTable }>('/convert/formats', 'GET', undefined, ctl.signal)
      .then((r) => {
        if (!Array.isArray(r.formats)) throw new Error(noStudio);
        setFormats(r.formats);
        setQualities(r.qualities);
        setCatalogError('');
      })
      .catch((err) => {
        if (!ctl.signal.aborted) setCatalogError(/route.*not found/i.test(err.message) ? noStudio : err.message);
      });
    return () => ctl.abort();
  }, [active, online, catalogTry]);
  useEffect(
    () => () => {
      ticket.current++;
      abort.current?.abort();
      release(current.current.id);
      if (current.current.blob) URL.revokeObjectURL(current.current.blob);
    },
    [],
  );
  useEffect(() => {
    const timer = setTimeout(() => setFrameAt(at), 160);
    return () => clearTimeout(timer);
  }, [at]);

  /**
   * Opens a file or a finished download as the source. `keep` holds the trim, framing and size
   * (opening the same source again after the engine forgot it); otherwise they start over.
   */
  async function open(given: File | Job, keep = false): Promise<Source | undefined> {
    const seq = ++ticket.current;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy(keep ? 'Opening the source again…' : 'Opening source…');
    setIssue(none);
    setDragging(false);
    let blob: string | undefined;
    try {
      let data: Source,
        playback = '';
      if (given instanceof File) {
        const response = await fetch(apiUrl('/api/v1/convert/source?name=' + encodeURIComponent(given.name)), {
          method: 'POST',
          headers: { ...authHeaders(), 'Content-Type': 'application/octet-stream' },
          body: given,
          signal: ctl.signal,
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.message || result.error || 'Could not read the source.');
        data = result;
        blob = URL.createObjectURL(given);
        playback = blob;
      } else {
        data = await request<Source>('/convert/source/download', 'POST', { id: given.id }, ctl.signal);
        if (folder && given.outputPath?.startsWith(folder + '/'))
          playback = ticketedUrl(
            '/api/v1/files/stream/' +
              given.outputPath
                .slice(folder.length + 1)
                .split('/')
                .map(encodeURIComponent)
                .join('/'),
          );
      }
      if (seq !== ticket.current) {
        release(data.id);
        if (blob) URL.revokeObjectURL(blob);
        return;
      }
      release(current.current.id);
      if (current.current.blob) URL.revokeObjectURL(current.current.blob);
      current.current = { id: data.id, blob };
      input.current = given;
      const same = keep && !!source && Math.abs(source.duration - data.duration) < 0.001;
      // A blob of the same file plays from where it was; a new one starts at the top.
      if (!same || playback !== mediaUrl) setMediaUrl(playback);
      setPlayError(false);
      setSource(data);
      if (!same) {
        setStart('0');
        setEnd(String(data.duration));
        setAt(0);
        setFrameAt(0);
        setZoom(1);
        setX(0.5);
        setY(0.5);
        setScale(null);
        setLast('');
      }
      // Only the tools a source can use are offered, so the Studio moves off one that no longer fits.
      if (!toolFits(tool, data)) setTool('Convert');
      return data;
    } catch (e) {
      if (seq === ticket.current && !ctl.signal.aborted) setIssue(problem(e));
    } finally {
      if (seq === ticket.current) setBusy('');
    }
  }
  /** Opens the current source again, keeping the settings: after the engine restarted and forgot it. */
  function reopen() {
    return input.current ? open(input.current, true) : Promise.resolve(undefined);
  }
  const openRef = useRef(open);
  useEffect(() => {
    openRef.current = open;
  });
  useEffect(() => {
    if (seed) void openRef.current(seed);
  }, [seed]);

  const allowed = allowedFormats(formats, tool, source);
  const selected = selectedFormat(allowed, format);
  const crop = { ratio, zoom, x, y };
  const box = cropBox(source, crop);
  const plan: Plan = { tool, format: selected, quality, start, end, crop, scale };
  const duration = source?.duration || 0;
  const clipOk = clipValid(start, end, duration);
  const valid = canExport(source, plan, selected);

  // Playback and the trim, frame by frame (studioModel.ts).
  const playable = !!source && !!mediaUrl && !playError;
  const rate = stepRate(source);
  const minLength = minClip(rate, duration);
  const trim: Trim = clipOk ? { start: Number(start), end: Number(end) } : { start: 0, end: duration };
  /** The playhead: the player's own time when it plays here, else the frame shown. */
  const now = () => (playable && player.current ? player.current.currentTime : at);
  function seek(t: number) {
    const media = player.current;
    const to = Math.max(0, Math.min(duration, t));
    if (playable && media) media.currentTime = to;
    setAt(to);
  }
  /** Steps the playhead by frames, or by seconds onto the frame showing then; playback pauses. */
  function stepBy(frames: number, seconds = 0) {
    if (!source) return;
    player.current?.pause();
    seek(stepFrom(now(), rate, duration, frames, seconds));
  }
  const setIn = (t: number) => setStart(boundaryValue(trimIn(t, trim, rate, duration), duration));
  const setOut = (t: number) => setEnd(boundaryValue(trimOut(t, trim, rate, duration), duration));
  const markIn = () => setStart(boundaryValue(inAtPlayhead(now(), trim, rate, duration), duration));
  const markOut = () => setEnd(boundaryValue(outAtPlayhead(now(), trim, rate, duration), duration));
  const goIn = () => {
    player.current?.pause();
    seek(firstKept(trim, rate));
  };
  const goOut = () => {
    player.current?.pause();
    seek(lastKept(trim, rate));
  };
  function fullLength() {
    setStart('0');
    setEnd(String(duration));
  }

  /** Sends an export; a source the engine forgot (a restart) is opened again first. */
  async function send(body: Body) {
    try {
      return await request<Job>('/convert', 'POST', body);
    } catch (e) {
      if (!forgotten((e as Error).message) || !input.current) throw e;
      const fresh = await reopen();
      if (!fresh) throw e;
      return await request<Job>('/convert', 'POST', { ...body, sourceId: fresh.id });
    }
  }
  async function begin(body: Body) {
    setBusy('Starting export…');
    setIssue(none);
    try {
      const job = await send(body);
      const sourceId = current.current.id ?? body.sourceId;
      setSent((all) => ({ ...all, [job.id]: { body: { ...body, sourceId }, name: job.filename, from: input.current } }));
      setLast(job.id);
    } catch (e) {
      setIssue(problem(e));
    } finally {
      setBusy('');
    }
  }
  async function exportFile() {
    if (!source || !valid || busy || !online) return;
    await begin(exportBody(source, plan, formats, selected));
  }
  /** Exports again what a stopped, failed or interrupted export asked for. */
  async function retry(id: string) {
    const prior = sent[id];
    if (!prior || prior.from !== input.current || busy || !online) return;
    await begin(prior.body);
  }
  /** Stops an export that is still encoding (the engine ends FFmpeg and keeps nothing). */
  async function stopExport(id: string) {
    try {
      await request('/downloads/' + encodeURIComponent(id) + '/cancel', 'POST');
    } catch (e) {
      // A Stop that crosses the export's end is refused; once the export has ended, that is not news.
      if (await stillEncoding(() => latestJobs.current.find((j) => j.id === id)?.status)) setIssue(problem(e));
    }
  }
  function chooseTool(name: Tool) {
    player.current?.pause();
    setTool(name);
    setIssue(none);
  }
  // Back from an engine restart: the source the Studio had open is gone from the engine, so it
  // is opened again with the settings kept, and the catalog is read again.
  const wasOnline = useRef(online);
  const reopenRef = useRef(reopen);
  useEffect(() => {
    reopenRef.current = reopen;
  });
  useEffect(() => {
    const back = online && !wasOnline.current;
    wasOnline.current = online;
    const id = current.current.id;
    if (!back || !id) return;
    request('/convert/source/' + encodeURIComponent(id)).catch((e: Error) => {
      if (forgotten(e.message)) void reopenRef.current();
    });
  }, [online]);
  function resetFraming() {
    setZoom(1);
    setX(0.5);
    setY(0.5);
  }
  function applyPreset(preset: Preset) {
    const next = presetPlan(preset, plan, source);
    if (next.tool !== tool) chooseTool(next.tool);
    setFormat(next.format);
    setQuality(next.quality);
    setRatio(next.crop.ratio);
    setScale(next.scale);
  }
  const frameUrl = source?.video
    ? ticketedUrl(
        '/api/v1/convert/source/' +
          encodeURIComponent(source.id) +
          '/frame?at=' +
          Math.min(frameAt, Math.max(0, source.duration - 0.1)),
      )
    : '';

  return {
    tool,
    setTool,
    chooseTool,
    source,
    mediaUrl,
    formats,
    qualities,
    format,
    setFormat,
    quality,
    setQuality,
    ratio,
    setRatio,
    zoom,
    setZoom,
    x,
    setX,
    y,
    setY,
    scale,
    setScale,
    at,
    setAt,
    frameAt,
    start,
    setStart,
    end,
    setEnd,
    busy,
    issue,
    setIssue,
    catalogError,
    checkCatalog: () => setCatalogTry((n) => n + 1),
    online,
    sent,
    /** Whether Retry can run an export again: one this Studio started from the source it has open. */
    canRetry: (id: string) => !!sent[id] && sent[id].from === input.current,
    retry,
    reopen,
    playable,
    rate,
    minLength,
    trim,
    now,
    seek,
    stepBy,
    setIn,
    setOut,
    markIn,
    markOut,
    goIn,
    goOut,
    fullLength,
    dragging,
    setDragging,
    last,
    playError,
    setPlayError,
    picker,
    player,
    latestJob,
    eligible,
    allowed,
    selected,
    crop,
    box,
    plan,
    clipOk,
    valid,
    open,
    exportFile,
    stopExport,
    resetFraming,
    applyPreset,
    frameUrl,
  };
}
export type Studio = ReturnType<typeof useStudio>;
