import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { Modal } from './Modal';
import { request } from './api';
import { demo } from './demo';
import { FluxMark, FluxWordmark } from './brand';
import { versionsText } from './dialogModel';

type About = {
  engine: string;
  node: string;
  platform: string;
  tools: { aria2c: string | null; ytDlp: string | null; ffmpeg: string | null };
};

// Versions come from the running engine; nothing here is assumed. Copy versions puts them on the
// clipboard as plain lines for a report.
export function AboutDialog({ close }: { close: () => void }) {
  const [about, setAbout] = useState<About | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    if (demo !== null) setError('demo mode does not run an engine.');
    else request<About>('/system/about').then(setAbout, (err: Error) => setError(err.message));
  }, []);
  const rows: [string, string | null | undefined][] = [
    ['FLUX Engine', about?.engine],
    ['aria2', about?.tools.aria2c],
    ['yt-dlp', about?.tools.ytDlp],
    ['FFmpeg', about?.tools.ffmpeg],
    ['Node.js', about?.node],
    ['Platform', about?.platform],
  ];
  const loaded = !!about;
  const [copied, setCopied] = useState('');
  return (
    <Modal title="About FLUX" icon={<Info size={20} />} onClose={close} dismissable className="dialog-about">
      <div className="about-lockup">
        <FluxMark size={40} />
        <div>
          <FluxWordmark height={18} />
          <p>Control the flow.</p>
        </div>
        <span className="about-version">
          <small>Version</small>
          {__FLUX_VERSION__}
        </span>
      </div>
      <h3 className="about-label">Components</h3>
      {error ? (
        <p className="about-unavailable">Engine details are unavailable: {error}</p>
      ) : (
        <dl className="about-components">
          {rows.map(([name, value]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd className={loaded && !value ? 'missing' : undefined}>{loaded ? value || 'Not installed' : '…'}</dd>
            </div>
          ))}
        </dl>
      )}
      <footer>
        <span className="about-links">
          <a href="https://github.com/0xakikp/flux" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
          <span aria-hidden="true">·</span>
          <span>Formerly Kelex</span>
        </span>
        <span className="about-copied" role="status">
          {copied}
        </span>
        {loaded && !error && (
          <button
            className="btn"
            type="button"
            onClick={() =>
              navigator.clipboard.writeText(versionsText(__FLUX_VERSION__, rows)).then(
                () => setCopied('Copied'),
                (err: Error) => setCopied('Could not copy: ' + err.message),
              )
            }
          >
            Copy versions
          </button>
        )}
        <button className="btn primary" type="button" data-autofocus onClick={close}>
          Done
        </button>
      </footer>
    </Modal>
  );
}
