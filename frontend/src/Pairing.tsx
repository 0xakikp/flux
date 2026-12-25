// Browser extensions cannot read the engine token, so they ask to pair. The request shows here
// with a code the extension also shows; only the user can allow it, and it expires at the time
// the engine set. See backend/src/utils/auth.ts. The setup dialog (Dialogs.tsx) answers requests
// in place while it is open; otherwise "Connect a browser?" opens on its own.
import { useEffect, useId, useRef, useState } from 'react';
import { Puzzle, X } from 'lucide-react';
import { request } from './api';
import { Modal } from './Modal';
import { countdown } from './pairingModel';
import { dismiss, refreshPairing, usePairing, type PairingRequest } from './pairingStore';
import { useNow } from './useNow';

/**
 * One request: the code to compare with the extension's, the time left on the engine's clock,
 * and Allow or Deny. Allowing hands the extension a token scoped to adding and controlling
 * transfers; the engine does that, not this view.
 */
export function PairingDecision({
  pairing,
  notify,
  inDialog = false,
}: {
  pairing: PairingRequest;
  notify: (message: string) => void;
  /** The whole of "Connect a browser?": Allow or Deny sit in the dialog's footer and take focus. */
  inDialog?: boolean;
}) {
  const now = useNow(true);
  const ids = useId();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const expired = now >= pairing.expiresAt || !!error;
  // When the request expires under the keyboard, focus moves to Dismiss rather than to the page.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!expired) return;
    const at = document.activeElement;
    if (!at || at === document.body || box.current?.parentElement?.contains(at))
      box.current?.parentElement?.querySelector<HTMLButtonElement>('.pair-dismiss')?.focus();
  }, [expired]);
  async function decide(allow: boolean) {
    if (expired) return dismiss(pairing.id);
    setBusy(true);
    try {
      await request('/clients/pending/' + encodeURIComponent(pairing.id) + '/' + (allow ? 'approve' : 'deny'), 'POST');
      dismiss(pairing.id);
      if (allow) notify(pairing.name + ' can now send links to FLUX.');
      void refreshPairing();
    } catch (err) {
      // A denial that fails changes nothing: the request expires on its own. A failed approval
      // says why (usually that the request expired) and stays until it is dismissed.
      if (allow) setError((err as Error).message);
      else dismiss(pairing.id);
    } finally {
      setBusy(false);
    }
  }
  const Actions = inDialog ? 'footer' : 'div';
  const autoFocus = inDialog;
  return (
    <>
      <div className="pair" data-state={expired ? 'expired' : 'pending'} ref={box}>
        <p className="pair-label" id={ids + '-code'}>
          Code to compare
        </p>
        <p className="pair-code" aria-labelledby={ids + '-code'}>
          {pairing.code}
        </p>
        <p className="pair-time" aria-live="off">
          {expired ? (
            'Expired'
          ) : (
            <>
              Expires in <span className="pair-left">{countdown(pairing.expiresAt, now)}</span>
            </>
          )}
        </p>
        {expired ? (
          <p className="pair-note" role="status">
            {error ||
              'This request expired before it was answered. Choose Connect to FLUX in the extension to try again.'}
          </p>
        ) : (
          <p className="pair-note">
            Allow it only if the extension shows this code. It will be able to add downloads and pause, resume or retry
            them. It cannot open your files, change settings or read saved logins.
          </p>
        )}
        <p className="pair-origin" title="The extension's address, as the browser reported it">
          {pairing.origin}
        </p>
      </div>
      <Actions className="pair-actions">
        {expired ? (
          <button
            className="btn pair-dismiss"
            type="button"
            onClick={() => dismiss(pairing.id)}
            data-autofocus={autoFocus || undefined}
          >
            Dismiss
          </button>
        ) : (
          <>
            <button className="btn" type="button" disabled={busy} onClick={() => void decide(false)}>
              Deny
            </button>
            <button
              className="btn primary"
              type="button"
              disabled={busy}
              onClick={() => void decide(true)}
              data-autofocus={autoFocus || undefined}
            >
              Allow
            </button>
          </>
        )}
      </Actions>
    </>
  );
}

/** "Connect a browser?": opens when an extension asks, unless the setup dialog is answering. */
export function PairingPrompt({ notify }: { notify: (message: string) => void }) {
  const { pending, inline } = usePairing();
  const current = pending[0];
  if (!current || inline > 0) return null;
  return (
    <Modal
      key={current.id}
      title="Connect a browser?"
      className="dialog-pair"
      subtitle={
        <>
          <b>{current.name}</b> asks to send links to FLUX
          {pending.length > 1 ? ' · 1 of ' + pending.length : ''}.
        </>
      }
      icon={<Puzzle size={21} />}
      // Closing answers no: the request is denied, or dismissed once it has expired.
      onClose={() =>
        void (Date.now() >= current.expiresAt
          ? dismiss(current.id)
          : request('/clients/pending/' + encodeURIComponent(current.id) + '/deny', 'POST')
              .catch(() => {})
              .finally(() => dismiss(current.id)))
      }
    >
      <PairingDecision pairing={current} notify={notify} inDialog />
    </Modal>
  );
}

const day = new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' });

/** The browsers that may send links, each with Disconnect (the engine revokes its token). */
export function ConnectedBrowsers() {
  const { clients, reachable } = usePairing();
  const [error, setError] = useState('');
  const [gone, setGone] = useState('');
  useEffect(() => {
    void refreshPairing();
  }, []);
  return (
    <section className="connected" aria-labelledby="connected-heading">
      <h3 id="connected-heading">Connected browsers</h3>
      {clients?.length === 0 && (
        <p className="hint">
          {reachable === false
            ? 'FLUX’s engine is not answering.'
            : 'None yet. Choose Connect to FLUX in the extension.'}
        </p>
      )}
      {clients?.map((c) => (
        <div className="option-line" key={c.id}>
          <span className="connected-name">
            {c.name}
            <small className="hint">
              {' · '}
              {c.lastSeen
                ? 'last used ' + day.format(new Date(c.lastSeen))
                : 'added ' + day.format(new Date(c.createdAt))}
            </small>
          </span>
          <button
            type="button"
            className="btn small"
            aria-label={'Disconnect ' + c.name}
            onClick={async () => {
              setError('');
              try {
                await request('/clients/' + encodeURIComponent(c.id), 'DELETE');
                setGone(c.name + ' is disconnected. It asks to connect again the next time it sends a link.');
                await refreshPairing();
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
      <p className="sr" role="status">
        {gone}
      </p>
      {error && <p className="form-error">{error}</p>}
    </section>
  );
}
