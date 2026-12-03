import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  ArrowDownToLine,
  Link2,
  Pause,
  Play,
  RotateCcw,
  Trash2,
  Search,
  HardDrive,
  Film,
  Magnet,
  FileDown,
  RefreshCw,
  AlertCircle,
  CheckCircle2,
  Activity,
  Gauge,
  Zap,
  CheckCheck,
  PauseCircle,
  PlayCircle,
  FolderDown,
  Shield,
} from 'lucide-react';
import './App.css';
import { apiUrl, wsUrl } from './api';

interface Download {
  id: string;
  filename: string;
  url: string;
  type: 'http' | 'youtube' | 'torrent' | 'magnet' | 'convert';
  status: 'queued' | 'downloading' | 'paused' | 'completed' | 'error' | 'converting' | 'seeding';
  progress: number;
  size: number;
  downloaded: number;
  speed: number;
  connections: number;
  eta: string;
  createdAt: string;
  category: string;
  error?: string;
  quality?: string;
  format?: string;
  seeds?: number;
  leechers?: number;
  proxy?: string;
  useTor?: boolean;
  speedHistory?: number[];
}

interface Stats {
  active: number;
  completed: number;
  totalSpeed: number;
}

type Snack = { text: string; kind: 'success' | 'error' } | null;

const CATEGORIES = ['all', 'videos', 'torrents', 'audio', 'documents'];

const GRAPH_SAMPLES = 90;

// Smooth area chart for the global bandwidth series
function BandwidthGraph({ data }: { data: number[] }) {
  const W = 600, H = 90, PAD = 4;
  const max = Math.max(...data, 1);
  const stepX = (W - PAD * 2) / Math.max(data.length - 1, 1);
  const points = data.map((v, i) => [PAD + i * stepX, H - PAD - (v / max) * (H - PAD * 2)] as const);

  const line = points.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p[0].toFixed(1)} ${p[1].toFixed(1)}`).join(' ');
  const area = `${line} L ${points[points.length - 1]?.[0] ?? PAD} ${H - PAD} L ${PAD} ${H - PAD} Z`;

  return (
    <svg className="bw-graph" viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" aria-label="Bandwidth graph">
      <defs>
        <linearGradient id="bwFill" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7c9eff" stopOpacity=".35" />
          <stop offset="1" stopColor="#7c9eff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="bwLine" x1="0" y1="0" x2="1" y2="0">
          <stop offset="0" stopColor="#7c9eff" />
          <stop offset="1" stopColor="#b388ff" />
        </linearGradient>
      </defs>
      {[0.25, 0.5, 0.75].map(f => (
        <line key={f} x1={PAD} x2={W - PAD} y1={H * f} y2={H * f} className="bw-gridline" />
      ))}
      {points.length > 1 && (
        <>
          <path d={area} fill="url(#bwFill)" />
          <path d={line} fill="none" stroke="url(#bwLine)" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
          <circle cx={points[points.length - 1][0]} cy={points[points.length - 1][1]} r="3.5" fill="#b388ff" className="bw-head" />
        </>
      )}
      {points.length <= 1 && (
        <text x={W / 2} y={H / 2 + 4} textAnchor="middle" className="bw-empty">Waiting for activity…</text>
      )}
    </svg>
  );
}

// Tiny inline sparkline for a single download's speedHistory (MiB/s samples)
function Sparkline({ data }: { data: number[] }) {
  const W = 90, H = 22;
  const max = Math.max(...data, 0.01);
  const stepX = W / Math.max(data.length - 1, 1);
  const points = data.map((v, i) => `${(i * stepX).toFixed(1)},${(H - 1 - (v / max) * (H - 3)).toFixed(1)}`);
  return (
    <svg className="sparkline" viewBox={`0 0 ${W} ${H}`} width={W} height={H} aria-hidden="true">
      <polyline points={points.join(' ')} fill="none" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}

function typeIcon(type: Download['type']) {
  switch (type) {
    case 'youtube': return <Film size={22} />;
    case 'torrent':
    case 'magnet': return <Magnet size={22} />;
    case 'convert': return <RefreshCw size={22} />;
    default: return <FileDown size={22} />;
  }
}

function App() {
  const [downloads, setDownloads] = useState<Download[]>([]);
  const [stats, setStats] = useState<Stats>({ active: 0, completed: 0, totalSpeed: 0 });
  const [diskFree, setDiskFree] = useState<string>('-- GB');
  const [wsOnline, setWsOnline] = useState<boolean>(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [activeCategory, setActiveCategory] = useState<string>('all');
  const [newUrl, setNewUrl] = useState('');
  const [quality, setQuality] = useState('best');
  const [format, setFormat] = useState('default');
  const [speedLimit, setSpeedLimit] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [snack, setSnack] = useState<Snack>(null);
  const [torRunning, setTorRunning] = useState<boolean | null>(null);
  const [torProxy, setTorProxy] = useState<string>('');
  const [useTorForNew, setUseTorForNew] = useState(false);
  const [speedSeries, setSpeedSeries] = useState<number[]>([]);
  const snackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const statsRef = useRef(stats);
  statsRef.current = stats;

  // Sample total speed once a second for the bandwidth graph
  useEffect(() => {
    const t = setInterval(() => {
      setSpeedSeries(prev => {
        const next = [...prev, statsRef.current.totalSpeed];
        return next.length > GRAPH_SAMPLES ? next.slice(-GRAPH_SAMPLES) : next;
      });
    }, 1000);
    return () => clearInterval(t);
  }, []);

  const showSnack = useCallback((text: string, kind: 'success' | 'error' = 'success') => {
    setSnack({ text, kind });
    if (snackTimer.current) clearTimeout(snackTimer.current);
    snackTimer.current = setTimeout(() => setSnack(null), 3200);
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/v1/downloads'));
      const data = await res.json();
      if (data.downloads) setDownloads(data.downloads);
      if (data.stats) setStats(data.stats);

      const sysRes = await fetch(apiUrl('/api/v1/system/info'));
      const sys = await sysRes.json();
      if (sys.disk) {
        setDiskFree((sys.disk.free / (1024 * 1024 * 1024)).toFixed(1) + ' GB');
      }
    } catch (err) {
      console.error('Failed to fetch initial state', err);
    }
  }, []);

  const fetchTorStatus = useCallback(async () => {
    try {
      const res = await fetch(apiUrl('/api/v1/system/tor/status'));
      const data = await res.json();
      setTorRunning(!!data.running);
      setTorProxy(data.proxy || '');
    } catch {
      setTorRunning(null);
    }
  }, []);

  useEffect(() => {
    fetchData();
    fetchTorStatus();
    const torTimer = setInterval(fetchTorStatus, 30000);

    const progressUrl = wsUrl('/ws/progress');
    let ws: WebSocket;

    const connectWS = () => {
      ws = new WebSocket(progressUrl);

      ws.onopen = () => setWsOnline(true);

      ws.onmessage = (event) => {
        try {
          const message = JSON.parse(event.data);
          if (message.type === 'progress') {
            const updated = message.download;
            setDownloads(prev => {
              const index = prev.findIndex(d => d.id === updated.id);
              if (index >= 0) {
                const copy = [...prev];
                copy[index] = updated;
                return copy;
              }
              return [updated, ...prev];
            });
            if (message.stats) setStats(message.stats);
          }
        } catch (e) {
          console.error(e);
        }
      };

      ws.onclose = () => {
        setWsOnline(false);
        setTimeout(connectWS, 3000);
      };
    };

    connectWS();
    return () => {
      if (ws) ws.close();
      clearInterval(torTimer);
    };
  }, [fetchData, fetchTorStatus]);

  const formatSize = (bytes: number) => {
    if (!bytes || bytes === 0 || !isFinite(bytes)) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(sizes.length - 1, Math.floor(Math.log(bytes) / Math.log(k)));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  // Backend reports speed in MiB/s (aria2c/yt-dlp parsed values) — convert to bytes for display
  const formatSpeed = (mibPerSec: number) => formatSize((mibPerSec || 0) * 1024 * 1024) + '/s';

  const handleAddDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUrl.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch(apiUrl('/api/v1/downloads'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: newUrl.trim(),
          quality: quality !== 'best' ? quality : undefined,
          format: format !== 'default' ? format : undefined,
          useTor: useTorForNew || undefined,
        }),
      });
      if (res.ok) {
        setNewUrl('');
        showSnack('Download added to queue');
        fetchData();
      } else {
        showSnack('Failed to add download', 'error');
      }
    } catch (err) {
      console.error(err);
      showSnack('Failed to reach backend', 'error');
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleAction = async (id: string, actionType: 'pause' | 'resume' | 'retry' | 'delete') => {
    try {
      let endpoint = `/api/v1/downloads/${id}/${actionType}`;
      let method = 'POST';

      if (actionType === 'delete') {
        endpoint = `/api/v1/downloads/${id}`;
        method = 'DELETE';
      }

      const res = await fetch(apiUrl(endpoint), { method });
      if (res.ok) {
        if (actionType === 'delete') {
          setDownloads(prev => prev.filter(d => d.id !== id));
          showSnack('Download removed');
        } else {
          fetchData();
        }
      } else {
        showSnack(`Failed to ${actionType}`, 'error');
      }
    } catch (err) {
      console.error(`Failed to execute ${actionType} action`, err);
      showSnack(`Failed to ${actionType}`, 'error');
    }
  };

  const handleSetSpeedLimit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const res = await fetch(apiUrl('/api/v1/system/speed-limit'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ limit: speedLimit.trim() || 'off' }),
      });
      if (res.ok) {
        showSnack(`Speed limit: ${speedLimit.trim() || 'off'}`);
        setSpeedLimit('');
      }
    } catch (err) {
      console.error(err);
      showSnack('Failed to set speed limit', 'error');
    }
  };

  const handlePauseAll = async () => {
    try {
      await fetch(apiUrl('/api/v1/downloads/pause-all'), { method: 'POST' });
      fetchData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleResumeAll = async () => {
    try {
      await fetch(apiUrl('/api/v1/downloads/resume-all'), { method: 'POST' });
      fetchData();
    } catch (err) {
      console.error(err);
    }
  };

  const filteredDownloads = downloads.filter((d) => {
    const matchesSearch =
      (d.filename || '').toLowerCase().includes(searchQuery.toLowerCase()) ||
      (d.url || '').toLowerCase().includes(searchQuery.toLowerCase());
    if (activeCategory === 'all') return matchesSearch;
    return matchesSearch && (d.category || '').toLowerCase() === activeCategory.toLowerCase();
  });

  return (
    <div className="app-shell">
      {/* Top app bar */}
      <header className="top-bar">
        <div className="brand">
          <div className="brand-icon">
            <img src={`${import.meta.env.BASE_URL}favicon.svg`} alt="Kelex logo" width={40} height={40} />
          </div>
          <div>
            Kelex
            <small>Download Engine</small>
          </div>
        </div>
        <div className="top-bar-spacer" />
        <span
          className={`conn-chip tor-chip ${torRunning ? 'on' : 'off'}`}
          title={torProxy ? `Tor proxy: ${torProxy}` : 'Tor status unknown'}
        >
          <Shield size={13} />
          Tor {torRunning === null ? '…' : torRunning ? 'ON' : 'OFF'}
        </span>
        <span className="disk-chip">
          <HardDrive size={13} />
          {diskFree} free
        </span>
        <span className={`conn-chip ${wsOnline ? '' : 'offline'}`}>
          <span className="conn-dot" />
          {wsOnline ? 'Live' : 'Offline'}
        </span>
      </header>

      {/* Stats */}
      <section className="stats-grid">
        <div className="stat-card accent">
          <div className="stat-label"><Activity size={13} /> Active</div>
          <div className="stat-value" key={stats.active} style={{ animation: 'statPop .3s ease' }}>{stats.active}</div>
        </div>
        <div className="stat-card green">
          <div className="stat-label"><CheckCheck size={13} /> Completed</div>
          <div className="stat-value" key={stats.completed} style={{ animation: 'statPop .3s ease' }}>{stats.completed}</div>
        </div>
        <div className="stat-card teal">
          <div className="stat-label"><Zap size={13} /> Speed</div>
          <div className="stat-value" key={Math.round(stats.totalSpeed * 10)} style={{ animation: 'statPop .3s ease' }}>{formatSpeed(stats.totalSpeed)}</div>
        </div>
      </section>

      {/* Bandwidth graph */}
      <section className="card graph-card">
        <div className="card-title">
          <Activity size={17} />
          Bandwidth
          <span className="graph-peak mono">
            {formatSpeed(stats.totalSpeed)} · peak {formatSpeed(Math.max(...speedSeries, 0))}
          </span>
        </div>
        <BandwidthGraph data={speedSeries} />
      </section>

      {/* Add download */}
      <section className="card">
        <div className="card-title">
          <Link2 size={17} />
          New download
        </div>
        <form onSubmit={handleAddDownload}>
          <div className="url-row">
            <div className="field">
              <span className="field-icon"><Link2 size={16} /></span>
              <textarea
                placeholder="Paste a URL — http, YouTube, or magnet…"
                value={newUrl}
                onChange={(e) => setNewUrl(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    handleAddDownload(e);
                  }
                }}
                disabled={isSubmitting}
                autoComplete="off"
                spellCheck={false}
                rows={1}
              />
            </div>
            <button type="submit" className="btn btn-filled" disabled={isSubmitting || !newUrl.trim()}>
              {isSubmitting ? <span className="spinner" /> : <ArrowDownToLine size={16} strokeWidth={2.5} />}
              {isSubmitting ? 'Adding…' : 'Download'}
            </button>
          </div>

          <div className="options-row">
            <div className="select-group">
              <label>Quality</label>
              <select value={quality} onChange={(e) => setQuality(e.target.value)}>
                <option value="best">Best</option>
                <option value="1080p">1080p</option>
                <option value="720p">720p</option>
                <option value="480p">480p</option>
                <option value="audio">Audio only</option>
              </select>
            </div>
            <div className="select-group">
              <label>Convert to</label>
              <select value={format} onChange={(e) => setFormat(e.target.value)}>
                <option value="default">No conversion</option>
                <option value="mp4">MP4</option>
                <option value="mkv">MKV</option>
                <option value="webm">WebM</option>
                <option value="mp3">MP3</option>
              </select>
            </div>
            <div className="select-group">
              <label><Gauge size={11} style={{ verticalAlign: '-1px' }} /> Speed limit</label>
              <form onSubmit={handleSetSpeedLimit} style={{ display: 'flex', gap: '.5rem' }}>
                <input
                  type="text"
                  className="limit-input"
                  placeholder="e.g. 2M / off"
                  value={speedLimit}
                  onChange={(e) => setSpeedLimit(e.target.value)}
                />
              </form>
            </div>
            <div className="select-group">
              <label><Shield size={11} style={{ verticalAlign: '-1px' }} /> Privacy</label>
              <button
                type="button"
                className={`chip tor-toggle ${useTorForNew ? 'active' : ''}`}
                onClick={() => setUseTorForNew(v => !v)}
                title={torRunning === false ? 'Tor is not reachable — the download will fail unless Tor is started' : 'Route this download through Tor'}
              >
                {useTorForNew ? '⧉ Via Tor' : 'Direct'}
              </button>
            </div>
          </div>
        </form>
      </section>

      {/* Queue heading + bulk actions */}
      <div className="section-head">
        <h2>
          Queue
          <span>{filteredDownloads.length} item{filteredDownloads.length === 1 ? '' : 's'}</span>
        </h2>
        <div className="bulk-actions">
          <button className="bulk-btn" onClick={handlePauseAll}>
            <PauseCircle size={14} /> Pause all
          </button>
          <button className="bulk-btn" onClick={handleResumeAll}>
            <PlayCircle size={14} /> Resume all
          </button>
        </div>
      </div>

      {/* Filters */}
      <div className="toolbar">
        <div className="chips">
          {CATEGORIES.map(cat => (
            <button
              key={cat}
              className={`chip ${activeCategory === cat ? 'active' : ''}`}
              onClick={() => setActiveCategory(cat)}
            >
              {cat.charAt(0).toUpperCase() + cat.slice(1)}
            </button>
          ))}
        </div>
        <div className="search-wrap">
          <Search size={15} />
          <input
            type="text"
            placeholder="Search downloads…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
          />
        </div>
      </div>

      {/* Download list */}
      <div className="queue">
        {filteredDownloads.length === 0 ? (
          <div className="empty-state">
            <div className="empty-icon"><FolderDown size={34} /></div>
            <p>
              <strong>Nothing here yet</strong>
              Paste a link above and Kelex will take it from there.
            </p>
          </div>
        ) : (
          filteredDownloads.map((d, i) => (
            <div key={d.id} className={`dl-card ${d.status}`} style={{ animationDelay: `${Math.min(i, 8) * 0.06}s` }}>
              <div className="dl-top">
                <div className={`type-badge ${d.type}`}>
                  {typeIcon(d.type)}
                </div>

                <div className="dl-info">
                  <div className="dl-name">{d.filename || d.url}</div>
                  <div className="dl-url">{d.url}</div>
                  <div className="dl-meta">
                    <span>Size <b>{formatSize(d.size)}</b></span>
                    <span>Speed <b>{formatSpeed(d.speed)}</b></span>
                    <span>ETA <b>{d.eta || '--'}</b></span>
                    {d.type === 'torrent' || d.type === 'magnet' ? (
                      <>
                        <span>Seeds <b>{d.seeds || 0}</b></span>
                        <span>Peers <b>{d.leechers || 0}</b></span>
                      </>
                    ) : (
                      <span>Conn <b>{d.connections || 0}</b></span>
                    )}
                    <span className={`status-chip ${d.status}`}>{d.status}</span>
                    {(d.useTor || d.proxy) && (
                      <span className="status-chip tor" title={d.proxy || 'Routed via Tor'}>
                        <Shield size={10} /> {d.useTor ? 'Tor' : 'Proxy'}
                      </span>
                    )}
                  </div>
                </div>

                <div className="dl-actions">
                  {d.status === 'downloading' || d.status === 'queued' ? (
                    <button className="btn-icon" title="Pause" onClick={() => handleAction(d.id, 'pause')}>
                      <Pause size={17} />
                    </button>
                  ) : (
                    (d.status === 'paused' || d.status === 'error') && (
                      <button className="btn-icon primary" title="Resume" onClick={() => handleAction(d.id, 'resume')}>
                        <Play size={17} />
                      </button>
                    )
                  )}
                  <button className="btn-icon" title="Restart" onClick={() => handleAction(d.id, 'retry')}>
                    <RotateCcw size={16} />
                  </button>
                  <button className="btn-icon danger" title="Remove" onClick={() => handleAction(d.id, 'delete')}>
                    <Trash2 size={16} />
                  </button>
                </div>
              </div>

              <div className="progress-row">
                <div className="progress-track">
                  <div
                    className={`progress-fill ${d.status === 'downloading' ? 'striped' : ''}`}
                    style={{ width: `${Math.min(100, Math.max(0, d.progress || 0))}%` }}
                  />
                </div>
                {d.status === 'downloading' && d.speedHistory && d.speedHistory.length > 1 && (
                  <Sparkline data={d.speedHistory} />
                )}
                <span className="progress-pct">{(d.progress || 0).toFixed(1)}%</span>
              </div>

              {d.status === 'error' && d.error && (
                <div className="error-banner">
                  <AlertCircle size={15} />
                  <span>{d.error}</span>
                </div>
              )}
            </div>
          ))
        )}
      </div>

      {/* Snackbar */}
      {snack && (
        <div className={`snackbar ${snack.kind}`}>
          {snack.kind === 'success' ? <CheckCircle2 size={17} /> : <AlertCircle size={17} />}
          {snack.text}
        </div>
      )}
    </div>
  );
}

export default App;
