/**
 * The page itself must never zoom or shift: the graph and the viewer handle their own pinch and pan. The CSS (`touch-action` on <html>,
 * `overflow: hidden`) and the viewport meta stop it in Chrome; this adds what they cannot:
 *  - iOS Safari ignores `user-scalable=no`: its `gesture*` events are cancelled
 *  - browser zoom by Ctrl + wheel (a trackpad pinch) is cancelled, in the bubble phase so the graph and viewer have already used it
 *    (the desktop app has its own View > Zoom menu, so the zoom keys are left alone)
 *  - if the page was scrolled anyway (focus, scrollIntoView) it goes back to 0, except while the on-screen keyboard is up on a text field
 *    (keyboardAvoid scrolls then on purpose)
 *  - if the page ended up zoomed (visualViewport.scale != 1), the viewport meta is re-applied, which makes the browser clamp to 1 again
 */
import { keyboardInset, keyboardOpen } from './keyboardAvoid';

interface VVLike {
  scale: number;
  height: number;
  offsetTop: number;
  addEventListener(type: 'resize' | 'scroll', fn: () => void): void;
  removeEventListener(type: 'resize' | 'scroll', fn: () => void): void;
}
type Win = Pick<Window, 'addEventListener' | 'removeEventListener' | 'scrollTo' | 'setTimeout' | 'clearTimeout' | 'innerHeight'> & {
  scrollX: number;
  scrollY: number;
  visualViewport?: VVLike | null;
};

const DEBOUNCE_MS = 250;

export function installPageZoomGuard(win: Win = window, doc: Document = document): () => void {
  const vv = win.visualViewport ?? null;
  let touches = 0;
  let timer: number | undefined;

  const keyboardUp = () => {
    const a = doc.activeElement as HTMLElement | null;
    const typing = !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
    if (!typing) return false;
    const h = vv ? vv.height : win.innerHeight;
    return keyboardOpen(keyboardInset(win.innerHeight, h, vv ? vv.offsetTop : 0), win.innerHeight);
  };

  const resetScroll = () => {
    if (keyboardUp()) return;
    for (const el of [doc.documentElement, doc.body, doc.getElementById('root')]) {
      if (!el) continue;
      if (el.scrollTop !== 0) el.scrollTop = 0;
      if (el.scrollLeft !== 0) el.scrollLeft = 0;
    }
    if (win.scrollX !== 0 || win.scrollY !== 0) win.scrollTo(0, 0);
  };

  const reapplyViewport = () => {
    const meta = doc.querySelector<HTMLMetaElement>('meta[name="viewport"]');
    if (!meta) return;
    const content = meta.getAttribute('content') ?? '';
    // changing the content makes the browser compute the viewport again and clamp the scale to the limits in it
    meta.setAttribute('content', content + ' ');
    meta.setAttribute('content', content);
    win.scrollTo(0, 0);
  };

  const checkZoom = () => {
    timer = undefined;
    if (!vv || Math.abs(vv.scale - 1) <= 0.01) return;
    if (touches > 0) {
      schedule(); // a finger is down (the user may be mid-pinch): look again later
      return;
    }
    reapplyViewport();
  };
  const schedule = () => {
    if (timer !== undefined) win.clearTimeout(timer);
    timer = win.setTimeout(checkZoom, DEBOUNCE_MS);
  };

  const onGesture = (e: Event) => e.preventDefault();
  const onWheel = (e: WheelEvent) => {
    if (e.ctrlKey) e.preventDefault();
  };
  const onScroll = () => resetScroll();
  const onVv = () => {
    resetScroll();
    schedule();
  };
  const onTouch = (e: TouchEvent) => {
    touches = e.touches.length;
  };

  const gestures = ['gesturestart', 'gesturechange', 'gestureend'];
  for (const g of gestures) doc.addEventListener(g, onGesture, { passive: false });
  win.addEventListener('wheel', onWheel as EventListener, { passive: false });
  doc.addEventListener('scroll', onScroll, true);
  for (const t of ['touchstart', 'touchend', 'touchcancel']) doc.addEventListener(t, onTouch as EventListener, { passive: true, capture: true });
  vv?.addEventListener('resize', onVv);
  vv?.addEventListener('scroll', onVv);
  schedule(); // also covers a page that starts out zoomed

  return () => {
    for (const g of gestures) doc.removeEventListener(g, onGesture);
    win.removeEventListener('wheel', onWheel as EventListener);
    doc.removeEventListener('scroll', onScroll, true);
    for (const t of ['touchstart', 'touchend', 'touchcancel']) doc.removeEventListener(t, onTouch as EventListener, true);
    vv?.removeEventListener('resize', onVv);
    vv?.removeEventListener('scroll', onVv);
    if (timer !== undefined) win.clearTimeout(timer);
  };
}
