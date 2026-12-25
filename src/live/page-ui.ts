/**
 * The words of a live page at work, over the picture that src/live/runtime.ts draws. It reads the picture only through
 * `LiveRun` (pause, sections, state.position) and works on the HTML that io/site/live-page.ts wrote; the viewer's
 * preview runs the very same code over the same HTML.
 */
import { SCREEN_SPOT } from '../engine/lib/popup-book/spots';
import { cardPlayer, type CardPlayer } from './card-player';
import { openCinema, type Cinema } from './cinema';
import { mountLens } from './lens';
import { liquidTile } from './liquid';
import { comeToColour, farFrom, flash, flicker, lineStill, mailto, markUpright, nearest, sectionPosition, signAt, swipeStep, tapRings, twoFaces, whileSeen } from './page-extra';

export interface PageUiOptions {
  /** Projects open at their own address (#slug) and Back works. Off in the editor's preview. */
  routing: boolean;
  /** True when a page opens over the picture, false when it closes: the picture stands still in between. */
  hold?(on: boolean): void;
  /** The index or another page (not a project) lies over the picture, or no longer does. */
  away?(on: boolean): void;
  /** One section on (1) or back (-1): the arrow buttons. */
  turn?(dir: number): void;
  /** A project opens beside the picture (its number), or closes (null): the picture stays live. */
  project?(item: number | null): void;
  /** A page that is no project opens over the live picture (or leaves): the picture hears Open all the same. */
  /** `item`: the thing of the picture that stands for that page (a page about a person: the first one). */
  cover?(on: boolean, item?: number): void;
  /** Watch a project's video where the picture shows it (null stops). */
  watch?(item: number | null): void;
  /** A small picture of the open project was clicked. */
  picture?(n: number): void;
  /** The view a disc menu shows: 0 main, 1 scenes, 2 one scene, 3 credits, 4 playing. */
  view?(n: number): void;
  /** A project flies the picture first: a disc menu's words wait for `live` to say it has nearly arrived. */
  flies?: boolean;
  /** Seconds a project's picture shows before the next one (Infinity: it stays). */
  every?(seconds: number): void;
  /** Back to the first section (a click on the name). */
  home?(): void;
}

export interface PageUi {
  /** A tap on a moving picture: watch it there, or else open its project. */
  watch(item: number): void;
  /** Call when the fall position changed: which words show. `sections`: how many the fall goes round, when known. */
  frame(position: number, sections?: number, stepAt?: number): void;
  /** What the running picture is doing: the big title, the name tag and a disc menu's words follow it. */
  live(info: LiveInfo): void;
  /** Open a project, sub page or "index"; '' closes. */
  open(route: string): void;
  /** Open the project the caption names, when it shows. */
  openNamed(): void;
  /** Open the project with this number (a thing in the picture was clicked). */
  pick(item: number): void;
  /** The open project's picture was tapped: fly into its video. False when the page has no such flight. */
  play(item: number): boolean;
  /** Mark which small picture of the open project shows (the number counts up and goes round). */
  picture(n: number): void;
  /** Close an open project (a drag or wheel on the picture that closes it). */
  close(): void;
  destroy(): void;
}

/**
 * When the current project's words show: while its picture is sharp. With Loop round the position counts for ever both ways,
 * so the section wraps by `sections`; the intro is only there on the first pass. Pure.
 */
/** How long the picture goes on moving behind a page that opened (ms), so that it sees the page come. */
const REST_AFTER = 700;

export function wordsAt(position: number, sections = 0, stepAt?: number): { section: number; intro: boolean; shown: boolean } {
  if (stepAt !== undefined) {
    // step by step: the words belong to the nearest rest point, and leave while the picture is on the way
    const at = Math.round(position - stepAt);
    return { section: sections > 0 ? ((at % sections) + sections) % sections : Math.max(0, at), intro: false, shown: Math.abs(position - stepAt - at) < 0.3 };
  }
  const whole = Math.floor(position);
  const section = sections > 0 ? ((whole % sections) + sections) % sections : Math.max(0, whole);
  const p = position - whole;
  const intro = position >= 0 && position < 0.2;
  return { section, intro, shown: !intro && p > 0.1 && p < 0.76 };
}

export interface LiveInfo {
  open: number;
  speed: number;
  hover: number;
  /** Where the picture's item stands, in pixels of the page. */
  box(item: number): { left: number; top: number; width: number; height: number; label?: string } | null;
  /** The corners of a thing of the picture, and which project is being watched where it is (-1 none). */
  quad?(item: number): number[] | null;
  watches?(): number;
}

/**
 * Where the big title on a picture goes: its bottom edge sits on the top of the middle thing, about as wide as it (never narrower
 * than two fifths of the window, or nearly all of a narrow one), inside the window and below the menu. Pure.
 */
export function titleBox(spot: { left: number; top: number; width: number } | null, win: { width: number; height: number }, navBottom: number): { left: number; bottom: number; width: number; maxSize: number; maxHeight: number } {
  const phone = win.width <= 700;
  const width = Math.round(Math.min(win.width * 0.94, Math.max(spot ? spot.width * 1.1 : 0, win.width * (phone ? 0.94 : 0.54))));
  const centre = spot ? spot.left + spot.width / 2 : win.width / 2;
  const left = Math.round(Math.min(win.width - width - win.width * 0.02, Math.max(win.width * 0.02, centre - width / 2)));
  const bottom = Math.max(navBottom + 56, Math.min(win.height * 0.9, spot ? spot.top : win.height * 0.26));
  return { left, bottom, width, maxSize: Math.round(win.width * (phone ? 0.2 : 0.11)), maxHeight: Math.max(48, Math.round(bottom - navBottom - 8)) };
}

/** How much of the big title is left while the picture moves fast. */
export const titleFade = (speed: number): number => {
  const t = Math.min(1, Math.max(0, (Math.abs(speed) - 2.5) / 5));
  return 1 - t * t * (3 - 2 * t) * 0.8;
};

/** The arrow key's step through a list of `count` lines. Pure. */
export const stepped = (at: number, key: string, count: number): number => (((at + (key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1)) % count) + count) % count;

/** A repeatable 0..1 from a number: where each letter comes from. */
const chance = (n: number): number => {
  const r = Math.sin(n * 12.9898) * 43758.5453;
  return r - Math.floor(r);
};

function gather(a: HTMLElement, title: string): void {
  a.textContent = '';
  a.setAttribute('aria-label', title);
  let i = 0;
  title.split(/\s+/).forEach((word, w) => {
    if (w) a.append(' ');
    const box = a.ownerDocument.createElement('span');
    box.className = 'pl-letters';
    box.setAttribute('aria-hidden', 'true');
    for (const ch of word) {
      const s = a.ownerDocument.createElement('span');
      s.className = 'pl-ch';
      s.textContent = ch;
      const k = chance(i + title.length);
      s.style.transitionDelay = `${Math.round(i * 45 + k * 260)}ms`;
      // (where a letter gathers from, for the looks that use it)
      s.style.setProperty('--x', `${Math.round((((k * 7) % 1) - 0.5) * 46)}px`);
      s.style.setProperty('--y', `${Math.round((k - 0.5) * 70)}px`);
      box.append(s);
      i++;
    }
    a.append(box);
  });
}

/** Soft ragged edges for the tiles of the Index, drawn once from noise. */
function cloudMasks(doc: Document): string[] {
  let seed = 11;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const S = 64;
  const lattice = new Float32Array(S * S).map(rnd);
  const noise = (x: number, y: number) => {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    let u = x - ix;
    let v = y - iy;
    u = u * u * (3 - 2 * u);
    v = v * v * (3 - 2 * v);
    const at = (i: number, j: number) => lattice[((iy + j) % S) * S + ((ix + i) % S)];
    return (at(0, 0) * (1 - u) + at(1, 0) * u) * (1 - v) + (at(0, 1) * (1 - u) + at(1, 1) * u) * v;
  };
  const fbm = (x: number, y: number) => noise(x, y) * 0.5 + noise(x * 2.1 + 9, y * 2.1) * 0.27 + noise(x * 4.3, y * 4.3 + 5) * 0.15 + noise(x * 8.7 + 3, y * 8.7) * 0.08;
  const soft = (t: number) => {
    const k = Math.min(1, Math.max(0, t));
    return k * k * (3 - 2 * k);
  };
  return [0, 1, 2, 3].map((n) => {
    const c = doc.createElement('canvas');
    c.width = 150;
    c.height = 120;
    const x = c.getContext('2d');
    if (!x) return '';
    const d = x.createImageData(c.width, c.height);
    for (let j = 0; j < c.height; j++) {
      for (let i = 0; i < c.width; i++) {
        const u = i / c.width;
        const v = j / c.height;
        const e = Math.min(u, 1 - u, v, 1 - v) * 2;
        d.data[(j * c.width + i) * 4 + 3] = 255 * soft((e - 0.03 + (fbm(u * 5 + n * 13, v * 4 + n * 7) - 0.5) * 0.55) / 0.3) * soft(e / 0.12);
      }
    }
    x.putImageData(d, 0, 0);
    return `url(${c.toDataURL()})`;
  });
}

/** After 20 s with a disc menu untouched a word bounces over it, another colour at each edge; any input wakes. Returns "stop". */
function idleSaver(root: HTMLElement, word: string, menu: () => boolean): { stop(): void; wake(): void } {
  const doc = root.ownerDocument;
  const view = doc.defaultView!;
  const ink = ['#ff3b3b', '#ffd21e', '#35e06a', '#2fd6ff', '#7d6bff', '#ff5fc4', '#ffffff'];
  let box: HTMLElement | null = null;
  let timer = 0;
  let frame = 0;
  const wake = (e?: Event) => {
    view.clearTimeout(timer);
    view.cancelAnimationFrame(frame);
    // (the tap that wakes it does nothing else)
    if (box && e?.type === 'pointerdown') view.addEventListener('click', (c) => (c.stopPropagation(), c.preventDefault()), { capture: true, once: true });
    box?.remove();
    box = null;
    timer = view.setTimeout(start, 20000);
  };
  const start = () => {
    if (!menu()) return void wake();
    box = doc.createElement('div');
    box.className = 'pl-saver';
    const b = box.appendChild(doc.createElement('b'));
    b.textContent = word;
    root.append(box);
    const still = view.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const speed = Math.max(70, Math.min(150, box!.clientWidth * 0.16));
    let [x, y, vx, vy, n, last] = [box!.clientWidth * 0.2, box!.clientHeight * 0.3, speed, speed * 0.78, 3, 0];
    const move = (t: number) => {
      const dt = last ? Math.min(0.1, (t - last) / 1000) : 0;
      last = t;
      const w = Math.max(0, box!.clientWidth - b.offsetWidth);
      const h = Math.max(0, box!.clientHeight - b.offsetHeight);
      x += still ? 0 : vx * dt;
      y += still ? 0 : vy * dt;
      if (x < 0 || x > w) [vx, x, n] = [-vx, Math.min(w, Math.max(0, x)), n + 1];
      if (y < 0 || y > h) [vy, y, n] = [-vy, Math.min(h, Math.max(0, y)), n + 1];
      b.style.transform = `translate(${x}px, ${y}px)`;
      b.style.color = ink[n % ink.length];
      frame = view.requestAnimationFrame(move);
    };
    frame = view.requestAnimationFrame(move);
  };
  const kinds = ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const;
  for (const k of kinds) view.addEventListener(k, wake, { capture: true, passive: true });
  wake();
  return {
    wake: () => wake(),
    stop: () => {
      for (const k of kinds) view.removeEventListener(k, wake, { capture: true });
      view.clearTimeout(timer);
      view.cancelAnimationFrame(frame);
      box?.remove();
    },
  };
}

/** Give the pictures under `scope` their address (io/site/live-page.ts keeps it aside until the page is looked at). */
function fillPictures(scope: Element): void {
  for (const img of scope.querySelectorAll<HTMLImageElement>('img[data-src]')) {
    img.loading = 'lazy';
    // (an upright picture says so: some looks set two of them side by side)
    img.addEventListener('load', () => img.closest('.pl-thumb')?.classList.toggle('pl-tall', img.naturalHeight > img.naturalWidth), { once: true });
    img.src = img.dataset.src!;
    img.removeAttribute('data-src');
  }
}

export function mountPageUi(root: HTMLElement, o: PageUiOptions): PageUi {
  const doc = root.ownerDocument;
  const view = doc.defaultView!;
  const $ = <T extends Element = HTMLElement>(s: string) => root.querySelector<T>(s);
  const sheet = $('.pl-sheet')!;
  const cap = $('.pl-cap')!;
  const link = cap.querySelector('a')!;
  const line = cap.querySelector('p')!;
  const close = $<HTMLButtonElement>('.pl-close')!;
  const pages = [...root.querySelectorAll<HTMLElement>('.pl-page')];
  const works = pages.filter((p) => p.classList.contains('pl-work'));
  const routes = new Set(pages.map((p) => p.dataset.route!));
  const openLink = cap.querySelector<HTMLAnchorElement>('.pl-go');
  const arrows = $('.pl-arrows');
  const hint = $('.pl-hint');
  const me = $('.pl-me');
  const nav = $('.pl-nav');
  root.classList.add('ui');
  if (root.classList.contains('pl-liquid')) {
    const tile = liquidTile(doc);
    if (tile) {
      root.style.setProperty('--pl-chrome', `url(${tile})`);
      root.classList.add('pl-chromed');
    }
  }
  const lens = root.classList.contains('pl-lensed') ? mountLens(root) : null;
  const goText = openLink?.textContent ?? '';
  /** The last word from the picture: where its things stand. */
  let seen: LiveInfo | null = null;
  let cinema: Cinema | null = null;
  cap.hidden = false;
  if (arrows) arrows.hidden = false;
  if (hint) hint.hidden = false;
  /** Step by step: the page has left its start, so big opening words stay small. */
  let started = false;
  const beside = root.classList.contains('pl-beside');
  const onPicture = root.classList.contains('pl-onpic');
  const disc = root.classList.contains('pl-disc');
  /** A project leaves the picture running and lets it fly there. */
  const cfg: DOMStringMap = $('.pl-cfg')?.dataset ?? {};
  /** The picture goes on behind every open page, and an open project is told to it. */
  const keeps = cfg.keep !== undefined;
  const flying = beside || onPicture || disc || keeps;
  /** Seconds before a project's next picture. */
  const nextAfter = disc ? 6.5 : Number(cfg.next) || Infinity;
  const faces = root.classList.contains('pl-btn-faces');
  const dress = () => {
    if (faces) root.querySelectorAll<HTMLElement>('.pl-nav a, .pl-go, .pl-shut, .pl-close, .pl-play, .pl-page .pl-links a, .pl-sub .pl-word:not(.pl-play)').forEach(twoFaces);
  };
  /** The item the caption names when it names what is ahead. */
  let ahead = -1;
  let at: [number, number | undefined, number | undefined] = [0, undefined, undefined];
  const big = $('.pl-big');
  const tag = $('.pl-tag');
  const heading = big?.dataset.name ?? '';
  let section = 0;
  let fitted = '';
  const front = root.classList.contains('pl-at-front');
  const top = root.classList.contains('pl-top');
  const station = $('.pl-station');

  let current = '';
  let shownRoute = '';
  let pushed = 0;
  let lastFocus: Element | null = null;
  let masked = false;

  /** A corner name never runs under the menu: it breaks into the room left of the buttons, smaller if one word needs it. */
  function clear(): void {
    if (!nav || !me) return;
    const name = me.querySelector('h1');
    me.style.maxWidth = '';
    if (!name) return;
    name.style.fontSize = name.style.lineHeight = '';
    if (!root.classList.contains('pl-small')) return;
    const at = me.getBoundingClientRect();
    const links = [...nav.children].map((c) => c.getBoundingClientRect()).filter((r) => r.width && r.bottom > at.top && r.top < at.bottom && r.right > at.left);
    if (!links.length) return;
    const space = Math.min(...links.map((r) => r.left)) - at.left - 10;
    if (space <= 0 || at.width <= space) return;
    me.style.maxWidth = `${space}px`;
    const widest = Math.max(...[...name.children].map((c) => (c as HTMLElement).offsetWidth), 0);
    const size = parseFloat(view.getComputedStyle(name).fontSize) || 17;
    if (widest > space) name.style.fontSize = `${Math.floor((size * space * 10) / widest) / 10}px`;
    name.style.lineHeight = '1.15';
  }

  /** The caption's place on the picture of the section it names (worked out at export). */
  let placed = -1;
  function stand(): void {
    if (cfg.places === undefined || placed < 0) return;
    const tall = root.clientWidth < root.clientHeight * 0.85;
    const at = (tall ? cfg.tall : cfg.places)?.[placed] ?? '';
    cap.dataset.pos = tall ? (at === 't' ? 't' : 'b') : at === 'r' ? 'br' : at === 't' ? 'tl' : 'bl';
  }

  /** On a narrow window the menu stands beside the name when both fit on one line, else under it. */
  function fit(): void {
    place();
    clear();
    stand();
  }
  function place(): void {
    if (!nav || !me) return;
    nav.style.cssText = '';
    const name = me.querySelector('h1');
    if (!name || root.clientWidth > 700 || shownRoute || !root.classList.contains('pl-small') || root.classList.contains('pl-at-low')) return;
    // With no caption and a hint the menu stands at the bottom, placed by the stylesheet alone.
    if (root.classList.contains('pl-at-none') && root.querySelector('.pl-hint')) return;
    const words = [...name.children].reduce((w, c) => w + (c as HTMLElement).offsetWidth, 0) + (name.children.length - 1) * 5;
    const links = [...nav.children].reduce((w, c) => w + (c as HTMLElement).offsetWidth, 0) + (nav.children.length - 1) * 14;
    if (16 + words + 20 + links + 14 > root.clientWidth) return;
    nav.style.cssText = `top: calc(env(safe-area-inset-top) + 3px); left: auto; right: 14px; max-width: none; flex-wrap: nowrap`;
  }
  const sized = typeof view.ResizeObserver === 'function' ? new view.ResizeObserver(fit) : null;
  sized?.observe(root);
  void doc.fonts?.ready.then(fit);
  let small: boolean | undefined;

  /** The opening words step into the corner; from the middle of the top they travel there. */
  /** Where the letters of the name stand, without the empty room beside them. */
  function nameBox(of: HTMLElement): DOMRect {
    const name = of.querySelector('h1');
    const range = name && typeof doc.createRange === 'function' ? doc.createRange() : null;
    if (!name || typeof range?.getBoundingClientRect !== 'function') return of.getBoundingClientRect();
    range.selectNodeContents(name);
    return range.getBoundingClientRect();
  }
  function setSmall(on: boolean): void {
    if (on === small) return void root.classList.toggle('pl-small', on);
    const travel = top && on && small === false && me && typeof me.animate === 'function' && !view.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? nameBox(me) : null;
    root.classList.toggle('pl-small', on);
    small = on;
    fit();
    if (!travel || !me) return;
    // the letters keep their shape: the small name starts as large as fits over the middle of the big one
    const box = me.getBoundingClientRect();
    const to = nameBox(me);
    if (!to.width || !to.height) return;
    const scale = Math.min(travel.width / to.width, travel.height / to.height);
    const move = (from: number, size: number, corner: number, end: number, endSize: number) => from + size / 2 - corner - scale * (end + endSize / 2 - corner);
    const start = `translate(${move(travel.left, travel.width, box.left, to.left, to.width)}px, ${move(travel.top, travel.height, box.top, to.top, to.height)}px) scale(${scale})`;
    me.animate([{ transform: start }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.3,1.35,.4,1)' });
  }
  // with the name at the top, a page that is left alone steps it aside too
  const later = top
    ? view.setTimeout(() => {
        started = true;
        setSmall(true);
      }, 7000)
    : 0;

  /* ---- the sign that the picture passes under ---- */
  const post = $('.pl-post');
  let signFrom: number | null = null;
  let signGo = false;
  if (post) {
    post.hidden = false;
    root.classList.add('pl-signing');
  }
  const leaveSign = () => (signGo = true);
  const signTimer = post ? view.setTimeout(leaveSign, 9000) : 0;
  function passSign(position: number): void {
    if (!post || post.hidden || !signGo) return;
    signFrom ??= position;
    const s = signAt(position - signFrom);
    post.style.transform = `translateY(${Math.round(-s.up * root.clientHeight)}px) scale(${s.scale})`;
    post.style.opacity = String(s.opacity);
    if (s.gone) {
      post.hidden = true;
      root.classList.remove('pl-signing');
    }
  }

  function frame(position: number, sections?: number, stepAt?: number): void {
    // nothing is open
    if (Number.isNaN(position)) return void cap.classList.remove('on');
    at = [position, sections, stepAt];
    passSign(position);
    const w = wordsAt(position, sections || works.length, stepAt);
    if (stepAt !== undefined) {
      started ||= Math.abs(position - stepAt) > 0.05;
      w.intro = !started && !root.classList.contains('pl-corner');
      if (w.intro) w.shown = false;
      // a quiet caption stays, and changes half way
      if (root.classList.contains('pl-at-low')) Object.assign(w, { intro: false, shown: true });
    }
    if (front) {
      // the panel is always there and names the room you are in
      const n = sections || works.length;
      const at = stepAt !== undefined ? Math.round(position - stepAt) : Math.floor(position + 0.22);
      w.section = n > 0 ? ((at % n) + n) % n : Math.max(0, at);
      w.shown = true;
    }
    // the big title names the one in the middle, half way changes it
    const light = cap.dataset.light?.split(',').map(Number);
    if (light) root.classList.toggle('pl-deep', position - Math.floor(position) >= light[0] && position - Math.floor(position) < light[1]);
    const count = sections || works.length;
    const middle = Math.round(position - (stepAt ?? 0.5));
    section = count > 0 ? ((middle % count) + count) % count : 0;
    // at the very top, every time round
    root.classList.toggle('pl-begin', stepAt === undefined && (count > 0 ? ((position % count) + count) % count : position) < 0.15);
    setSmall(top ? started : !w.intro || root.classList.contains('pl-corner'));
    if (cfg.when === 'always') Object.assign(w, { section: front ? w.section : section, shown: !w.intro });
    if (cfg.when === 'ahead') Object.assign(w, { section: Math.max(0, ahead), shown: ahead >= 0 });
    const work = w.section < works.length ? works[w.section] : null;
    if (w.shown && work && current !== work.dataset.route) {
      current = work.dataset.route!;
      const title = work.querySelector('h2')!.textContent ?? '';
      placed = w.section;
      stand();
      cap.classList.toggle('pl-long', title.length > 13);
      // on the front panel the display pops; elsewhere the letters gather
      if (front || cfg.move === 'fade') {
        link.textContent = title;
        station?.classList.remove('pl-pop');
        void station?.offsetWidth;
        station?.classList.add('pl-pop');
      } else {
        gather(link, title);
        // sliding letters follow close on each other
        if (cfg.move === 'slide') link.querySelectorAll<HTMLElement>('.pl-ch').forEach((c, i) => (c.style.transitionDelay = `${i * 16}ms`));
      }
      // a section whose first link is a page of this site (#about) is a door to it: the button says and opens that
      const door = work.querySelector<HTMLAnchorElement>('.pl-links a:first-child');
      const inside = door?.getAttribute('href')?.startsWith('#') && routes.has(door.getAttribute('href')!.slice(1)) ? door : null;
      const to = inside?.getAttribute('href') ?? `#${current}`;
      link.setAttribute('href', to);
      openLink?.setAttribute('href', to);
      if (openLink) openLink.textContent = inside ? inside.textContent : goText;
      const [first, ...more] = (work.dataset.line ?? '').split('\n');
      line.textContent = first;
      // (the front panel's display holds one line)
      if (more.length && !front) {
        const small = doc.createElement('small');
        small.textContent = more.join(' ').trim();
        line.append(small);
      }
      // a quiet caption: the button only where there is something to watch or visit
      if (openLink && root.classList.contains('pl-at-low') && !root.classList.contains('pl-btn-tags') && !root.classList.contains('pl-btn-paper')) openLink.hidden = !work.querySelector('.pl-video, .pl-links a[target]');
      if (openLink) cap.classList.toggle('pl-has-go', !openLink.hidden);
      if (root.classList.contains('pl-at-low') && !big) root.classList.toggle('pl-same', title.trim() === (me?.querySelector('h1')?.textContent ?? '').trim());
      if (faces && openLink) twoFaces(openLink);
      cap.classList.remove('on');
      void cap.offsetWidth;
      // a long word still fits the window
      link.style.fontSize = '';
      const room = root.clientWidth - 32;
      const widest = Math.max(0, ...[...link.querySelectorAll<HTMLElement>('.pl-letters')].map((b) => b.offsetWidth));
      if (widest > room) link.style.fontSize = `${Math.floor((parseFloat(view.getComputedStyle(link).fontSize) * room) / widest)}px`;
    }
    // a book shut at either end names nothing
    const bookShut = stepAt === 0 && count > 0 && (position < -0.5 || position > count - 0.5);
    root.classList.toggle('pl-shut-book', bookShut);
    cap.classList.toggle('on', w.shown && !!work && !bookShut);
    // (the paper look takes the project's two colours)
    if (work && root.classList.contains('pl-btn-paper')) {
      const style = view.getComputedStyle(work);
      root.style.setProperty('--pl-tab', style.getPropertyValue('--pl-bg') || '#fff6e3');
      root.style.setProperty('--pl-tabink', style.getPropertyValue('--pl-fg') || '#1a1550');
    }
  }

  /** What watches the open page scroll: the middle tile of a touch screen's list, pictures coming into colour. */
  let unwatch = () => {};
  function watchPage(name: string): void {
    unwatch();
    unwatch = () => {};
    const page = pages.find((p) => p.dataset.route === name);
    if (!page) return;
    if (name === 'index') {
      if (root.classList.contains('pl-ix-dream') && view.matchMedia?.('(hover: none)').matches) unwatch = whileSeen([...page.querySelectorAll('.pl-tile')], sheet, '-42% 0px -42% 0px', (el, inside) => el.classList.toggle('pl-awake', inside));
    } else if (root.classList.contains('pl-soft')) {
      const stills = page.querySelector<HTMLElement>('.pl-stills');
      if (stills) markUpright(stills);
      unwatch = comeToColour([...page.querySelectorAll<HTMLElement>('.pl-thumb, .pl-pic')], sheet);
    }
  }

  function show(route: string): void {
    // (the address of a menu that only leads to a page opens that page)
    const door = disc ? works.find((p) => p.dataset.route === route)?.dataset.door : undefined;
    const name = door && routes.has(door) ? door : routes.has(route) ? route : '';
    if (name === shownRoute) return;
    const was = shownRoute;
    shownRoute = name;
    if (cfg.cover !== undefined) {
      const sub = pages.find((p) => p.dataset.route === name && !p.classList.contains('pl-work'));
      o.cover?.(!!sub, sub?.classList.contains('pl-about') ? 0 : undefined);
    }
    const item = works.findIndex((p) => p.dataset.route === name);
    const work = item >= 0;
    const side = flying && work;
    o.away?.(!!name && !work);
    // the panel keeps its words while it slides away
    if (beside && name) root.classList.toggle('pl-panel', work);
    const leaving = !name && root.classList.contains('pl-panel');
    // a playing video stops with its page
    stopVideos();
    cinema?.close(true);
    cinema = null;
    for (const p of pages) {
      if (!leaving) p.classList.toggle('pl-on', p.dataset.route === name);
      if (name && p.dataset.route === name) fillPictures(p);
    }
    root.classList.toggle('pl-open', !!name);
    root.classList.toggle('pl-open-work', work);
    close.hidden = !name;
    shownThumb = 0;
    // a row under the mouse was showing in the picture
    if (rowed && !work) o.project?.(null);
    rowed = false;
    fit();
    if (name) {
      started = true;
      hint?.classList.add('pl-gone');
      if (top) setSmall(true);
      if (!was) lastFocus = (root.getRootNode() as Document).activeElement;
      sheet.scrollTop = 0;
      if (work && root.classList.contains('pl-soft')) fitWords(works[item]);
      const page = pages.find((q) => q.dataset.route === name);
      if (page && !disc) {
        wholeWord(page);
        void doc.fonts?.ready.then(() => wholeWord(page));
      }
      watchPage(name);
      if (name === 'index' && !masked) {
        masked = true;
        const masks = cloudMasks(doc);
        root.querySelectorAll<HTMLElement>('.pl-cloud').forEach((c, i) => c.style.setProperty('--m', masks[(i * 7) % 4]));
      }
      // back from a project to the list, the keyboard stands on the tile it came from
      const from = name === 'index' ? [...root.querySelectorAll<HTMLAnchorElement>('.pl-index a.pl-tile')].find((a) => a.getAttribute('href') === `#${was}`) : undefined;
      (from ?? sheet).focus({ preventScroll: true });
      // (going back to an address with #, the browser drops the focus after this: say it once more)
      if (from) view.setTimeout(() => shownRoute === name && from.focus({ preventScroll: true }), 60);
      if (side) {
        if (cfg.flash !== undefined && farFrom(at[0], at[1] || works.length, item)) flash(root);
        o.hold?.(false);
        if (cfg.behind !== undefined) o.cover?.(false);
        o.project?.(item);
        picture(0);
        o.every?.(nextAfter);
        if (disc) {
          if (o.flies) root.classList.remove('pl-arrived');
          else root.classList.add('pl-arrived');
          view_(works[item], 'main');
        }
        if (onPicture) tint(works[item]);
      } else {
        // (beside the open sheet stands the section that leads to this page)
        const behind = cfg.behind !== undefined ? works.findIndex((p) => p.querySelector('.pl-links a')?.getAttribute('href') === `#${name}`) : -1;
        if (flying) o.project?.(behind < 0 ? null : behind);
        if (cfg.behind !== undefined) o.cover?.(true);
        // (the picture still sees the page come, then rests behind it)
        if (keeps) o.hold?.(false);
        else view.setTimeout(() => shownRoute === name && o.hold?.(true), REST_AFTER);
      }
    } else {
      if (cfg.behind !== undefined) o.cover?.(false);
      o.hold?.(false);
      if (flying) o.project?.(null);
      (lastFocus as HTMLElement | null)?.focus?.({ preventScroll: true });
    }
  }

  /** The colours of the open project, for the Close button and the menu that stand outside it. */
  function tint(work: HTMLElement): void {
    const fg = view.getComputedStyle(work).getPropertyValue('--pl-fg');
    if (fg) root.style.setProperty('--pl-fg', fg);
    else root.style.removeProperty('--pl-fg');
  }

  function stopVideos(): void {
    for (const p of root.querySelectorAll<HTMLElement>('.pl-video')) {
      if (p.dataset.link === undefined) continue;
      p.replaceChildren(...(templates.get(p) ?? []));
      delete p.dataset.link;
    }
  }

  /* ---- the pictures of an open project: picked by reading past them, or swiped on the picture ---- */
  const thumbsOn = () => [...root.querySelectorAll<HTMLElement>('.pl-page.pl-on .pl-thumb')];
  let shownThumb = 0;
  function pickThumb(n: number): void {
    shownThumb = n;
    o.picture?.(n);
    picture(n);
  }
  const reading = () => {
    const list = $('.pl-page.pl-on .pl-thumbs');
    if (!list || !shownRoute || disc || sheet.scrollTop < 4) return;
    const box = sheet.getBoundingClientRect();
    const r = list.getBoundingClientRect();
    const n = lineStill(box.top + box.height * 0.66, r.top, r.height, list.children.length);
    if (n >= 0 && n !== shownThumb) pickThumb(n);
  };
  sheet.addEventListener('scroll', reading, { passive: true });
  // the film page of the two-faces look: the wheel reads on wherever the mouse stands, over the picture too
  const readOn = (e: WheelEvent) => {
    if (!e.ctrlKey && root.classList.contains('pl-open-work') && !sheet.contains(e.target as Node)) sheet.scrollTop += e.deltaY * (e.deltaMode === 1 ? 32 : 1);
  };
  if (faces) root.addEventListener('wheel', readOn, { passive: true });
  let swipe: { x: number; y: number } | null = null;
  const swipeFrom = (e: PointerEvent) => {
    swipe = shownRoute && !disc && !(e.target as Element).closest?.('.pl-page, a, button') ? { x: e.clientX, y: e.clientY } : null;
  };
  const swipeTo = (e: PointerEvent) => {
    const by = swipe ? swipeStep(e.clientX - swipe.x, e.clientY - swipe.y) : 0;
    swipe = null;
    const list = thumbsOn();
    if (!by || !list.length || !shownRoute) return;
    pickThumb((list.findIndex((t) => t.getAttribute('aria-pressed') === 'true') + by + list.length) % list.length);
  };
  view.addEventListener('pointerdown', swipeFrom, { passive: true });
  view.addEventListener('pointerup', swipeTo, { passive: true });

  /* ---- the rows of the index show their project in the picture ---- */
  let rowed = false;
  const rowOver = (e: PointerEvent) => {
    if (e.pointerType !== 'mouse' || shownRoute !== 'index' || !keeps || !root.classList.contains('pl-ix-rows')) return;
    const tile = (e.target as Element).closest?.<HTMLElement>('.pl-tile[data-item]');
    if (!tile) return;
    rowed = true;
    o.project?.(Number(tile.dataset.item));
  };
  root.addEventListener('pointerover', rowOver);
  const unflicker = root.classList.contains('pl-ix-dream') ? flicker(root) : null;
  const unring = cfg.ring !== undefined ? tapRings(root) : null;

  /* ---- the name in the corner as a link ---- */
  const name = me?.querySelector('h1');
  const nameGo = () => {
    const about = pages.find((p) => p.classList.contains('pl-about')) ?? pages.find((p) => p.classList.contains('pl-sub'));
    if (cfg.name === 'about' && about) return go(about.dataset.route!);
    if (shownRoute) shut();
    o.home?.();
  };
  const nameKey = (e: KeyboardEvent) => {
    if (e.key === 'Enter') nameGo();
  };
  if (name && cfg.name) {
    name.classList.add('pl-namelink');
    name.setAttribute('role', 'link');
    name.tabIndex = 0;
    name.addEventListener('click', nameGo);
    name.addEventListener('keydown', nameKey);
  }

  const send = (e: Event) => {
    const form = (e.target as Element).closest?.<HTMLFormElement>('.pl-form');
    if (!form) return;
    e.preventDefault();
    const field = (n: string) => (form.elements.namedItem(n) as HTMLInputElement | null)?.value ?? '';
    if (o.routing) view.location.href = mailto(form.dataset.to!, field('who'), field('what'), field('kind'), (form.elements.namedItem('who') as HTMLElement | null)?.dataset.ask);
  };
  root.addEventListener('submit', send);

  /* ---- the hint ---- */
  let hintGone = 0;
  if (hint) {
    const touch = view.matchMedia?.('(pointer: coarse)').matches;
    if (touch && hint.dataset.touch) hint.textContent = hint.dataset.touch;
    if (!hint.textContent) hint.hidden = true;
    if (cfg.bob !== undefined) {
      hint.classList.add('pl-bob');
      hintGone = view.setTimeout(() => hint.classList.add('pl-gone'), 14000);
    }
  }
  dress();

  /* ---- a disc menu left alone for 20 s: a word bounces about ---- */
  const saver = disc && cfg.saver ? idleSaver(root, cfg.saver, () => {
    const work = shownRoute ? works.find((p) => p.dataset.route === shownRoute) : undefined;
    return !!work && work.dataset.view !== 'play' && work.dataset.view !== 'shot';
  }) : null;

  /* ---- the disc menu ---- */
  const itemsOf = (work: HTMLElement): HTMLElement[] => [...work.querySelectorAll<HTMLElement>(`.pl-view-${work.dataset.view} .pl-item`)];
  function choose(work: HTMLElement, item: HTMLElement | undefined, focus = false): void {
    for (const b of itemsOf(work)) b.classList.toggle('on', b === item);
    if (focus) item?.focus({ preventScroll: true });
  }
  /** A title whose longest word is wider than its panel gets smaller; it is never broken inside a word. */
  function fitWords(work: HTMLElement): void {
    const h = work.querySelector<HTMLElement>('h2');
    if (!h) return;
    const set = () => {
      h.style.fontSize = '';
      if (h.clientWidth && h.scrollWidth > h.clientWidth + 1) h.style.fontSize = `${Math.floor((parseFloat(view.getComputedStyle(h).fontSize) * h.clientWidth) / h.scrollWidth)}px`;
    };
    set();
    void doc.fonts?.ready.then(set);
  }
  /** A title that is too long for two lines gets smaller. */
  /** A long word in the page's title is made smaller, never cut in two. */
  function wholeWord(page: HTMLElement): void {
    const h = page.querySelector<HTMLElement>('h1, h2');
    if (!h?.clientWidth) return;
    h.style.fontSize = '';
    h.style.overflowWrap = 'normal';
    const size = parseFloat(view.getComputedStyle(h).fontSize);
    const wide = h.scrollWidth;
    if (wide > h.clientWidth + 1) h.style.fontSize = `${Math.max(18, Math.floor((size * h.clientWidth) / wide))}px`;
    h.style.overflowWrap = '';
  }
  function fitTitle(work: HTMLElement): void {
    const h = work.querySelector<HTMLElement>('.pl-view-main h2');
    if (!h) return;
    h.style.fontSize = '';
    let size = parseFloat(view.getComputedStyle(h).fontSize);
    for (let i = 0; i < 24 && size > 24 && (h.scrollWidth > h.clientWidth + 1 || h.offsetHeight > size * 2.3); i++) h.style.fontSize = `${(size *= 0.93)}px`;
  }
  function view_(work: HTMLElement, name: string, from?: string): void {
    work.dataset.view = name;
    // (the 20 seconds count from here, not from the last thing done on the wall)
    saver?.wake();
    o.view?.(Math.max(0, ['main', 'scenes', 'shot', 'credits', 'play'].indexOf(name)));
    const items = itemsOf(work);
    // going back, the line that led here is chosen again
    choose(work, (from ? items.find((b) => b.dataset.go === from) : undefined) ?? items.find((b) => b.getAttribute('aria-pressed') === 'true') ?? items[0], true);
    if (name === 'main') {
      fitTitle(work);
      void doc.fonts?.ready.then(() => fitTitle(work));
    }
  }
  let shot = 0;
  function showShot(work: HTMLElement, n: number): void {
    const count = work.querySelectorAll('.pl-scene').length;
    if (!count) return;
    shot = ((n % count) + count) % count;
    o.every?.(Infinity);
    o.picture?.(shot);
  }
  function go_(work: HTMLElement, b: HTMLElement): void {
    const at = work.dataset.view!;
    switch (b.dataset.go) {
      case 'close':
        return shut();
      case 'play': {
        stopVideos();
        const a = work.querySelector<HTMLAnchorElement>('.pl-view-play .pl-play');
        view_(work, 'play');
        // (several videos: the line says which, and the next one is offered)
        const list = [...work.querySelectorAll<HTMLElement>('.pl-vid')];
        if (a && list.length) {
          const n = Number(b.dataset.video) || 0;
          if (a.dataset.youtube !== undefined) a.dataset.youtube = list[n].dataset.youtube ?? '';
          a.href = list[n].dataset.href ?? a.href;
          const yt = work.querySelector<HTMLAnchorElement>('.pl-yt');
          if (yt) yt.href = a.href;
          list.forEach((v, i) => (v.parentElement!.hidden = i !== (n + 1) % list.length));
        }
        if (a && o.routing) play(a);
        return;
      }
      case 'main':
        stopVideos();
        o.every?.(6.5);
        return view_(work, 'main', at);
      case 'scenes':
        o.every?.(6.5);
        return view_(work, 'scenes', at === 'main' ? undefined : 'shot');
      case 'credits':
        return view_(work, 'credits');
      case 'shot':
        showShot(work, Number(b.dataset.picture));
        return view_(work, 'shot', 'scenes');
      case 'prev':
        return showShot(work, shot - 1);
      case 'next':
        return showShot(work, shot + 1);
    }
  }
  /** Arrow keys move the little arrows, Escape goes back a view. True when the key was the menu's. */
  function discKey(e: KeyboardEvent): boolean {
    const work = disc && shownRoute ? works.find((p) => p.dataset.route === shownRoute) : undefined;
    if (!work || e.altKey || e.metaKey || e.ctrlKey) return false;
    const at = work.dataset.view!;
    if ((e.key === 'Escape' || e.key === 'Backspace') && at !== 'main') {
      e.preventDefault();
      const back = work.querySelector<HTMLElement>(`.pl-view-${at} [data-go="${at === 'shot' ? 'scenes' : 'main'}"]`);
      if (back) go_(work, back);
      return true;
    }
    if (!e.key.startsWith('Arrow') || (e.target as Element).closest?.('video')) return false;
    e.preventDefault();
    if (at === 'shot' && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
      showShot(work, shot + (e.key === 'ArrowRight' ? 1 : -1));
      return true;
    }
    const items = itemsOf(work);
    if (items.length) choose(work, items[stepped(items.findIndex((b) => b.classList.contains('on')), e.key, items.length)], true);
    return true;
  }
  const hoverItem = (e: Event) => {
    const b = (e.target as Element).closest?.<HTMLElement>('.pl-item');
    const work = b?.closest<HTMLElement>('.pl-discwork');
    if (b && work) choose(work, b);
  };
  if (disc) for (const type of ['pointerover', 'focusin']) root.addEventListener(type, hoverItem);

  /** Words on a live picture: arrow keys choose among the pictures of the open project. */
  function stillKey(e: KeyboardEvent): boolean {
    if (!shownRoute || disc || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') || e.altKey || e.metaKey || e.ctrlKey) return false;
    if ((e.target as Element).closest?.('input, textarea, select, video')) return false;
    const thumbs = [...root.querySelectorAll<HTMLElement>('.pl-page.pl-on .pl-thumb')];
    if (!thumbs.length) return false;
    e.preventDefault();
    const at = thumbs.findIndex((t) => t.getAttribute('aria-pressed') === 'true');
    pickThumb(stepped(at, e.key, thumbs.length));
    return true;
  }

  /* ---- the big title and the name tag ---- */
  function setText(el: HTMLElement, text: string): void {
    if (el.getAttribute('data-text') === text) return;
    el.setAttribute('data-text', text);
    const parts = text.split(/\s+/);
    // the page's own name, when short, stands one word to a line
    if (el.classList.contains('pl-big-name') && parts.length <= 3) {
      el.replaceChildren(
        ...parts.map((word) => {
          const s = doc.createElement('span');
          s.textContent = word;
          return s;
        }),
      );
    } else el.textContent = text;
  }

  function placeTitle(info: LiveInfo): void {
    if (!big) return;
    const named = big.classList.contains('pl-big-name');
    const work = works.length ? works[section % works.length] : null;
    const text = named ? heading : (work?.querySelector('h2')?.textContent ?? heading);
    big.hidden = false;
    setText(big, text);
    root.classList.toggle('pl-same', text.trim() === heading.trim());
    const win = { width: root.clientWidth, height: root.clientHeight };
    if (!win.width) return;
    let top: number;
    let box: ReturnType<typeof titleBox>;
    if (named) {
      const phone = win.width <= 700;
      box = { left: 0, bottom: 0, width: win.width, maxSize: Math.round(win.width * (phone ? 0.25 : 0.134)), maxHeight: win.height * 0.9 };
    } else {
      const navBottom = nav ? nav.offsetTop + nav.offsetHeight : 0;
      box = titleBox(info.box(section), win, navBottom);
    }
    const key = `${text}|${box.width}|${box.maxSize}|${Math.round(box.maxHeight / 8)}`;
    if (key !== fitted) {
      fitted = key;
      let lo = 20;
      let hi = box.maxSize;
      big.style.width = 'max-content';
      // a word is never broken to make the letters larger (only one too long at the smallest size)
      big.style.overflowWrap = 'normal';
      for (let i = 0; i < 9; i++) {
        const mid = (lo + hi) / 2;
        big.style.fontSize = `${mid}px`;
        big.style.maxWidth = `${box.width}px`;
        // (a title on a picture takes two lines at most)
        if (big.scrollWidth <= box.width + 1 && big.offsetHeight <= (named ? box.maxHeight : Math.min(box.maxHeight, mid * 2))) lo = mid;
        else hi = mid;
      }
      if (lo === 20) big.style.overflowWrap = '';
      big.style.fontSize = `${Math.floor(lo)}px`;
      big.style.width = `${box.width}px`;
    }
    const size = parseFloat(big.style.fontSize) || 0;
    top = named ? (win.height - big.offsetHeight) / 2 : box.bottom - big.offsetHeight + size * 0.1;
    big.style.transform = `translate(${box.left}px, ${Math.round(Math.max(named ? 0 : (nav?.offsetHeight ?? 0) + 8, top))}px)`;
    // (and it leaves while the picture flies into a project)
    big.style.opacity = String((info.hover >= 0 && tag ? 0.1 : titleFade(info.speed)) * Math.max(0, 1 - info.open * 2));
  }

  function placeTag(info: LiveInfo): void {
    if (!tag) return;
    const box = info.hover >= 0 && !shownRoute ? info.box(info.hover) : null;
    const work = works[info.hover];
    tag.hidden = !box || (!box.label && !work);
    if (tag.hidden || !box) return;
    const title = box.label ?? work?.querySelector('h2')?.textContent ?? '';
    const [b, small] = [...tag.children] as HTMLElement[];
    if (b.textContent !== title) {
      b.textContent = title;
      small.textContent = (work?.dataset.line ?? '').split('\n')[0];
    }
    const x = Math.min(Math.max(0, box.left), Math.max(0, root.clientWidth - tag.offsetWidth));
    const y = Math.min(Math.max(0, box.top + box.height - tag.offsetHeight), Math.max(0, root.clientHeight - tag.offsetHeight));
    tag.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  }

  /* ---- into the video ---- */

  /** Fly into the video of this project. False when it has none to fly into. */
  function fly(n: number, chosen?: HTMLAnchorElement): boolean {
    const work = works[n];
    const a = chosen ?? work?.querySelector<HTMLAnchorElement>('.pl-play');
    if (!a || !o.routing || !root.classList.contains('pl-fly')) return false;
    const picture = work.querySelector<HTMLImageElement>('.pl-stills img');
    const spot = seen?.box(n);
    const side = Math.min(root.clientWidth, root.clientHeight) * 0.6;
    const box = spot ? { x: spot.left, y: spot.top, w: spot.width, h: spot.height } : { x: (root.clientWidth - side) / 2, y: (root.clientHeight - side) / 2, w: side, h: side };
    const youtube = a.dataset.youtube;
    cinema?.close(true);
    // Back closes the film alone, not the page under it
    if (o.routing && !view.history.state?.rsmpsFilm) view.history.pushState({ rsmpsFilm: true }, '');
    cinema = openCinema(root, {
      title: work.querySelector('h2')?.textContent ?? '',
      still: picture?.getAttribute('data-src') ?? picture?.getAttribute('src') ?? '',
      box,
      ...(youtube !== undefined ? (/^[A-Za-z0-9_-]{11}$/.test(youtube) ? { youtube } : {}) : { file: a.dataset.video }),
      stop: 'Stop',
      onStop: () => stopFilm(),
    });
    return true;
  }
  /** Leave the film: its step of history goes with it. */
  function stopFilm(): void {
    if (!cinema) return;
    cinema.close();
    cinema = null;
    if (o.routing && view.history.state?.rsmpsFilm) view.history.back();
  }
  const escapeCinema = (e: KeyboardEvent) => {
    if (!cinema || e.key !== 'Escape') return;
    e.preventDefault();
    e.stopImmediatePropagation();
    stopFilm();
  };
  view.addEventListener('keydown', escapeCinema, true);

  /* ---- stills under the mouse ---- */
  let trail: HTMLImageElement | null = null;
  let trailOn = -1;
  let trailAt = 0;
  function showTrail(info: LiveInfo): void {
    if (!root.classList.contains('pl-trailing')) return;
    const n = shownRoute || cinema || !works.length || info.hover < 0 ? -1 : info.hover % works.length;
    const stills = n >= 0 && works[n].querySelector('.pl-video, .pl-links a[target]') ? [...works[n].querySelectorAll<HTMLImageElement>('.pl-stills img')] : [];
    const box = stills.length > 1 ? info.box(info.hover) : null;
    if (!box) {
      trail?.remove();
      trail = null;
      trailOn = -1;
      return;
    }
    const now = view.performance.now();
    if (trailOn !== n) {
      trailOn = n;
      trailAt = now;
      // fetched as the mouse arrives, so they are there when they are due
      for (const img of stills.slice(0, 9)) if (img.dataset.src) new view.Image().src = img.dataset.src;
    }
    const t = (now - trailAt) / 1000 - 0.15;
    if (t <= 0) return;
    const at = stills[(1 + Math.floor(Math.min(t, 1.2) * 6)) % stills.length];
    const src = at.getAttribute('data-src') ?? at.getAttribute('src') ?? '';
    if (!trail) {
      trail = doc.createElement('img');
      trail.className = 'pl-trail';
      trail.alt = '';
      root.append(trail);
    }
    if (trail.getAttribute('src') !== src) trail.src = src;
    // as wide as the picture and in the still's own shape, round the same middle
    const height = at.naturalWidth ? (box.width * at.naturalHeight) / at.naturalWidth : trail.naturalWidth ? (box.width * trail.naturalHeight) / trail.naturalWidth : box.height;
    const h = Math.min(box.height, height);
    Object.assign(trail.style, { left: `${box.left}px`, top: `${box.top + (box.height - h) / 2}px`, width: `${box.width}px`, height: `${h}px` });
  }

  /* ---- watched where it is: the video on the moving picture ---- */
  let onCard: CardPlayer | null = null;
  let watched = -1;
  function stopWatching(): void {
    if (!onCard) return;
    onCard.close();
    onCard = null;
    watched = -1;
    root.classList.remove('pl-watching');
    o.watch?.(null);
  }
  /** False when there is nothing to watch on the picture. */
  function watchOnCard(n: number): boolean {
    const a = works[n]?.querySelector<HTMLAnchorElement>('.pl-play');
    if (!a || !o.watch || cfg.oncard === undefined || a.hasAttribute('data-tab')) return false;
    const youtube = a.dataset.youtube;
    if (youtube !== undefined ? !/^[A-Za-z0-9_-]{11}$/.test(youtube) : !a.dataset.video) return false;
    stopWatching();
    stopVideos();
    watched = n;
    root.classList.add('pl-watching');
    o.watch(n);
    onCard = cardPlayer(root, { title: works[n].querySelector('h2')?.textContent ?? '', youtube, file: a.dataset.video, onStop: stopWatching });
    return true;
  }
  const stopKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') stopWatching();
  };
  view.addEventListener('keydown', stopKey);

  function live(info: LiveInfo): void {
    seen = info;
    showTrail(info);
    if (disc && info.open > 0.85) root.classList.add('pl-arrived');
    placeTitle(info);
    placeTag(info);
    const fast = Number(cfg.fast) || 0;
    onCard?.place(info.quad?.(SCREEN_SPOT + watched) ?? null);
    if (onCard && info.watches?.() !== watched) stopWatching();
    if (fast) cap.classList.toggle('pl-fast', Math.abs(info.speed) > fast);
    if (cfg.when === 'ahead') {
      const next = nearest(works.length, (i) => info.box(i), { width: root.clientWidth, height: root.clientHeight }, ahead);
      if (next !== ahead) {
        ahead = next;
        frame(...at);
      }
    }
  }

  function picture(n: number): void {
    const thumbs = root.querySelectorAll<HTMLElement>('.pl-page.pl-on .pl-thumb');
    if (!thumbs.length) return;
    const at = ((n % thumbs.length) + thumbs.length) % thumbs.length;
    thumbs.forEach((t, i) => t.setAttribute('aria-pressed', String(i === at)));
  }

  /** Left and right arrow keys turn the open panel. */
  function turnPanel(e: KeyboardEvent): boolean {
    if (!root.classList.contains('pl-panel') || !shownRoute || (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight')) return false;
    if ((e.target as Element).closest?.('input, textarea, select, video') || e.altKey || e.metaKey || e.ctrlKey) return false;
    const a = root.querySelector<HTMLAnchorElement>(`.pl-page.pl-on .pl-step[data-dir="${e.key === 'ArrowRight' ? 1 : -1}"]`);
    if (!a) return false;
    e.preventDefault();
    a.click();
    return true;
  }

  const hashRoute = (): string => {
    try {
      return decodeURIComponent(view.location.hash.slice(1));
    } catch {
      return '';
    }
  };
  function go(route: string, replace = false): void {
    if (o.routing) {
      const url = route ? `#${route}` : view.location.pathname + view.location.search;
      if (replace) view.history.replaceState(view.history.state, '', url);
      else {
        pushed++;
        view.history.pushState({ rsmpsPage: true }, '', url);
      }
    }
    show(route);
  }
  function shut(): void {
    if (o.routing && pushed > 0) {
      pushed--;
      view.history.back();
    } else go('', true);
  }

  /** What a video's paragraph held before Play, to put back. */
  const templates = new Map<HTMLElement, Node[]>();
  function play(a: HTMLAnchorElement): void {
    const p = a.parentElement!;
    templates.set(p, [...p.childNodes]);
    p.dataset.link = '1';
    const id = a.dataset.youtube;
    if (id !== undefined) {
      if (!/^[A-Za-z0-9_-]{11}$/.test(id)) return;
      const f = doc.createElement('iframe');
      f.setAttribute('allow', 'autoplay; fullscreen; encrypted-media; picture-in-picture');
      f.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      f.title = 'Video player';
      f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1&rel=0&playsinline=1`;
      p.replaceChildren(f);
    } else {
      const v = doc.createElement('video');
      v.controls = true;
      v.autoplay = true;
      v.playsInline = true;
      v.src = a.dataset.video!;
      p.replaceChildren(v);
    }
  }

  /** The hint has done its work once the visitor does anything, and the name at the top steps aside. */
  const used = () => {
    hint?.classList.add('pl-gone');
    leaveSign();
    if (top) {
      started = true;
      setSmall(true);
    }
  };
  const inputs = ['wheel', 'pointerdown', 'keydown'] as const;
  if (hint || top || post) for (const type of inputs) view.addEventListener(type, used, { passive: true });

  const click = (e: MouseEvent) => {
    const arrow = (e.target as Element).closest?.('.pl-arrow');
    if (arrow) {
      used();
      o.turn?.(Number(arrow.getAttribute('data-step')));
      return;
    }
    if ((e.target as Element).closest?.('.pl-shut')) return shut();
    const copy = (e.target as Element).closest?.<HTMLElement>('.pl-copy');
    if (copy) {
      void view.navigator.clipboard?.writeText(copy.dataset.copy!).then(() => (copy.textContent = 'Copied'));
      return;
    }
    const choice = (e.target as Element).closest?.<HTMLElement>('.pl-discwork button.pl-item, .pl-discwork button.pl-frame');
    if (choice) return go_(choice.closest<HTMLElement>('.pl-discwork')!, choice);
    const thumb = (e.target as Element).closest?.('.pl-thumb');
    if (thumb) {
      const n = Number(thumb.getAttribute('data-picture'));
      pickThumb(n);
      return;
    }
    const a = (e.target as Element).closest?.('a');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (a.classList.contains('pl-play')) {
      // a new tab is the browser's own business
      if (o.routing && a.hasAttribute('data-tab')) return;
      e.preventDefault();
      const n = works.findIndex((p) => p.contains(a));
      if (o.routing && cfg.oncard !== undefined && works[n]?.querySelector('.pl-play') === a) {
        if (shownRoute) shut();
        if (watchOnCard(n)) return;
      }
      if (o.routing && !fly(n, a as HTMLAnchorElement)) {
        stopVideos();
        play(a as HTMLAnchorElement);
      }
      return;
    }
    // Watch: the project opens behind, and the flight goes into its video
    if (a === openLink && root.classList.contains('pl-fly')) {
      const n = works.findIndex((p) => `#${p.dataset.route}` === a.getAttribute('href'));
      if (n >= 0 && works[n].querySelector('.pl-play:not([data-tab])')) {
        e.preventDefault();
        go(works[n].dataset.route!);
        fly(n);
        return;
      }
    }
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      e.preventDefault();
      // Back and Next turn the page without piling up history (flat: nor does a page opened from another)
      go(href.slice(1), a.hasAttribute('data-turn') || (cfg.flat !== undefined && !!shownRoute));
    } else if (!o.routing) e.preventDefault();
  };
  root.addEventListener('click', click);
  close.addEventListener('click', shut);
  // Soft panel: a tap above (or beside) the words closes it, and words that have scrolled up pass under a veil
  const soft = root.classList.contains('pl-soft');
  const veil = () => root.classList.toggle('pl-scrolled', sheet.scrollTop > (root.clientWidth < root.clientHeight ? root.clientHeight * 0.34 : 24));
  if (soft) {
    sheet.addEventListener('click', (e) => {
      if (shownRoute && !(e.target as Element).closest?.('.pl-page')) {
        e.stopPropagation();
        shut();
      }
    });
    sheet.addEventListener('scroll', veil, { passive: true });
  }
  // while a page is open the wheel, fingers and keys scroll that page, not the fall
  const keep = (e: Event) => {
    if (shownRoute) e.stopPropagation();
  };
  for (const type of ['wheel', 'touchmove', 'keydown'] as const) root.addEventListener(type, keep);
  /* ---- a numbered index: typing a page number opens it ---- */
  let typed = '';
  let typedAt = 0;
  function dial(e: KeyboardEvent): boolean {
    if (shownRoute !== 'index' || !root.classList.contains('pl-ix-teletext') || !/^\d$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return false;
    typed = (e.timeStamp - typedAt > 2000 ? '' : typed) + e.key;
    typedAt = e.timeStamp;
    if (typed.length < 3) return true;
    const tile = root.querySelectorAll<HTMLAnchorElement>('.pl-index a.pl-tile')[Number(typed) - 101];
    typed = '';
    tile?.click();
    return true;
  }
  const key = (e: KeyboardEvent) => {
    if (dial(e)) return;
    if (turnPanel(e) || discKey(e) || stillKey(e)) return;
    if (e.key === 'Escape' && shownRoute) shut();
    else if (e.key === 'Enter' && !shownRoute && cap.classList.contains('on') && current && !(e.target as Element).closest?.('a, button, input, textarea, select')) {
      e.preventDefault(); // or the key would also press whatever the opening page focuses
      go(current);
    }
  };
  const escape = (e: KeyboardEvent) => {
    if (turnPanel(e) || discKey(e) || stillKey(e)) return;
    if (e.key === 'Escape' && shownRoute) shut();
  };
  root.addEventListener('keydown', escape);
  const sync = () => {
    if (cinema && !view.history.state?.rsmpsFilm) {
      cinema.close();
      cinema = null;
    }
    show(hashRoute());
  };
  if (o.routing) {
    view.addEventListener('keydown', key);
    view.addEventListener('popstate', sync);
    view.addEventListener('hashchange', sync);
    sync();
  }

  return {
    watch(item: number) {
      if (!watchOnCard(item)) this.pick(item);
    },
    openNamed: () => {
      const link = root.querySelector('.pl-cap.on h2 a')?.getAttribute('href');
      if (!shownRoute && link?.startsWith('#') && routes.has(link.slice(1))) go(link.slice(1));
    },
    frame,
    live,
    open: go,
    pick(item) {
      const work = works[item];
      // a section that only leads to a page of this site opens that page
      const door = work?.dataset.door;
      if (work) go(door && routes.has(door) ? door : work.dataset.route!);
    },
    picture,
    play(item) {
      const work = works[item];
      return !!work && work.dataset.route === shownRoute && !cinema && fly(item);
    },
    close() {
      if (works.some((p) => p.dataset.route === shownRoute)) shut();
    },
    destroy() {
      view.clearTimeout(signTimer);
      view.clearTimeout(hintGone);
      view.removeEventListener('pointerdown', swipeFrom);
      view.removeEventListener('pointerup', swipeTo);
      sheet.removeEventListener('scroll', reading);
      root.removeEventListener('wheel', readOn);
      root.removeEventListener('pointerover', rowOver);
      root.removeEventListener('submit', send);
      name?.removeEventListener('click', nameGo);
      name?.removeEventListener('keydown', nameKey);
      unflicker?.();
      unwatch();
      saver?.stop();
      unring?.();
      if (shownRoute) o.hold?.(false);
      o.cover?.(false);
      if (flying) o.project?.(null);
      view.clearTimeout(later);
      for (const type of ['pointerover', 'focusin']) root.removeEventListener(type, hoverItem);
      sized?.disconnect();
      for (const type of inputs) view.removeEventListener(type, used);
      view.removeEventListener('keydown', key);
      view.removeEventListener('keydown', escapeCinema, true);
      view.removeEventListener('keydown', stopKey);
      onCard?.close();
      cinema?.close(true);
      lens?.destroy();
      view.removeEventListener('popstate', sync);
      view.removeEventListener('hashchange', sync);
      root.removeEventListener('click', click);
      root.removeEventListener('keydown', escape);
      for (const type of ['wheel', 'touchmove', 'keydown'] as const) root.removeEventListener(type, keep);
    },
  };
}

interface Run {
  pause(on: boolean): void;
  sections: number;
  state: { position: number; frames: number };
  turn?(dir: number): void;
  stepAt?: number;
  free?: boolean;
  upDown?: boolean;
  visitor?: { watch?(item: number | null): void; readonly watches?: number; onWatch?: (item: number) => void; cover?(on: boolean, item?: number): void; onPlay?: (item: number) => boolean; project(item: number | null): void; picture(n: number): void; count: number; every?: number; onPick?: (item: number) => void; onClose?: () => void; onOpen?: () => void; goTo?(position: number): void; menuView?: number; away?: number };
  input?: { open: number; speed: number; hover: number };
  box?: LiveInfo['box'];
  quad?: LiveInfo['quad'];
}

/** A page that turns up and down (its sideways strokes count something else): the arrow buttons point and speak that way. */
export function upAndDown(root: HTMLElement): void {
  root.querySelector('.pl-arrows')?.classList.add('pl-updown');
  for (const a of root.querySelectorAll('.pl-arrow')) a.setAttribute('aria-label', a.getAttribute('data-step') === '-1' ? 'Up to the previous project' : 'Down to the next project');
}

/**
 * The exported page: follow the running picture, or the stills that stand in for it (main.ts has then set `rsmpsLive`
 * already). Without either (no WebGL2 and no stills) the page is left as a plain readable page.
 */
export function startPageUi(doc: Document = document): void {
  const root = doc.querySelector<HTMLElement>('.pl');
  if (!root) return;
  const view = doc.defaultView!;
  const canvas = doc.querySelector('canvas');
  const supported = !!(view as unknown as { rsmpsLive?: Run }).rsmpsLive || !!doc.createElement('canvas').getContext('webgl2');
  if (!supported || !canvas) return fillPictures(root);
  let run: Run | undefined;
  let last: number | undefined;
  /** A page can be open before the picture runs (a link straight to a project). */
  let held = false;
  let item: number | null = null;
  let covered = false;
  /** A page other than a project lies over the picture. */
  let over = false;
  let stands: number | undefined;
  let shownPicture = 0;
  let every: number | undefined;
  const ui = mountPageUi(root, {
    routing: true,
    flies: true,
    every: (seconds) => {
      every = seconds;
      if (run?.visitor) run.visitor.every = seconds;
    },
    turn: (dir) => run?.turn?.(dir),
    home: () => {
      if (run) run.visitor?.goTo?.(sectionPosition(run.state.position, run.sections, 0, run.stepAt ?? 0.3));
    },
    project: (i) => {
      item = i;
      shownPicture = 0;
      run?.visitor?.project(i);
    },
    picture: (n) => run?.visitor?.picture(n),
    watch: (i) => run?.visitor?.watch?.(i),
    cover: (on, i) => {
      covered = on;
      stands = i;
      run?.visitor?.cover?.(on, i);
    },
    view: (n) => {
      if (run?.visitor) run.visitor.menuView = n;
    },
    away: (on) => {
      over = on;
      if (run?.visitor) run.visitor.away = on ? 1 : 0;
    },
    hold: (on) => {
      held = on;
      run?.pause(on);
    },
  });
  ui.frame(root.hasAttribute('data-free') ? NaN : 0);
  const started = view.performance.now();
  const tick = () => {
    if (!run) {
      run = (view as unknown as { rsmpsLive?: Run }).rsmpsLive;
      run?.pause(held);
      if (run?.upDown) upAndDown(root);
      if (run?.visitor) {
        run.visitor.onPick = ui.pick;
        run.visitor.onWatch = (item) => ui.watch(item);
        run.visitor.onOpen = ui.openNamed;
        run.visitor.onClose = ui.close;
        run.visitor.onPlay = ui.play;
      }
      if (item !== null) run?.visitor?.project(item);
      if (covered) run?.visitor?.cover?.(true, stands);
      if (over && run?.visitor) run.visitor.away = 1;
      if (every !== undefined && run?.visitor) run.visitor.every = every;
    }
    if (item !== null && run?.visitor && run.visitor.count !== shownPicture) ui.picture((shownPicture = run.visitor.count));
    if (run && run.state.position !== last) {
      last = run.state.position;
      // (Roam: no words while nothing is open, or while a knot is)
      const none = !!run.free && (last < -0.5 || last > run.sections - 0.5);
      if (run.free) root.classList.toggle('pl-focus', !(last < -0.5));
      ui.frame(none ? NaN : last, run.sections, run.stepAt);
    }
    if (run?.input && run.box) ui.live({ ...run.input, box: run.box, quad: run.quad, watches: () => run!.visitor?.watches ?? -1 });
    // a picture that never starts must not hide the words: back to the plain page
    if (!run && view.performance.now() - started > 15000) {
      ui.destroy();
      fillPictures(root);
      root.classList.remove('ui', 'pl-open', 'pl-open-work');
      return;
    }
    view.requestAnimationFrame(tick);
  };
  view.requestAnimationFrame(tick);
}
