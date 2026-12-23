import { useState } from 'react';
import { Archive, File, FileImage, FileText, Film, Magnet, AudioLines } from 'lucide-react';
import { mediaUrl } from './api';
import { kind, type Job } from './downloads';

const covers = {
  Videos: [Film, 'VIDEO', 'violet'],
  Images: [FileImage, 'IMAGE', 'peach'],
  Archives: [Archive, 'ARCHIVE', 'amber'],
  Audio: [AudioLines, 'AUDIO', 'pink'],
  Documents: [FileText, 'DOC', 'blue'],
  Torrents: [Magnet, 'P2P', 'teal'],
  Files: [File, 'FILE', 'slate'],
} as const;

// The queue's compact glyph: a single tinted icon, no tile.
export function FileIcon({ job }: { job: Job }) {
  const [Icon, , tint] = covers[kind(job)];
  return (
    <span className={'file-icon ' + tint} aria-hidden="true">
      <Icon size={15} strokeWidth={1.75} />
    </span>
  );
}

export default function FilePreview({ job, large = false }: { job: Job; large?: boolean }) {
  const category = kind(job);
  const [Icon, fallback, tint] = covers[category];
  const [failedSource, setFailedSource] = useState('');
  const ext = job.filename.match(/\.([a-z0-9]{1,5})$/i)?.[1].toUpperCase() || fallback;
  const hasImage = job.status === 'completed' && (category === 'Videos' || category === 'Images');
  const source =
    mediaUrl('/api/v1/files/thumbnail/' + encodeURIComponent(job.id)) +
    '&v=' +
    encodeURIComponent(job.completedAt || job.createdAt) +
    (job.thumbnailPath ? '&ready=1' : '');
  return (
    <span className={'file-preview ' + tint + (large ? ' large' : '')} aria-hidden="true">
      <span className="file-stamp">
        <Icon size={17} strokeWidth={1.6} />
        <small>{ext}</small>
      </span>
      {hasImage && failedSource !== source && (
        <img
          src={source}
          alt=""
          loading={large ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setFailedSource(source)}
        />
      )}
    </span>
  );
}
