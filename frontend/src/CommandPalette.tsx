import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronRight, Search } from 'lucide-react';
import { arrange, escapeStep, groupStep, moreLabel, moveIndex, rowsOf, type Entry, type Row } from './commandModel';
import {
  buildCommands,
  findSettings,
  findTransfers,
  linkCommand,
  shortcutCommands,
  shortcutsScope,
  type CommandContext,
} from './commands';
import { settingRows, useEngineSettings } from './settingRows';

export interface Command extends Entry {
  /** A count or state at the right ("3"). */
  hint?: string;
  /** Its keyboard shortcut, from the one source in commandModel.ts. */
  keys?: string;
  /** A second line: a transfer's live state, where a setting sits. */
  detail?: string;
  /** Why Enter does nothing here (shortcuts that work in the queue). */
  note?: string;
  icon?: ReactNode;
  checked?: boolean;
  danger?: boolean;
  /** A transfer's status, for the dot beside its line. */
  status?: string;
  /** A transfer's progress (0–100), drawn as the lane under it. */
  progress?: number;
  /** What Enter does, in the footer ("Show", "Review"). */
  verb?: string;
  run?: () => void;
  /** A scope Enter opens instead of running something (Keyboard shortcuts). */
  enter?: string;
  /** A second action on ⌘↵ (Ctrl+Enter), named in the footer while the row is current. */
  alt?: { label: string; run: () => void };
}

const mac = /Mac|iPhone|iPad/.test(navigator.platform);
const placeholders: Record<string, string> = {
  Transfers: 'Search transfers by name, address or status',
  Settings: 'Search settings',
  [shortcutsScope]: 'Filter shortcuts',
};
const rowId = (row: Row<Command> | undefined) => (!row ? '' : row.kind === 'more' ? row.id : row.entry.id);

/**
 * FLUX Command: one field for everything the app can do. What is about the current context
 * comes first (the selection's actions, Media Studio's or Settings' own entries), then actions,
 * places, transfers, settings and appearance, each group capped with "Show all". The keys move
 * through results while focus stays in the field (a combobox with aria-activedescendant).
 */
export function CommandPalette({ ctx, close }: { ctx: CommandContext; close: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  const field = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  // Where the pointer last was: hover moves the current row only when the pointer really moves,
  // not when the list scrolls under a pointer at rest.
  const pointer = useRef<{ x: number; y: number } | null>(null);
  const ids = useId();
  const [query, setQuery] = useState('');
  const [scope, setScope] = useState<string>();
  const [active, setActive] = useState({ id: '', index: 0 });
  const engine = useEngineSettings(ctx.settings.config, ctx.settings.setConfig);

  // Opens at once with the field focused; focus goes back where it was when FLUX Command closes.
  useLayoutEffect(() => {
    const el = ref.current!;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    el.showModal();
    field.current?.focus();
    return () => {
      el.close();
      if (opener?.isConnected && opener !== document.body) opener.focus({ preventScroll: true });
    };
  }, []);

  const q = query.trim();
  const shortcuts = scope === shortcutsScope;
  const commands = buildCommands(ctx);
  const entries: Command[] = shortcuts
    ? shortcutCommands(ctx, commands)
    : [
        ...linkCommand(ctx, query),
        ...commands,
        ...findTransfers(ctx, query, scope === 'Transfers'),
        ...(q && (!scope || scope === 'Settings') ? findSettings(ctx, settingRows(ctx.settings, engine), query) : []),
      ];
  const sections = arrange(entries, query, shortcuts ? { whole: true } : { scope, lead: ctx.workspace === 'Settings' ? ['Settings'] : [] });
  const rows = rowsOf(sections);
  let index = rows.findIndex((row) => rowId(row) === active.id);
  if (index < 0) index = Math.min(active.index, rows.length - 1);
  const current = rows[index];
  const pick = (i: number) => setActive({ id: rowId(rows[i]), index: i });
  const reset = () => setActive({ id: '', index: 0 });

  // Keep the current row in view (with its group's heading when it is the group's first row).
  const currentId = rowId(current);
  useLayoutEffect(() => {
    const option = list.current?.querySelector<HTMLElement>('[data-current]');
    if (!option) return;
    if (!option.previousElementSibling?.matches('[role="option"]'))
      option.parentElement?.scrollIntoView({ block: 'nearest' });
    option.scrollIntoView({ block: 'nearest' });
  }, [currentId, index]);

  // The number of results, read out politely once typing pauses.
  const count = rows.filter((row) => row.kind === 'entry').length;
  const summary = count ? count + (count === 1 ? ' result' : ' results') + (scope ? ' in ' + scope : '') : 'No results';
  const [said, setSaid] = useState('');
  useEffect(() => {
    const timer = setTimeout(() => setSaid(summary), 400);
    return () => clearTimeout(timer);
  }, [summary]);

  function choose(row: Row<Command> | undefined, alternate = false) {
    if (!row) return;
    if (row.kind === 'more') {
      setScope(row.group);
      reset();
      return;
    }
    const command = row.entry;
    if (command.enter && !alternate) {
      setScope(command.enter);
      setQuery('');
      reset();
      return;
    }
    const action = alternate ? command.alt?.run : command.run;
    if (!action) return;
    close();
    action();
  }
  function escape() {
    const step = escapeStep(query, scope);
    if (step === 'clear') setQuery('');
    else if (step === 'leave') setScope(undefined);
    else close();
    reset();
  }
  const outside = (e: { target: EventTarget; clientX: number; clientY: number }) => {
    const el = ref.current;
    if (!el || e.target !== el) return false;
    const b = el.getBoundingClientRect();
    return e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom;
  };
  const page = () => Math.max(1, Math.floor((list.current?.clientHeight ?? 320) / 40) - 1);
  const optionId = (i: number) => ids + '-option-' + i;
  const selectionSubject = ctx.targets.length > 1 ? ctx.targets.length + ' transfers' : ctx.current?.filename;
  const escapeWord = escapeStep(query, scope) === 'clear' ? 'clear' : escapeStep(query, scope) === 'leave' ? 'back' : 'close';
  const enterWord =
    current?.kind === 'more'
      ? 'show all'
      : current?.entry.enter
        ? 'open'
        : current?.entry.run
          ? (current.entry.verb ?? 'run').toLowerCase()
          : '';
  const alt = current?.kind === 'entry' ? current.entry.alt : undefined;

  let at = 0;
  return (
    <dialog
      ref={ref}
      className="palette"
      aria-label="FLUX Command"
      onCancel={(e) => {
        e.preventDefault();
        escape();
      }}
      onPointerDown={(e) => (pressedOutside.current = outside(e))}
      onClick={(e) => {
        if (pressedOutside.current && outside(e)) close();
        pressedOutside.current = false;
      }}
    >
      <div className="palette-input">
        <Search size={16} aria-hidden="true" />
        {scope && (
          <span className="palette-scope" aria-hidden="true">
            {scope}
            <ChevronRight size={13} />
          </span>
        )}
        <input
          ref={field}
          role="combobox"
          aria-label={scope ? 'FLUX Command: ' + scope : 'FLUX Command'}
          aria-expanded="true"
          aria-controls={ids + '-list'}
          aria-activedescendant={current ? optionId(index) : undefined}
          aria-autocomplete="list"
          aria-describedby={ids + '-keys'}
          placeholder={(scope && placeholders[scope]) || 'Search commands, transfers and settings'}
          value={query}
          spellCheck={false}
          autoComplete="off"
          onChange={(e) => {
            const value = e.target.value;
            // ? on its own opens the shortcuts list.
            if (!scope && value === '?') {
              setScope(shortcutsScope);
              setQuery('');
            } else setQuery(value);
            reset();
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return;
            const plain = !e.altKey && !e.metaKey && !e.ctrlKey && !e.shiftKey;
            const moved = plain ? moveIndex(e.key, index, rows.length, page()) : undefined;
            if (moved !== undefined) {
              e.preventDefault();
              pick(moved);
            } else if (e.key === 'Tab') {
              // Focus stays in the field; Tab jumps between groups instead.
              e.preventDefault();
              const next = groupStep(rows, index, e.shiftKey);
              if (next !== undefined) pick(next);
            } else if (e.key === 'Enter') {
              e.preventDefault();
              choose(current, e.metaKey || e.ctrlKey);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              escape();
            } else if (e.key === 'Backspace' && !query && scope) {
              e.preventDefault();
              setScope(undefined);
              reset();
            } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
              e.preventDefault();
              close();
            }
          }}
        />
      </div>
      <div
        className="palette-list"
        role="listbox"
        id={ids + '-list'}
        aria-label={scope ?? 'Results'}
        ref={list}
        // Clicking a row must not take focus from the field.
        onMouseDown={(e) => e.preventDefault()}
        onPointerMove={(e) => {
          const last = pointer.current;
          pointer.current = { x: e.clientX, y: e.clientY };
          if (!last || (last.x === e.clientX && last.y === e.clientY)) return;
          const row = (e.target as Element).closest<HTMLElement>('[data-row]');
          if (row && Number(row.dataset.row) !== index) pick(Number(row.dataset.row));
        }}
      >
        {sections.map((section, s) => {
          const heading = ids + '-group-' + s;
          const more = section.total > section.items.length;
          return (
            <div role="group" aria-labelledby={heading} key={section.name}>
              <div className="palette-group" id={heading} role="presentation">
                {section.name}
                {section.name === 'Selection' && selectionSubject && (
                  <span className="palette-subject">{'\u00a0· ' + selectionSubject}</span>
                )}
                {more && section.name !== 'Selection' && <span className="palette-total">{'\u00a0· ' + section.total}</span>}
              </div>
              {section.items.map((command) => {
                const i = at++;
                const isCurrent = i === index;
                return (
                  <div
                    key={command.id}
                    id={optionId(i)}
                    role="option"
                    data-row={i}
                    data-current={isCurrent || undefined}
                    data-status={command.status}
                    aria-selected={isCurrent}
                    aria-disabled={!command.run && !command.enter ? true : undefined}
                    className={'palette-option' + (command.detail ? ' two-line' : '') + (command.danger ? ' danger' : '')}
                    onClick={(e) => choose(rows[i], e.metaKey || e.ctrlKey)}
                  >
                    <span className="palette-icon" aria-hidden="true">
                      {command.icon}
                    </span>
                    <span className="palette-text">
                      <span className="palette-label">{command.label}</span>
                      {command.detail && (
                        <span className="palette-detail">
                          {command.status && <i className="palette-dot" data-status={command.status} aria-hidden="true" />}
                          {command.detail}
                        </span>
                      )}
                    </span>
                    {command.checked && <Check size={14} className="palette-check" aria-label="current" />}
                    {command.hint && <span className="palette-hint">{command.hint}</span>}
                    {command.note && <span className="palette-note">{command.note}</span>}
                    {command.keys && (
                      <kbd className="palette-keys" aria-label={'Shortcut ' + command.keys}>
                        {command.keys}
                      </kbd>
                    )}
                    {command.progress !== undefined && (
                      <span className="palette-lane" aria-hidden="true">
                        <i style={{ width: Math.min(100, Math.max(0, command.progress)) + '%' }} />
                      </span>
                    )}
                  </div>
                );
              })}
              {more &&
                (() => {
                  const i = at++;
                  const isCurrent = i === index;
                  return (
                    <div
                      id={optionId(i)}
                      role="option"
                      data-row={i}
                      data-current={isCurrent || undefined}
                      aria-selected={isCurrent}
                      className="palette-option palette-more"
                      onClick={() => choose(rows[i])}
                    >
                      <span className="palette-icon" aria-hidden="true">
                        <ChevronRight size={15} />
                      </span>
                      <span className="palette-text">
                        <span className="palette-label">{moreLabel(section.name, section.total)}</span>
                      </span>
                    </div>
                  );
                })()}
            </div>
          );
        })}
        {!rows.length && (
          <div className="palette-empty">
            <p>{q ? 'Nothing matches “' + q + '”' + (scope ? ' in ' + scope + '.' : '.') : 'Nothing here yet.'}</p>
            <p className="palette-empty-hint">
              {scope
                ? 'Press ' + (mac ? '⌫' : 'Backspace') + ' with the field empty to search everything.'
                : 'Try part of a file name, a status such as paused, a setting such as Tor or limit, or paste a link to add it.'}
            </p>
          </div>
        )}
      </div>
      <p className="sr" role="status" aria-live="polite">
        {said}
      </p>
      <footer className="palette-footer" id={ids + '-keys'}>
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> move
        </span>
        {enterWord && (
          <span>
            <kbd>↵</kbd> {enterWord}
          </span>
        )}
        {alt && (
          <span>
            <kbd>{mac ? '⌘↵' : 'Ctrl ↵'}</kbd> {alt.label.toLowerCase()}
          </span>
        )}
        <span>
          <kbd>esc</kbd> {escapeWord}
        </span>
        {!scope && (
          <span className="palette-footer-end">
            <kbd>?</kbd> shortcuts
          </span>
        )}
      </footer>
    </dialog>
  );
}
