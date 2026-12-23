import {
  Fragment,
  type CSSProperties,
  useCallback,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  ArrowDown,
  ArrowRight,
  ArrowDownToLine,
  ArrowUp,
  ChartColumn,
  Clapperboard,
  ArrowUpDown,
  ChevronDown,
  Copy,
  ChevronUp,
  PanelBottom,
  PanelsTopLeft,
  FolderDown,
  FolderOpen,
  HardDrive,
  MoreHorizontal,
  Pause,
  Play,
  Plus,
  Puzzle,
  RotateCw,
  Search,
  Settings2,
  Shield,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react';
import { AddDownload, Integration, RemoveTransfers, Settings, TorrentLimits } from './Dialogs';
import { TransferMenu, type MenuAction } from './TransferMenu';
import { TransferPane } from './TransferPane';
import ActivityCards from './Activity';
import QueueTable from './QueueTable';
import FilePreview, { FileIcon } from './FilePreview';
import {
  categories,
  categoryNames,
  diagnosis,
  host,
  isActive,
  kind,
  labels,
  matchesView,
  networkReading,
  remaining,
  size,
  speed,
  useEngine,
  views as navigation,
  type Job,
} from './downloads';
import { isMacDesktop, isTauri, request, reveal } from './api';
import { demo } from './demo';
import { transferAction, useQueueSelection, type TransferAction } from './queueSelection';
import { useWorkspaceLayout, useViewport, clamp, type Column } from './layout';
import { LayoutDialog } from './LayoutDialog';
import { useTheme } from './theme';
import { AboutDialog } from './About';
import { PairingPrompt } from './Pairing';
import { FluxMark, FluxWordmark } from './brand';
import { MediaStudio } from './MediaStudio';
import './App.css';

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const isTorrent = (job: Job) => job.type === 'torrent' || job.type === 'magnet';
// "22.3 / 572.2 MB" when both sides share a unit, otherwise "512 KB / 1.2 GB".
function sizePair(done: number, total: number) {
  const [a, unitA] = size(done).split(' ');
  const whole = size(total);
  return unitA === whole.split(' ')[1] ? a + ' / ' + whole : size(done) + ' / ' + whole;
}
function rowNote(job: Job) {
  if (job.status === 'error' && job.error) return diagnosis(job.error).split('. ')[0];
  if (isTorrent(job) && isActive(job))
    return (
      (job.seeds ?? '—') + ' seeds · ' + (job.leechers ?? '—') + ' est. leechers · ' +
      (job.peers ?? '—') + ' connections'
    );
  if (job.type === 'convert') return 'Media Studio';
  return '';
}

function App() {
  const [workspace,setWorkspace]=useState<'Downloads'|'Media Studio'>('Downloads');
  const studio=workspace==='Media Studio';
  const [studioVisited,setStudioVisited]=useState(false);
  const [studioSource,setStudioSource]=useState<Job>();
  const [shortLink,setShortLink]=useState(false);
  function openStudio(job?:Job) {
    if(job)setStudioSource({...job});
    setStudioVisited(true);
    setWorkspace('Media Studio');
  }
  const [detail, setDetail] = useState('');
  const { layout, change, reset } = useWorkspaceLayout();
  const [theme, setTheme] = useTheme();
  const viewport = useViewport();
  const narrow = viewport.width <= 640;
  const compact = narrow && layout.stackMetrics;
  const maxPadding = viewport.width < 900 ? Math.min(48, Math.floor(viewport.width * 0.07)) : 72;
  const padding = Math.round(
    Math.min(
      layout.padding || (viewport.width <= 550 ? 8 : 16),
      maxPadding,
    ),
  );
  const visibleColumns = layout.columns.filter(
    (k) => !layout.hiddenColumns.includes(k) && (!compact || k === 'name' || k === 'status'),
  );
  const maxPane = Math.max(108, Math.min(1200, Math.floor(viewport.height * 0.52)));
  const paneHeight = Math.round(
    clamp(
      layout.paneHeight ||
        clamp(
          viewport.height * (viewport.width <= 550 ? 0.27 : 0.22),
          146,
          viewport.width <= 550 ? 205 : 188,
        ),
      108,
      maxPane,
    ),
  );
  const maxChart = Math.max(108, Math.min(240, Math.floor(viewport.height * 0.32)));
  const chartHeight = Math.min(layout.chartHeight, maxChart);
  const { paneOpen } = layout;
  const dockButton = useRef<HTMLButtonElement>(null);
  const [paneTab, setPaneTab] = useState<'Activity' | 'Details'>('Activity');
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const { jobs, sys, tor, config, setConfig, connection, legacyVersion, canImport, canInspect } =
    useEngine((id) => setDetail((previous) => previous || id));
  const [view, setView] = useState('All transfers');
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('any');
  const [sort, setSort] = useState('newest');
  const [filters, setFilters] = useState(false);
  const [fileType, setFileType] = useState('all');
  const [reviewSource, setReviewSource] = useState<Job | null>(null);
  const [modal, setModal] = useState<'add' | 'settings' | 'extension' | 'layout' | 'about' | null>(null);
  const [limitJob,setLimitJob]=useState<Job|null>(null);
  const [deletion, setDeletion] = useState<Job[] | null>(null);
  const [busy, setBusy] = useState('');
  const [snack, setSnack] = useState('');
  const queueViewport = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (queueViewport.current) queueViewport.current.scrollTop = 0;
  }, [view, status, fileType, query, sort]);
  const search = useRef<HTMLInputElement>(null);
  const selectButton = useRef<HTMLButtonElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  function showJob(id: string, tab: 'Activity' | 'Details' = 'Activity') {
    setDetail(id);
    setPaneTab(tab);
    change({ paneOpen: true });
  }
  function showAdded(id: string) {
    setWorkspace('Downloads');
    if (!fullQueue) {
      select('All transfers');
      setFileType('all');
    }
    showJob(id);
  }
  function inspect(id: string, button: HTMLButtonElement, keyboard: boolean) {
    showJob(id, paneTab);
    requestAnimationFrame(() => {
      button.scrollIntoView({ block: 'nearest' });
      if (keyboard) document.getElementById('transfer-inspector')?.focus({ preventScroll: true });
    });
  }
  function closePane() {
    change({ paneOpen: false });
    requestAnimationFrame(() => dockButton.current?.focus({ preventScroll: true }));
  }
  function notify(message: string) {
    setSnack(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSnack(''), 4500);
  }
  function select(target: string) {
    selection.setSelecting(false);
    setDetail('');
    setView(target);
    setStatus('any');
    setQuery('');
    setFilters(false);
  }
  // Graph shortcuts open a whole status view, so they also clear the file-type filter.
  function showView(target: string) {
    select(target);
    setFileType('all');
  }
  useEffect(() => {
    function shortcut(e: KeyboardEvent) {
      if (document.querySelector('dialog[open]')) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setWorkspace('Downloads');
        requestAnimationFrame(()=>search.current?.focus());
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'n') {
        e.preventDefault();
        setModal('add');
      }
      if (e.key === 'Escape') {
        setFilters(false);
      }
    }
    window.addEventListener('keydown', shortcut);
    return () => {
      window.removeEventListener('keydown', shortcut);
      clearTimeout(timer.current);
    };
  }, []);
  async function action(path: string, method = 'POST', message?: string) {
    if (busy) return false;
    setBusy(path);
    try {
      await request('/downloads/' + path, method);
      if (message) notify(message);
      return true;
    } catch (err) {
      notify((err as Error).message);
      return false;
    } finally {
      setBusy('');
    }
  }

  const items = useMemo(
    () =>
      jobs
        .filter(
          (j) =>
            matchesView(j, view) &&
            (fileType === 'all' || kind(j) === fileType) &&
            (status === 'any' || j.status === status) &&
            (j.filename + ' ' + j.url).toLowerCase().includes(query.toLowerCase()),
        )
        .sort((a, b) =>
          sort === 'name'
            ? a.filename.localeCompare(b.filename)
            : sort === 'size'
              ? b.size - a.size
              : sort === 'oldest'
                ? a.createdAt.localeCompare(b.createdAt)
                : b.createdAt.localeCompare(a.createdAt),
        ),
    [jobs, view, fileType, status, query, sort],
  );
  const detailJob = items.find((job) => job.id === detail) ?? items.find(isActive) ?? items[0];
  const inspecting = paneOpen && !!detailJob;
  const selection = useQueueSelection(items);
  const { selected } = selection;
  const removable = selected.filter((j) => j.status !== 'converting');
  const actionLabels = {
    pause: 'paused',
    resume: 'resumed',
    retry: 'queued for retry',
    remove: 'removed',
  };
  async function batch(verb: TransferAction | 'remove', targets: Job[], fileIds: string[] = []) {
    if (busy || !targets.length) return;
    setBusy('batch');
    const updated: string[] = [];
    const skipped: { id: string; reason: string }[] = [];
    const files = new Set(fileIds);
    try {
      for (let i = 0; i < targets.length; i += 250) {
        const ids = targets.slice(i, i + 250).map((j) => j.id);
        const result = await request<{ updated: string[]; skipped: typeof skipped }>(
          '/downloads/batch',
          'POST',
          {
            action: verb,
            ids,
            deleteFileIds: ids.filter((id) => files.has(id)),
          },
        );
        updated.push(...result.updated);
        skipped.push(...result.skipped);
      }
      let message = updated.length + ' ' + actionLabels[verb] + '.';
      if (skipped.length) message += ' ' + skipped.length + ' skipped. ' + skipped[0].reason;
      notify(message);
      setDeletion(null);
    } catch (err) {
      const reason = (err as Error).message;
      const message =
        (updated.length ? updated.length + ' ' + actionLabels[verb] + '. ' : '') +
        (/route .*batch.*not found/i.test(reason)
          ? 'Reopen FLUX with the updated engine to use bulk actions.'
          : reason);
      if (verb === 'remove') return message;
      notify(message);
    } finally {
      selection.deselect(updated);
      setBusy('');
    }
  }
  const links = selected.map((j) => j.url).filter((url) => /^(https?:|magnet:)/i.test(url));
  async function copyLinks(values = links) {
    try {
      await navigator.clipboard.writeText(values.join('\n'));
      notify(values.length === 1 ? 'Link copied.' : values.length + ' links copied.');
    } catch {
      notify('Clipboard access was denied. You can copy the source URL in Transfer details.');
    }
  }
  async function copyText(value: string, success: string) {
    try {
      await navigator.clipboard.writeText(value);
      notify(success);
    } catch {
      notify('Clipboard access was denied.');
    }
  }
  const menuJob = jobs.find((j) => j.id === menu?.id);
  const menuActions: MenuAction[] = [];
  if (menuJob) {
    const targets = selection.ids?.has(menuJob.id) && selected.length > 1 ? selected : [menuJob];
    const single = targets.length === 1;
    if (single) {
      for (const tab of ['Activity', 'Details'] as const)
        menuActions.push({
          label: 'Show ' + tab.toLowerCase(),
          run: () => {
            showJob(menuJob.id, tab);
          },
        });
      if (['http', 'youtube'].includes(menuJob.type))
        menuActions.push({
          label: menuJob.type === 'youtube' ? 'Choose quality…' : 'Review download…',
          run: () => {
            setReviewSource(menuJob);
            setModal('add');
          },
        });
      if (menuJob.status==='completed' && ['Audio','Videos'].includes(kind(menuJob)))
        menuActions.push({label:'Open in Media Studio',run:()=>openStudio(menuJob)});
      if (menuJob.type==='torrent' || menuJob.type==='magnet')
        menuActions.push({label:'Torrent limits…',run:()=>setLimitJob(menuJob)});
      if (menuJob.status === 'completed' && menuJob.type !== 'convert')
        menuActions.push({
          label: 'Download again',
          run: () => {
            showJob(menuJob.id);
            void action(menuJob.id + '/retry');
          },
        });
      if (menuJob.status === 'queued')
        menuActions.push({
          label: 'Download next',
          run: () => void action(menuJob.id + '/prioritize', 'POST', 'Moved to the front of the queue.'),
        });
      if (isTauri && menuJob.status === 'completed')
        menuActions.push({
          label: 'Show in folder',
          run: () => void reveal(menuJob.outputPath).catch((e) => notify(String(e))),
        });
    }
    for (const verb of ['pause', 'resume', 'retry'] as const) {
      const eligible = targets.filter((j) => transferAction(j) === verb);
      if (eligible.length)
        menuActions.push({
          label: verb[0].toUpperCase() + verb.slice(1) + (single ? '' : ' (' + eligible.length + ')'),
          run: () => {
            if (single) {
              showJob(menuJob.id);
              void action(menuJob.id + '/' + verb);
            } else void batch(verb, eligible);
          },
        });
    }
    menuActions.push({
      divider: true,
      label: single ? 'Copy source link' : 'Copy source links',
      run: () => void copyLinks(targets.map((j) => j.url)),
    });
    if (single && menuJob.outputPath && menuJob.status === 'completed')
      menuActions.push({
        label: 'Copy file path',
        run: () => void copyText(menuJob.outputPath!, 'File path copied.'),
      });
    if (single && menuJob.error)
      menuActions.push({
        label: 'Copy error',
        run: () => void copyText(menuJob.error!, 'Error copied.'),
      });
    if (single)
      menuActions.push({
        label: 'Copy activity log',
        run: async () => {
          try {
            const { logs } = await request<{ logs: string[] }>('/downloads/' + menuJob.id + '/logs');
            if (logs.length) await copyText(logs.join('\n'), 'Activity log copied.');
            else notify('No activity recorded in this session.');
          } catch (err) {
            notify((err as Error).message);
          }
        },
      });
    const removable = targets.filter((j) => j.status !== 'converting');
    if (removable.length)
      menuActions.push({
        label: single ? 'Remove…' : 'Remove selected…',
        danger: true,
        divider: true,
        run: () => setDeletion(removable),
      });
  }
  const queueShortcut = useEffectEvent((event: KeyboardEvent) => {
    if (studio || menu || busy || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (filters && event.key === 'Escape') return;
    if (
      inspecting &&
      event.key === 'Escape' &&
      ((event.target instanceof Element && event.target.closest('.transfer-pane')) ||
        (!selection.selecting && event.target !== search.current))
    ) {
      closePane();
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest(
        'input:not([type="checkbox"]), textarea, select, .transfer-pane, [contenteditable="true"]',
      )
    )
      return;
    if (
      (event.key === 'ArrowDown' || event.key === 'ArrowUp') &&
      !event.altKey &&
      !event.metaKey &&
      items.length &&
      (!(event.target instanceof Element) ||
        event.target === document.body ||
        event.target.closest('.queue-scroll'))
    ) {
      event.preventDefault();
      const at = detailJob ? items.indexOf(detailJob) : -1;
      const next = items[clamp(at + (event.key === 'ArrowDown' ? 1 : -1), 0, items.length - 1)];
      setDetail(next.id);
      requestAnimationFrame(() => {
        const cell = document.querySelector<HTMLButtonElement>(
          '[data-job="' + CSS.escape(next.id) + '"] .file-cell',
        );
        cell?.focus({ preventScroll: true });
        cell?.scrollIntoView({ block: 'nearest' });
      });
    } else if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === 'a' &&
      items.length
    ) {
      event.preventDefault();
      selection.selectAll(true);
    } else if (event.key === 'Escape' && selection.selecting) {
      selection.setSelecting(false);
      selectButton.current?.focus({ preventScroll: true });
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && removable.length) {
      event.preventDefault();
      setDeletion(removable);
    }
  });
  useEffect(() => {
    const handle = (e: KeyboardEvent) => queueShortcut(e);
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
  const online = connection === 'Online';
  const torLabel = !online || tor === null ? 'unknown' : tor ? 'reachable' : 'offline';
  const torRequests = jobs.filter(
    (job) =>
      job.status === 'downloading' && job.useTor && (job.type === 'http' || job.type === 'youtube'),
  ).length;
  const disk = online ? sys?.disk : null;
  const filtered = Boolean(query || status !== 'any' || fileType !== 'all');
  const fullQueue = view === 'All transfers' && !filtered;
  const visibleActions = (['pause', 'resume', 'retry'] as const).map((verb) => ({
    verb,
    targets: items.filter((j) => transferAction(j) === verb),
  }));

  const net = networkReading(jobs);
  // Tab counts follow the file-type filter so they always add up to what the list can show.
  const typed = fileType === 'all' ? jobs : jobs.filter((j) => kind(j) === fileType);
  const viewCounts = Object.fromEntries(
    navigation.map((name) => [name, typed.filter((j) => matchesView(j, name)).length]),
  );
  const typeCounts = new Map<string, number>();
  for (const job of jobs) typeCounts.set(kind(job), (typeCounts.get(kind(job)) || 0) + 1);
  function pick(job: Job, event: React.MouseEvent) {
    // Native list behaviour: ⌘/Ctrl-click toggles, Shift-click extends from the current row.
    const toggle = event.metaKey || event.ctrlKey;
    if (!toggle && !event.shiftKey) return false;
    event.preventDefault();
    if (!selection.selecting) {
      selection.setSelecting(true);
      if (detailJob && detailJob.id !== job.id) selection.toggle(detailJob.id, true, false);
    }
    selection.toggle(job.id, event.shiftKey ? true : !selection.ids?.has(job.id), event.shiftKey);
    return true;
  }
  function openMenu(job: Job, x: number, y: number) {
    setMenu({ id: job.id, x, y });
  }

  return (
    <div
      className={
        'shell' + (studio ? ' studio-shell' : '') + (!studio && inspecting ? ' inspecting' : '')
      }
      style={
        {
          '--pane-height': paneHeight + 'px',
          '--queue-row-height': layout.rowHeight + 'px',
          '--list-font': layout.listFont + 'px',
          '--page-padding': padding + 'px',
          '--page-width': layout.fullWidth ? '100%' : '1450px',
        } as CSSProperties
      }
    >
      <header
        className={'topbar' + (isMacDesktop ? ' native-mac' : '')}
        data-tauri-drag-region={isMacDesktop || undefined}
      >
        <div className="topbar-inner" data-tauri-drag-region={isMacDesktop || undefined}>
          <div className="app-identity" data-tauri-drag-region={isMacDesktop || undefined}>
            <FluxMark size={18} />
            <FluxWordmark height={10} />
          </div>
          <nav className="workspace-switch" aria-label="Workspaces">
            <button
              aria-current={!studio ? 'page' : undefined}
              onClick={() => setWorkspace('Downloads')}
            >
              <ArrowDownToLine size={14} />
              <span>Downloads</span>
            </button>
            <button aria-current={studio ? 'page' : undefined} onClick={() => openStudio()}>
              <Clapperboard size={14} />
              <span>Media Studio</span>
            </button>
          </nav>
          <div className="topbar-spacer" data-tauri-drag-region={isMacDesktop || undefined} />
          {!studio && (
            <div className={'search' + (query ? ' has-query' : '')}>
              <Search size={14} />
              <input
                ref={search}
                aria-label="Search transfers"
                placeholder="Search"
                onKeyDown={(e) => {
                  if (e.key === 'Escape') {
                    e.stopPropagation();
                    e.currentTarget.blur();
                    const tab = document.querySelector<HTMLButtonElement>(
                      '.side-item[aria-current="page"], .nav-item[aria-current="page"]',
                    );
                    if (tab?.offsetWidth) tab.focus();
                    else
                      document.querySelector<HTMLSelectElement>('.queue-view-picker select')?.focus();
                  }
                }}
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              {query ? (
                <button
                  aria-label="Clear search"
                  onClick={() => {
                    setQuery('');
                    search.current?.focus();
                  }}
                >
                  <X size={13} />
                </button>
              ) : (
                <kbd>{mac ? '⌘K' : 'Ctrl K'}</kbd>
              )}
            </div>
          )}
          <button
            className="btn primary new-download"
            aria-label="New download"
            title={'New download (' + (mac ? '⌘N' : 'Ctrl+N') + ')'}
            onClick={() => setModal('add')}
          >
            <Plus size={15} />
            <span>New download</span>
          </button>
          <div className="top-tools">
            <button
              aria-label="Appearance and layout"
              title="Appearance and layout"
              onClick={() => setModal('layout')}
            >
              <PanelsTopLeft size={16} />
            </button>
            <button
              aria-label="Browser extension"
              title="Browser extension"
              onClick={() => setModal('extension')}
            >
              <Puzzle size={16} />
            </button>
            <button aria-label="Settings" title="Settings" onClick={() => setModal('settings')}>
              <Settings2 size={16} />
            </button>
          </div>
        </div>
      </header>
      <main className="downloads" hidden={studio}>
        <div className="downloads-column">
          <h1 className="sr">Downloads</h1>
          {legacyVersion && online && (
            <p className="engine-notice" role="status">
              This queue is running on engine version {legacyVersion}. When your transfers finish, close the older
              app or stop its CLI engine. This window will connect to the updated engine automatically.
            </p>
          )}
          <ActivityCards
            disk={disk ?? null}
            jobs={jobs}
            online={online}
            filter={showView}
            layout={layout}
            change={change}
            height={chartHeight}
            maxHeight={maxChart}
            compact={viewport.width <= 640}
          />
          <section className="queue-panel" aria-label="Transfer queue">
            <div className="queue-toolbar">
              <nav className="transfer-nav" aria-label="Transfer views">
                {navigation.map((name) => (
                  <button
                    key={name}
                    className={'nav-item' + (name === 'Failed' && viewCounts[name] ? ' alert' : '')}
                    aria-label={name + ', ' + viewCounts[name]}
                    aria-current={view === name ? 'page' : undefined}
                    onClick={() => select(name)}
                  >
                    {name === 'All transfers' ? 'All' : name}
                    {viewCounts[name] > 0 && <span className="view-total">{viewCounts[name]}</span>}
                  </button>
                ))}
                <label className="queue-view-picker">
                  <select
                    aria-label="Transfer view"
                    value={view}
                    onChange={(e) => select(e.target.value)}
                  >
                    {navigation.map((name) => (
                      <option key={name} value={name}>
                        {name} ({viewCounts[name]})
                      </option>
                    ))}
                  </select>
                  <ChevronDown size={12} aria-hidden="true" />
                </label>
              </nav>
              <label className={'type-picker' + (fileType !== 'all' ? ' engaged' : '')}>
                <span className="sr">File type</span>
                <select value={fileType} onChange={(e) => setFileType(e.target.value)}>
                  <option value="all">All types</option>
                  {categories.map((name) => (
                    <option key={name} value={name}>
                      {(categoryNames[name] || name) + ' (' + (typeCounts.get(name) || 0) + ')'}
                    </option>
                  ))}
                </select>
                <ChevronDown size={12} aria-hidden="true" />
              </label>
              {selection.selecting ? (
                <div className="selection-toolbar" role="group" aria-label="Selected transfer actions">
                  <strong aria-live="polite">{selected.length} selected</strong>
                  <div className="selection-actions">
                    {(['pause', 'resume', 'retry'] as const).map((verb) => {
                      const count = selected.filter((j) => transferAction(j) === verb).length;
                      if (!count) return null;
                      const Icon = verb === 'pause' ? Pause : verb === 'resume' ? Play : RotateCw;
                      return (
                        <button
                          className="tool-btn"
                          key={verb}
                          disabled={!!busy}
                          onClick={() =>
                            batch(
                              verb,
                              selected.filter((j) => transferAction(j) === verb),
                            )
                          }
                          aria-label={verb + ' selected transfers'}
                          title={verb + ' ' + count + ' eligible transfers'}
                        >
                          <Icon size={14} />
                          <span>{verb === 'pause' ? 'Pause' : verb === 'resume' ? 'Resume' : 'Retry'}</span>
                        </button>
                      );
                    })}
                    <button className="tool-btn" disabled={!links.length} onClick={() => copyLinks()}>
                      <Copy size={14} />
                      <span>Copy links</span>
                    </button>
                    <button
                      className="tool-btn danger-text"
                      aria-label="Remove selected transfers"
                      disabled={!!busy || !removable.length}
                      onClick={() => setDeletion(removable)}
                    >
                      <Trash2 size={14} />
                      <span>Remove</span>
                    </button>
                    <span className="tool-sep" aria-hidden="true" />
                    <button
                      className="tool-btn"
                      onClick={() => selection.setSelecting(false)}
                      title="Finish selection (Esc)"
                    >
                      Done
                    </button>
                  </div>
                </div>
              ) : (
                <div className="queue-tools">
                  {visibleActions.map(({ verb, targets }) => {
                    if (!targets.length && !(fullQueue && verb !== 'retry')) return null;
                    const Icon = verb === 'pause' ? Pause : verb === 'resume' ? Play : RotateCw;
                    const label =
                      verb === 'retry'
                        ? 'Retry failed'
                        : (verb === 'pause' ? 'Pause' : 'Resume') + (fullQueue ? ' all' : ' visible');
                    return (
                      <button
                        className="tool-btn"
                        key={verb}
                        disabled={!!busy || !targets.length}
                        aria-label={label}
                        title={label + ' (' + targets.length + ')'}
                        onClick={() => {
                          if (fullQueue && verb !== 'retry')
                            void action(
                              verb + '-all',
                              'POST',
                              verb === 'pause' ? 'Queue paused.' : 'Paused downloads resumed.',
                            );
                          else void batch(verb, targets);
                        }}
                      >
                        <Icon size={14} />
                        <span>{label}</span>
                      </button>
                    );
                  })}
                  <span className="tool-sep" aria-hidden="true" />
                  <button
                    className={'tool-btn square' + (filters || status !== 'any' || sort !== 'newest' ? ' engaged' : '')}
                    title="Filter and sort"
                    aria-label="Filter and sort"
                    aria-expanded={filters}
                    onClick={() => setFilters(!filters)}
                  >
                    <SlidersHorizontal size={15} />
                  </button>
                </div>
              )}
            </div>
            {filters && (
              <div className="filters">
                <label>
                  <SlidersHorizontal size={13} />
                  Status
                  <select value={status} onChange={(e) => setStatus(e.target.value)}>
                    <option value="any">All statuses</option>
                    {Object.entries(labels).map(([v, s]) => (
                      <option value={v} key={v}>
                        {s}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  <ArrowUpDown size={13} />
                  Sort
                  <select value={sort} onChange={(e) => setSort(e.target.value)}>
                    <option value="newest">Newest first</option>
                    <option value="oldest">Oldest first</option>
                    <option value="name">File name</option>
                    <option value="size">Largest first</option>
                  </select>
                </label>
              </div>
            )}
            <QueueTable
              scrollRef={queueViewport}
              layout={layout}
              change={change}
              visible={visibleColumns}
              narrow={narrow}
              compact={compact}
              fileHeading={
                <>
                  {selection.selecting ? (
                    <label>
                      <input
                        type="checkbox"
                        aria-label="Select all visible transfers"
                        disabled={!!busy}
                        checked={selection.all}
                        ref={(el) => {
                          if (el) el.indeterminate = selected.length > 0 && !selection.all;
                        }}
                        onChange={(e) => selection.selectAll(e.currentTarget.checked)}
                      />
                      Select all
                    </label>
                  ) : (
                    <span>Name</span>
                  )}
                  {items.length > 0 && !selection.selecting && (
                    <button
                      ref={selectButton}
                      className="selection-toggle"
                      title={'Select transfers (or ' + (mac ? '⌘' : 'Ctrl') + '-click rows)'}
                      disabled={!!busy}
                      onClick={() => selection.setSelecting(true)}
                    >
                      Select
                    </button>
                  )}
                </>
              }
            >
              {items.map((job) => {
                const pct = Math.min(100, Math.max(0, job.progress || 0));
                const verb = transferAction(job);
                const Control = verb === 'pause' ? Pause : verb === 'retry' ? RotateCw : Play;
                const note = rowNote(job);
                const left = remaining(job);
                const total = job.size > 0 && job.status !== 'completed';
                const current = detailJob?.id === job.id && (inspecting || detail === job.id);
                const cells: Record<Column, React.ReactNode> = {
                  name: (
                    <div className="selectable-file">
                      {selection.selecting && (
                        <label className="row-check">
                          <input
                            type="checkbox"
                            aria-label={'Select ' + job.filename}
                            disabled={!!busy}
                            checked={selection.ids?.has(job.id)}
                            onChange={(e) =>
                              selection.toggle(
                                job.id,
                                e.currentTarget.checked,
                                (e.nativeEvent as MouseEvent).shiftKey,
                              )
                            }
                          />
                        </label>
                      )}
                      <button
                        className="file-cell"
                        aria-controls={inspecting ? 'transfer-inspector' : undefined}
                        aria-expanded={inspecting && detailJob.id === job.id}
                        onClick={(e) => {
                          if (!pick(job, e)) inspect(job.id, e.currentTarget, e.detail === 0);
                        }}
                      >
                        {layout.thumbnails ? <FilePreview job={job} /> : <FileIcon job={job} />}
                        <span className="file-info">
                          <span className="file-line">
                            <strong title={job.filename + '\n' + (job.importedTorrent ? 'Imported torrent' : host(job.url))}>
                              {job.filename}
                            </strong>
                            {note && (
                              <small
                                className={job.status === 'error' ? 'note-error' : undefined}
                                title={job.error ? diagnosis(job.error) : note}
                              >
                                {note}
                              </small>
                            )}
                          </span>
                          <span className="row-compact-stats">
                            {[
                              !layout.hiddenColumns.includes('received') &&
                                (total ? sizePair(job.downloaded, job.size) : size(job.downloaded)),
                              !layout.hiddenColumns.includes('progress') && Math.round(pct) + '%',
                              !layout.hiddenColumns.includes('speed') &&
                                job.status === 'downloading' &&
                                '↓ ' + speed(job.speed),
                              !layout.hiddenColumns.includes('speed') &&
                                isActive(job) &&
                                job.uploadSpeed !== undefined &&
                                '↑ ' + speed(job.uploadSpeed),
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </span>
                        </span>
                      </button>
                    </div>
                  ),
                  status: (
                    <span
                      className={'status ' + job.status}
                      title={job.error ? diagnosis(job.error) : job.eta}
                    >
                      <i />
                      {job.status === 'queued' && job.eta === 'Retrying'
                        ? 'Retrying'
                        : labels[job.status]}
                    </span>
                  ),
                  received: (
                    <span
                      className="cell-num"
                      title={
                        (job.type === 'convert' ? 'Encoded ' : 'Downloaded ') +
                        size(job.downloaded) +
                        (job.size ? ' of ' + size(job.size) : '')
                      }
                    >
                      {total ? sizePair(job.downloaded, job.size) : size(job.downloaded || job.size)}
                    </span>
                  ),
                  progress: (
                    <div className={'progress ' + job.status} title={pct.toFixed(1) + '%'}>
                      <div className="bar">
                        <i style={{ width: pct + '%' }} />
                      </div>
                      <span>{Math.round(pct)}%</span>
                    </div>
                  ),
                  speed: (
                    <span className="cell-num queue-speed" aria-label="Transfer speed">
                      {isTorrent(job) && isActive(job) ? (
                        <span title="Download and upload rates">
                          {job.status === 'seeding' ? '' : speed(job.speed)}
                          {job.uploadSpeed !== undefined && (
                            <small>
                              <ArrowUp size={10} aria-label="upload" />
                              {speed(job.uploadSpeed)}
                            </small>
                          )}
                        </span>
                      ) : job.status === 'downloading' || job.status === 'converting' ? (
                        speed(job.speed)
                      ) : (
                        <span className="cell-empty">—</span>
                      )}
                    </span>
                  ),
                  eta: (
                    <span className="cell-num">{left || <span className="cell-empty">—</span>}</span>
                  ),
                };
                return (
                  <div
                    className={
                      'row job-row' +
                      (selection.ids?.has(job.id) ? ' selected' : '') +
                      (current ? ' inspected' : '')
                    }
                    key={job.id}
                    data-job={job.id}
                    onClick={(e) => {
                      if ((e.target as Element).closest('button,input,label')) return;
                      if (pick(job, e)) return;
                      if (!selection.selecting) showJob(job.id, paneTab);
                    }}
                    onDoubleClick={(e) => {
                      if ((e.target as Element).closest('.row-actions,input,label')) return;
                      if (job.status === 'completed' && isTauri)
                        void reveal(job.outputPath).catch((err) => notify(String(err)));
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      const box = e.currentTarget.getBoundingClientRect();
                      openMenu(job, e.clientX || box.left + 32, e.clientY || box.top + 18);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'ContextMenu' || (e.shiftKey && e.key === 'F10')) {
                        e.preventDefault();
                        const box = e.currentTarget.getBoundingClientRect();
                        openMenu(job, box.left + 32, box.top + 18);
                      }
                    }}
                  >
                    {visibleColumns.map((k) => (
                      <Fragment key={k}>{cells[k]}</Fragment>
                    ))}
                    <div className="row-actions">
                      {verb && (
                        <button
                          className="icon-btn"
                          title={verb[0].toUpperCase() + verb.slice(1)}
                          aria-label={verb + ' ' + job.filename}
                          disabled={!!busy}
                          onClick={() => action(job.id + '/' + verb)}
                        >
                          <Control size={14} />
                        </button>
                      )}
                      {job.status === 'completed' && isTauri && (
                        <button
                          className="icon-btn"
                          title="Show in folder"
                          aria-label={'Show ' + job.filename + ' in folder'}
                          onClick={() => reveal(job.outputPath).catch((err) => notify(String(err)))}
                        >
                          <FolderOpen size={14} />
                        </button>
                      )}
                      <button
                        className="icon-btn"
                        title="More actions"
                        aria-label={'Actions for ' + job.filename}
                        aria-haspopup="menu"
                        aria-expanded={menu?.id === job.id}
                        onClick={(e) => {
                          const box = e.currentTarget.getBoundingClientRect();
                          openMenu(job, box.right, box.bottom);
                        }}
                      >
                        <MoreHorizontal size={16} />
                      </button>
                    </div>
                  </div>
                );
              })}
              {!items.length && (
                <div className="empty">
                  <div className="empty-art">
                    <FolderDown size={26} strokeWidth={1.6} />
                  </div>
                  <h3>
                    {query || status !== 'any'
                      ? 'No matching transfers'
                      : fileType !== 'all'
                        ? 'No ' + (categoryNames[fileType] || fileType).toLowerCase() + ' yet'
                        : view === 'All transfers'
                          ? 'Your queue is ready'
                          : 'No ' + view.toLowerCase() + ' transfers'}
                  </h3>
                  <p>
                    {query || status !== 'any'
                      ? 'Try another search or change your filters.'
                      : view === 'All transfers' && fileType === 'all'
                        ? 'Add a file, video or magnet link to start downloading.'
                        : 'Transfers in this view will appear here.'}
                  </p>
                  {query || status !== 'any' ? (
                    <button
                      className="text-btn"
                      onClick={() => {
                        setQuery('');
                        setStatus('any');
                      }}
                    >
                      Clear filters
                      <ArrowRight size={14} />
                    </button>
                  ) : (
                    view === 'All transfers' &&
                    fileType === 'all' && (
                      <button className="text-btn" onClick={() => setModal('add')}>
                        Add a download
                        <ArrowRight size={14} />
                      </button>
                    )
                  )}
                </div>
              )}
            </QueueTable>
          </section>
          {inspecting ? (
            <TransferPane
              key={detailJob.id}
              online={online}
              layout={layout}
              change={change}
              paneHeight={paneHeight}
              maxPane={maxPane}
              compact={viewport.width <= 550}
              tab={paneTab}
              setTab={setPaneTab}
              added={showAdded}
              job={detailJob}
              close={closePane}
              remove={() => setDeletion([detailJob])}
            />
          ) : (
            <section className="activity-dock" aria-label="Download activity">
              <button
                ref={dockButton}
                disabled={!detailJob}
                aria-expanded={false}
                aria-label="Expand activity pane"
                onClick={() => {
                  if (detailJob) showJob(detailJob.id, paneTab);
                  requestAnimationFrame(() =>
                    document.getElementById('transfer-inspector')?.focus({ preventScroll: true }),
                  );
                }}
              >
                <PanelBottom size={14} />
                <strong>Details</strong>
                <span className="dock-name">
                  {detailJob?.filename ||
                    (filtered || view !== 'All transfers' ? 'No matching downloads' : 'No downloads yet')}
                </span>
                {detailJob && (
                  <>
                    <span className={'status ' + detailJob.status}>
                      <i />
                      {labels[detailJob.status]}
                    </span>
                    <ChevronUp size={15} />
                  </>
                )}
              </button>
            </section>
          )}
        </div>
      </main>
      {studioVisited && (
        <MediaStudio
          share={layout.studioShare}
          resize={(studioShare) => change({ studioShare })}
          active={studio}
          seed={studioSource}
          jobs={jobs}
          folder={config?.downloadDir}
          shortLink={() => {
            setShortLink(true);
            setModal('add');
          }}
          showJob={showAdded}
        />
      )}
      {menu && menuJob && <TransferMenu x={menu.x} y={menu.y} close={closeMenu} actions={menuActions} />}
      {modal === 'add' && (
        <AddDownload
          shortLink={shortLink}
          source={reviewSource}
          canInspect={canInspect}
          added={showAdded}
          close={() => {
            setModal(null);
            setShortLink(false);
            setReviewSource(null);
          }}
          notify={notify}
          tor={tor}
          canImport={canImport}
        />
      )}
      {modal === 'layout' && (
        <LayoutDialog
          theme={theme}
          setTheme={setTheme}
          padding={padding}
          maxPadding={maxPadding}
          layout={layout}
          change={change}
          reset={reset}
          close={() => setModal(null)}
          paneHeight={paneHeight}
          maxPane={maxPane}
          chartHeight={chartHeight}
          maxChart={maxChart}
        />
      )}
      {limitJob && <TorrentLimits job={limitJob} close={() => setLimitJob(null)} notify={notify} />}
      {modal === 'settings' && (
        <Settings
          close={() => setModal(null)}
          about={() => setModal('about')}
          notify={notify}
          config={config}
          tor={tor}
          saved={(v, highThroughput, uploadLimit) =>
            config && setConfig({ ...config, limitBps: v, highThroughput, uploadLimit })
          }
        />
      )}
      {modal === 'extension' && <Integration close={() => setModal(null)} />}
      {modal === 'about' && <AboutDialog close={() => setModal(null)} />}
      <PairingPrompt notify={notify} />
      <footer className="statusbar" aria-label="Status bar">
        <span className="engine-state">
          <i className={'engine-dot' + (online ? ' on' : '')} />
          Engine {connection.toLowerCase()}
        </span>
        {layout.showTor && (
          <button
            className="tor-state"
            onClick={() => setModal('settings')}
            title={
              'Configured Tor proxy port: ' +
              torLabel +
              (online ? '. Active file or video transfers requesting Tor: ' + torRequests : '')
            }
          >
            <Shield size={12} aria-hidden="true" />
            Tor {torLabel}
            {online && torRequests > 0 && ' · ' + torRequests + ' requested'}
          </button>
        )}
        {layout.showFolder && (
          <span className="save-location" title={config?.downloadDir}>
            <FolderOpen size={12} aria-hidden="true" />
            <span>{config?.downloadDir || 'Local download engine'}</span>
          </span>
        )}
        {demo !== null && (
          <span className="demo-badge" title="Synthetic queue for design review. No engine is connected.">
            Demo data
          </span>
        )}
        <span className="status-spacer" />
        {online && (
          <span className="rate" title="Total download speed" aria-label={'Download ' + speed(net.down)}>
            <ArrowDown size={12} aria-hidden="true" className={net.down > 0 ? 'live-down' : undefined} />
            {speed(net.down)}
          </span>
        )}
        {online && net.up !== null && (
          <span className="rate" title="Total torrent upload speed" aria-label={'Upload ' + speed(net.up)}>
            <ArrowUp size={12} aria-hidden="true" className={net.up > 0 ? 'live-up' : undefined} />
            {speed(net.up)}
          </span>
        )}
        {layout.showDisk && (
          <span
            className="disk"
            title={disk ? size(disk.free) + ' free of ' + size(disk.total) : undefined}
          >
            <HardDrive size={12} aria-hidden="true" />
            {disk ? size(disk.free) + ' free' : 'Storage unavailable'}
            {disk && disk.total > 0 && (
              <span className="disk-track" aria-hidden="true">
                <i
                  style={{
                    width: Math.min(100, Math.max(0, 100 - (disk.free / disk.total) * 100)) + '%',
                  }}
                />
              </span>
            )}
          </span>
        )}
        {!studio && (
          <button
            className="graphs-toggle"
            aria-expanded={layout.graphsOpen}
            aria-controls={layout.graphsOpen ? 'transfer-graphs' : undefined}
            title={layout.graphsOpen ? 'Hide graphs' : 'Show graphs'}
            onClick={() => change({ graphsOpen: !layout.graphsOpen })}
          >
            <ChartColumn size={13} aria-hidden="true" />
            Graphs
          </button>
        )}
      </footer>
      {deletion && (
        <RemoveTransfers
          jobs={deletion}
          busy={!!busy}
          close={() => {
            if (!busy) setDeletion(null);
          }}
          confirm={(fileIds) => batch('remove', deletion, fileIds)}
        />
      )}
      {snack && (
        <div className="toast" role="status">
          {snack}
          <button aria-label="Dismiss message" onClick={() => setSnack('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
  );
}
export default App;
