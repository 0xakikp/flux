import { useEffect, useState } from 'react';
import { Info } from 'lucide-react';
import { Modal } from './Modal';
import { isMacDesktop, openRepository, request } from './api';
import { demo } from './demo';
import { FluxMark, FluxWordmark } from './brand';
import { followRepository, repositoryUrl, versionsText } from './dialogModel';
import { automaticChecks, setAutomaticChecks, updateStatus } from './updates';
import type { useUpdates } from './useUpdates';

type About = {
  engine: string;
  node: string;
  platform: string;
  tools: { aria2c: string | null; ytDlp: string | null; ffmpeg: string | null };
};

// Updates, in builds that take them (updates.ts). The check goes out only when the button is
// pressed here, or once a day at launch after the person ticked the box.
function Updates({ state, check, install }: ReturnType<typeof useUpdates>) {
  const [automatic, setAutomatic] = useState(() => automaticChecks(localStorage));
  const busy = state.phase === 'checking' || state.phase === 'installing';
  return (
    <section className="about-updates" aria-labelledby="about-updates-label">
      <h3 className="about-label" id="about-updates-label">
        Updates
      </h3>
      <p className={state.phase === 'failed' ? 'about-update-status failed' : 'about-update-status'} role="status">
        {updateStatus(state, __FLUX_VERSION__) || 'FLUX checks GitHub for a newer release when you ask.'}
      </p>
      {(state.phase === 'found' || state.phase === 'installing') && (
        <p className="about-update-note">
          FLUX installs it only if its signature matches FLUX’s release key, then restarts. Running transfers stop first, and
          continue as Resume transfers at launch says.
        </p>
      )}
      <div className="about-update-actions">
        <label>
          <input
            type="checkbox"
            checked={automatic}
            onChange={(event) => {
              setAutomaticChecks(localStorage, event.target.checked);
              setAutomatic(event.target.checked);
            }}
          />
          Check once a day when FLUX opens
        </label>
        {state.phase === 'found' || state.phase === 'installing' ? (
          <button className="btn primary" type="button" disabled={busy} onClick={install}>
            Install and restart
          </button>
        ) : (
          <button className="btn" type="button" disabled={busy} onClick={check}>
            Check for updates
          </button>
        )}
      </div>
    </section>
  );
}

// Versions come from the running engine; nothing here is assumed. Copy versions puts them on the
// clipboard as plain lines for a report.
export function AboutDialog({ close, updates }: { close: () => void; updates: ReturnType<typeof useUpdates> }) {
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
      {updates.supported && <Updates {...updates} />}
      <footer>
        <span className="about-links">
          <a
            href={repositoryUrl}
            target="_blank"
            rel="noreferrer"
            onClick={(event) => followRepository(event, isMacDesktop, openRepository, setCopied)}
          >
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
