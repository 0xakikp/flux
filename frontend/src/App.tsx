import {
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
  Command,
  PanelBottom,
  PanelsTopLeft,
  PanelLeft,
  ListTree,
  Rows3,
  FolderDown,
  FolderOpen,
  HardDrive,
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
import { AddDownload, Integration, RemoveTransfers, TorrentLimits } from './Dialogs';
import { SettingsPage } from './SettingsPage';
import type { SettingsSection } from './settingsModel';
import { TransferMenu, type MenuAction } from './TransferMenu';
import { TransferPane } from './TransferPane';
import ActivityCards from './Activity';
import QueueTable, { SortButton } from './QueueTable';
import { comparator, defaultSort, menuSorts, parseSort, sameSort, sortName, sortValue, type Sort } from './sortModel';
import {
  categories,
  categoryNames,
  downloadAgain,
  isActive,
  kind,
  labels,
  matchesView,
  networkReading,
  size,
  speed,
  useEngine,
  views as navigation,
  type Job,
} from './downloads';
import { isMacDesktop, isTauri, jobPath, openFile, request, reveal } from './api';
import { demo } from './demo';
import { transferAction, useQueueSelection, type TransferAction } from './queueSelection';
import { useWorkspaceLayout, useViewport, clamp } from './layout';
import { densityOf } from './layout-model';
import { LayoutDialog } from './LayoutDialog';
import { useTheme } from './theme';
import { AboutDialog } from './About';
import { PairingPrompt } from './Pairing';
import { FluxMark, FluxWordmark } from './brand';
import { MediaStudio } from './MediaStudio';
import { QueueRow, type RowEvents } from './QueueRow';
import { useVirtualRows } from './virtualRows';
import { useAnnouncements } from './announce';
import { CommandPalette } from './CommandPalette';
import { buildCommands, findTransfers, queueActions, type CommandContext } from './commands';
import { useNativeMenu } from './nativeMenu';
import { canOpen } from './openable';
import { droppedLinks, isTorrentFile, offersCapture } from './capture';
import './App.css';
import { builtPresentation, DirectionContext, reviewEnabled, rowHeightFor, useDirection, useReviewSetting } from './explore/direction';
import { DirectionSwitcher } from './explore/DirectionSwitcher';
import { Inspector, type Dock } from './explore/Inspector';
import { Sidebar } from './explore/Sidebar';
import { Flow, type FlowDensity } from './explore/Flow';
import { byGroup, groupOf, type Group } from './explore/groups';
import { PulseInline, PulseStrip } from './explore/Pulse';

// Design review only: the directions' styles and fonts load in review builds and never ship in a release.
if (import.meta.env.DEV || import.meta.env.VITE_FLUX_REVIEW === '1') void import('./explore/explore.css');

const mac = /Mac|iPhone|iPad/.test(navigator.platform);

function App() {
  const [workspace,setWorkspace]=useState<'Downloads'|'Media Studio'|'Settings'>('Downloads');
  const studio=workspace==='Media Studio';
  // The queue, its toolbar, search and inspector belong to Downloads alone.
  const downloadsShown = workspace === 'Downloads';
  const [settingsSection, setSettingsSection] = useState<SettingsSection>('Transfers');
  function openSettings(section?: SettingsSection) {
    if (section) setSettingsSection(section);
    setWorkspace('Settings');
  }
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
  // Design review only (explore/): the shipped design is 'baseline' and nothing below changes it.
  const [direction, setDirection] = useDirection();
  const explore = direction !== 'baseline';
  const rowHeight = rowHeightFor(direction, layout);
  const [dock, setDock] = useReviewSetting<Dock>(direction, 'dock', 'right');
  const [sideCollapsed, setSideCollapsed] = useReviewSetting(direction, 'sidebar', false);
  const [folded, setFolded] = useReviewSetting<Group[]>(direction, 'folded', []);
  // D shows one queue two ways, as a flow of groups or as a table: the same list, selection and
  // filters, so switching changes only the presentation.
  const [presentation, setPresentation] = useReviewSetting<'flow' | 'table'>(direction, 'presentation', builtPresentation);
  const flowMode = direction === 'c' || (direction === 'd' && presentation === 'flow');
  const sided = direction === 'b' || direction === 'd';
  const [sideHidden, setSideHidden] = useReviewSetting(direction, 'sideHidden', false);
  const sideToggle = useRef<HTMLButtonElement>(null);
  const flowReveal = useRef<((index: number) => void) | null>(null);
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
  const visibleColumns = useMemo(
    () => layout.columns.filter((k) => !layout.hiddenColumns.includes(k) && (!compact || k === 'name' || k === 'status')),
    [layout.columns, layout.hiddenColumns, compact],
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
  const [sort, setSort] = useState<Sort>(defaultSort);
  const [filters, setFilters] = useState(false);
  const [fileType, setFileType] = useState('all');
  const [reviewSource, setReviewSource] = useState<Job | null>(null);
  // FLUX Capture on the window: links or a .torrent file dropped on Downloads open New download.
  const [dropped, setDropped] = useState<{ links?: string; torrent?: File } | null>(null);
  const [dropping, setDropping] = useState(false);
  const [modal, setModal] = useState<'add' | 'extension' | 'layout' | 'about' | null>(null);
  const [palette, setPalette] = useState(false);
  // A transfer picked in the palette: scrolled into view and focused once the list shows it.
  const [revealId, setRevealId] = useState('');
  const [limitJob,setLimitJob]=useState<Job|null>(null);
  const [deletion, setDeletion] = useState<Job[] | null>(null);
  // Requests in flight, by transfer id ('batch' for bulk actions). Only the transfer being changed
  // waits; the rest of the queue stays usable.
  const pendingRef = useRef(new Set<string>());
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const begin = useCallback((key: string) => {
    if (pendingRef.current.has(key)) return false;
    pendingRef.current.add(key);
    setPending(new Set(pendingRef.current));
    return true;
  }, []);
  const end = useCallback((key: string) => {
    pendingRef.current.delete(key);
    setPending(new Set(pendingRef.current));
  }, []);
  const batchBusy = pending.has('batch');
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
    // Back to the row that was open, so keyboard users keep their place in the list.
    const id = detailJob?.id;
    requestAnimationFrame(() => {
      const cell = id
        ? document.querySelector<HTMLButtonElement>('[data-job="' + CSS.escape(id) + '"] .file-cell')
        : null;
      // If that row is folded or scrolled out of the rendered window, the list's tab stop takes focus.
      (
        cell ??
        dockButton.current ??
        document.querySelector<HTMLElement>('main.downloads [role="row"] .file-cell[tabindex="0"]')
      )?.focus({ preventScroll: true });
    });
  }
  function notify(message: string) {
    setSnack(message);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setSnack(''), 4500);
  }
  // Drops are taken only on Downloads with nothing in front of it; text fields keep their own drops.
  const dropReady = downloadsShown && !modal && !palette && !deletion && !limitJob;
  const takeDrop = useEffectEvent((data: DataTransfer) => {
    const files = [...data.files];
    if (files.length) {
      const torrents = files.filter((file) => isTorrentFile(file.name));
      if (!torrents.length) notify('FLUX adds links and .torrent files. To convert media, open Media Studio.');
      else if (torrents.length > 1) notify('Drop one .torrent file at a time.');
      else if (!canImport) notify('This engine cannot open .torrent files. Update FLUX and try again.');
      else {
        setDropped({ torrent: torrents[0] });
        setModal('add');
      }
      return;
    }
    const links = droppedLinks(data.getData('text/uri-list'), data.getData('text/plain'));
    if (!links.length) return notify('Nothing to add. Drop a link or a .torrent file.');
    setDropped({ links: links.join('\n') });
    setModal('add');
  });
  useEffect(() => {
    if (!dropReady) return;
    let depth = 0;
    const wanted = (event: DragEvent) =>
      !!event.dataTransfer &&
      offersCapture([...event.dataTransfer.types]) &&
      !(event.target instanceof Element && event.target.closest('input, textarea, [contenteditable="true"]'));
    const enter = (event: DragEvent) => {
      if (!wanted(event)) return;
      depth++;
      setDropping(true);
    };
    const over = (event: DragEvent) => {
      if (!wanted(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = 'copy';
    };
    const leave = (event: DragEvent) => {
      if (!event.dataTransfer || !offersCapture([...event.dataTransfer.types])) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDropping(false);
    };
    const drop = (event: DragEvent) => {
      depth = 0;
      setDropping(false);
      if (!wanted(event)) return;
      event.preventDefault();
      takeDrop(event.dataTransfer!);
    };
    const end = () => {
      depth = 0;
      setDropping(false);
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragover', over);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', drop);
    window.addEventListener('dragend', end);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragover', over);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', drop);
      window.removeEventListener('dragend', end);
      setDropping(false);
    };
  }, [dropReady]);
  /** Opens a finished file with its default app (the desktop app only; programs are refused). */
  function openJob(job: Job) {
    if (job.status !== 'completed' || !job.outputPath) {
      notify('Only finished transfers can be opened.');
      return;
    }
    void openFile(job.outputPath).catch((err) => notify(String(err)));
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
      const command = (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey;
      const key = e.key.toLowerCase();
      if (command && key === 'k') {
        e.preventDefault();
        setPalette(true);
      } else if (command && key === 'f') {
        e.preventDefault();
        setWorkspace('Downloads');
        requestAnimationFrame(() => search.current?.focus());
      } else if (command && key === 'n') {
        e.preventDefault();
        setModal('add');
      } else if (command && key === ',') {
        e.preventDefault();
        openSettings();
      } else if (command && key === '1') {
        e.preventDefault();
        setWorkspace('Downloads');
      } else if (command && key === '2') {
        e.preventDefault();
        openStudio();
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
  /** POST `/downloads/<id>/<verb>`, or `/downloads/<verb>` for queue-wide verbs (id null). */
  async function action(id: string | null, verb: string, method = 'POST', message?: string) {
    const key = id ?? verb;
    if (!begin(key)) {
      notify('Still working on that transfer.');
      return false;
    }
    try {
      await request(id === null ? '/downloads/' + verb : jobPath(id, verb), method);
      if (message) notify(message);
      return true;
    } catch (err) {
      notify((err as Error).message);
      return false;
    } finally {
      end(key);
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
        .sort((flowMode ? byGroup : (order: (a: Job, b: Job) => number) => order)(comparator<Job>(sort))),
    [jobs, view, fileType, status, query, sort, flowMode],
  );
  // With nothing picked, the inspector shows the first active transfer, and then stays
  // on it when it finishes instead of jumping to whichever transfer is active next.
  const [followed, setFollowed] = useState('');
  const detailJob =
    items.find((job) => job.id === detail) ??
    items.find((job) => job.id === followed) ??
    items.find(isActive) ??
    items[0];
  const fallbackId = detail ? '' : (detailJob?.id ?? '');
  useEffect(() => {
    if (fallbackId) setFollowed(fallbackId);
  }, [fallbackId]);
  const inspecting = paneOpen && !!detailJob;
  // A right-docked inspector would leave a window under 1000 px too little room for the list, so
  // there it sits at the bottom; the person's choice comes back when the window widens.
  const sideless = viewport.width < 1000;
  const placed: Dock = dock === 'right' && sideless ? 'bottom' : dock;
  // Directions B and D adapt: in a window under 1360 px an inspector on the right borrows the
  // sidebar's room (it becomes a rail) until the person opens the sidebar again or closes the
  // inspector. D also rails the sidebar under 1100 px and steps it aside under 720 px, so file
  // names keep their room.
  const crowded = (inspecting && placed === 'right' && viewport.width < 1360) || (direction === 'd' && viewport.width < 1100);
  const tight = direction === 'd' && viewport.width < 720;
  const [sidePinned, setSidePinned] = useState(false);
  if (sidePinned && !crowded && !tight) setSidePinned(false);
  const sideMode: 'open' | 'rail' | 'hidden' | undefined = !sided
    ? undefined
    : direction === 'd' && (sideHidden || (tight && !sidePinned))
      ? 'hidden'
      : sideCollapsed || (crowded && !sidePinned)
        ? 'rail'
        : 'open';
  const sideAuto = !sidePinned && ((sideMode === 'rail' && !sideCollapsed) || (sideMode === 'hidden' && !sideHidden));
  const railed = sideMode === 'rail';
  const toggleSide = () => {
    if (sideMode === 'hidden') {
      setSideHidden(false);
      if (tight) setSidePinned(true);
    } else if (sideAuto) setSidePinned(true);
    else {
      setSideCollapsed(!sideCollapsed);
      // Opening a sidebar the person had collapsed, in a window that would rail it anyway: open it.
      if (sideCollapsed && crowded) setSidePinned(true);
    }
  };
  // D protects file names: in a narrow list (an inspector beside it, or a small window) the table
  // sets aside Time left, then Speed. The inspector and Flow still show both, and the person's
  // column choices are not changed.
  const listWidth =
    viewport.width - (sideMode === 'open' ? 232 : sideMode === 'rail' ? 56 : 0) - (inspecting && placed === 'right' ? 352 : 0);
  const dropEta = direction === 'd' && listWidth < 1000;
  const dropSpeed = direction === 'd' && listWidth < 820;
  // One array per change, so memoized rows do not draw again on every render.
  const tableColumns = useMemo(
    () => visibleColumns.filter((k) => !((k === 'eta' && dropEta) || (k === 'speed' && dropSpeed))),
    [visibleColumns, dropEta, dropSpeed],
  );
  const selection = useQueueSelection(items, jobs);
  const { selected } = selection;
  const removable = selected.filter((j) => j.status !== 'converting');
  const actionLabels = {
    pause: 'paused',
    resume: 'resumed',
    retry: 'queued for retry',
    remove: 'removed',
  };
  async function batch(verb: TransferAction | 'remove', targets: Job[], fileIds: string[] = []) {
    if (!targets.length || !begin('batch')) return;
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
      end('batch');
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
      if (isTauri && menuJob.status === 'completed') {
        if (canOpen(menuJob)) menuActions.push({ label: 'Open', run: () => openJob(menuJob) });
        menuActions.push({
          label: 'Show in folder',
          run: () => void reveal(menuJob.outputPath).catch((e) => notify(String(e))),
        });
      }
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
          run: () =>
            void downloadAgain(menuJob).then(showAdded, (err) => notify((err as Error).message)),
        });
      if (menuJob.status === 'queued')
        menuActions.push({
          label: 'Download next',
          run: () => void action(menuJob.id, 'prioritize', 'POST', 'Moved to the front of the queue.'),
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
              void action(menuJob.id, verb);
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
            const { logs } = await request<{ logs: string[] }>(jobPath(menuJob.id, 'logs'));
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
    if (!downloadsShown || menu || event.defaultPrevented || document.querySelector('dialog[open]')) return;
    if (filters && event.key === 'Escape') return;
    if (
      inspecting &&
      event.key === 'Escape' &&
      ((event.target instanceof Element && event.target.closest('.transfer-pane, .xi')) ||
        (!selection.selecting && event.target !== search.current))
    ) {
      closePane();
      return;
    }
    if (
      event.target instanceof Element &&
      event.target.closest(
        'input:not([type="checkbox"]), textarea, select, .transfer-pane, .xi, [contenteditable="true"]',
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
      const step = event.key === 'ArrowDown' ? 1 : -1;
      // In C, rows in a folded group are skipped: the keys move only through what is on screen.
      const listed = (job: Job) => !flowMode || !folded.includes(groupOf(job));
      let index = clamp(at + step, 0, items.length - 1);
      while (index >= 0 && index < items.length && !listed(items[index])) index += step;
      if (index < 0 || index >= items.length) return;
      const next = items[index];
      // Shift+arrows select from the row where the range began to the new row, as in Finder.
      if (event.shiftKey) selection.extend(at >= 0 ? items[at].id : next.id, next.id);
      setDetail(next.id);
      // In a long queue the row may not be rendered yet: scroll to it, then focus it.
      if (flowMode) flowReveal.current?.(index);
      else rows.reveal(index);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          const cell = document.querySelector<HTMLButtonElement>(
            '[data-job="' + CSS.escape(next.id) + '"] .file-cell',
          );
          cell?.focus({ preventScroll: true });
          cell?.scrollIntoView({ block: 'nearest' });
        }),
      );
    } else if (
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      event.key.toLowerCase() === 'a' &&
      items.length
    ) {
      event.preventDefault();
      selection.selectAll(true);
    } else if (
      isTauri &&
      (event.ctrlKey || event.metaKey) &&
      !event.altKey &&
      !event.shiftKey &&
      event.key.toLowerCase() === 'o'
    ) {
      // ⌘O opens the focused row's file, or the current transfer's.
      const id =
        event.target instanceof Element ? event.target.closest<HTMLElement>('[data-job]')?.dataset.job : undefined;
      const job = jobs.find((j) => j.id === id) ?? detailJob;
      if (!job) return;
      event.preventDefault();
      openJob(job);
    } else if (event.key === 'Escape' && selection.selecting) {
      selection.setSelecting(false);
      selectButton.current?.focus({ preventScroll: true });
    } else if ((event.key === 'Delete' || event.key === 'Backspace') && removable.length) {
      event.preventDefault();
      setDeletion(removable);
    } else if (event.target instanceof Element && event.target.closest('[data-job]')) {
      // Keys on a focused row: Space pauses, resumes or retries it; ⌘⌫ asks to remove it.
      const id = event.target.closest<HTMLElement>('[data-job]')!.dataset.job;
      const job = jobs.find((j) => j.id === id);
      if (!job) return;
      const plain = !event.metaKey && !event.ctrlKey && !event.altKey && !event.shiftKey;
      if (event.key === ' ' && plain && !selection.selecting && event.target.closest('.file-cell')) {
        const verb = transferAction(job);
        event.preventDefault();
        if (verb) void action(job.id, verb);
      } else if (
        (event.metaKey || event.ctrlKey) &&
        (event.key === 'Backspace' || event.key === 'Delete') &&
        job.status !== 'converting'
      ) {
        event.preventDefault();
        setDeletion([job]);
      }
    }
  });
  useEffect(() => {
    const handle = (e: KeyboardEvent) => queueShortcut(e);
    window.addEventListener('keydown', handle);
    return () => window.removeEventListener('keydown', handle);
  }, []);
  const online = connection === 'Online';
  const announce = useAnnouncements(jobs, connection);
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
  // Rows get one stable callbacks object; it forwards to this render's handlers.
  const rowHandlers = useRef<RowEvents | null>(null);
  useLayoutEffect(() => {
    rowHandlers.current = {
      pick,
      inspect,
      show: (id) => showJob(id, paneTab),
      menu: openMenu,
      action: (id, verb) => void action(id, verb),
      reveal: (job) => void reveal(job.outputPath).catch((err) => notify(String(err))),
      open: (job) => openJob(job),
      toggle: (id, checked, shift) => selection.toggle(id, checked, shift),
    };
  });
  const rowEvents = useMemo<RowEvents>(
    () => ({
      pick: (job, e) => rowHandlers.current!.pick(job, e),
      inspect: (id, button, keyboard) => rowHandlers.current!.inspect(id, button, keyboard),
      show: (id) => rowHandlers.current!.show(id),
      menu: (job, x, y) => rowHandlers.current!.menu(job, x, y),
      action: (id, verb) => rowHandlers.current!.action(id, verb),
      reveal: (job) => rowHandlers.current!.reveal(job),
      open: (job) => rowHandlers.current!.open(job),
      toggle: (id, checked, shift) => rowHandlers.current!.toggle(id, checked, shift),
    }),
    [],
  );
  const rows = useVirtualRows(queueViewport, flowMode ? 0 : items.length, rowHeight);
  // The list has one tab stop: the current row when it is rendered, else the first rendered row.
  const detailIndex = detailJob ? items.indexOf(detailJob) : -1;
  const tabStop =
    detailIndex >= rows.start && detailIndex < rows.end ? detailJob!.id : items[rows.start]?.id;
  useEffect(() => {
    if (!revealId) return;
    const index = items.findIndex((job) => job.id === revealId);
    setRevealId('');
    if (index < 0) return;
    const focus = () =>
      document
        .querySelector<HTMLButtonElement>('[data-job="' + CSS.escape(revealId) + '"] .file-cell')
        ?.focus({ preventScroll: true });
    if (flowMode) {
      // Flow lays rows out in groups: unfold the row's group, then scroll once the layout has it.
      const group = groupOf(items[index]);
      if (folded.includes(group)) setFolded(folded.filter((g) => g !== group));
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          flowReveal.current?.(index);
          requestAnimationFrame(focus);
        }),
      );
      return;
    }
    rows.reveal(index);
    requestAnimationFrame(() => requestAnimationFrame(focus));
  }, [revealId, items, rows, flowMode, folded, setFolded]);
  // D: after a switch between Flow and Table, the current transfer is scrolled back into view.
  const shownPresentation = useRef(presentation);
  useEffect(() => {
    if (shownPresentation.current === presentation) return;
    shownPresentation.current = presentation;
    const index = detailJob ? items.indexOf(detailJob) : -1;
    if (index < 0) return;
    requestAnimationFrame(() => (flowMode ? flowReveal.current?.(index) : rows.reveal(index)));
  }, [presentation, detailJob, items, flowMode, rows]);

  /** What FLUX Command and the menu bar act through: the same functions as the toolbar. */
  function commandContext(): CommandContext {
    return {
      jobs,
      workspace,
      theme,
      layout,
      views: navigation,
      viewCounts: Object.fromEntries(
        navigation.map((name) => [name, jobs.filter((j) => matchesView(j, name)).length]),
      ),
      canReveal: isTauri,
      newDownload: () => setModal('add'),
      open: (dialog) => setModal(dialog),
      openSettings,
      goDownloads: () => setWorkspace('Downloads'),
      goStudio: () => openStudio(),
      focusSearch: () => {
        setWorkspace('Downloads');
        requestAnimationFrame(() => search.current?.focus());
      },
      showView: (target) => {
        setWorkspace('Downloads');
        showView(target);
      },
      setTheme,
      change,
      pauseAll: () => void action(null, 'pause-all', 'POST', 'Queue paused.'),
      resumeAll: () => void action(null, 'resume-all', 'POST', 'Paused downloads resumed.'),
      retry: (targets) => void batch('retry', targets),
      selectTransfers: () => {
        setWorkspace('Downloads');
        selection.setSelecting(true);
      },
      showTransfer: (job) => {
        showAdded(job.id);
        setRevealId(job.id);
      },
      act: (job, verb) => void action(job.id, verb),
      reveal: (job) => void reveal(job.outputPath).catch((err) => notify(String(err))),
    };
  }
  // The macOS menu bar: its items are FLUX Command entries, plus Open, Show in Finder,
  // Select All and FLUX Command itself.
  useNativeMenu(
    () => {
      const actions = queueActions(jobs);
      const current = downloadsShown && isTauri && detailJob?.status === 'completed' ? detailJob : undefined;
      return {
        blocked: Boolean(modal || palette || deletion || limitJob),
        workspace,
        theme,
        density: densityOf(layout),
        graphs: layout.graphsOpen,
        pane: layout.paneOpen,
        transfers: jobs.length,
        pausable: actions.pausable,
        resumable: actions.resumable,
        failed: actions.failed.length,
        open: !!current && canOpen(current),
        reveal: !!current?.outputPath,
      };
    },
    (id) => {
      if (id === 'select-all') {
        // Text fields keep their own Select All; elsewhere it selects every listed transfer.
        const field = document.activeElement;
        if (
          (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) &&
          field.matches('textarea, input:not([type="checkbox"]):not([type="radio"]):not([type="range"])')
        )
          field.select();
        else if (downloadsShown && !document.querySelector('dialog[open]') && items.length) selection.selectAll(true);
        return;
      }
      if (document.querySelector('dialog[open]')) return;
      if (id === 'command') setPalette(true);
      else if (id === 'open' && detailJob) openJob(detailJob);
      else if (id === 'reveal' && detailJob?.outputPath)
        void reveal(detailJob.outputPath).catch((err) => notify(String(err)));
      else buildCommands(commandContext()).find((command) => command.id === id)?.run();
    },
  );
  const emptyState = (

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
  );
  return (
    <DirectionContext value={direction}>
    <div
      className={
        'shell' + (studio ? ' studio-shell' : '') + (downloadsShown && inspecting ? ' inspecting' : '')
      }
      data-direction={explore ? direction : undefined}
      data-dock={explore && downloadsShown && inspecting ? placed : undefined}
      data-side={sideMode}
      data-presentation={direction === 'd' ? presentation : undefined}
      style={
        {
          '--pane-height': paneHeight + 'px',
          '--queue-row-height': rowHeight + 'px',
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
          {sided && downloadsShown && (
            <button
              ref={sideToggle}
              className="xb-toggle"
              aria-label={sideMode === 'open' ? 'Collapse sidebar' : 'Show sidebar'}
              aria-expanded={sideMode === 'open'}
              title={sideMode === 'open' ? 'Collapse sidebar' : 'Show sidebar'}
              onClick={toggleSide}
            >
              <PanelLeft size={16} />
            </button>
          )}
          <div className="app-identity" data-tauri-drag-region={isMacDesktop || undefined}>
            <FluxMark size={18} />
            <FluxWordmark height={10} />
          </div>
          <nav className="workspace-switch" aria-label="Workspaces">
            <button
              aria-current={downloadsShown ? 'page' : undefined}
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
          {downloadsShown && (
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
                <kbd>{mac ? '⌘F' : 'Ctrl F'}</kbd>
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
              aria-label="Command palette"
              title={'Command palette (' + (mac ? '⌘K' : 'Ctrl+K') + ')'}
              onClick={() => setPalette(true)}
            >
              <Command size={16} />
            </button>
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
            <button
              aria-label="Settings"
              title="Settings"
              aria-current={workspace === 'Settings' ? 'page' : undefined}
              onClick={() => openSettings()}
            >
              <Settings2 size={16} />
            </button>
          </div>
        </div>
      </header>
      {direction === 'c' && downloadsShown && (
        <PulseStrip
          jobs={jobs}
          online={online}
          expanded={layout.graphsOpen}
          expand={() => change({ graphsOpen: !layout.graphsOpen })}
        />
      )}
      <main className="downloads" hidden={!downloadsShown}>
        {sided && sideMode !== 'hidden' && (
          <Sidebar
            variant={direction === 'd' ? 'd' : 'b'}
            hide={
              direction === 'd'
                ? () => {
                    setSideHidden(true);
                    requestAnimationFrame(() => sideToggle.current?.focus());
                  }
                : undefined
            }
            collapsed={railed}
            views={navigation}
            counts={viewCounts}
            view={view}
            select={select}
            types={categories}
            typeCounts={typeCounts}
            fileType={fileType}
            setFileType={setFileType}
            jobs={jobs}
            online={online}
            expanded={layout.graphsOpen}
            expand={() => change({ graphsOpen: !layout.graphsOpen })}
          />
        )}
        {dropping && (
          <div className="drop-hint" aria-hidden="true">
            <ArrowDownToLine size={20} />
            <strong>Drop to add</strong>
            <span>Links and .torrent files open in New download</span>
          </div>
        )}
        <div className="downloads-column">
          <h1 className="sr">Downloads</h1>
          {direction === 'd' && (
            <PulseStrip
              variant="d"
              jobs={jobs}
              online={online}
              expanded={layout.graphsOpen}
              expand={() => change({ graphsOpen: !layout.graphsOpen })}
            />
          )}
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
              {sided && (
                <h2 className="xb-title">
                  {view === 'All transfers' ? 'All transfers' : view}
                  {fileType !== 'all' && <span className="xb-title-type"> · {categoryNames[fileType] || fileType}</span>}
                  <span className="xb-title-count">{items.length}</span>
                </h2>
              )}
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
                  <strong aria-live="polite">
                    {selected.length} selected
                    {selection.hidden > 0 && (
                      <span className="selection-hidden" title="Selected transfers the current search or filter hides. Actions here apply only to the visible ones.">
                        {' '}· {selection.hidden} hidden
                      </span>
                    )}
                  </strong>
                  <div className="selection-actions">
                    {(['pause', 'resume', 'retry'] as const).map((verb) => {
                      const count = selected.filter((j) => transferAction(j) === verb).length;
                      if (!count) return null;
                      const Icon = verb === 'pause' ? Pause : verb === 'resume' ? Play : RotateCw;
                      return (
                        <button
                          className="tool-btn"
                          key={verb}
                          disabled={batchBusy}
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
                      disabled={batchBusy || !removable.length}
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
                        disabled={batchBusy || !targets.length}
                        aria-label={label}
                        title={label + ' (' + targets.length + ')'}
                        onClick={() => {
                          if (fullQueue && verb !== 'retry')
                            void action(
                              null,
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
                    className={'tool-btn square' + (filters || status !== 'any' || !sameSort(sort, defaultSort) ? ' engaged' : '')}
                    title="Filter and sort"
                    aria-label="Filter and sort"
                    aria-expanded={filters}
                    onClick={() => setFilters(!filters)}
                  >
                    <SlidersHorizontal size={15} />
                  </button>
                </div>
              )}
              {direction === 'd' && (
                <div className="xd-present" role="group" aria-label="Presentation">
                  {(['flow', 'table'] as const).map((p) => {
                    const Icon = p === 'flow' ? ListTree : Rows3;
                    return (
                      <button
                        key={p}
                        aria-pressed={presentation === p}
                        title={p === 'flow' ? 'Group transfers by what they need' : 'Sortable table with columns'}
                        onClick={() => setPresentation(p)}
                      >
                        <Icon size={14} strokeWidth={1.8} aria-hidden="true" />
                        {p === 'flow' ? 'Flow' : 'Table'}
                      </button>
                    );
                  })}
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
                  <select value={sortValue(sort)} onChange={(e) => setSort(parseSort(e.target.value))}>
                    {(menuSorts.some((s) => sameSort(s, sort)) ? menuSorts : [...menuSorts, sort]).map((s) => (
                      <option value={sortValue(s)} key={sortValue(s)}>
                        {sortName(s)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            )}
            {flowMode ? (
              <div
                ref={queueViewport}
                className="queue-scroll xf-scroll"
                role={items.length ? 'grid' : 'region'}
                aria-label="Transfers"
                aria-rowcount={items.length || undefined}
                aria-multiselectable={items.length && selection.selecting ? true : undefined}
                tabIndex={-1}
              >
                {items.length > 0 && (
                  <Flow
                    items={items}
                    density={(densityOf(layout) === 'custom' ? 'balanced' : densityOf(layout)) as FlowDensity}
                    scrollRef={queueViewport}
                    revealRef={flowReveal}
                    events={rowEvents}
                    currentId={inspecting ? detailJob?.id : undefined}
                    tabStop={detailJob && items.includes(detailJob) ? detailJob.id : items[0]?.id}
                    selecting={selection.selecting}
                    selectedIds={selection.ids ?? null}
                    pending={pending}
                    batchBusy={batchBusy}
                    menuId={menu?.id}
                    folded={folded}
                    fold={(group) => setFolded(folded.includes(group) ? folded.filter((g) => g !== group) : [...folded, group])}
                    retryAll={(targets) => void batch('retry', targets)}
                  />
                )}
                {!items.length && emptyState}
              </div>
            ) : (
              <QueueTable
                scrollRef={queueViewport}
                layout={layout}
                change={change}
                visible={tableColumns}
                narrow={narrow}
                compact={compact}
                rowCount={items.length}
                selecting={selection.selecting}
                sort={sort}
                setSort={setSort}
                fileHeading={
                  <>
                    {selection.selecting ? (
                      <label>
                        <input
                          type="checkbox"
                          aria-label="Select all visible transfers"
                          disabled={batchBusy}
                          checked={selection.all}
                          ref={(el) => {
                            if (el) el.indeterminate = selected.length > 0 && !selection.all;
                          }}
                          onChange={(e) => selection.selectAll(e.currentTarget.checked)}
                        />
                        Select all
                      </label>
                    ) : (
                      <SortButton column="name" sort={sort} setSort={setSort} />
                    )}
                    {items.length > 0 && !selection.selecting && (
                      <button
                        ref={selectButton}
                        className="selection-toggle"
                        title={'Select transfers (or ' + (mac ? '⌘' : 'Ctrl') + '-click rows)'}
                        disabled={batchBusy}
                        onClick={() => selection.setSelecting(true)}
                      >
                        Select
                      </button>
                    )}
                  </>
                }
              >
                {rows.before > 0 && <div className="row-spacer" aria-hidden="true" style={{ height: rows.before }} />}
                {items.slice(rows.start, rows.end).map((job, i) => (
                  <QueueRow
                    key={job.id}
                    index={rows.start + i}
                    tabbable={job.id === tabStop}
                    job={job}
                    columns={tableColumns}
                    thumbnails={layout.thumbnails}
                    contextual={direction === 'a' || direction === 'b' || direction === 'd'}
                    hidden={layout.hiddenColumns}
                    selecting={selection.selecting}
                    selected={!!selection.ids?.has(job.id)}
                    current={detailJob?.id === job.id && (inspecting || detail === job.id)}
                    inspecting={inspecting}
                    expanded={inspecting && detailJob?.id === job.id}
                    menuOpen={menu?.id === job.id}
                    pendingRow={pending.has(job.id)}
                    batchBusy={batchBusy}
                    events={rowEvents}
                  />
                ))}
                {rows.after > 0 && <div className="row-spacer" aria-hidden="true" style={{ height: rows.after }} />}
                {!items.length && emptyState}
              </QueueTable>
            )}
          </section>
          {explore ? null : inspecting ? (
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
                aria-describedby="dock-hint"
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
                    <ChevronUp size={15} aria-hidden="true" />
                  </>
                )}
              </button>
              <span className="sr" id="dock-hint">
                Opens the activity pane
              </span>
            </section>
          )}
        </div>
        {explore && inspecting && (
          <Inspector
            key={detailJob.id}
            job={detailJob}
            online={online}
            dock={placed}
            narrow={sideless}
            setDock={setDock}
            close={closePane}
            act={(verb) => void action(detailJob.id, verb)}
            remove={() => setDeletion([detailJob])}
            studio={(job) => openStudio(job)}
            added={showAdded}
            notify={notify}
          />
        )}
      </main>
      {studioVisited && (
        <MediaStudio
          direction={direction}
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
      {workspace === 'Settings' && (
        <SettingsPage
          section={settingsSection}
          setSection={setSettingsSection}
          config={config}
          setConfig={setConfig}
          tor={tor}
          theme={theme}
          setTheme={setTheme}
          layout={layout}
          change={change}
          open={setModal}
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
            setDropped(null);
          }}
          notify={notify}
          tor={tor}
          torDefault={config?.torDefault ?? false}
          canImport={canImport}
          dropped={dropped}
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
      {modal === 'extension' && <Integration close={() => setModal(null)} />}
      {modal === 'about' && <AboutDialog close={() => setModal(null)} />}
      {palette && (
        <CommandPalette
          commands={buildCommands(commandContext())}
          find={(query) => findTransfers(commandContext(), query)}
          close={() => setPalette(false)}
        />
      )}
      <PairingPrompt notify={notify} />
      {reviewEnabled && <DirectionSwitcher direction={direction} choose={setDirection} />}
      <footer className="statusbar" aria-label="Status bar">
        <span className="engine-state">
          <i className={'engine-dot' + (online ? ' on' : '')} />
          Engine {connection.toLowerCase()}
        </span>
        {layout.showTor && (
          <button
            className="tor-state"
            onClick={() => openSettings('Privacy')}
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
        {direction === 'a' && downloadsShown && <PulseInline jobs={jobs} online={online} />}
        {online && (
          <span className="rate" title="Total download speed">
            <ArrowDown size={12} aria-hidden="true" className={net.down > 0 ? 'live-down' : undefined} />
            <span className="sr">Download </span>
            {speed(net.down)}
          </span>
        )}
        {online && net.up !== null && (
          <span className="rate" title="Total torrent upload speed">
            <ArrowUp size={12} aria-hidden="true" className={net.up > 0 ? 'live-up' : undefined} />
            <span className="sr">Upload </span>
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
        {downloadsShown && (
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
          busy={batchBusy}
          close={() => {
            if (!batchBusy) setDeletion(null);
          }}
          confirm={(fileIds) => batch('remove', deletion, fileIds)}
        />
      )}
      {/* Always mounted, so readers register them before anything is announced. */}
      <div className="sr" role="status" aria-live="polite">
        {announce.polite}
      </div>
      <div className="sr" role="alert">
        {announce.urgent}
      </div>
      {snack && (
        <div className="toast" role="status">
          {snack}
          <button aria-label="Dismiss message" onClick={() => setSnack('')}>
            <X size={15} />
          </button>
        </div>
      )}
    </div>
    </DirectionContext>
  );
}
export default App;
