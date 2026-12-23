import { useEffect, useRef, useState } from 'react';
import { MoreHorizontal } from 'lucide-react';
import { chartNames, type Chart } from './layout';

export function ChartPicker({
  order,
  hidden,
  onChange,
}: {
  order: Chart[];
  hidden: Chart[];
  onChange: (hidden: Chart[]) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const dismiss = (e: PointerEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss, true);
    return () => document.removeEventListener('pointerdown', dismiss, true);
  }, [open]);
  return (
    <div
      className="chart-picker"
      ref={root}
      onBlur={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape' && open) {
          e.preventDefault();
          e.stopPropagation();
          setOpen(false);
          trigger.current?.focus();
        }
      }}
    >
      <button
        className="btn choose-charts"
        type="button"
        ref={trigger}
        aria-label="Choose visible charts"
        title="Choose visible charts"
        aria-expanded={open}
        aria-controls={open ? 'dashboard-chart-picker' : undefined}
        onClick={() => setOpen((v) => !v)}
      >
        <MoreHorizontal size={15} aria-hidden="true" />
      </button>
      {open && (
        <fieldset id="dashboard-chart-picker" className="chart-picker-panel">
          <legend className="sr">Visible charts</legend>
          {order.map((k) => (
            <label key={k}>
              <input
                type="checkbox"
                checked={!hidden.includes(k)}
                onChange={(e) =>
                  onChange(e.target.checked ? hidden.filter((h) => h !== k) : [...hidden, k])
                }
              />
              {chartNames[k]}
            </label>
          ))}
          <div className="chart-picker-actions">
            <button disabled={!hidden.length} onClick={() => onChange([])}>
              Show all
            </button>
            <button disabled={hidden.length === order.length} onClick={() => onChange([...order])}>
              Hide all
            </button>
          </div>
        </fieldset>
      )}
    </div>
  );
}
