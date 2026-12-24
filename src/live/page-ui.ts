/**
 * The words of a live page at work, over the picture that src/live/runtime.ts draws. It reads the picture only through
 * `LiveRun` (pause, sections, state.position) and works on the HTML that io/site/live-page.ts wrote; the viewer's
 * preview runs the very same code over the same HTML.
 */
export interface PageUiOptions {
  /** Projects open at their own address (#slug) and Back works. Off in the editor's preview. */
  routing: boolean;
  /** True when a page opens over the picture, false when it closes: the picture stands still in between. */
  hold?(on: boolean): void;
  /** One section on (1) or back (-1): the arrow buttons. */
  turn?(dir: number): void;
  /** A project opens beside the picture (its number), or closes (null): the picture stays live. */
  project?(item: number | null): void;
  /** A small picture of the open project was clicked. */
  picture?(n: number): void;
}

export interface PageUi {
  /** Call when the fall position changed: which words show. `sections`: how many the fall goes round, when known. */
  frame(position: number, sections?: number, stepAt?: number): void;
  /** Open a project, sub page or "index"; '' closes. */
  open(route: string): void;
  /** Open the project with this number (a thing in the picture was clicked). */
  pick(item: number): void;
  /** Mark which small picture of the open project shows (the number counts up and goes round). */
  picture(n: number): void;
  destroy(): void;
}

/**
 * When the current project's words show: while its picture is sharp. With Loop round the position counts for ever both ways,
 * so the section wraps by `sections`; the intro is only there on the first pass. Pure.
 */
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
      s.style.transitionDelay = `${Math.round(i * 45 + chance(i + title.length) * 260)}ms`;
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

/** Give the pictures under `scope` their address (io/site/live-page.ts keeps it aside until the page is looked at). */
function fillPictures(scope: Element): void {
  for (const img of scope.querySelectorAll<HTMLImageElement>('img[data-src]')) {
    img.loading = 'lazy';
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
  cap.hidden = false;
  if (arrows) arrows.hidden = false;
  if (hint) hint.hidden = false;
  /** Step by step: the page has left its start, so big opening words stay small. */
  let started = false;
  const beside = root.classList.contains('pl-beside');
  const front = root.classList.contains('pl-at-front');
  const top = root.classList.contains('pl-top');
  const station = $('.pl-station');

  let current = '';
  let shownRoute = '';
  let pushed = 0;
  let lastFocus: Element | null = null;
  let masked = false;

  /** On a narrow window the menu stands beside the name when both fit on one line, else under it. */
  function fit(): void {
    if (!nav || !me) return;
    nav.style.cssText = '';
    const name = me.querySelector('h1');
    if (!name || root.clientWidth > 700 || shownRoute || !root.classList.contains('pl-small') || root.classList.contains('pl-at-low')) return;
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
  function setSmall(on: boolean): void {
    if (on === small) return void root.classList.toggle('pl-small', on);
    const travel = top && on && small === false && me && typeof me.animate === 'function' && !view.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? me.getBoundingClientRect() : null;
    root.classList.toggle('pl-small', on);
    small = on;
    fit();
    if (!travel || !me) return;
    const to = me.getBoundingClientRect();
    if (to.width && to.height) me.animate([{ transform: `translate(${travel.left - to.left}px, ${travel.top - to.top}px) scale(${travel.width / to.width}, ${travel.height / to.height})` }, { transform: 'none' }], { duration: 700, easing: 'cubic-bezier(.3,1.35,.4,1)' });
  }
  // with the name at the top, a page that is left alone steps it aside too
  const later = top
    ? view.setTimeout(() => {
        started = true;
        setSmall(true);
      }, 7000)
    : 0;

  function frame(position: number, sections?: number, stepAt?: number): void {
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
    setSmall(top ? started : !w.intro || root.classList.contains('pl-corner'));
    const work = w.section < works.length ? works[w.section] : null;
    if (w.shown && work && current !== work.dataset.route) {
      current = work.dataset.route!;
      const title = work.querySelector('h2')!.textContent ?? '';
      // on the front panel the display pops; elsewhere the letters gather
      if (front) {
        link.textContent = title;
        station?.classList.remove('pl-pop');
        void station?.offsetWidth;
        station?.classList.add('pl-pop');
      } else gather(link, title);
      link.setAttribute('href', `#${current}`);
      openLink?.setAttribute('href', `#${current}`);
      const [first, ...more] = (work.dataset.line ?? '').split('\n');
      line.textContent = first;
      // (the front panel's display holds one line)
      if (more.length && !front) {
        const small = doc.createElement('small');
        small.textContent = more.join(' ').trim();
        line.append(small);
      }
      // a quiet caption: the button only where there is something to watch or visit
      if (openLink && root.classList.contains('pl-at-low')) openLink.hidden = !work.querySelector('.pl-video, .pl-links a[target]');
      if (root.classList.contains('pl-at-low')) root.classList.toggle('pl-same', title.trim() === (me?.querySelector('h1')?.textContent ?? '').trim());
      cap.classList.remove('on');
      void cap.offsetWidth;
      // a long word still fits the window
      link.style.fontSize = '';
      const room = root.clientWidth - 32;
      const widest = Math.max(0, ...[...link.querySelectorAll<HTMLElement>('.pl-letters')].map((b) => b.offsetWidth));
      if (widest > room) link.style.fontSize = `${Math.floor((parseFloat(view.getComputedStyle(link).fontSize) * room) / widest)}px`;
    }
    cap.classList.toggle('on', w.shown && !!work);
  }

  function show(route: string): void {
    const name = routes.has(route) ? route : '';
    if (name === shownRoute) return;
    const was = shownRoute;
    shownRoute = name;
    const item = works.findIndex((p) => p.dataset.route === name);
    const work = item >= 0;
    const side = beside && work;
    // the panel keeps its words while it slides away
    if (beside && name) root.classList.toggle('pl-panel', work);
    const leaving = !name && root.classList.contains('pl-panel');
    // a playing video stops with its page
    for (const p of root.querySelectorAll<HTMLElement>('.pl-video')) {
      const a = p.dataset.link;
      if (a !== undefined) {
        p.replaceChildren(...(templates.get(p) ?? []));
        delete p.dataset.link;
      }
    }
    for (const p of pages) {
      if (!leaving) p.classList.toggle('pl-on', p.dataset.route === name);
      if (name && p.dataset.route === name) fillPictures(p);
    }
    root.classList.toggle('pl-open', !!name);
    root.classList.toggle('pl-open-work', work);
    close.hidden = !name;
    fit();
    if (name) {
      started = true;
      if (top) setSmall(true);
      if (!was) lastFocus = (root.getRootNode() as Document).activeElement;
      sheet.scrollTop = 0;
      if (name === 'index' && !masked) {
        masked = true;
        const masks = cloudMasks(doc);
        root.querySelectorAll<HTMLElement>('.pl-cloud').forEach((c, i) => c.style.setProperty('--m', masks[(i * 7) % 4]));
      }
      sheet.focus({ preventScroll: true });
      if (side) {
        o.hold?.(false);
        o.project?.(item);
        picture(0);
      } else {
        if (beside) o.project?.(null);
        o.hold?.(true);
      }
    } else {
      o.hold?.(false);
      if (beside) o.project?.(null);
      (lastFocus as HTMLElement | null)?.focus?.({ preventScroll: true });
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
      f.src = `https://www.youtube-nocookie.com/embed/${id}?autoplay=1`;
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
    if (top) {
      started = true;
      setSmall(true);
    }
  };
  const inputs = ['wheel', 'pointerdown', 'keydown'] as const;
  if (hint || top) for (const type of inputs) view.addEventListener(type, used, { passive: true });

  const click = (e: MouseEvent) => {
    const arrow = (e.target as Element).closest?.('.pl-arrow');
    if (arrow) {
      used();
      o.turn?.(Number(arrow.getAttribute('data-step')));
      return;
    }
    if ((e.target as Element).closest?.('.pl-shut')) return shut();
    const thumb = (e.target as Element).closest?.('.pl-thumb');
    if (thumb) {
      const n = Number(thumb.getAttribute('data-picture'));
      o.picture?.(n);
      picture(n);
      return;
    }
    const a = (e.target as Element).closest?.('a');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey) return;
    if (a.classList.contains('pl-play')) {
      e.preventDefault();
      if (o.routing) play(a as HTMLAnchorElement);
      return;
    }
    const href = a.getAttribute('href') ?? '';
    if (href.startsWith('#')) {
      e.preventDefault();
      // Back and Next turn the page without piling up history
      go(href.slice(1), a.hasAttribute('data-turn'));
    } else if (!o.routing) e.preventDefault();
  };
  root.addEventListener('click', click);
  close.addEventListener('click', shut);
  // while a page is open the wheel, fingers and keys scroll that page, not the fall
  const keep = (e: Event) => {
    if (shownRoute) e.stopPropagation();
  };
  for (const type of ['wheel', 'touchmove', 'keydown'] as const) root.addEventListener(type, keep);
  const key = (e: KeyboardEvent) => {
    if (turnPanel(e)) return;
    if (e.key === 'Escape' && shownRoute) shut();
    else if (e.key === 'Enter' && !shownRoute && cap.classList.contains('on') && current && !(e.target as Element).closest?.('a, button, input, textarea, select')) go(current);
  };
  const escape = (e: KeyboardEvent) => {
    if (turnPanel(e)) return;
    if (e.key === 'Escape' && shownRoute) shut();
  };
  root.addEventListener('keydown', escape);
  const sync = () => show(hashRoute());
  if (o.routing) {
    view.addEventListener('keydown', key);
    view.addEventListener('popstate', sync);
    view.addEventListener('hashchange', sync);
    sync();
  }

  return {
    frame,
    open: go,
    pick(item) {
      const work = works[item];
      if (work) go(work.dataset.route!);
    },
    picture,
    destroy() {
      if (shownRoute) o.hold?.(false);
      if (beside) o.project?.(null);
      view.clearTimeout(later);
      sized?.disconnect();
      for (const type of inputs) view.removeEventListener(type, used);
      view.removeEventListener('keydown', key);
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
  visitor?: { project(item: number | null): void; picture(n: number): void; count: number; onPick?: (item: number) => void };
}

/** The exported page: follow the running picture. Without one (no WebGL2) the page is left as a plain readable page. */
export function startPageUi(doc: Document = document): void {
  const root = doc.querySelector<HTMLElement>('.pl');
  if (!root) return;
  const view = doc.defaultView!;
  const canvas = doc.querySelector('canvas');
  const supported = !!doc.createElement('canvas').getContext('webgl2');
  if (!supported || !canvas) return fillPictures(root);
  let run: Run | undefined;
  let last: number | undefined;
  /** A page can be open before the picture runs (a link straight to a project). */
  let held = false;
  let item: number | null = null;
  let shownPicture = 0;
  const ui = mountPageUi(root, {
    routing: true,
    turn: (dir) => run?.turn?.(dir),
    project: (i) => {
      item = i;
      shownPicture = 0;
      run?.visitor?.project(i);
    },
    picture: (n) => run?.visitor?.picture(n),
    hold: (on) => {
      held = on;
      run?.pause(on);
    },
  });
  ui.frame(0);
  const started = view.performance.now();
  const tick = () => {
    if (!run) {
      run = (view as unknown as { rsmpsLive?: Run }).rsmpsLive;
      run?.pause(held);
      if (run?.visitor) run.visitor.onPick = ui.pick;
      if (item !== null) run?.visitor?.project(item);
    }
    if (item !== null && run?.visitor && run.visitor.count !== shownPicture) ui.picture((shownPicture = run.visitor.count));
    if (run && run.state.position !== last) {
      last = run.state.position;
      ui.frame(last, run.sections, run.stepAt);
    }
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
