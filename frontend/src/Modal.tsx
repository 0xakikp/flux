// The dialog frame every modal uses: native <dialog> with showModal(), focus on [data-autofocus],
// Escape through onCancel, and an outside click that closes only dialogs with nothing to lose
// (decision D-13). Direction D (review builds only) passes a class and a subtitle for its layouts;
// the frame and its behaviour are the same in every design.
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { X } from 'lucide-react';

export function Modal({
  title,
  icon,
  onClose,
  dismissable = false,
  className,
  subtitle,
  children,
}: {
  title: string;
  icon: ReactNode;
  onClose: () => void;
  /** Close on a click outside the dialog. Only for dialogs with nothing to lose. */
  dismissable?: boolean;
  /** Direction D: a class for its layout of this dialog. */
  className?: string;
  /** Direction D: a line under the title (what the dialog acts on). */
  subtitle?: ReactNode;
  children: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const pressedOutside = useRef(false);
  useEffect(() => {
    const el = ref.current!;
    el.showModal();
    // React runs autoFocus while the dialog is still closed, when nothing in it can take focus,
    // and showModal() then focuses the first control (Close). Focus the intended one instead.
    el.querySelector<HTMLElement>('[data-autofocus]')?.focus();
    return () => el.close();
  }, []);
  const outside = (e: { target: EventTarget; clientX: number; clientY: number }) => {
    const el = ref.current;
    if (!el || e.target !== el) return false;
    const b = el.getBoundingClientRect();
    return e.clientX < b.left || e.clientX > b.right || e.clientY < b.top || e.clientY > b.bottom;
  };
  return (
    <dialog
      ref={ref}
      className={'modal' + (className ? ' ' + className : '')}
      aria-labelledby={heading}
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onPointerDown={(e) => {
        pressedOutside.current = dismissable && outside(e);
      }}
      onClick={(e) => {
        // A drag that starts inside (selecting text in a field) and ends outside
        // must not close the dialog: both the press and the click have to be outside.
        if (pressedOutside.current && outside(e)) onClose();
        pressedOutside.current = false;
      }}
    >
      <header>
        <span className="dialog-icon">{icon}</span>
        {subtitle ? (
          <div className="dialog-title">
            <h2 id={heading}>{title}</h2>
            <p>{subtitle}</p>
          </div>
        ) : (
          <h2 id={heading}>{title}</h2>
        )}
        <button className="icon-btn close" onClick={onClose} aria-label="Close dialog">
          <X size={18} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
