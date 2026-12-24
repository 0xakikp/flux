// Follows a pointer from a press until it is released, wherever it goes: listeners on the window
// rather than pointer capture, so a drag keeps working when the pointer leaves a thin handle.
// Used by the Direction D Studio's timeline and crop (design review only).
export function follow(
  press: { pointerId: number },
  move: (event: PointerEvent) => void,
  end?: () => void,
) {
  const onMove = (event: PointerEvent) => {
    if (event.pointerId === press.pointerId) move(event);
  };
  const finish = (event: PointerEvent) => {
    if (event.pointerId !== press.pointerId) return;
    window.removeEventListener('pointermove', onMove);
    window.removeEventListener('pointerup', finish);
    window.removeEventListener('pointercancel', finish);
    end?.();
  };
  window.addEventListener('pointermove', onMove);
  window.addEventListener('pointerup', finish);
  window.addEventListener('pointercancel', finish);
}
