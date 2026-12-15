/**
 * Output window (performance mode): a second, chrome-less window that shows only the picture of the viewer, for a projector or a second monitor.
 *
 * HOW THE PICTURE GETS THERE: `canvas.captureStream()` of the player's canvas into a `<video>` in the popup. The browser's compositor moves the
 * frames, so there is no JavaScript per frame and no GPU read-back, and a frame is only sent when the player drew one. The cost is about one
 * extra frame of latency. If the capture gives no picture within 1.5 s (a browser that cannot capture a WebGPU canvas) it falls back to
 * "copy": a 2D canvas in the popup that the main window draws into every animation frame with drawImage (no extra latency, but it costs a
 * frame copy and needs the main window to stay visible, not minimised).
 *
 * WHAT IS SHOWN: the active Output (the program feed), whatever the viewer shows, the same picture that goes to a stream. Without a
 * player (tests, old hosts) it falls back to the viewer's canvas. Overlays of the viewer (compare, magnifier, grid) are separate elements and never appear.
 */
import { createStore, type Store } from './createStore';
import { isDesktop } from '../../io/desktop';
import { identifyDesktopDisplays, listBrowserScreens, listDesktopDisplays, type DisplayInfo } from '../../io/displays';

export type OutputFit = 'fit' | 'fill' | 'native';
/** How the picture is enlarged to fill the window: hard square pixels or blended edges. (Both are drawn by the browser, so they cost nothing.) */
export type OutputEnlarge = 'sharp' | 'smooth';

export interface OutputOpts {
  fit: OutputFit;
  enlarge: OutputEnlarge;
  /** CSS colour behind the picture. */
  bg: string;
  /** No on-screen hint at all (the cursor still hides after 2 s). */
  clean: boolean;
  /** Desktop app only: which display to open on ('auto' = the first display that is not the main window's). */
  display: 'auto' | '1' | '2' | '3';
}

export interface OutputUi {
  open: boolean;
  blackout: boolean;
  freeze: boolean;
  method: 'stream' | 'copy' | null;
  opts: OutputOpts;
}

export const WINDOW_NAME = 'rsmps-output';
/** The window of one Output (Send to > Display): `rsmps-output-1` .. `rsmps-output-8`, one slot per open Output. */
export const MAX_OUTPUT_WINDOWS = 8;
export const nodeWindowName = (slot: number): string => `${WINDOW_NAME}-${slot}`;
const KEY = 'rsmps.output.opts';
/** Per Output (by node id), per device, never in the project: { display, fit, enlarge, bg }. */
const NODES_KEY = 'rsmps.output.nodes';
export const DEFAULT_OPTS: OutputOpts = { fit: 'fit', enlarge: 'sharp', bg: '#000000', clean: false, display: 'auto' };

function loadOpts(): OutputOpts {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (raw && typeof raw === 'object') {
      const o = raw as Partial<OutputOpts> & { sharp?: boolean };
      return {
        fit: o.fit === 'fill' || o.fit === 'native' ? o.fit : 'fit',
        // saved before the choice existed: the old on/off switch maps to Sharp pixels / Smooth
        enlarge: o.enlarge === 'smooth' || o.enlarge === 'sharp' ? o.enlarge : o.sharp === false ? 'smooth' : 'sharp',
        bg: typeof o.bg === 'string' && /^#[0-9a-f]{6}$/i.test(o.bg) ? o.bg : DEFAULT_OPTS.bg,
        clean: o.clean === true,
        display: o.display === '1' || o.display === '2' || o.display === '3' ? o.display : 'auto',
      };
    }
  } catch {
    /* storage unavailable */
  }
  return { ...DEFAULT_OPTS };
}

/** The options of one Output's window. `display`: 'auto' (the first screen that is not this one) or the number in the display list. */
export interface NodeOutputOpts {
  display: string;
  fit: OutputFit;
  enlarge: OutputEnlarge;
  bg: string;
}
export const DEFAULT_NODE_OPTS: NodeOutputOpts = { display: 'auto', fit: 'fit', enlarge: 'sharp', bg: '#000000' };

function cleanNodeOpts(raw: unknown): NodeOutputOpts {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Partial<NodeOutputOpts>;
  return {
    display: typeof o.display === 'string' && /^[1-9]\d?$/.test(o.display) ? o.display : 'auto',
    fit: o.fit === 'fill' || o.fit === 'native' ? o.fit : 'fit',
    enlarge: o.enlarge === 'smooth' ? 'smooth' : 'sharp',
    bg: typeof o.bg === 'string' && /^#[0-9a-f]{6}$/i.test(o.bg) ? o.bg : DEFAULT_NODE_OPTS.bg,
  };
}

function loadNodeOpts(): Record<string, NodeOutputOpts> {
  try {
    const raw = JSON.parse(localStorage.getItem(NODES_KEY) ?? 'null');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, NodeOutputOpts> = {};
    for (const [id, v] of Object.entries(raw as Record<string, unknown>).slice(0, 200)) out[id] = cleanNodeOpts(v);
    return out;
  } catch {
    return {};
  }
}

/** The HTML of the output window. Pure string so it can be tested. */
export function outputHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>RSMPS Output</title><style>
html,body{margin:0;height:100%;overflow:hidden;background:#000;color:#ddd;font:13px system-ui,sans-serif}
#stage{position:fixed;inset:0;display:flex;align-items:center;justify-content:center}
.pic{display:block;max-width:none}
#black{position:fixed;inset:0;background:#000;display:none}
#ident{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.7);color:#fff;font:700 40vmin system-ui,sans-serif}
#hint{position:fixed;left:12px;bottom:12px;padding:6px 10px;border-radius:6px;background:rgba(0,0,0,.65);transition:opacity .4s}
</style></head><body><div id="stage"><video id="v" class="pic" autoplay muted playsinline></video><canvas id="c" class="pic" style="display:none"></canvas></div><div id="black"></div><div id="ident"></div>
<div id="hint">F or double-click: full screen &nbsp; B: blackout &nbsp; Space: freeze &nbsp; 1 fit &nbsp; 2 fill &nbsp; 3 pixels 1:1</div></body></html>`;
}

/** What the windows need from the player: the program feed (the active Output) and the feed of one Output by id. */
export interface OutputHost {
  setProgramFeed(on: boolean, who?: string): void;
  programCanvas(): HTMLCanvasElement | null;
  setNodeFeed?(nodeId: string, on: boolean, who?: string, maxSide?: number): void;
  nodeFeedCanvas?(nodeId: string): HTMLCanvasElement | null;
}

/** What the UI shows about the window of one Output. */
export interface NodeWinUi {
  open: boolean;
  blackout: boolean;
  freeze: boolean;
  method: 'stream' | 'copy' | null;
  slot: number;
}

export interface NodesUi {
  wins: Record<string, NodeWinUi>;
  opts: Record<string, NodeOutputOpts>;
  /** The displays to pick from (desktop app, or the browser's screens once allowed). Empty = Auto / 1 / 2 / 3. */
  displays: DisplayInfo[];
  /** Where the list came from: 'app', 'browser' or 'none'. */
  displaysFrom: 'app' | 'browser' | 'none';
}

interface WinState {
  open: boolean;
  blackout: boolean;
  freeze: boolean;
  method: 'stream' | 'copy' | null;
}

interface WinConfig {
  name: string;
  features(): string;
  look(): { fit: OutputFit; enlarge: OutputEnlarge; bg: string; clean: boolean };
  setFit(fit: OutputFit): void;
  startFeed(): void;
  stopFeed(): void;
  canvas(): HTMLCanvasElement | null;
  onState(st: WinState): void;
  notify: (msg: string, kind: 'ok' | 'info' | 'error') => void;
  quiet: boolean;
}

/** One output window: the popup, the picture in it (captureStream of a feed canvas, or a copy), blackout, freeze, full screen. */
class OutWin {
  private win: Window | null = null;
  private src: HTMLCanvasElement | null = null;
  private raf = 0;
  private hideTimer = 0;
  private checkTimer = 0;
  private identTimer = 0;
  private cleanup: (() => void) | null = null;
  st: WinState = { open: false, blackout: false, freeze: false, method: null };

  constructor(private cfg: WinConfig) {}

  private set(p: Partial<WinState>): void {
    this.st = { ...this.st, ...p };
    this.cfg.onState(this.st);
  }

  isOpen(): boolean {
    return !!this.win && !this.win.closed;
  }

  open(): boolean {
    if (this.isOpen()) {
      this.win!.focus();
      return true;
    }
    let w: Window | null = null;
    try {
      w = window.open('', this.cfg.name, this.cfg.features());
    } catch {
      w = null;
    }
    if (!w) {
      if (!this.cfg.quiet) this.cfg.notify('The output window was blocked. Allow pop-ups for this site (the icon at the right of the address bar), then try again.', 'error');
      return false;
    }
    this.win = w;
    const doc = w.document;
    doc.open();
    doc.write(outputHtml());
    doc.close();
    this.set({ open: true, blackout: false, freeze: false });
    this.wire(w);
    this.applyOpts();
    this.cfg.startFeed();
    this.attachSource();
    this.raf = requestAnimationFrame(this.tick);
    const onUnload = () => this.close();
    window.addEventListener('beforeunload', onUnload);
    this.cleanup = () => window.removeEventListener('beforeunload', onUnload);
    return true;
  }

  close(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.hideTimer);
    clearTimeout(this.checkTimer);
    clearTimeout(this.identTimer);
    this.cleanup?.();
    this.cleanup = null;
    if (this.win) this.cfg.stopFeed();
    const w = this.win;
    this.win = null;
    this.src = null;
    try {
      if (w && !w.closed) w.close();
    } catch {
      /* already gone */
    }
    this.set({ open: false, blackout: false, freeze: false, method: null });
  }

  setBlackout(on = !this.st.blackout): void {
    this.set({ blackout: on });
    const b = this.win?.document.getElementById('black');
    if (b) b.style.display = on ? 'block' : 'none';
  }

  setFreeze(on = !this.st.freeze): void {
    this.set({ freeze: on });
    const v = this.win?.document.getElementById('v') as HTMLVideoElement | null;
    if (v) {
      if (on) v.pause();
      else void v.play().catch(() => undefined);
    }
  }

  fullscreen(): void {
    const el = this.win?.document.documentElement;
    if (!el) return;
    if (this.win!.document.fullscreenElement) void this.win!.document.exitFullscreen().catch(() => undefined);
    else void el.requestFullscreen().catch(() => this.cfg.notify('Full screen was refused. Click inside the output window and press F again.', 'info'));
  }

  /** Show `text` big over the picture for 3 s (which window is which). */
  identify(text: string): void {
    const el = this.win?.document.getElementById('ident');
    if (!el) return;
    el.textContent = text;
    el.style.display = 'flex';
    clearTimeout(this.identTimer);
    this.identTimer = window.setTimeout(() => (el.style.display = 'none'), 3000);
  }

  applyOpts(): void {
    const d = this.win?.document;
    if (!d) return;
    const o = this.cfg.look();
    d.body.style.background = o.bg;
    d.documentElement.style.background = o.bg;
    const hint = d.getElementById('hint');
    if (hint) hint.style.display = o.clean ? 'none' : 'block';
    for (const id of ['v', 'c']) {
      const el = d.getElementById(id) as HTMLElement | null;
      if (!el) continue;
      el.style.imageRendering = o.enlarge === 'sharp' ? 'pixelated' : 'auto';
      this.sizePicture(el, o.fit);
    }
  }

  private wire(w: Window): void {
    const d = w.document;
    const showCursor = () => {
      d.body.style.cursor = '';
      clearTimeout(this.hideTimer);
      this.hideTimer = window.setTimeout(() => (d.body.style.cursor = 'none'), 2000);
    };
    d.addEventListener('mousemove', showCursor);
    showCursor();
    d.addEventListener('dblclick', () => this.fullscreen());
    d.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'f') this.fullscreen();
      else if (k === 'b') this.setBlackout();
      else if (k === ' ') {
        e.preventDefault();
        this.setFreeze();
      } else if (k === '1') this.cfg.setFit('fit');
      else if (k === '2') this.cfg.setFit('fill');
      else if (k === '3') this.cfg.setFit('native');
    });
    w.addEventListener('pagehide', () => {
      if (this.win === w) this.close();
    });
    // the hint fades by itself; a clean feed never shows it
    window.setTimeout(() => {
      const h = d.getElementById('hint');
      if (h) h.style.opacity = '0';
    }, 5000);
  }

  private sizePicture(el: HTMLElement, fit: OutputFit): void {
    const v = el as HTMLVideoElement;
    const nw = (v as { videoWidth?: number }).videoWidth || (el as HTMLCanvasElement).width || 0;
    const nh = (v as { videoHeight?: number }).videoHeight || (el as HTMLCanvasElement).height || 0;
    el.style.objectFit = fit === 'fill' ? 'cover' : 'contain';
    if (fit === 'native' && nw && nh) {
      const dpr = this.win?.devicePixelRatio || 1;
      el.style.width = `${nw / dpr}px`;
      el.style.height = `${nh / dpr}px`;
    } else {
      el.style.width = '100vw';
      el.style.height = '100vh';
    }
  }

  /** (Re)connect the popup to the feed's current canvas; called when the canvas element changes. */
  private attachSource(): void {
    const src = this.cfg.canvas();
    this.src = src;
    const d = this.win?.document;
    if (!d || !src) return;
    const v = d.getElementById('v') as HTMLVideoElement;
    const c = d.getElementById('c') as HTMLCanvasElement;
    clearTimeout(this.checkTimer);
    const useCopy = () => {
      v.style.display = 'none';
      c.style.display = 'block';
      v.srcObject = null;
      this.set({ method: 'copy' });
      this.applyOpts();
    };
    try {
      const stream = (src as HTMLCanvasElement & { captureStream?: (fps?: number) => MediaStream }).captureStream?.();
      if (!stream) throw new Error('no captureStream');
      v.style.display = 'block';
      c.style.display = 'none';
      v.srcObject = stream;
      void v.play().catch(() => undefined);
      this.set({ method: 'stream' });
      this.checkTimer = window.setTimeout(() => {
        if (this.isOpen() && this.st.method === 'stream' && !v.videoWidth) useCopy();
      }, 1500);
      v.addEventListener('resize', () => this.applyOpts());
    } catch {
      useCopy();
    }
  }

  private tick = (): void => {
    if (!this.isOpen()) {
      if (this.win) this.close();
      return;
    }
    const cur = this.cfg.canvas();
    if (cur !== this.src) this.attachSource();
    if (this.st.method === 'copy' && !this.st.freeze && this.src) {
      const c = this.win!.document.getElementById('c') as HTMLCanvasElement | null;
      if (c) {
        if (c.width !== this.src.width || c.height !== this.src.height) {
          c.width = this.src.width;
          c.height = this.src.height;
          this.applyOpts();
        }
        try {
          c.getContext('2d')?.drawImage(this.src, 0, 0);
        } catch {
          /* the canvas had no frame yet */
        }
      }
    }
    this.raf = requestAnimationFrame(this.tick);
  };
}

export class OutputController {
  /** "The" window: the active Output (the program feed), as before Display rows. */
  readonly store: Store<OutputUi> = createStore<OutputUi>({ open: false, blackout: false, freeze: false, method: null, opts: loadOpts() });
  /** The windows of single Outputs (Send to > Display), their options (per device) and the display list. */
  readonly nodes: Store<NodesUi> = createStore<NodesUi>({ wins: {}, opts: loadNodeOpts(), displays: [], displaysFrom: 'none' });
  private main: OutWin;
  private wins = new Map<string, OutWin>();

  /**
   * `plan`: the ids of the Outputs that have a Display row switched on (what "Start all displays" opens). `exists`: whether an Output is
   * still in the project (a window of a deleted Output, or of one whose row was switched off, is closed by `reconcile`).
   */
  constructor(
    private notify: (msg: string, kind: 'ok' | 'info' | 'error') => void,
    private host: OutputHost | null = null,
    private plan: () => string[] = () => [],
  ) {
    this.main = new OutWin({
      name: WINDOW_NAME,
      features: () => `popup=yes,width=1280,height=720,left=80,top=80,display=${this.store.get().opts.display}`,
      look: () => this.store.get().opts,
      setFit: (fit) => this.setOpts({ fit }),
      startFeed: () => this.host?.setProgramFeed(true, 'window'),
      stopFeed: () => this.host?.setProgramFeed(false, 'window'),
      canvas: () => this.host?.programCanvas() ?? document.querySelector<HTMLCanvasElement>('canvas.rs-viewer__canvas'),
      onState: (st) => this.store.set((s) => ({ ...s, ...st })),
      notify: (m, k) => this.notify(m, k),
      quiet: false,
    });
  }

  /* ----------------------------------------------- "the" window (active Output) */

  isOpen(): boolean {
    return this.main.isOpen();
  }

  toggle(): void {
    if (this.isOpen()) this.close();
    else this.open();
  }

  open(): boolean {
    return this.main.open();
  }

  close(): void {
    this.main.close();
  }

  setOpts(patch: Partial<OutputOpts>): void {
    const opts = { ...this.store.get().opts, ...patch };
    this.store.set((s) => ({ ...s, opts }));
    try {
      localStorage.setItem(KEY, JSON.stringify(opts));
    } catch {
      /* storage unavailable */
    }
    if (this.isOpen()) this.main.applyOpts();
  }

  setBlackout(on = !this.store.get().blackout): void {
    this.main.setBlackout(on);
  }

  setFreeze(on = !this.store.get().freeze): void {
    this.main.setFreeze(on);
  }

  fullscreen(): void {
    this.main.fullscreen();
  }

  /* ----------------------------------------------- one window per Output */

  /** The saved options of an Output's window (defaults until changed). */
  nodeOpts(nodeId: string): NodeOutputOpts {
    return this.nodes.get().opts[nodeId] ?? DEFAULT_NODE_OPTS;
  }

  setNodeOpts(nodeId: string, patch: Partial<NodeOutputOpts>): void {
    const next = cleanNodeOpts({ ...this.nodeOpts(nodeId), ...patch });
    const opts = { ...this.nodes.get().opts, [nodeId]: next };
    this.nodes.set((s) => ({ ...s, opts }));
    try {
      localStorage.setItem(NODES_KEY, JSON.stringify(opts));
    } catch {
      /* storage unavailable */
    }
    this.wins.get(nodeId)?.applyOpts();
  }

  isOpenFor(nodeId: string): boolean {
    return !!this.wins.get(nodeId)?.isOpen();
  }

  /** Open this Output's window on its display. Call it from a click (browsers refuse pop-ups otherwise). */
  openFor(nodeId: string, quiet = false): boolean {
    const have = this.wins.get(nodeId);
    if (have?.isOpen()) return have.open();
    const used = new Set(Object.values(this.nodes.get().wins).filter((w) => w.open).map((w) => w.slot));
    let slot = 1;
    while (used.has(slot)) slot++;
    if (slot > MAX_OUTPUT_WINDOWS) {
      this.notify(`At most ${MAX_OUTPUT_WINDOWS} output windows can be open at once. Stop one first.`, 'info');
      return false;
    }
    const set = (p: Partial<NodeWinUi>) => this.nodes.set((s) => ({ ...s, wins: { ...s.wins, [nodeId]: { ...(s.wins[nodeId] ?? { open: false, blackout: false, freeze: false, method: null, slot }), ...p } } }));
    const win = new OutWin({
      name: nodeWindowName(slot),
      features: () => this.nodeFeatures(nodeId),
      look: () => ({ ...this.nodeOpts(nodeId), clean: this.store.get().opts.clean }),
      setFit: (fit) => this.setNodeOpts(nodeId, { fit }),
      startFeed: () => this.host?.setNodeFeed?.(nodeId, true, 'window'),
      stopFeed: () => this.host?.setNodeFeed?.(nodeId, false, 'window'),
      canvas: () => this.host?.nodeFeedCanvas?.(nodeId) ?? null,
      onState: (st) => set({ ...st, slot }),
      notify: (m, k) => this.notify(m, k),
      quiet,
    });
    this.wins.set(nodeId, win);
    set({ slot });
    const ok = win.open();
    if (!ok) {
      this.wins.delete(nodeId);
      this.nodes.set((st) => {
        const wins = { ...st.wins };
        delete wins[nodeId];
        return { ...st, wins };
      });
    }
    return ok;
  }

  closeFor(nodeId: string): void {
    const w = this.wins.get(nodeId);
    if (!w) return;
    w.close();
    this.wins.delete(nodeId);
    this.nodes.set((s) => {
      const wins = { ...s.wins };
      delete wins[nodeId];
      return { ...s, wins };
    });
  }

  /** Start every Output that has a Display row switched on. Returns how many windows are open afterwards. */
  openAll(): number {
    const ids = this.plan();
    let blocked = 0;
    for (const id of ids) if (!this.openFor(id, true)) blocked++;
    if (blocked) this.notify(`${blocked === 1 ? 'One window was' : `${blocked} windows were`} blocked. Allow pop-ups for this site (the icon at the right of the address bar), then try again.`, 'error');
    else if (!ids.length) this.notify('No Output has a Display row switched on. Add one under Send to.', 'info');
    return this.openCount();
  }

  closeAll(): void {
    for (const id of [...this.wins.keys()]) this.closeFor(id);
  }

  openCount(): number {
    return [...this.wins.values()].filter((w) => w.isOpen()).length;
  }

  /** Blackout every Display window at once (all go black, or all come back when they were all black). */
  blackoutAll(on?: boolean): void {
    const open = [...this.wins.values()].filter((w) => w.isOpen());
    const next = on ?? !open.every((w) => w.st.blackout);
    for (const w of open) w.setBlackout(next);
  }

  /** Close the window of an Output that was deleted or whose Display row is off. Call it when the project changes. */
  reconcile(): void {
    if (this.wins.size === 0) return;
    const planned = new Set(this.plan());
    for (const id of [...this.wins.keys()]) if (!planned.has(id)) this.closeFor(id);
  }

  /** Every open output window shows its number big for 3 s, and (desktop app) so does every display. */
  identify(): void {
    for (const [id, w] of this.wins) if (w.isOpen()) w.identify(String(this.nodes.get().wins[id]?.slot ?? ''));
    if (this.main.isOpen()) this.main.identify('A');
    if (isDesktop()) void identifyDesktopDisplays();
  }

  /**
   * Fill the display picker. Desktop app: the app lists its displays. Browser: the real screens when the Window Management permission is
   * already given; with `fromClick` (the user's click on the picker) the browser may ask for it.
   */
  async loadDisplays(fromClick = false): Promise<void> {
    let list: DisplayInfo[] = [];
    let from: NodesUi['displaysFrom'] = 'none';
    if (isDesktop()) {
      list = await listDesktopDisplays();
      from = list.length ? 'app' : 'none';
    } else {
      list = await listBrowserScreens(fromClick);
      from = list.length ? 'browser' : 'none';
    }
    this.nodes.set((s) => ({ ...s, displays: list, displaysFrom: from }));
  }

  /** The features of the popup of an Output: its display, and (desktop app) borderless full screen on it. */
  nodeFeatures(nodeId: string): string {
    const o = this.nodeOpts(nodeId);
    const { displays, displaysFrom } = this.nodes.get();
    let f = `popup=yes,width=1280,height=720,left=80,top=80,display=${o.display}`;
    if (displaysFrom === 'browser' && displays.length) {
      const pick = o.display === 'auto' ? (displays.find((d) => !d.primary) ?? displays[0]) : displays[Number(o.display) - 1];
      if (pick && pick.left !== undefined && pick.top !== undefined) {
        f = `popup=yes,width=${Math.max(320, Math.min(1280, pick.width - 80))},height=${Math.max(200, Math.min(720, pick.height - 80))},left=${pick.left + 40},top=${pick.top + 40},display=${o.display}`;
      }
    }
    if (isDesktop()) f += ',fs=1';
    return f;
  }
}
