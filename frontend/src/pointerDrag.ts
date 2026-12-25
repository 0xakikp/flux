// Follows a pointer from a press until it is released, wherever it goes. The pressed element
// captures the pointer, so a drag keeps working when the pointer leaves a thin handle or the
// window, and nothing under the pointer reacts on the way. Used by the Media Studio timeline,
// trim handles and crop.
export function follow(
  press: { pointerId: number; currentTarget: EventTarget | null },
  move: (event: PointerEvent) => void,
  end?: () => void,
) {
  const el = press.currentTarget instanceof Element ? press.currentTarget : null;
  try {
    el?.setPointerCapture(press.pointerId);
  } catch {
    // The pointer is already gone (released before the handler ran).
  }
  // The window hears every move: captured events bubble up to it, and so do moves the browser
  // did not capture (a pointer it no longer tracks), so the drag follows either way.
  const onMove = (event: PointerEvent) => {
    if (event.pointerId === press.pointerId) move(event);
  };
  const finish = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    el?.removeEventListener('lostpointercapture', finish as EventListener);
    end?.();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
  el?.addEventListener('lostpointercapture', finish as EventListener);
}
