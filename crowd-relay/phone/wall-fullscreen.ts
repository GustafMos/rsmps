/**
 * Full screen for the Screen Wall page, and the quiet bar that offers it. Small and dependency-free (only ../shared/wall).
 *
 * Browser facts this relies on (checked 2026-12-16; browser support moves, so look again before changing this). Only the facts were taken
 * from these pages:
 *  - "[iOS Safari] Fullscreen API on a non-video element" (Apple Developer Forums, thread 133248): Apple staff said the Fullscreen API
 *    works on arbitrary elements on iPadOS (needed the webkit prefix on older iPads), and that Safari 16.4 unprefixed it on macOS and
 *    iPadOS. On iPhone it was not supported for ordinary elements; a 17.2 beta had it behind a Safari feature flag, and 17.4 beta 4 turned
 *    it off again ("disabling support for the Fullscreen API on iOS"). So on iPhone Safari there is no full screen for a page: only
 *    video, or a home-screen web app.
 *  - "Element API: requestFullscreen" (caniuse): Safari on iOS has only partial support from 12 up (it does not say what is partial;
 *    iOS before 12 has none). We therefore feature-detect the unprefixed and the `webkit` methods and treat a refusal as normal.
 *  - "Supported Meta Tags" (Apple Safari HTML reference): `apple-mobile-web-app-capable` content="yes" makes a page that was added to
 *    the Home Screen run full screen (without Safari's bars), and `navigator.standalone` says whether it was opened that way;
 *    `apple-mobile-web-app-status-bar-style` only matters then, and `black-translucent` lets the page use the whole screen under the
 *    status bar. `viewport-fit=cover` (not on that page) lets the layout viewport reach under the notch; `env(safe-area-inset-*)` says
 *    how far.
 *  - Same forum thread: Safari draws its own "X" over a full-screen page in the upper-left corner, and on iPadOS focusing an input bounces
 *    the page out of full screen. Our bar therefore stays at the bottom edge or the right edge, never at the top, and comes back when
 *    full screen is left.
 * Not tested on a real iPad or iPhone: this was written and checked in desktop Chrome with the API present and with it removed.
 *
 * What the organiser sees: entering or leaving full screen changes the page's size. wall.ts reports a new size like a turn of the phone
 * (a `resized` event, then `hello` with the new size): the screen falls back to its code and the panel lists it as not in the photo until
 * the next photo. Joining goes full screen at the first tap, normally before the photo, so this should not happen during a show.
 */
import { codeRectOnScreen } from '../shared/wall';

export type FullResult = 'full' | 'standalone' | 'unavailable';

interface FsDoc {
  fullscreenElement?: Element | null;
  webkitFullscreenElement?: Element | null;
  documentElement: FsEl;
}
interface FsEl {
  requestFullscreen?: (o?: { navigationUI?: 'hide' | 'show' | 'auto' }) => Promise<void>;
  webkitRequestFullscreen?: () => Promise<void> | void;
}
interface FsEnv {
  navigator?: { standalone?: boolean };
  matchMedia?: (q: string) => { matches: boolean };
}

const browserEnv = (): FsEnv => ({ navigator: navigator as FsEnv['navigator'], matchMedia: typeof matchMedia === 'function' ? matchMedia.bind(window) : undefined });

/** Launched from the Home Screen (no browser bars): `navigator.standalone` or a standalone / fullscreen display mode. */
export function isStandalone(env: FsEnv = browserEnv()): boolean {
  if (env.navigator?.standalone === true) return true;
  try {
    return !!(env.matchMedia?.('(display-mode: standalone)').matches || env.matchMedia?.('(display-mode: fullscreen)').matches);
  } catch {
    return false;
  }
}

/** This page's document is full screen right now. */
export function isFull(doc: Pick<FsDoc, 'fullscreenElement' | 'webkitFullscreenElement'> = document): boolean {
  return !!(doc.fullscreenElement || doc.webkitFullscreenElement);
}

/** Some full-screen method exists (unprefixed or webkit). False on iPhone Safari. */
export function canFullScreen(doc: FsDoc = document as unknown as FsDoc): boolean {
  const e = doc.documentElement;
  return typeof e.requestFullscreen === 'function' || typeof e.webkitRequestFullscreen === 'function';
}

/**
 * Go full screen. Call it from the tap handler (a user gesture is needed). Tries `requestFullscreen({ navigationUI: 'hide' })`, then
 * `webkitRequestFullscreen()`, on `el` and then on the document element. 'standalone': already launched from the Home Screen, nothing to
 * do. 'unavailable': this browser has no full screen for a page (iPhone Safari) or refused.
 */
export async function enterFullScreen(el: FsEl, doc: FsDoc = document as unknown as FsDoc, env: FsEnv = browserEnv()): Promise<FullResult> {
  if (isStandalone(env)) return 'standalone';
  const targets = el === doc.documentElement ? [el] : [el, doc.documentElement];
  for (const t of targets) {
    for (const how of ['requestFullscreen', 'webkitRequestFullscreen'] as const) {
      const f = t[how];
      if (typeof f !== 'function') continue;
      try {
        const r = how === 'requestFullscreen' ? t.requestFullscreen!({ navigationUI: 'hide' }) : t.webkitRequestFullscreen!();
        if (r && typeof (r as Promise<void>).then === 'function') await r;
        return 'full';
      } catch {
        /* refused: try the next way */
      }
    }
  }
  return 'unavailable';
}

/** What the bar says: a Full screen button, the Add to Home Screen steps, or nothing (already full screen or from the Home Screen). */
export type BarMode = 'button' | 'guide' | 'none';
export function barMode(full: boolean, standalone: boolean, can: boolean): BarMode {
  if (full || standalone) return 'none';
  return can ? 'button' : 'guide';
}

/**
 * Where the bar goes on a page of `w` x `h` CSS px so it never touches the code square (centred, `codeRectOnScreen`) nor the top edge:
 * under the code when the strip there is tall enough for `need` px (plus a margin), else beside it at the right edge, else nowhere.
 */
export function barPlacement(w: number, h: number, need = 48): { edge: 'bottom' | 'right' | 'none'; room: number } {
  const r = codeRectOnScreen(w, h);
  const below = h - (r.y + r.size);
  const right = w - (r.x + r.size);
  if (below >= need + 24) return { edge: 'bottom', room: below };
  if (right >= 140) return { edge: 'right', room: right };
  return { edge: 'none', room: 0 };
}

/** The size of the box the page is laid out in (the fixed body that holds the video and the code), not the window's: they can differ by the notch and the bars. */
export function layoutBox(body: { getBoundingClientRect(): { width: number; height: number } }, win: { innerWidth: number; innerHeight: number }): { w: number; h: number } {
  const r = body.getBoundingClientRect();
  const w = r.width > 0 ? r.width : win.innerWidth;
  const h = r.height > 0 ? r.height : win.innerHeight;
  return { w: Math.max(1, Math.round(w)), h: Math.max(1, Math.round(h)) };
}

export const GUIDE_TEXT = 'For full screen: tap Share, then Add to Home Screen, and open it from there';
export const BUTTON_TEXT = 'Full screen';
const DISMISS_KEY = 'wall.fs.dismissed';
const SVG = 'http://www.w3.org/2000/svg';

/** The Share glyph (a square with an arrow up out of it), drawn inline: no network assets. */
function shareGlyph(): SVGElement {
  const s = document.createElementNS(SVG, 'svg');
  s.setAttribute('viewBox', '0 0 24 24');
  s.setAttribute('width', '20');
  s.setAttribute('height', '20');
  s.setAttribute('aria-hidden', 'true');
  const p = document.createElementNS(SVG, 'path');
  p.setAttribute('d', 'M12 15V3M8 7l4-4 4 4M6 11H5v10h14V11h-1');
  p.setAttribute('fill', 'none');
  p.setAttribute('stroke', 'currentColor');
  p.setAttribute('stroke-width', '2');
  p.setAttribute('stroke-linecap', 'round');
  p.setAttribute('stroke-linejoin', 'round');
  s.appendChild(p);
  return s;
}

export interface FullBar {
  /** Call after every render of the page with the current view ('join', 'code', 'picture', 'camera', ...) and again when the page's size changed. */
  update(view: string): void;
}

/**
 * The quiet bar. `onChange` is called when full screen was entered or left (the page reports its new size from there).
 * Hidden: on the join page (its own tap goes full screen), while the photo is taken (view 'camera'), when full screen or standalone,
 * when dismissed (remembered for the tab; full screen being left brings it back), and when there is no room outside the code square.
 */
export function mountFullScreenBar(opts: { onChange: () => void; getSize: () => { w: number; h: number } }): FullBar {
  const bar = document.createElement('div');
  bar.id = 'fsbar';
  bar.hidden = true;
  const main = document.createElement('button');
  main.type = 'button';
  main.className = 'fsbar-main';
  const close = document.createElement('button');
  close.type = 'button';
  close.className = 'fsbar-close';
  close.setAttribute('aria-label', 'Hide this');
  close.textContent = '\u00d7';
  bar.append(main, close);
  document.body.appendChild(bar);
  let view = 'join';
  let dismissed = false;
  try { dismissed = sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { /* private mode */ }

  const refresh = () => {
    const mode = barMode(isFull(), isStandalone(), canFullScreen());
    const { w, h } = opts.getSize();
    const place = barPlacement(w, h, mode === 'guide' ? 64 : 48);
    const show = mode !== 'none' && !dismissed && view !== 'join' && view !== 'camera' && place.edge !== 'none';
    bar.hidden = !show;
    if (!show) return;
    bar.dataset.edge = place.edge;
    bar.dataset.mode = mode;
    bar.style.width = place.edge === 'right' ? `${Math.min(220, Math.floor(place.room - 16))}px` : '';
    main.replaceChildren();
    if (mode === 'guide') {
      main.append(shareGlyph(), document.createTextNode(GUIDE_TEXT));
      main.disabled = true;
    } else {
      main.append(document.createTextNode(BUTTON_TEXT));
      main.disabled = false;
    }
  };
  main.addEventListener('click', () => {
    void enterFullScreen(document.documentElement).then(() => { refresh(); opts.onChange(); });
  });
  close.addEventListener('click', () => {
    dismissed = true;
    try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* ignore */ }
    refresh();
  });
  const changed = () => {
    // leaving full screen (a swipe down) brings the bar back
    if (!isFull()) {
      dismissed = false;
      try { sessionStorage.removeItem(DISMISS_KEY); } catch { /* ignore */ }
    }
    refresh();
    opts.onChange();
  };
  document.addEventListener('fullscreenchange', changed);
  document.addEventListener('webkitfullscreenchange', changed);
  window.addEventListener('resize', refresh); // a turn of the page moves the code square, so the room under it changes
  return { update(v) { view = v; refresh(); } };
}
