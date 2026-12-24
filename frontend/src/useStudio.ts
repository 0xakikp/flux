// Media Studio's state and actions. The shipped layout (MediaStudio.tsx) and the Direction D
// review layout (explore/StudioD.tsx) both render this one state, so switching layouts keeps
// the source, the settings and the export in progress.
import { useEffect, useRef, useState } from 'react';
import { apiUrl, authHeaders, mediaUrl as ticketedUrl, request } from './api';
import { kind, type Job } from './downloads';
import {
  allowedFormats,
  canExport,
  clipValid,
  cropBox,
  exportBody,
  presetPlan,
  selectedFormat,
  toolFits,
  type Format,
  type Plan,
  type Preset,
  type Quality,
  type QualityTable,
  type Source,
  type StudioLayout,
  type Tool,
} from './studioModel';

function release(id?: string) {
  if (id) void request('/convert/source/' + encodeURIComponent(id), 'DELETE').catch(() => {});
}
const noStudio = 'This engine version has no Media Studio. Close the older engine and reopen FLUX.';

export function useStudio({
  jobs,
  folder,
  seed,
  active,
  layout,
}: {
  jobs: Job[];
  folder?: string;
  seed?: Job;
  active: boolean;
  layout: StudioLayout;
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
    [error, setError] = useState(''),
    [catalogError, setCatalogError] = useState('');
  const [dragging, setDragging] = useState(false),
    [last, setLast] = useState(''),
    [playError, setPlayError] = useState(false);
  const picker = useRef<HTMLInputElement>(null),
    player = useRef<HTMLMediaElement | null>(null);
  const current = useRef<{ id?: string; blob?: string }>({});
  const ticket = useRef(0),
    abort = useRef<AbortController | undefined>(undefined);
  const latestJob = jobs.find((j) => j.id === last);
  const eligible = jobs.filter(
    (j) => j.status === 'completed' && j.outputPath && ['Audio', 'Videos'].includes(kind(j)),
  );

  useEffect(() => {
    if (!active) {
      player.current?.pause();
      return;
    }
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
  }, [active]);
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

  async function open(input: File | Job) {
    const seq = ++ticket.current;
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    setBusy('Opening source…');
    setError('');
    setDragging(false);
    let blob: string | undefined;
    try {
      let data: Source,
        playback = '';
      if (input instanceof File) {
        const response = await fetch(apiUrl('/api/v1/convert/source?name=' + encodeURIComponent(input.name)), {
          method: 'POST',
          headers: { ...authHeaders(), 'Content-Type': 'application/octet-stream' },
          body: input,
          signal: ctl.signal,
        });
        const result = await response.json();
        if (!response.ok) throw new Error(result.message || result.error || 'Could not read the source.');
        data = result;
        blob = URL.createObjectURL(input);
        playback = blob;
      } else {
        data = await request<Source>('/convert/source/download', 'POST', { id: input.id }, ctl.signal);
        if (folder && input.outputPath?.startsWith(folder + '/'))
          playback = ticketedUrl(
            '/api/v1/files/stream/' +
              input.outputPath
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
      setMediaUrl(playback);
      setPlayError(false);
      setSource(data);
      setStart('0');
      setEnd(String(data.duration));
      setAt(0);
      setFrameAt(0);
      setZoom(1);
      setX(0.5);
      setY(0.5);
      setScale(null);
      setLast('');
      // D offers only the tools a source can use, so it moves off one that no longer fits.
      if (layout === 'd' && !toolFits(tool, data)) setTool('Convert');
    } catch (e) {
      if (seq === ticket.current) setError((e as Error).message);
    } finally {
      if (seq === ticket.current) setBusy('');
    }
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
  const clipOk = clipValid(start, end, source?.duration || 0);
  const valid = canExport(source, plan, selected, layout);

  async function exportFile() {
    if (!source || !valid || busy) return;
    setBusy('Starting export…');
    setError('');
    try {
      const job = await request<Job>('/convert', 'POST', exportBody(source, plan, formats, selected, layout));
      setLast(job.id);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy('');
    }
  }
  /** Stops an export that is still encoding (the engine ends FFmpeg and keeps nothing). */
  async function stopExport(id: string) {
    try {
      await request('/downloads/' + encodeURIComponent(id) + '/cancel', 'POST');
    } catch (e) {
      setError((e as Error).message);
    }
  }
  function chooseTool(name: Tool) {
    player.current?.pause();
    setTool(name);
    setError('');
  }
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
    error,
    setError,
    catalogError,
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
