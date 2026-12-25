/**
 * The optional behaviour of a live page's words (io/site/live-extras.ts writes what is wanted): pure sums first, then the
 * small things that hang on the page. Styles are only set through element.style, which the page's rules allow.
 */

/** Which of `count` pictures, laid out from `top` over `height`, the reading line at `line` stands on; -1 above the list. */
export function lineStill(line: number, top: number, height: number, count: number): number {
  if (count < 1 || height <= 0 || line < top) return -1;
  return Math.min(count - 1, Math.floor(((line - top) / height) * count));
}

/** A sideways swipe: the next picture (1), the one before (-1), or nothing. */
export const swipeStep = (dx: number, dy: number): number => (Math.abs(dx) > 30 && Math.abs(dx) > Math.abs(dy) * 1.2 ? (dx < 0 ? 1 : -1) : 0);

export interface Spot {
  left: number;
  top: number;
  width: number;
  height: number;
}

/**
 * The thing "nearest ahead": the largest one in sight, by what of it is inside the window. The one named now stays until
 * another is clearly larger. -1 when nothing is in sight.
 */
export function nearest(count: number, box: (item: number) => Spot | null, win: { width: number; height: number }, now: number): number {
  let best = -1;
  let area = 0;
  let held = 0;
  for (let i = 0; i < count; i++) {
    const b = box(i);
    if (!b) continue;
    const a = Math.max(0, Math.min(win.width, b.left + b.width) - Math.max(0, b.left)) * Math.max(0, Math.min(win.height, b.top + b.height) - Math.max(0, b.top));
    if (i === now) held = a;
    if (a > area) [best, area] = [i, a];
  }
  return held > 0 && area < held * 1.15 ? now : best;
}

/**
 * The sign that the picture passes under, `travel` sections after it started to go: it grows as something 7.6% of a section ahead
 * would, rises `up` window heights and fades; gone when it is 2.4 times its size.
 */
export function signAt(travel: number): { scale: number; up: number; opacity: number; gone: boolean } {
  const s = 1 / Math.max(0.001, 1 - Math.abs(travel) / 0.076);
  const scale = Math.min(3.2, s);
  return { scale, up: (scale - 1) * 0.2, opacity: Math.min(1, Math.max(0, 2.4 - scale)), gone: s > 2.4 };
}

/** Is section `item` more than one away from the one at `position`, going the short way round? */
export const farFrom = (position: number, sections: number, item: number): boolean => Math.abs(sectionPosition(position, sections, item, 0.5) - position) > 1.5;

/** A burst of light over everything, gone by itself: for a jump to something far away. */
export function flash(root: HTMLElement): void {
  const el = root.ownerDocument.createElement('span');
  el.className = 'pl-flash';
  root.append(el);
  root.ownerDocument.defaultView!.setTimeout(() => el.remove(), 750);
}

/** The position, the shortest way from `position`, at which section `item` is in the middle (at `rest` within it). */
export function sectionPosition(position: number, sections: number, item: number, rest: number): number {
  if (sections < 1) return rest;
  const at = Math.round(position - rest);
  const delta = ((((item - at) % sections) + sections * 1.5) % sections) - sections / 2;
  return at + Math.floor(delta) + rest;
}

export const mailto = (to: string, who: string, what: string, kind = '', ask?: string): string =>
  `mailto:${to}?subject=${encodeURIComponent(kind.trim() ? kind.trim() : who.trim() && !ask ? `From ${who.trim()}` : 'Hello')}&body=${encodeURIComponent(what.trim() + (who.trim() ? `\n\n${ask ? `${ask} ` : ''}${who.trim()}` : ''))}`;

/** Two faces on a button's words (the look "Two faces"): the same words stand behind, in the other face. */
export function twoFaces(el: HTMLElement): void {
  if (el.querySelector('.pl-two') || el.children.length) return;
  const text = el.textContent ?? '';
  if (!text.trim()) return;
  const two = el.ownerDocument.createElement('span');
  two.className = 'pl-two';
  two.dataset.t = text;
  const front = el.ownerDocument.createElement('span');
  front.textContent = text;
  two.append(front);
  el.replaceChildren(two);
}

/** The rows of the drifting index flick through their pictures under the mouse. */
export function flicker(root: HTMLElement): () => void {
  const view = root.ownerDocument.defaultView!;
  let timer = 0;
  let img: HTMLImageElement | null = null;
  let first = '';
  const stop = () => {
    view.clearInterval(timer);
    if (img) img.src = first;
    img = null;
  };
  const over = (e: Event) => {
    if ((e as PointerEvent).pointerType === 'touch') return;
    const tile = (e.target as Element).closest?.<HTMLElement>('.pl-tile[data-flick]');
    const next = tile?.querySelector('img') ?? null;
    if (next === img) return;
    stop();
    if (!tile || !next) return;
    const all = tile.dataset.flick!.split(' ');
    img = next;
    first = img.src;
    let n = 0;
    timer = view.setInterval(() => {
      if (++n > 8) return stop();
      next.src = all[n % all.length];
    }, 170);
  };
  root.addEventListener('pointerover', over);
  root.addEventListener('focusin', over);
  return () => {
    stop();
    root.removeEventListener('pointerover', over);
    root.removeEventListener('focusin', over);
  };
}

/** A ring where a finger or the mouse tapped the picture. */
export function tapRings(root: HTMLElement): () => void {
  const view = root.ownerDocument.defaultView!;
  let down: { x: number; y: number; at: number } | null = null;
  const press = (e: PointerEvent) => {
    down = (e.target as Element).closest?.('a, button, input, textarea, .pl-page') ? null : { x: e.clientX, y: e.clientY, at: e.timeStamp };
  };
  const lift = (e: PointerEvent) => {
    if (!down || Math.hypot(e.clientX - down.x, e.clientY - down.y) > 10 || e.timeStamp - down.at > 450) return;
    down = null;
    const box = root.getBoundingClientRect();
    const ring = root.ownerDocument.createElement('span');
    ring.className = 'pl-ring';
    ring.style.left = `${e.clientX - box.left}px`;
    ring.style.top = `${e.clientY - box.top}px`;
    root.append(ring);
    view.setTimeout(() => ring.remove(), 500);
  };
  view.addEventListener('pointerdown', press, { passive: true });
  view.addEventListener('pointerup', lift, { passive: true });
  return () => {
    view.removeEventListener('pointerdown', press);
    view.removeEventListener('pointerup', lift);
  };
}

/** Say which of `list` stand inside `box`, less `margin` at its edges, as they scroll. Returns "stop". */
export function whileSeen(list: Element[], box: Element, margin: string, seen: (el: Element, inside: boolean) => void): () => void {
  const view = box.ownerDocument.defaultView!;
  if (!list.length || typeof view.IntersectionObserver !== 'function') return () => {};
  const watcher = new view.IntersectionObserver((all) => all.forEach((e) => seen(e.target, e.isIntersecting)), { root: box, rootMargin: margin });
  list.forEach((el) => watcher.observe(el));
  return () => watcher.disconnect();
}

/** Say so on `list` when its first picture is upright, once that is known. */
export function markUpright(list: HTMLElement): void {
  const picture = list.querySelector<HTMLImageElement>('img:not(.pl-grey)');
  if (!picture) return;
  const mark = () => list.classList.toggle('pl-tall', picture.naturalHeight > picture.naturalWidth);
  if (picture.naturalWidth) mark();
  else picture.addEventListener('load', mark, { once: true });
}

/**
 * Pictures that come into colour as they scroll in: a grey copy lies under each, and the picture itself grows out of a
 * circle over it (the stylesheet). Without the watcher nothing is hidden.
 */
export function comeToColour(holders: HTMLElement[], box: Element): () => void {
  if (typeof box.ownerDocument.defaultView!.IntersectionObserver !== 'function') return () => {};
  for (const holder of holders) {
    const picture = holder.querySelector<HTMLImageElement>(':scope > img:not(.pl-grey)');
    if (!picture || holder.classList.contains('pl-veiled')) continue;
    const grey = picture.cloneNode() as HTMLImageElement;
    grey.classList.add('pl-grey');
    grey.alt = '';
    holder.prepend(grey);
    holder.classList.add('pl-veiled');
  }
  return whileSeen(holders, box, '0px 0px -8% 0px', (el, inside) => inside && el.classList.add('pl-in'));
}
