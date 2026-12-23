// Browser extensions cannot read the engine token, so they ask to pair. The request shows here
// with a code the extension also shows; only the user can approve it. See backend/src/utils/auth.ts.
import { useCallback, useEffect, useState } from 'react';
import { Puzzle, X } from 'lucide-react';
import { request } from './api';
import { demo } from './demo';
import { Modal } from './Dialogs';

export interface PairingRequest {
  id: string;
  name: string;
  origin: string;
  code: string;
  expiresAt: number;
}

export interface ConnectedClient {
  id: string;
  name: string;
  origin?: string;
  createdAt: string;
  lastSeen?: string;
}

export const pairingEvent = 'flux:pair-request';

export function PairingPrompt({ notify }: { notify: (message: string) => void }) {
  const [waiting, setWaiting] = useState<PairingRequest[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (demo !== null) return;
    let live = true;
    request<{ pending: PairingRequest[] }>('/clients')
      .then((data) => live && setWaiting(data.pending))
      .catch(() => {});
    const add = (event: Event) => {
      const next = (event as CustomEvent<PairingRequest>).detail;
      setWaiting((list) => [...list.filter((p) => p.id !== next.id), next]);
    };
    window.addEventListener(pairingEvent, add);
    const timer = setInterval(() => setWaiting((list) => list.filter((p) => p.expiresAt > Date.now())), 5000);
    return () => {
      live = false;
      window.removeEventListener(pairingEvent, add);
      clearInterval(timer);
    };
  }, []);
  const current = waiting[0];
  const decide = useCallback(
    async (allow: boolean) => {
      if (!current) return;
      setBusy(true);
      setError('');
      try {
        await request('/clients/pending/' + encodeURIComponent(current.id) + '/' + (allow ? 'approve' : 'deny'), 'POST');
        if (allow) notify(current.name + ' can now send links to FLUX.');
      } catch (err) {
        if (allow) setError((err as Error).message);
      } finally {
        setBusy(false);
        setWaiting((list) => list.filter((p) => p.id !== current.id));
      }
    },
    [current, notify],
  );
  if (!current) return null;
  return (
    <Modal key={current.id} title="Connect a browser?" icon={<Puzzle size={21} />} onClose={() => void decide(false)}>
      <p className="dialog-intro">
        <b>{current.name}</b> asks to send links to FLUX.
      </p>
      <div className="pair-code" aria-label={'Connection code ' + current.code}>
        {current.code}
      </div>
      <p className="hint">
        Allow it only if your extension shows this code. It will be able to add downloads and pause, resume or retry
        them. It cannot open your files, change settings or read saved logins.
      </p>
      <p className="hint pair-origin">{current.origin}</p>
      {error && (
        <p className="form-error" role="alert">
          {error}
        </p>
      )}
      <footer>
        <button className="btn" type="button" disabled={busy} onClick={() => void decide(false)}>
          Don’t allow
        </button>
        <button className="btn primary" type="button" disabled={busy} onClick={() => void decide(true)}>
          Allow
        </button>
      </footer>
    </Modal>
  );
}

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

export function ConnectedBrowsers() {
  const [clients, setClients] = useState<ConnectedClient[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    if (demo !== null) return setClients([]);
    request<{ clients: ConnectedClient[] }>('/clients')
      .then((data) => setClients(data.clients))
      .catch((err) => setError((err as Error).message));
  }, []);
  useEffect(load, [load]);
  useEffect(() => {
    window.addEventListener(pairingEvent, load);
    return () => window.removeEventListener(pairingEvent, load);
  }, [load]);
  return (
    <section className="connected" aria-labelledby="connected-heading">
      <h3 id="connected-heading">Connected browsers</h3>
      {clients?.length === 0 && <p className="hint">None yet. Choose Connect to FLUX in the extension.</p>}
      {clients?.map((c) => (
        <div className="option-line" key={c.id}>
          <span>
            {c.name}
            <small className="hint">
              {' · '}
              {c.lastSeen ? 'last used ' + day.format(new Date(c.lastSeen)) : 'added ' + day.format(new Date(c.createdAt))}
            </small>
          </span>
          <button
            type="button"
            className="btn small"
            aria-label={'Disconnect ' + c.name}
            onClick={async () => {
              try {
                await request('/clients/' + encodeURIComponent(c.id), 'DELETE');
                load();
              } catch (err) {
                setError((err as Error).message);
              }
            }}
          >
            <X size={14} />
            Disconnect
          </button>
        </div>
      ))}
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}
