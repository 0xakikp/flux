import { useRef } from 'react';
import { clamp } from './layout';

interface Props {
  label: string;
  axis: 'vertical' | 'horizontal';
  value: number;
  min: number;
  max: number;
  change: (value: number) => void;
  reset: () => void;
  className?: string;
  reverse?: boolean;
}
export function ResizeHandle({
  label,
  axis,
  value,
  min,
  max,
  change,
  reset,
  className = '',
  reverse = false,
}: Props) {
  const drag = useRef<{ id: number; start: number; value: number } | null>(null);
  function finish(el: HTMLSpanElement) {
    drag.current = null;
    delete el.dataset.dragging;
  }
  const vertical = axis === 'vertical';
  const direction = reverse ? -1 : 1;
  const move = (n: number) => change(clamp(n, min, max));
  return (
    <span
      role="separator"
      tabIndex={0}
      aria-orientation={axis}
      aria-label={label}
      aria-valuenow={Math.round(value)}
      aria-valuemin={Math.round(min)}
      aria-valuemax={Math.round(max)}
      aria-valuetext={Math.round(value) + ' pixels'}
      className={'resize-handle ' + axis + ' ' + className}
      title={label + '. Drag or use arrow keys. Double-click or press Enter to reset.'}
      onPointerDown={(e) => {
        if (e.button !== 0 || !e.isPrimary) return;
        e.preventDefault();
        e.currentTarget.dataset.dragging = '';
        e.currentTarget.dataset.pointerFocus = '';
        e.currentTarget.focus({ preventScroll: true });
        drag.current = { id: e.pointerId, start: vertical ? e.clientX : e.clientY, value };
        e.currentTarget.setPointerCapture(e.pointerId);
      }}
      onPointerMove={(e) => {
        const d = drag.current;
        if (d?.id === e.pointerId)
          move(d.value + direction * ((vertical ? e.clientX : e.clientY) - d.start));
      }}
      onLostPointerCapture={(e) => finish(e.currentTarget)}
      onPointerCancel={(e) => finish(e.currentTarget)}
      onPointerUp={(e) => finish(e.currentTarget)}
      onBlur={(e) => {
        delete e.currentTarget.dataset.pointerFocus;
      }}
      onDoubleClick={reset}
      onKeyDown={(e) => {
        delete e.currentTarget.dataset.pointerFocus;
        const step = (e.shiftKey ? 32 : 8) * direction;
        if (e.key === 'Enter') reset();
        else if (e.key === 'Home') move(min);
        else if (e.key === 'End') move(max);
        else if (e.key === (vertical ? 'ArrowRight' : 'ArrowDown')) move(value + step);
        else if (e.key === (vertical ? 'ArrowLeft' : 'ArrowUp')) move(value - step);
        else return;
        e.preventDefault();
        e.stopPropagation();
      }}
    />
  );
}
