// The sidebar: the transfer views, then the file types in the queue. It collapses to an icon rail
// and can be hidden; all three are widths of one element, so a change can turn back halfway. Its foot shows the engine's state (the Pulse strip carries the rate) and a
// control that hides the sidebar. Collections are not offered because the engine has no
// collections to show.
import {
  AlertCircle,
  Archive,
  AudioLines,
  CheckCircle2,
  Clock3,
  File,
  FileText,
  Film,
  Image,
  Layers,
  Magnet,
  PauseCircle,
  PanelLeftClose,
  Activity as ActivityIcon,
  type LucideIcon,
} from 'lucide-react';
import { categoryNames } from './downloads';

const viewIcons: Record<string, LucideIcon> = {
  'All transfers': Layers,
  Active: ActivityIcon,
  Queued: Clock3,
  Paused: PauseCircle,
  Completed: CheckCircle2,
  Failed: AlertCircle,
};
const typeIcons: Record<string, LucideIcon> = {
  Videos: Film,
  Audio: AudioLines,
  Images: Image,
  Documents: FileText,
  Archives: Archive,
  Torrents: Magnet,
  Files: File,
};

export function Sidebar({
  mode,
  views,
  counts,
  view,
  select,
  types,
  typeCounts,
  fileType,
  setFileType,
  online,
  hide,
}: {
  mode: 'open' | 'rail' | 'hidden';
  views: string[];
  counts: Record<string, number>;
  view: string;
  select: (view: string) => void;
  types: string[];
  typeCounts: Map<string, number>;
  fileType: string;
  setFileType: (type: string) => void;
  online: boolean;
  /** Hides the sidebar; the title bar's sidebar button brings it back. */
  hide: () => void;
}) {
  const present = types.filter((name) => typeCounts.get(name));
  const collapsed = mode !== 'open';
  return (
    <nav
      className={'sidebar' + (collapsed ? ' collapsed' : '') + (mode === 'hidden' ? ' gone' : '')}
      aria-label="Transfers and file types"
      inert={mode === 'hidden'}
    >
      <div className="sidebar-scroll">
        <h2 className="sidebar-group">Transfers</h2>
        {views.map((name) => {
          const Icon = viewIcons[name] ?? Layers;
          return (
            <button
              key={name}
              className={'sidebar-item' + (name === 'Failed' && counts[name] ? ' alert' : '')}
              aria-current={view === name ? 'page' : undefined}
              title={collapsed ? name + ' (' + counts[name] + ')' : undefined}
              onClick={() => select(name)}
            >
              <Icon size={16} aria-hidden="true" />
              <span className="sidebar-label">{name === 'All transfers' ? 'All transfers' : name}</span>
              <span className="sidebar-count num">{counts[name] || ''}</span>
            </button>
          );
        })}
        {present.length > 0 && <h2 className="sidebar-group">Library</h2>}
        {present.map((name) => {
            const Icon = typeIcons[name] ?? File;
            const label = categoryNames[name] || name;
            return (
              <button
                key={name}
                className="sidebar-item"
                aria-pressed={fileType === name}
                title={collapsed ? label + ' (' + typeCounts.get(name) + ')' : undefined}
                onClick={() => setFileType(fileType === name ? 'all' : name)}
              >
                <Icon size={16} aria-hidden="true" />
                <span className="sidebar-label">{label}</span>
                <span className="sidebar-count num">{typeCounts.get(name)}</span>
              </button>
            );
          })}
      </div>
      <div className="sidebar-foot">
        <span className="sidebar-engine" role="status" title={online ? 'Engine online' : 'Engine offline'}>
          <span className="sidebar-slot" aria-hidden="true">
            <i className={'engine-dot' + (online ? ' on' : '')} />
          </span>
          <span className="sidebar-label">{online ? 'Engine online' : 'Engine offline'}</span>
        </span>
        <button className="sidebar-hide" onClick={hide} aria-label="Hide sidebar" title="Hide sidebar">
          <PanelLeftClose size={16} aria-hidden="true" />
        </button>
      </div>
    </nav>
  );
}
