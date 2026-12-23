import { useEffect, useEffectEvent, useState, type CSSProperties } from 'react';
import {
  Activity,
  ChevronDown,
  ArrowUp,
  ChartColumn,
  ListFilter,
  Gauge,
  GitFork,
  HardDrive,
  Pause,
  Play,
} from 'lucide-react';
import { isActive, size, speed, type SystemInfo, type Job } from './downloads';

import {
  chartMinimum,
  chartNames,
  defaults,
  useTracks,
  type Layout,
  type ChangeLayout,
  type Chart,
} from './layout';
import { ResizeHandle } from './ResizeHandle';
import { ChartPicker } from './ChartPicker';
import './Activity.css';

interface NetworkReading {
  down: number;
  up: number | null;
  connections: number;
}

function Bandwidth({ reading, online }: { reading: NetworkReading; online: boolean }) {
  const [view, setView] = useState<'Speed' | 'Connections'>('Speed');
  const [samples, setSamples] = useState<(NetworkReading & { at: number })[]>([]);
  const [held, setHeld] = useState<typeof samples | null>(null);
  const sample = useEffectEvent(() => {
    const point = { ...reading, at: Date.now() };
    setSamples((previous) => [...previous.filter((s) => s.at > point.at - 60000).slice(-59), point]);
  });
  useEffect(() => {
    if (!online) {
      setSamples([]);
      setHeld(null);
      return;
    }
    sample();
    const timer = setInterval(sample, 1000);
    return () => clearInterval(timer);
  }, [online]);

  const traffic = view === 'Speed';
  const key = traffic ? 'down' : 'connections';
  const plot = held ?? samples;
  const peak = Math.max(0, ...plot.map((s) => s[key]));
  const scale = traffic ? Math.max(peak, ...plot.map((s) => s.up || 0)) : peak;
  const y = (n: number) => 32 - (28 * n) / (scale || 1);
  const latest = plot.at(-1);
  const x = (at: number) => Math.max(0, 472 - (472 * ((latest?.at ?? at) - at)) / 60000);
  const points = plot.map((s) => x(s.at) + ',' + y(s[key])).join(' ');
  const upload = plot
    .map((s, i) =>
      s.up === null ? '' : (i === 0 || plot[i - 1].up === null ? 'M' : 'L') + x(s.at) + ' ' + y(s.up),
    )
    .join(' ');
  const [value, unit] = speed(reading.down).split(' ');
  return (
    <section className="strip-metric network-metric" aria-label="Network activity">
      <header className="metric-head">
        <h2 className="metric-title">
          <Activity size={15} />
          Network activity
        </h2>
        <div className="chart-controls">
          <div className="chart-switch" role="group" aria-label="Network chart">
            {(['Speed', 'Connections'] as const).map((v) => (
              <button
                key={v}
                aria-label={v}
                title={v}
                aria-pressed={view === v}
                onClick={() => setView(v)}
              >
                {v === 'Speed' ? <Gauge size={12} /> : <GitFork size={12} />}
                <span>{v}</span>
              </button>
            ))}
          </div>
          <button
            className="chart-hold"
            aria-label={held ? 'Resume live graph' : 'Freeze graph'}
            title={held ? 'Resume live graph' : 'Freeze graph'}
            aria-pressed={!!held}
            disabled={!online}
            onClick={() => setHeld(held ? null : samples)}
          >
            {held ? <Play size={12} /> : <Pause size={12} />}
          </button>
        </div>
      </header>
      <div className="network-reading">
        <div className="metric-value" aria-label={traffic ? 'Download speed' : 'Reported connections'}>
          {online ? (traffic ? value : reading.connections) : '—'}
          {online && <small>{traffic ? unit : 'conn.'}</small>}
        </div>
        <div className="network-trace">
          <svg
            viewBox="-2 0 477 36"
            preserveAspectRatio="none"
            role="img"
            aria-label={
              online && scale === 0
                ? 'No activity recorded'
                : traffic
                  ? 'Download and torrent upload speeds over the last minute'
                  : 'Reported transfer connections over the last minute'
            }
          >
            <path
              d="M0 32H472 M0 12H472"
              stroke="#39363e"
              strokeDasharray="2 5"
              fill="none"
              vectorEffect="non-scaling-stroke"
            />
            {latest && (
              <>
                {traffic && scale > 0 && (
                  <path
                    d={upload}
                    fill="none"
                    stroke="var(--green)"
                    strokeWidth="1.5"
                    strokeDasharray="4 2"
                    vectorEffect="non-scaling-stroke"
                  />
                )}
                <polyline
                  points={scale === 0 ? '0,32 472,32' : points}
                  fill="none"
                  stroke="var(--accent)"
                  strokeWidth="1.8"
                  strokeLinejoin="round"
                  vectorEffect="non-scaling-stroke"
                />
                <path
                  d={`M472 ${y(latest[key])}h.01`}
                  stroke="var(--accent)"
                  strokeWidth="4"
                  strokeLinecap="round"
                  vectorEffect="non-scaling-stroke"
                />
              </>
            )}
          </svg>
        </div>
      </div>
      <div className="metric-foot network-foot">
        <span>
          Peak <b>{online ? (traffic ? speed(peak) : peak) : '—'}</b>
        </span>
        {traffic && (
          <span
            title="Torrent upload speed"
            aria-label={
              'Torrent upload ' + (online && reading.up !== null ? speed(reading.up) : 'unavailable')
            }
          >
            <ArrowUp size={11} />
            {online && reading.up !== null ? speed(reading.up) : '—'}
          </span>
        )}
        <span className="trace-time">{held ? 'Frozen' : online && !scale ? 'Idle' : '60 s'}</span>
      </div>
    </section>
  );
}

const weekday = new Intl.DateTimeFormat(undefined, { weekday: 'short' });
const calendarDay = new Intl.DateTimeFormat(undefined, {
  weekday: 'long',
  month: 'short',
  day: 'numeric',
});

function weeklyDownloads(jobs: Job[]) {
  const now = new Date();
  const days = Array.from({ length: 7 }, (_, i) => {
    const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 6 + i);
    return { date, count: 0 };
  });
  const byDay = new Map(days.map((day) => [day.date.getTime(), day]));
  for (const job of jobs) {
    if (job.type === 'convert' || job.status !== 'completed' || !job.completedAt) continue;
    const completed = new Date(job.completedAt);
    const day = byDay.get(completed.setHours(0, 0, 0, 0));
    if (day) day.count++;
  }
  return days;
}

function DownloadHistory({ days, total }: { days: ReturnType<typeof weeklyDownloads>; total: number }) {
  const peak = Math.max(1, ...days.map((day) => day.count));
  return (
    <section className="strip-metric history-metric" aria-label="Download history">
      <header className="metric-head">
        <h2 className="metric-title">
          <ChartColumn size={14} />
          History
        </h2>
        <span className="metric-context">7 days</span>
      </header>
      <div className="history-reading">
        <div className="metric-value">{total}</div>
        <ol className="weekly-bars" aria-label="Completed downloads by day">
          {days.map(({ date, count }) => {
            const label =
              calendarDay.format(date) + ', ' + count + (count === 1 ? ' download' : ' downloads');
            return (
              <li key={date.getTime()} title={label} aria-label={label}>
                <i
                  style={{ height: count > 0 ? (count / peak) * 100 + '%' : '2px' }}
                  data-empty={count === 0}
                />
              </li>
            );
          })}
        </ol>
      </div>
      <div className="metric-foot">
        <span>Completed</span>
        <span>{weekday.format(days[0].date)} – Today</span>
      </div>
    </section>
  );
}

function DownloadStorage({ disk }: { disk: SystemInfo['disk'] }) {
  const available =
    disk &&
    Number.isFinite(disk.free) &&
    Number.isFinite(disk.total) &&
    disk.total > 0 &&
    disk.free >= 0 &&
    disk.free <= disk.total;
  const [freeValue, freeUnit] = available ? size(disk.free).split(' ') : [];
  const used = available ? (1 - disk.free / disk.total) * 100 : null;
  return (
    <section className="strip-metric storage-metric" aria-label="Download storage">
      <header className="metric-head">
        <h2 className="metric-title">
          <HardDrive size={14} />
          Storage
        </h2>
      </header>
      {available && used !== null ? (
        <>
          <div className="metric-value">
            {freeValue}
            <small>{freeUnit} free</small>
          </div>
          <div
            className="storage-meter"
            role="meter"
            aria-label="Download volume used"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(used)}
            aria-valuetext={Math.round(used) + '% used, ' + size(disk.free) + ' free'}
          >
            <i style={{ width: used + '%' }} />
          </div>
          <div className="metric-foot">
            <span>{Math.round(used)}% used</span>
            <span>{size(disk.total)} total</span>
          </div>
        </>
      ) : (
        <p className="storage-unavailable">Free space unavailable</p>
      )}
    </section>
  );
}

const shortChartNames: Record<Chart, string> = {
  network: 'Network',
  overview: 'Overview',
  history: 'History',
  storage: 'Storage',
};

export default function ActivityCards({
  jobs,
  online,
  filter,
  disk,
  layout,
  change,
  height,
  maxHeight,
  compact,
}: {
  disk: SystemInfo['disk'];
  layout: Layout;
  change: ChangeLayout;
  height: number;
  maxHeight: number;
  compact: boolean;
  jobs: Job[];
  online: boolean;
  filter: (view: string) => void;
}) {
  const ids = layout.charts.filter((k) => !layout.hiddenCharts.includes(k));
  const grid = useTracks(ids, chartMinimum, layout.chartWeights);
  const tabbed = compact || !grid.fits;
  const [tab, setTab] = useState<Chart>('network');
  const active = ids.includes(tab) ? tab : ids[0];
  const network = jobs.filter((j) => j.status === 'downloading' || j.status === 'seeding');
  const torrents = network.filter((j) => j.type === 'torrent' || j.type === 'magnet');
  const reading = {
    down: network.reduce((sum, j) => sum + (j.speed || 0), 0),
    up: torrents.some((j) => j.uploadSpeed === undefined)
      ? null
      : torrents.reduce((sum, j) => sum + (j.uploadSpeed || 0), 0),
    connections: network.reduce((sum, j) => sum + (j.connections || 0), 0),
  };
  const metrics = [
    { label: 'Active', count: jobs.filter(isActive).length, color: 'var(--accent)' },
    {
      label: 'Completed',
      count: jobs.filter((j) => j.status === 'completed').length,
      color: 'var(--green)',
    },
    { label: 'Failed', count: jobs.filter((j) => j.status === 'error').length, color: 'var(--coral)' },
  ];
  const waiting = jobs.length - metrics.reduce((n, item) => n + item.count, 0);
  const breakdown = [
    ...metrics.map((m) => m.count + ' ' + m.label.toLowerCase()),
    waiting + ' queued or paused',
  ].join(', ');
  const days = weeklyDownloads(jobs);
  const weeklyTotal = days.reduce((sum, day) => sum + day.count, 0);
  const received = size(
    jobs.reduce((total, job) => total + (job.type === 'convert' ? 0 : job.downloaded || 0), 0),
  );
  const expanded = layout.graphsOpen && ids.length > 0;
  const readings: Record<Chart, { label: string; value: string; title: string }> = {
    network: {
      label: 'Network',
      value: online ? speed(reading.down) : '—',
      title: 'Current download speed',
    },
    overview: {
      label: 'Transfers',
      value: String(jobs.length),
      title: breakdown + ' · ' + received + ' downloaded',
    },
    history: {
      label: 'This week',
      value: weeklyTotal + ' completed',
      title: 'Completed downloads over the last seven calendar days',
    },
    storage: {
      label: 'Storage',
      value:
        disk && disk.total > 0 && disk.free >= 0 && disk.free <= disk.total
          ? size(disk.free) + ' free'
          : '—',
      title: 'Available space on the download volume',
    },
  };
  const cards = {
    network: <Bandwidth reading={reading} online={online} />,
    history: <DownloadHistory days={days} total={weeklyTotal} />,
    storage: <DownloadStorage disk={disk} />,
    overview: (
      <section className="strip-metric overview-metric" aria-label="Transfer overview">
        <header className="metric-head">
          <h2 className="metric-title">
            <ListFilter size={14} />
            Transfers
          </h2>
          <span className="metric-context" title={breakdown}>
            {jobs.length} total
          </span>
        </header>
        <div className="state-readings">
          {metrics.map(({ label, count, color }) => (
            <button
              key={label}
              onClick={() => filter(label)}
              aria-label={'Show ' + label.toLowerCase() + ' transfers'}
            >
              <strong>{count}</strong>
              <span>
                <i style={{ background: color }} />
                {label}
              </span>
            </button>
          ))}
        </div>
        <div className="state-meter" role="img" aria-label={breakdown} title={breakdown}>
          {metrics
            .filter((m) => m.count > 0)
            .map((m) => (
              <i key={m.label} style={{ flex: m.count, background: m.color }} />
            ))}
          {waiting > 0 && <i style={{ flex: waiting }} title={waiting + ' queued or paused'} />}
        </div>
      </section>
    ),
  };
  return (
    <div
      className="activity-strip"
      role="region"
      aria-label="Transfer statistics"
      style={{ '--chart-height': height + 'px' } as CSSProperties}
    >
      <div className="stats-toolbar">
        {expanded || !ids.length ? (
          <div className="stats-caption">
            {jobs.length} {jobs.length === 1 ? 'transfer' : 'transfers'} · {received} downloaded
          </div>
        ) : (
          <dl className="quick-readings">
            {ids.map((id) => (
              <div key={id} title={readings[id].title}>
                <dt>{readings[id].label}</dt>
                <dd>
                  {readings[id].value}
                  {id === 'overview' && <small> · {received}</small>}
                </dd>
              </div>
            ))}
          </dl>
        )}
        <div className="stats-tools">
          <button
            className="graphs-toggle"
            aria-expanded={expanded}
            aria-controls="transfer-graphs"
            disabled={!ids.length}
            title={expanded ? 'Collapse graphs' : 'Expand graphs'}
            onClick={() => change({ graphsOpen: !expanded })}
          >
            <ChartColumn size={13} />
            Graphs
            <ChevronDown size={11} />
          </button>
          <ChartPicker
            order={layout.charts}
            hidden={layout.hiddenCharts}
            onChange={(hiddenCharts) => change({ hiddenCharts })}
          />
        </div>
      </div>
      <div id="transfer-graphs" hidden={!expanded}>
        {tabbed && ids.length > 1 && (
          <div className="chart-tabs" role="group" aria-label="Transfer charts">
            {ids.map((k) => (
              <button key={k} aria-pressed={active === k} onClick={() => setTab(k)}>
                {shortChartNames[k]}
              </button>
            ))}
          </div>
        )}
        <div
          className="metric-track"
          ref={grid.ref}
          style={{ gridTemplateColumns: tabbed ? 'minmax(0, 1fr)' : grid.tracks }}
        >
          {expanded &&
            ids.map((k, i) => (
              <div className="metric-slot" key={k} hidden={tabbed && active !== k}>
                {cards[k]}
                {!tabbed && i < ids.length - 1 && (
                  <ResizeHandle
                    axis="vertical"
                    className="chart-divider"
                    label={'Resize ' + chartNames[k] + ' chart'}
                    {...grid.bounds(i)}
                    change={(v) => change({ chartWeights: grid.resize(i, v) })}
                    reset={() => change({ chartWeights: defaults.chartWeights })}
                  />
                )}
              </div>
            ))}
        </div>
        {expanded && (
          <ResizeHandle
            axis="horizontal"
            className="chart-bottom"
            label="Resize chart height"
            value={height}
            min={108}
            max={maxHeight}
            change={(v) => change({ chartHeight: Math.round(v) })}
            reset={() => change({ chartHeight: defaults.chartHeight })}
          />
        )}
      </div>
    </div>
  );
}
