/**
 * What a wheel event means: a mouse wheel zooms (as it always has), two fingers sliding on a trackpad move the view, a pinch zooms.
 * The browser sends all three as `wheel` events, so they are told apart by their numbers:
 *  - a pinch (Chrome, Firefox, Edge) is a wheel with `ctrlKey`; Safari sends `gesture*` events instead (see `onTrackpadPinch`)
 *  - a mouse wheel moves in whole notches: the legacy `wheelDelta` is a multiple of 120 (or the browser reports lines, not pixels)
 *  - a trackpad moves in small free steps. Outside Apple computers only a sideways part proves it (a fine-stepping mouse wheel
 *    also makes free steps, straight up and down)
 * A gesture keeps what it was first seen to be, so one large step in a fast swipe does not turn into a zoom.
 */
export type WheelIntent = { kind: 'zoom'; factor: number } | { kind: 'pan'; dx: number; dy: number };

export interface WheelLike {
  deltaX?: number;
  deltaY: number;
  deltaMode?: number;
  ctrlKey?: boolean;
  metaKey?: boolean;
  timeStamp?: number;
  isTrusted?: boolean;
  wheelDeltaX?: number;
  wheelDeltaY?: number;
}

const GESTURE_GAP_MS = 250;

export function isApple(platform: string = typeof navigator === 'undefined' ? '' : navigator.platform): boolean {
  return /Mac|iPad|iPhone/.test(platform);
}

const notched = (e: WheelLike): boolean => {
  const x = e.wheelDeltaX ?? 0;
  const y = e.wheelDeltaY ?? 0;
  // no mouse wheel goes both ways at once
  if (e.deltaX && e.deltaY) return false;
  if (!x && !y) return !e.deltaX && Math.abs(e.deltaY) >= 50;
  return x % 120 === 0 && y % 120 === 0;
};

/** One reader per panel: it remembers the gesture in progress. */
export function createWheelReader(apple: boolean = isApple()): (e: WheelLike) => WheelIntent {
  let last = -Infinity;
  let pad = false;
  return (e) => {
    const dx = e.deltaX ?? 0;
    const zoom = (rate: number): WheelIntent => ({ kind: 'zoom', factor: Math.exp(-e.deltaY * rate) });
    if (e.deltaMode === 1) return zoom(0.05);
    // made by the app itself (the viewer's touch pinch), not by a device
    if (e.isTrusted === false) return zoom(0.0015);
    // a pinch comes in small steps; Ctrl / Cmd + a mouse wheel in large ones
    if (e.ctrlKey || e.metaKey) return zoom(Math.abs(e.deltaY) < 40 ? 0.01 : 0.0015);
    const now = e.timeStamp ?? 0;
    const going = now - last < GESTURE_GAP_MS;
    last = now;
    pad = (going && pad) || (!notched(e) && (apple || dx !== 0));
    // `|| 0` keeps -0 out
    return pad ? { kind: 'pan', dx: -dx || 0, dy: -e.deltaY || 0 } : zoom(0.0015);
  };
}

/**
 * Safari on a Mac reports a trackpad pinch as gesture events rather than a wheel. Calls `zoom` with the step factor and the pointer.
 * Touch screens are left alone: their pinch already arrives as pointer events.
 */
export function onTrackpadPinch(el: HTMLElement, zoom: (factor: number, clientX: number, clientY: number) => void): () => void {
  if (typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0) return () => {};
  let last = 1;
  const start = (e: Event) => {
    e.preventDefault();
    last = 1;
  };
  const change = (e: Event) => {
    e.preventDefault();
    const g = e as Event & { scale: number; clientX: number; clientY: number };
    if (g.scale > 0) zoom(g.scale / last, g.clientX, g.clientY);
    last = g.scale || last;
  };
  el.addEventListener('gesturestart', start);
  el.addEventListener('gesturechange', change);
  return () => {
    el.removeEventListener('gesturestart', start);
    el.removeEventListener('gesturechange', change);
  };
}
