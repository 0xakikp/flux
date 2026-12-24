import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react';
import { Check, Search } from 'lucide-react';
import { matcher } from './match';

export interface Command {
  id: string;
  label: string;
  group: string;
  /** Shortcut or state shown at the right. */
  hint?: string;
  /** Extra words that should find this command. */
  keywords?: string;
  icon?: ReactNode;
  checked?: boolean;
  run: () => void;
  /** A second action on ⌘↵ (Ctrl+Enter), named in the footer while the row is active. */
  alt?: { label: string; run: () => void };
}


/**
 * FLUX Command: a searchable list of everything the app can do. `commands` is fixed
 * for the time the palette is open; `find` adds results that depend on the query
 * (transfers), shown after the commands.
 */
export function CommandPalette({
  commands,
  find,
  close,
}: {
  commands: Command[];
  find: (query: string) => Command[];
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const pressedOutside = useRef(false);
  const ids = useId();
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    return () => el.close();
  }, []);
  const results = useMemo(() => {
    const q = query.trim();
    const score = matcher(q);
    const ranked = commands
      // A match in the label outranks one found only through keywords or the group name.
      .map((c, order) => ({
        c,
        order,
        score: Math.max(score(c.label), score((c.keywords ?? '') + ' ' + c.group) / 2),
      }))
      .filter((r) => r.score > 0)
      .sort((a, b) => (q ? b.score - a.score : 0) || a.order - b.order)
      .map((r) => r.c);
    return q ? [...ranked, ...find(q)] : ranked;
  }, [commands, find, query]);
  const current = results[Math.min(active, results.length - 1)];
  useEffect(() => {
    list.current
      ?.querySelector('[aria-selected="true"]')
      ?.scrollIntoView({ block: 'nearest' });
  }, [active, results]);
  function run(command: Command | undefined, alternate = false) {
    if (!command) return;
    const action = alternate ? command.alt?.run : command.run;
    if (!action) return;
    close();
    action();
  }
  const outside = (e: { target: EventTarget; clientX: number; clientY: number }) => {
    const el = ref.current;
    if (!el || e.target !== el) return false;
    const b = el.getBoundingClientRect();
    return e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom;
  };
  // Group consecutive results under their heading, keeping the ranked order.
  const groups: { name: string; items: { command: Command; index: number }[] }[] = [];
  results.forEach((command, index) => {
    const last = groups.at(-1);
    if (last?.name === command.group) last.items.push({ command, index });
    else groups.push({ name: command.group, items: [{ command, index }] });
  });
  const optionId = (i: number) => ids + '-option-' + i;
  return (
    <dialog
      ref={ref}
      className="palette"
      aria-label="Command palette"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
      onPointerDown={(e) => (pressedOutside.current = outside(e))}
      onClick={(e) => {
        if (pressedOutside.current && outside(e)) close();
        pressedOutside.current = false;
      }}
    >
      <div className="palette-input">
        <Search size={16} aria-hidden="true" />
        <input
          autoFocus
          role="combobox"
          aria-expanded="true"
          aria-controls={ids + '-list'}
          aria-activedescendant={current ? optionId(results.indexOf(current)) : undefined}
          aria-autocomplete="list"
          placeholder="Type a command or a file name"
          value={query}
          spellCheck={false}
          onChange={(e) => {
            setQuery(e.target.value);
            setActive(0);
          }}
          onKeyDown={(e) => {
            const n = results.length;
            if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
              e.preventDefault();
              if (n) setActive((i) => (Math.min(i, n - 1) + (e.key === 'ArrowDown' ? 1 : n - 1)) % n);
            } else if (e.key === 'PageDown' || e.key === 'PageUp') {
              e.preventDefault();
              if (n) setActive((i) => Math.max(0, Math.min(n - 1, i + (e.key === 'PageDown' ? 8 : -8))));
            } else if (e.key === 'Enter') {
              e.preventDefault();
              run(current, e.metaKey || e.ctrlKey);
            } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
              e.preventDefault();
              close();
            }
          }}
        />
      </div>
      <div className="palette-list" role="listbox" id={ids + '-list'} aria-label="Commands" ref={list}>
        {groups.map((group) => (
          <div role="group" aria-labelledby={ids + '-' + group.name} key={group.name + group.items[0].index}>
            <div className="palette-group" id={ids + '-' + group.name} role="presentation">
              {group.name}
            </div>
            {group.items.map(({ command, index }) => (
              <div
                key={command.id}
                id={optionId(index)}
                role="option"
                aria-selected={command === current}
                className="palette-option"
                onMouseMove={() => command !== current && setActive(index)}
                onClick={(e) => run(command, e.metaKey || e.ctrlKey)}
              >
                <span className="palette-icon" aria-hidden="true">
                  {command.icon}
                </span>
                <span className="palette-label">{command.label}</span>
                {command.checked && <Check size={14} className="palette-check" aria-label="current" />}
                {command.hint && <span className="palette-hint">{command.hint}</span>}
              </div>
            ))}
          </div>
        ))}
        {!results.length && <p className="palette-empty">Nothing matches “{query.trim()}”.</p>}
      </div>
      <footer className="palette-footer" aria-hidden="true">
        <span>
          <kbd>↑</kbd>
          <kbd>↓</kbd> move
        </span>
        <span>
          <kbd>↵</kbd> {current?.group === 'Transfers' ? 'show' : 'run'}
        </span>
        {current?.alt && (
          <span>
            <kbd>{/Mac|iPhone|iPad/.test(navigator.platform) ? '⌘↵' : 'Ctrl ↵'}</kbd> {current.alt.label.toLowerCase()}
          </span>
        )}
        <span>
          <kbd>esc</kbd> close
        </span>
      </footer>
    </dialog>
  );
}
