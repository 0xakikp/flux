// The row menu: a transfer's actions (actionModel.ts) with their icons and keys, then what only the
// menu offers (Show activity, Copy error, …). Arrow keys, Home and End move; Esc closes.
import { useLayoutEffect, useRef } from 'react';
import type { LucideIcon } from 'lucide-react';

export interface MenuAction {
  label: string;
  run: () => void;
  icon?: LucideIcon;
  shortcut?: string;
  disabled?: boolean;
  danger?: boolean;
  divider?: boolean;
}
export function TransferMenu({
  x,
  y,
  actions,
  close,
}: {
  x: number;
  y: number;
  actions: MenuAction[];
  close: () => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const menu = ref.current!;
    const trigger = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const box = menu.getBoundingClientRect();
    menu.style.left = Math.max(5, Math.min(x, innerWidth - box.width - 5)) + 'px';
    menu.style.top = Math.max(5, Math.min(y, innerHeight - box.height - 5)) + 'px';
    menu.querySelector<HTMLButtonElement>('button:not(:disabled)')?.focus({ preventScroll: true });
    const outside = (e: Event) => {
      if (!menu.contains(e.target as Node)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    document.addEventListener('wheel', outside, true);
    window.addEventListener('resize', close);
    return () => {
      document.removeEventListener('pointerdown', outside, true);
      document.removeEventListener('wheel', outside, true);
      window.removeEventListener('resize', close);
      if (document.activeElement === document.body || menu.contains(document.activeElement))
        trigger?.focus({ preventScroll: true });
    };
  }, [x, y, close]);
  return (
    <div
      ref={ref}
      className="transfer-menu"
      role="menu"
      aria-label="Transfer actions"
      onKeyDown={(e) => {
        const buttons = Array.from(ref.current!.querySelectorAll<HTMLButtonElement>('button:not(:disabled)'));
        const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
        if (e.key === 'Escape' || e.key === 'Tab') {
          e.stopPropagation();
          close();
          return;
        }
        const next = (
          { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: buttons.length - 1 } as Record<
            string,
            number
          >
        )[e.key];
        if (next !== undefined) {
          e.preventDefault();
          buttons[(next + buttons.length) % buttons.length]?.focus();
        }
      }}
    >
      {actions.map((a) => {
        const Icon = a.icon;
        return (
          <button
            key={a.label}
            role="menuitem"
            disabled={a.disabled}
            className={[a.danger && 'danger-text', a.divider && 'menu-divider'].filter(Boolean).join(' ') || undefined}
            onClick={() => {
              close();
              a.run();
            }}
          >
            <span className="menu-icon" aria-hidden="true">
              {Icon && <Icon size={14} />}
            </span>
            <span className="menu-label">{a.label}</span>
            {a.shortcut && (
              <kbd className="menu-key" aria-hidden="true">
                {a.shortcut}
              </kbd>
            )}
          </button>
        );
      })}
    </div>
  );
}
