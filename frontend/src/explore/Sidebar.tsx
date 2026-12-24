// Direction B (design review): an optional sidebar for views and file types. It collapses to an
// icon rail; the Pulse meter sits at its foot. Collections are not offered because the engine
// has no collections to show.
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
  Activity as ActivityIcon,
  type LucideIcon,
} from 'lucide-react';
import { categoryNames } from '../downloads';
import type { Job } from '../downloads';
import { PulseMeter } from './Pulse';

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
  collapsed,
  views,
  counts,
  view,
  select,
  types,
  typeCounts,
  fileType,
  setFileType,
  jobs,
  online,
  expanded,
  expand,
}: {
  collapsed: boolean;
  views: string[];
  counts: Record<string, number>;
  view: string;
  select: (view: string) => void;
  types: string[];
  typeCounts: Map<string, number>;
  fileType: string;
  setFileType: (type: string) => void;
  jobs: Job[];
  online: boolean;
  expanded: boolean;
  expand: () => void;
}) {
  const present = types.filter((name) => typeCounts.get(name));
  return (
    <nav className={'xb-side' + (collapsed ? ' collapsed' : '')} aria-label="Transfers and file types">
      <div className="xb-side-scroll">
        <h2 className="xb-group">Transfers</h2>
        {views.map((name) => {
          const Icon = viewIcons[name] ?? Layers;
          return (
            <button
              key={name}
              className={'xb-item' + (name === 'Failed' && counts[name] ? ' alert' : '')}
              aria-current={view === name ? 'page' : undefined}
              title={collapsed ? name + ' (' + counts[name] + ')' : undefined}
              onClick={() => select(name)}
            >
              <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
              <span className="xb-label">{name === 'All transfers' ? 'All transfers' : name}</span>
              <span className="xb-count">{counts[name] || ''}</span>
            </button>
          );
        })}
        {present.length > 0 && <h2 className="xb-group">File types</h2>}
        {present.map((name) => {
            const Icon = typeIcons[name] ?? File;
            const label = categoryNames[name] || name;
            return (
              <button
                key={name}
                className="xb-item"
                aria-pressed={fileType === name}
                title={collapsed ? label + ' (' + typeCounts.get(name) + ')' : undefined}
                onClick={() => setFileType(fileType === name ? 'all' : name)}
              >
                <Icon size={16} strokeWidth={1.7} aria-hidden="true" />
                <span className="xb-label">{label}</span>
                <span className="xb-count">{typeCounts.get(name)}</span>
              </button>
            );
          })}
      </div>
      {!collapsed && <PulseMeter jobs={jobs} online={online} expanded={expanded} expand={expand} />}
    </nav>
  );
}
