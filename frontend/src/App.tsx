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
} from 'lucide-react';
import './App.css';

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
}

interface Stats {
  active: number;
  completed: number;
  totalSpeed: number;
}

type Snack = { text: string; kind: 'success' | 'error' } | null;

const CATEGORIES = ['all', 'videos', 'torrents', 'audio', 'documents'];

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
  const snackTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const showSnack = useCallback((text: string, kind: 'success' | 'error' = 'success') => {
    setSnack({ text, kind });
    if (snackTimer.current) clearTimeout(snackTimer.current);
    snackTimer.current = setTimeout(() => setSnack(null), 3200);
  }, []);

  const fetchData = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/downloads');
      const data = await res.json();
      if (data.downloads) setDownloads(data.downloads);
      if (data.stats) setStats(data.stats);

      const sysRes = await fetch('/api/v1/system/info');
      const sys = await sysRes.json();
      if (sys.disk) {
        setDiskFree((sys.disk.free / (1024 * 1024 * 1024)).toFixed(1) + ' GB');
      }
    } catch (err) {
      console.error('Failed to fetch initial state', err);
    }
  }, []);

  useEffect(() => {
    fetchData();

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const wsUrl = `${protocol}//${window.location.host}/ws/progress`;
    let ws: WebSocket;

    const connectWS = () => {
      ws = new WebSocket(wsUrl);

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
    return () => { if (ws) ws.close(); };
  }, [fetchData]);

  const formatSize = (bytes: number) => {
    if (!bytes || bytes === 0) return '0 B';
    const k = 1024;
    const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + ' ' + sizes[i];
  };

  const formatSpeed = (bytesPerSec: number) => formatSize(bytesPerSec) + '/s';

  const handleAddDownload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newUrl.trim()) return;
    setIsSubmitting(true);
    try {
      const res = await fetch('/api/v1/downloads', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: newUrl.trim(),
          quality: quality !== 'best' ? quality : undefined,
          format: format !== 'default' ? format : undefined,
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

      const res = await fetch(endpoint, { method });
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
      const res = await fetch('/api/v1/system/speed-limit', {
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
      await fetch('/api/v1/downloads/pause-all', { method: 'POST' });
      fetchData();
    } catch (err) {
      console.error(err);
    }
  };

  const handleResumeAll = async () => {
    try {
      await fetch('/api/v1/downloads/resume-all', { method: 'POST' });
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
            <ArrowDownToLine size={20} strokeWidth={2.5} />
          </div>
          <div>
            Kelex
            <small>Download Engine</small>
          </div>
        </div>
        <div className="top-bar-spacer" />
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
