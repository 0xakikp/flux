// Direction D (design review): New download as one flow in three stages. Links: paste them, drop
// links or a .torrent file on the field, or open a .torrent file. Source: what the engine read
// from a single link (name, kind, size or length), every link when there are several, or the
// torrent file. Options: the type, quality and output for a video, and the Tor route. Then the
// primary action, named for what it adds. The state and the adding are useAddDownload's, the same
// as the current dialog's; a drop here fills the dialog in and never starts anything (D-21).
import { useId, useRef, useState, type DragEvent, type ReactNode } from 'react';
import { ArrowDownToLine, FileUp, Link2, RotateCw } from 'lucide-react';
import { droppedLinks, isTorrentFile, offersCapture } from '../capture';
import { size } from '../downloads';
import { Modal } from '../Modal';
import { clockLength, readLinks } from '../newDownloadModel';
import type { AddDownloadProps, AddDownloadState } from '../useAddDownload';

const mac = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform);

function Stage({ label, children, id }: { label: string; children: ReactNode; id: string }) {
  return (
    <section className="xn-stage" aria-labelledby={id}>
      <h3 className="xn-label" id={id}>
        {label}
      </h3>
      <div className="xn-body">{children}</div>
    </section>
  );
}

export function NewDownloadD({
  tor,
  canImport,
  canInspect,
  shortLink,
  close,
  state,
}: AddDownloadProps & { state: AddDownloadState }) {
  const ids = useId();
  const form = useRef<HTMLFormElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  // Only whether something is being dragged over the field; what was dropped goes to the shared state.
  const [over, setOver] = useState(false);
  const { mode, url, torrent, info, resolved, waiting, inspectable, torrentLink, route, busy, error, remaining } = state;
  const local = mode === 'local';
  const links = local ? [] : readLinks(url);
  const several = links.length > 1;
  const wrong = links.filter((link) => link.kind === 'invalid').length;
  const host = links.length === 1 ? links[0].host : '';

  function drop(e: DragEvent) {
    setOver(false);
    const files = [...e.dataTransfer.files];
    if (files.length) {
      e.preventDefault();
      const torrents = files.filter((file) => isTorrentFile(file.name));
      if (!torrents.length) state.fail('FLUX adds links and .torrent files. To convert media, open Media Studio.');
      else if (torrents.length > 1) state.fail('Drop one .torrent file at a time.');
      else if (!canImport) state.fail('This engine cannot open .torrent files. Update FLUX and try again.');
      else state.openTorrent(torrents[0], true);
      return;
    }
    const dropped = droppedLinks(e.dataTransfer.getData('text/uri-list'), e.dataTransfer.getData('text/plain'));
    if (!dropped.length) return;
    // Added under what is already there, one per line, instead of wherever the pointer let go.
    e.preventDefault();
    if (local) state.changeMode('auto');
    state.changeUrl([local ? '' : url.trim(), ...dropped].filter(Boolean).join('\n'));
  }
  const dragging = {
    onDragOver: (e: DragEvent) => {
      if (!offersCapture([...e.dataTransfer.types])) return;
      e.preventDefault();
      setOver(true);
    },
    onDragLeave: () => setOver(false),
    onDrop: drop,
  };

  const primary = busy
    ? 'Adding…'
    : resolved?.error
      ? 'Add with automatic detection'
      : local
        ? 'Add torrent'
        : several
          ? 'Add ' + links.length + ' downloads'
          : 'Add download';

  let source: ReactNode = null;
  if (local)
    source = torrent ? (
      <div className="xn-found">
        <strong>{torrent.name}</strong>
        <small>
          Torrent file · {size(torrent.size)}
          {state.droppedFile ? ' · dropped here' : ''}
        </small>
      </div>
    ) : (
      <p className="xn-quiet">Choose a .torrent file, or drop one on the field above.</p>
    );
  else if (several)
    source = (
      <div className="xn-links">
        <div className="xn-links-head">
          <strong>{links.length} links</strong>
          <button type="button" className="xn-text-btn" onClick={state.reviewEach}>
            Review each before adding
          </button>
        </div>
        <ul>
          {links.slice(0, 4).map((link, i) => (
            <li key={i} className={link.kind === 'invalid' ? 'invalid' : undefined}>
              <span>{link.name}</span>
              <small>
                {link.kind === 'invalid'
                  ? 'Not a link'
                  : link.kind === 'magnet'
                    ? 'Magnet'
                    : link.kind === 'torrent'
                      ? 'Torrent · ' + link.host
                      : link.host}
              </small>
            </li>
          ))}
          {links.length > 4 && <li className="more">{links.length - 4} more</li>}
        </ul>
        {wrong > 0 && (
          <p className="xn-note-error">
            {wrong === 1 ? 'One line is' : wrong + ' lines are'} not a complete HTTP, HTTPS or magnet link.
          </p>
        )}
      </div>
    );
  else if (links.length === 1 && links[0].kind === 'invalid')
    source = <p className="xn-note-error">Enter a complete HTTP, HTTPS or magnet link.</p>;
  else if (torrentLink && links.length === 1)
    source = (
      <div className="xn-found">
        <strong>{links[0].name}</strong>
        <small>{links[0].kind === 'magnet' ? 'Magnet link' : 'Torrent · ' + host} · peers connect directly</small>
      </div>
    );
  else if (waiting)
    source = (
      <div className="xn-found reading" role="status">
        <strong className="xn-link">{links[0]?.text}</strong>
        <small>Reading the name and available formats…</small>
      </div>
    );
  else if (inspectable && info)
    source = (
      <div className="xn-found">
        <strong>{info.title}</strong>
        <small>
          {info.kind === 'video'
            ? 'Video' + (info.duration ? ' · ' + clockLength(info.duration) : '')
            : 'File' + (info.size ? ' · ' + size(info.size) : '')}
          {host && ' · ' + host}
        </small>
      </div>
    );
  else if (resolved?.error)
    source = (
      <div className="xn-unread" role="status">
        <p>
          <strong>Preview unavailable.</strong> {resolved.error}
        </p>
        <p>FLUX can still add it and detect the type when it starts.</p>
        <button type="button" className="xn-text-btn" onClick={state.checkAgain}>
          <RotateCw size={13} aria-hidden="true" />
          Check again
        </button>
      </div>
    );
  else if (links.length === 1)
    source = (
      <div className="xn-found">
        <strong className="xn-link">{links[0].text}</strong>
        <small>
          {route && tor === false
            ? 'Start your Tor proxy to read this source through Tor.'
            : mode === 'torrent'
              ? 'Torrent'
              : 'Read when the transfer starts'}
          {host && ' · ' + host}
        </small>
      </div>
    );
  else
    source = (
      <p className="xn-quiet">
        {canInspect
          ? 'FLUX reads the name, size and formats of a link before anything is added.'
          : 'This engine adds links without reading them first.'}
      </p>
    );

  return (
    <Modal
      title={shortLink ? 'Download a Short or Reel' : 'New download'}
      icon={<Link2 size={18} />}
      onClose={state.dismiss}
      className="xd-dialog xd-new"
      subtitle="Paste or drop links, check what FLUX found, then add."
    >
      <form ref={form} onSubmit={state.submit}>
        <input
          ref={picker}
          type="file"
          hidden
          accept=".torrent,application/x-bittorrent"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) state.openTorrent(file, false);
            e.target.value = '';
          }}
        />
        <Stage label={local ? 'File' : 'Links'} id={ids + '-links'}>
          {local ? (
            <div className={'xn-drop' + (over ? ' over' : '')} {...dragging}>
              <FileUp size={18} strokeWidth={1.7} aria-hidden="true" />
              <span>{torrent ? 'Drop another .torrent file to replace it' : 'Drop a .torrent file here'}</span>
              <span className="xn-drop-actions">
                <button type="button" className="btn small" data-autofocus onClick={() => picker.current?.click()}>
                  {torrent ? 'Choose another' : 'Choose a file'}
                </button>
                <button type="button" className="xn-text-btn" onClick={() => state.changeMode('auto')}>
                  Use links instead
                </button>
              </span>
            </div>
          ) : (
            <textarea
              autoFocus
              data-autofocus
              className={'xn-field' + (over ? ' over' : '')}
              rows={3}
              aria-label="Download links"
              aria-describedby={ids + '-links-hint'}
              placeholder={
                shortLink
                  ? 'Paste a YouTube Short or Instagram Reel link'
                  : 'Paste a file, video or magnet link, or drop links here'
              }
              value={url}
              spellCheck={false}
              onChange={(e) => state.changeUrl(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && (e.metaKey || e.ctrlKey) && !e.altKey && !e.shiftKey) {
                  e.preventDefault();
                  form.current?.requestSubmit();
                }
              }}
              required
              {...dragging}
            />
          )}
          {!local && (
            <div className="xn-hint" id={ids + '-links-hint'}>
              <span>
                One link per line.
                {remaining.length > 0 && ' ' + remaining.length + ' more to review after this link.'}
              </span>
              {canImport && (
                <button type="button" className="xn-text-btn" onClick={() => picker.current?.click()}>
                  <FileUp size={13} aria-hidden="true" />
                  Open a .torrent file
                </button>
              )}
            </div>
          )}
        </Stage>
        <Stage label="Source" id={ids + '-source'}>
          {source}
        </Stage>
        <Stage label="Options" id={ids + '-options'}>
          <div className="xn-options">
            <label className="xn-option">
              <span>Type</span>
              <select value={mode} onChange={(e) => state.changeMode(e.target.value)}>
                <option value="auto">Detect automatically</option>
                <option value="youtube">Video page or stream</option>
                <option value="http">Direct file</option>
                <option value="torrent">Torrent link</option>
                <option value="local" disabled={!canImport}>
                  Torrent file from device
                </option>
              </select>
            </label>
            {info?.kind === 'video' && (
              <>
                <label className="xn-option">
                  <span>Quality</span>
                  <select value={state.quality} onChange={(e) => state.changeQuality(e.target.value)}>
                    <option value="best">Best available</option>
                    {(info.qualities || []).map((q) => (
                      <option value={q.value} key={q.value}>
                        {q.label}
                      </option>
                    ))}
                    {info.hasAudio && <option value="audio">Audio only</option>}
                  </select>
                </label>
                <label className="xn-option">
                  <span>Output</span>
                  <select value={state.format} onChange={(e) => state.setFormat(e.target.value)}>
                    {(state.quality === 'audio' ? ['mp3', 'm4a', 'flac', 'wav'] : ['', 'mp4', 'mkv', 'webm']).map((f) => (
                      <option key={f} value={f}>
                        {f.toUpperCase() || 'Original format'}
                      </option>
                    ))}
                  </select>
                </label>
              </>
            )}
            {torrentLink ? (
              <p className="xn-route-note">Torrents connect to their peers directly. Tor is not used for them.</p>
            ) : (
              <label className="xn-option xn-route">
                <span>Route</span>
                <span className="xn-switch">
                  <input type="checkbox" checked={route} onChange={(e) => state.setRoute(e.target.checked)} />
                  Through Tor
                  <small className={tor ? 'on' : tor === false ? 'off' : undefined}>
                    {tor === null ? 'Status unknown' : tor ? 'Available' : 'Tor offline'}
                  </small>
                </span>
              </label>
            )}
          </div>
          {!torrentLink && route && tor === false && <p className="form-error">Start your Tor proxy to use this route.</p>}
        </Stage>
        {error && (
          <p role="alert" className="form-error">
            {error}
          </p>
        )}
        {state.leaving ? (
          <div className="leave-review" role="alert">
            <p>
              {remaining.length === 1 ? '1 link has' : remaining.length + ' links have'} not been reviewed yet.
            </p>
            <footer>
              <button className="btn" type="button" autoFocus onClick={() => state.setLeaving(false)}>
                Keep reviewing
              </button>
              <button className="btn" type="button" onClick={close}>
                Discard {remaining.length === 1 ? 'it' : 'them'}
              </button>
              <button className="btn primary" type="button" disabled={busy} onClick={() => void state.addRest()}>
                {busy ? 'Adding…' : 'Add without review'}
              </button>
            </footer>
          </div>
        ) : (
          <footer>
            {!local && <span className="xn-keys">{mac ? '⌘↵' : 'Ctrl+Enter'} adds</span>}
            <button className="btn" type="button" onClick={state.dismiss}>
              Cancel
            </button>
            <button className="btn primary" disabled={state.blocked}>
              <ArrowDownToLine size={16} />
              {primary}
            </button>
          </footer>
        )}
      </form>
    </Modal>
  );
}
