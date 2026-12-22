import { useEffect, useRef } from 'react';
import { viewerWindows } from './viewerWindows';
import { changeRadius, pinchRadius } from '../../engine/lib/falloff';

const inField = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
};

/** The O key switches Proportional Edit on and off while the picture has focus (not while typing in a field). */
export function useFalloffKey(toggle: () => void, enabled = true): void {
  const fn = useRef(toggle);
  fn.current = toggle;
  useEffect(() => {
    if (!enabled) return;
    const key = (e: KeyboardEvent) => {
      if (e.key !== 'o' && e.key !== 'O') return;
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || inField(e.target)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      fn.current();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [enabled]);
}

/**
 * While a point is being dragged: the mouse wheel and a two-finger pinch change the falloff radius (set it with `setRadius`). Call at
 * the start of the drag (pass its pointer event as `first`); call the returned function when the drag ends.
 */
export function trackFalloffRadius(getRadius: () => number, setRadius: (r: number) => void, limits: { min: number; max: number }, first?: { pointerId: number; pointerType: string; clientX: number; clientY: number }): () => void {
  const wheel = (e: WheelEvent) => {
    e.preventDefault();
    e.stopPropagation(); // the viewer must not zoom (or, in Orbit view, dolly) while the wheel sets the radius
    setRadius(changeRadius(getRadius(), e.deltaY, limits));
  };
  const fingers = new Map<number, { x: number; y: number }>();
  if (first && first.pointerType !== 'mouse') fingers.set(first.pointerId, { x: first.clientX, y: first.clientY }); // the finger that holds the point
  let gap0 = 0;
  let radius0 = 0;
  const gap = () => {
    const [a, b] = [...fingers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  };
  const down = (e: PointerEvent) => {
    if (e.pointerType === 'mouse') return;
    fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (fingers.size === 2) {
      gap0 = gap();
      radius0 = getRadius();
    }
  };
  const move = (e: PointerEvent) => {
    const f = fingers.get(e.pointerId);
    if (!f) return;
    f.x = e.clientX;
    f.y = e.clientY;
    if (fingers.size >= 2 && gap0 > 4) setRadius(pinchRadius(radius0, gap() / gap0, limits));
  };
  const up = (e: PointerEvent) => {
    fingers.delete(e.pointerId);
    gap0 = 0;
  };
  const wins = viewerWindows();
  for (const w of wins) {
    w.addEventListener('wheel', wheel, { passive: false, capture: true });
    w.addEventListener('pointerdown', down, true);
    w.addEventListener('pointermove', move, true);
    w.addEventListener('pointerup', up, true);
    w.addEventListener('pointercancel', up, true);
  }
  return () => {
    for (const w of wins) {
      w.removeEventListener('wheel', wheel, true);
      w.removeEventListener('pointerdown', down, true);
      w.removeEventListener('pointermove', move, true);
      w.removeEventListener('pointerup', up, true);
      w.removeEventListener('pointercancel', up, true);
    }
  };
}
