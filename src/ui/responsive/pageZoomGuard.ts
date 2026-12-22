/**
 * The page itself must never zoom or shift: the graph and the viewer handle their own pinch and pan. The CSS (`touch-action` on <html>,
 * `overflow: hidden`) and the viewport meta stop it in Chrome; this adds what they cannot:
 *  - iOS Safari ignores `user-scalable=no`: its `gesture*` events are cancelled
 *  - browser zoom by Ctrl + wheel (a trackpad pinch) is cancelled, in the bubble phase so the graph and viewer have already used it
 *    (the desktop app has its own zoom items in View, so the zoom keys are left alone)
 *  - if the page was scrolled anyway (focus, scrollIntoView) it goes back to 0. Only on iOS, while the keyboard is up on a text field,
 *    Safari pans the layout on purpose (keyboardAvoid follows it with --vv-top), so the window scroll is left alone there. Android and
 *    desktop always reset (Chrome scrolls the document to reveal a focused field, which would push the whole app aside)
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
/** Sheets that position themselves from the visual viewport: the page must not stay panned under them, even on iOS. */
const SHEET_SELECTOR = '.rs-add, [data-sheet], .rs-dlg, .rs-dlg__scrim';

export function detectIOS(nav: { userAgent?: string; platform?: string; maxTouchPoints?: number } | undefined = typeof navigator === 'undefined' ? undefined : navigator): boolean {
  if (!nav) return false;
  return /iP(hone|ad|od)/.test(nav.userAgent ?? '') || (nav.platform === 'MacIntel' && (nav.maxTouchPoints ?? 0) > 1);
}

export function installPageZoomGuard(win: Win = window, doc: Document = document, opts: { isIOS?: boolean } = {}): () => void {
  const isIOS = opts.isIOS ?? detectIOS();
  const vv = win.visualViewport ?? null;
  let touches = 0;
  let timer: number | undefined;

  const focused = () => doc.activeElement as HTMLElement | null;
  const keyboardUp = () => {
    const a = focused();
    const typing = !!a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA' || a.isContentEditable);
    if (!typing) return false;
    const h = vv ? vv.height : win.innerHeight;
    return keyboardOpen(keyboardInset(win.innerHeight, h, vv ? vv.offsetTop : 0), win.innerHeight);
  };

  const resetScroll = () => {
    // iOS pans the layout while a field is being typed in; keep that, unless the field is in a sheet that follows the visual viewport
    const a = focused();
    const inSheet = !!a && typeof a.closest === 'function' && !!a.closest(SHEET_SELECTOR);
    const panned = isIOS && keyboardUp() && !inSheet;
    if (!panned) {
      for (const el of [doc.documentElement, doc.body, doc.getElementById('root')]) {
        if (!el) continue;
        if (el.scrollTop !== 0) el.scrollTop = 0;
        if (el.scrollLeft !== 0) el.scrollLeft = 0;
      }
      // the phone shell is never meant to scroll sideways (its panes scroll themselves)
      const shell = doc.querySelector<HTMLElement>('.rs-pshell');
      if (shell && shell.scrollLeft) shell.scrollLeft = 0;
    }
    if (!panned && !(isIOS && inSheet) && (win.scrollX !== 0 || win.scrollY !== 0)) win.scrollTo(0, 0);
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
