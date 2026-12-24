import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { Modal } from './Modal';
import { request } from './api';
import { demo } from './demo';
import { FluxMark, FluxWordmark } from './brand';
import { useShownDirection } from './explore/direction';
import { AboutD } from './explore/DialogsD';

type About = {
  engine: string;
  node: string;
  platform: string;
  tools: { aria2c: string | null; ytDlp: string | null; ffmpeg: string | null };
};

// Versions come from the running engine; nothing here is assumed.
export function AboutDialog({ close }: { close: () => void }) {
  const direction = useShownDirection();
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
  // Direction D (design review): the same readings, with a way to copy them for a report.
  if (direction === 'd') return <AboutD close={close} rows={rows} loaded={!!about} error={error} />;
  return (
    <Modal title="About FLUX" icon={<Info size={18} />} onClose={close} dismissable>
      <div className="about">
        <div className="about-lockup">
          <FluxMark size={44} />
          <FluxWordmark height={22} />
        </div>
        <p className="about-tagline">Control the flow.</p>
        <p className="about-version">Version {__FLUX_VERSION__}</p>
        {error ? (
          <p className="hint">Engine details are unavailable: {error}</p>
        ) : (
          <dl className="about-components">
            {rows.map(([name, value]) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>{about ? value || 'Not installed' : '…'}</dd>
              </div>
            ))}
          </dl>
        )}
        <p className="about-links">
          <a href="https://github.com/0xakikp/flux" target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
          <span aria-hidden="true">·</span>
          <span>Formerly Kelex</span>
        </p>
      </div>
    </Modal>
  );
}
