/**
 * Wired displays of a Screen Wall: screens plugged into THIS computer (a second monitor, an old TV), no relay and no internet.
 * Each opens as a full-screen window of the app on the display the person chose (per device, never in the project file). The window is a
 * same-origin blank page the app draws into, like the Output window (store/output.ts, with which it shares the window code in
 * store/displayWindow.ts): it shows the screen's code, full window, until the screen has a place; then a <video> of the node's `wall`
 * feed, moved and bent with the same CSS matrix a phone page uses (io/wall-compose.ts `wiredView`, built from `placeFor`).
 * It reports its real size into the screen's w / h (a quiet edit). Nothing opens when a project opens: only a press opens a window.
 */
import { updateNodeAtPath } from '../../engine/group';
import { readAspect, readScreens, type WallScreen } from '../../engine/lib/wall-layout';
import { WALL_FPS, applySize, pictureOf, wiredView, type WiredView } from '../../io/wall-compose';
import { isDesktop } from '../../io/desktop';
import { drawWallCode } from '../lib/wallCodeDraw';
import { createStore, type Store } from './createStore';
import type { Editor } from './editor';
import type { Io } from '../../io/api';
import { openPopup, popupFeatures, toggleFullscreen } from './displayWindow';
import type { OutputController } from './output';
import { wallModeOf, wallNodes } from './wallRooms';
import { TouchCollector, normalizeTouch } from '../../../crowd-relay/phone/wall-touch';
import type { TouchPoint } from '../../../crowd-relay/shared/wall';

/** Windows of wired screens: `rsmps-wall-1` .. `rsmps-wall-8`, one slot per open window. */
export const WALL_WINDOW = 'rsmps-wall';
export const MAX_WALL_WINDOWS = 8;
export const wallWindowName = (slot: number): string => `${WALL_WINDOW}-${slot}`;
const KEY = 'rsmps.wall.displays';
const keyOf = (nodeId: string, screenId: string): string => `${nodeId}|${screenId}`;

export interface WallDisplaysUi {
  /** Open windows by `nodeId|screenId`. */
  wins: Record<string, { slot: number; blackout: boolean }>;
  /** The display each wired screen opens on ('auto' or the number in the display list), per device. */
  choice: Record<string, string>;
}

function loadChoice(): Record<string, string> {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY) ?? 'null');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 400)) if (typeof v === 'string' && /^(auto|[1-9]\d?)$/.test(v)) out[k] = v;
    return out;
  } catch {
    return {};
  }
}

/** The page of a wired window (pure string, so it can be tested). */
export function wallWindowHtml(): string {
  return `<!doctype html><html><head><meta charset="utf-8"><title>RSMPS Screen</title><style>
html,body{margin:0;height:100%;overflow:hidden;touch-action:none;background:#fff;color:#222;font:13px system-ui,sans-serif}
#code{position:fixed;inset:0;width:100%;height:100%;display:block}
#pic{position:fixed;left:0;top:0;transform-origin:0 0;max-width:none;display:none;background:#000}
#num{position:fixed;left:12px;top:12px;min-width:28px;padding:2px 8px;border-radius:14px;background:rgba(0,0,0,.65);color:#fff;font:700 15px system-ui,sans-serif;text-align:center}
#black{position:fixed;inset:0;background:#000;display:none}
#ident{position:fixed;inset:0;display:none;align-items:center;justify-content:center;background:rgba(0,0,0,.7);color:#fff;font:700 40vmin system-ui,sans-serif}
#hint{position:fixed;left:12px;bottom:12px;padding:6px 10px;border-radius:6px;background:rgba(0,0,0,.65);color:#ddd;transition:opacity .4s}
#fs{position:fixed;left:50%;bottom:8px;transform:translateX(-50%);display:none;box-sizing:border-box;min-width:220px;padding:0 24px;border:0;border-radius:10px;background:rgba(0,0,0,.78);color:#fff;font:600 20px system-ui,sans-serif;cursor:pointer}
</style></head><body><canvas id="code"></canvas><video id="pic" autoplay muted playsinline></video><div id="num"></div><div id="black"></div><div id="ident"></div>
<div id="hint">F or double-click: full screen &nbsp; B: blackout</div><button id="fs" type="button">Tap for full screen</button></body></html>`;
}

/**
 * Room for the "Tap for full screen" button in a wired window: the strip under the code square (the code is centred, 70 % of the shorter
 * side, see codeRectOnScreen), so the button is never drawn over the code. Null when there is no room for a finger-sized button.
 */
export function fullScreenButtonBox(w: number, h: number, fullScreen: boolean): { height: number } | null {
  if (fullScreen) return null;
  const strip = (h - Math.min(w, h) * 0.7) / 2;
  const height = Math.min(64, Math.floor(strip - 16));
  return height >= 32 ? { height } : null;
}

class WiredWin {
  win: Window | null = null;
  st = { slot: 0, blackout: false };
  private hideTimer = 0;
  private identTimer = 0;
  private stream: MediaStream | null = null;
  private drawn = '';
  private cleanup: (() => void) | null = null;
  /** touches on this window (a touch screen or a mouse) while it shows the picture: they go to the node's room like a phone's */
  private touches = new TouchCollector();
  private touchTimer = 0;
  /** the window shows the picture now (set by render) */
  picture = false;
  onTouch: (p: TouchPoint[]) => void = () => undefined;

  constructor(readonly nodeId: string, readonly screenId: string, private notify: (m: string, k: 'ok' | 'info' | 'error') => void, private onGone: () => void) {}

  isOpen(): boolean {
    return !!this.win && !this.win.closed;
  }

  open(slot: number, features: string, quiet: boolean): boolean {
    if (this.isOpen()) {
      this.win!.focus();
      return true;
    }
    const w = openPopup(wallWindowName(slot), features, this.notify, quiet, 'screen');
    if (!w) return false;
    this.win = w;
    this.st = { slot, blackout: false };
    const doc = w.document;
    doc.open();
    doc.write(wallWindowHtml());
    doc.close();
    const showCursor = () => {
      doc.body.style.cursor = '';
      clearTimeout(this.hideTimer);
      this.hideTimer = window.setTimeout(() => (doc.body.style.cursor = 'none'), 2000);
    };
    doc.addEventListener('mousemove', showCursor);
    showCursor();
    doc.addEventListener('dblclick', () => toggleFullscreen(w, this.notify, 'screen'));
    doc.getElementById('fs')?.addEventListener('click', () => toggleFullscreen(w, this.notify, 'screen'));
    doc.addEventListener('fullscreenchange', () => this.resized());
    // Start was a press: ask for full screen at once where the browser allows it (it often needs a press in this window; the button is there then)
    try {
      void doc.documentElement.requestFullscreen?.().catch(() => undefined);
    } catch {
      /* refused */
    }
    this.bindTouch(w, doc);
    doc.addEventListener('keydown', (e) => {
      const k = e.key.toLowerCase();
      if (k === 'f') toggleFullscreen(w, this.notify, 'screen');
      else if (k === 'b') this.setBlackout();
    });
    w.addEventListener('pagehide', () => {
      if (this.win === w) this.onGone();
    });
    w.addEventListener('resize', () => this.resized());
    window.setTimeout(() => {
      const h = doc.getElementById('hint');
      if (h) h.style.opacity = '0';
    }, 5000);
    const onUnload = () => this.close();
    window.addEventListener('beforeunload', onUnload);
    this.cleanup = () => window.removeEventListener('beforeunload', onUnload);
    return true;
  }

  private sendTouch(p: TouchPoint[] | null): void {
    if (p) this.onTouch(p);
    if (!this.touches.active && this.touchTimer) {
      clearInterval(this.touchTimer);
      this.touchTimer = 0;
    }
  }

  /** Pointer events of the window (finger, pen or mouse) become touches, in 0..1 of the window, only while it shows the picture. */
  private bindTouch(w: Window, doc: Document): void {
    const at = (e: PointerEvent) => normalizeTouch(e.clientX, e.clientY, { left: 0, top: 0, width: w.innerWidth, height: w.innerHeight });
    const now = () => performance.now();
    doc.addEventListener('pointerdown', (e) => {
      if (!this.picture) return;
      const pos = at(e);
      if (!pos) return;
      this.sendTouch(this.touches.down(e.pointerId, pos.x, pos.y, now()));
      if (this.touches.active && !this.touchTimer) this.touchTimer = window.setInterval(() => this.sendTouch(this.touches.tick(now())), 33);
    });
    doc.addEventListener('pointermove', (e) => {
      const pos = at(e);
      if (pos) this.sendTouch(this.touches.move(e.pointerId, pos.x, pos.y, now()));
    });
    const lift = (e: PointerEvent) => this.sendTouch(this.touches.up(e.pointerId, now()));
    doc.addEventListener('pointerup', lift);
    doc.addEventListener('pointercancel', lift);
  }

  /** Called by the controller when the window's size changed. */
  resized: () => void = () => undefined;

  size(): { w: number; h: number } | null {
    const w = this.win;
    if (!w || w.closed) return null;
    return { w: Math.max(1, Math.round(w.innerWidth)), h: Math.max(1, Math.round(w.innerHeight)) };
  }

  close(): void {
    if (this.touches.active) this.sendTouch(this.touches.releaseAll(performance.now()));
    clearInterval(this.touchTimer);
    this.touchTimer = 0;
    clearTimeout(this.hideTimer);
    clearTimeout(this.identTimer);
    this.cleanup?.();
    this.cleanup = null;
    const w = this.win;
    this.win = null;
    this.stream = null;
    this.drawn = '';
    try {
      if (w && !w.closed) w.close();
    } catch {
      /* already gone */
    }
  }

  setBlackout(on = !this.st.blackout): void {
    this.st = { ...this.st, blackout: on };
    const b = this.win?.document.getElementById('black');
    if (b) b.style.display = on ? 'block' : 'none';
    this.changed();
  }
  changed: () => void = () => undefined;

  identify(text: string): void {
    const el = this.win?.document.getElementById('ident');
    if (!el) return;
    el.textContent = text;
    el.style.display = 'flex';
    clearTimeout(this.identTimer);
    this.identTimer = window.setTimeout(() => (el.style.display = 'none'), 3000);
  }

  /** Draw what the screen should show now. `stream`: the node's wall feed (or null while there is none). */
  render(view: WiredView, size: { w: number; h: number }, stream: MediaStream | null): void {
    const d = this.win?.document;
    if (!d) return;
    const code = d.getElementById('code') as HTMLCanvasElement | null;
    const pic = d.getElementById('pic') as HTMLVideoElement | null;
    const num = d.getElementById('num') as HTMLElement | null;
    if (!code || !pic || !num) return;
    const showPic = view.what === 'picture' && !!view.pic;
    if (this.picture && !showPic && this.touches.active) this.sendTouch(this.touches.releaseAll(performance.now()));
    this.picture = showPic;
    code.style.display = showPic ? 'none' : 'block';
    pic.style.display = showPic ? 'block' : 'none';
    num.style.display = view.what === 'code' ? 'block' : 'none';
    if (view.what === 'code') {
      num.textContent = String(view.n);
      const dpr = this.win?.devicePixelRatio || 1;
      const key = `${view.code}:${size.w}x${size.h}:${dpr}`;
      if (key !== this.drawn) {
        this.drawn = key;
        const pw = Math.round(size.w * dpr), ph = Math.round(size.h * dpr);
        if (code.width !== pw || code.height !== ph) {
          code.width = pw;
          code.height = ph;
        }
        const ctx = code.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
          drawWallCode(ctx, view.code, size.w, size.h);
        }
      }
    } else if (view.what === 'blank') {
      code.style.display = 'none';
      d.body.style.background = '#000';
    }
    if (showPic && view.pic) {
      pic.style.width = view.pic.width;
      pic.style.height = view.pic.height;
      pic.style.transform = view.pic.transform;
      if (stream && this.stream !== stream) {
        this.stream = stream;
        pic.srcObject = stream;
      }
      if (pic.paused) void pic.play().catch(() => undefined);
    }
    if (view.what !== 'blank') d.body.style.background = '#fff';
    const fs = d.getElementById('fs') as HTMLElement | null;
    if (fs) {
      const box = fullScreenButtonBox(size.w, size.h, !!d.fullscreenElement);
      fs.style.display = box && view.what !== 'blank' ? 'block' : 'none';
      if (box) fs.style.height = `${box.height}px`;
    }
  }
}

export class WallDisplays {
  readonly store: Store<WallDisplaysUi> = createStore<WallDisplaysUi>({ wins: {}, choice: loadChoice() });
  private wins = new Map<string, WiredWin>();
  private timer = 0;
  private streams = new Map<string, { canvas: HTMLCanvasElement; stream: MediaStream }>();
  private project: unknown;

  constructor(private ed: Editor, private io: Io, private output: OutputController) {
    this.project = ed.state.activeProject;
    // a window follows its screen: removing the screen or its node, switching to another project, closes it
    ed.store.subscribe(() => this.reconcile());
  }

  choice(nodeId: string, screenId: string): string {
    return this.store.get().choice[keyOf(nodeId, screenId)] ?? 'auto';
  }

  setChoice(nodeId: string, screenId: string, display: string): void {
    if (!/^(auto|[1-9]\d?)$/.test(display)) return;
    const choice = { ...this.store.get().choice, [keyOf(nodeId, screenId)]: display };
    this.store.set((s) => ({ ...s, choice }));
    try {
      localStorage.setItem(KEY, JSON.stringify(choice));
    } catch {
      /* storage unavailable */
    }
  }

  isOpen(nodeId: string, screenId: string): boolean {
    return !!this.wins.get(keyOf(nodeId, screenId))?.isOpen();
  }

  openCount(): number {
    return [...this.wins.values()].filter((w) => w.isOpen()).length;
  }

  private screenOf(nodeId: string, screenId: string): WallScreen | undefined {
    const n = wallNodes(this.ed.state.graph.nodes).find((x) => x.id === nodeId);
    return n ? readScreens(n.params.screens).find((s) => s.id === screenId) : undefined;
  }

  private publish(): void {
    const wins: WallDisplaysUi['wins'] = {};
    for (const [k, w] of this.wins) if (w.isOpen()) wins[k] = { ...w.st };
    this.store.set((s) => ({ ...s, wins }));
  }

  /** Open this wired screen's window on its display. Call it from a click (browsers refuse pop-ups otherwise). */
  start(nodeId: string, screenId: string, quiet = false): boolean {
    const key = keyOf(nodeId, screenId);
    const have = this.wins.get(key);
    if (have?.isOpen()) return have.open(have.st.slot, '', quiet);
    if (!this.screenOf(nodeId, screenId)?.wired) return false;
    const used = new Set([...this.wins.values()].filter((w) => w.isOpen()).map((w) => w.st.slot));
    let slot = 1;
    while (used.has(slot)) slot++;
    if (slot > MAX_WALL_WINDOWS) {
      this.ed.toast(`At most ${MAX_WALL_WINDOWS} wired screens can be open at once. Stop one first.`, 'info');
      return false;
    }
    void this.output.loadDisplays(false);
    const { displays, displaysFrom } = this.output.nodes.get();
    const win = new WiredWin(nodeId, screenId, (m, k) => this.ed.toast(m, k), () => this.stop(nodeId, screenId));
    win.onTouch = (p) => {
      const room = String(wallNodes(this.ed.state.graph.nodes).find((x) => x.id === nodeId)?.params.session ?? '');
      if (room) this.io.wall.touch(room, screenId, p);
    };
    win.resized = () => this.tick();
    win.changed = () => this.publish();
    if (!win.open(slot, popupFeatures(this.choice(nodeId, screenId), displays, displaysFrom, isDesktop()), quiet)) return false;
    this.wins.set(key, win);
    this.publish();
    if (!this.timer) this.timer = window.setInterval(() => this.tick(), 250);
    this.tick();
    return true;
  }

  stop(nodeId: string, screenId: string): void {
    const key = keyOf(nodeId, screenId);
    const w = this.wins.get(key);
    if (!w) return;
    w.close();
    this.wins.delete(key);
    this.release(nodeId);
    if (!this.wins.size && this.timer) {
      clearInterval(this.timer);
      this.timer = 0;
    }
    this.publish();
  }

  /** Start every wired screen of the node that is switched on. Returns how many windows are open afterwards. */
  startAll(nodeId: string): number {
    const n = wallNodes(this.ed.state.graph.nodes).find((x) => x.id === nodeId);
    const list = n ? readScreens(n.params.screens).filter((s) => s.wired && s.on) : [];
    let blocked = 0;
    for (const s of list) if (!this.start(nodeId, s.id, true)) blocked++;
    if (blocked) this.ed.toast(`${blocked === 1 ? 'One window was' : `${blocked} windows were`} blocked. Allow pop-ups for this site (the icon at the right of the address bar), then try again.`, 'error');
    else if (!list.length) this.ed.toast('There is no wired display to start. Press Add a wired display first.', 'info');
    return this.openCountFor(nodeId);
  }

  stopAll(nodeId?: string): void {
    for (const w of [...this.wins.values()]) if (!nodeId || w.nodeId === nodeId) this.stop(w.nodeId, w.screenId);
  }

  openCountFor(nodeId: string): number {
    return [...this.wins.values()].filter((w) => w.nodeId === nodeId && w.isOpen()).length;
  }

  /** Blank (or bring back) every wired window; the Outputs panel's Blackout calls this together with its own windows. */
  blackoutAll(on?: boolean): void {
    const open = [...this.wins.values()].filter((w) => w.isOpen());
    const next = on ?? !open.every((w) => w.st.blackout);
    for (const w of open) w.setBlackout(next);
    this.publish();
  }

  /** Every wired window shows its number big for 3 s. */
  identify(): void {
    for (const w of this.wins.values()) {
      const n = wallNodes(this.ed.state.graph.nodes).find((x) => x.id === w.nodeId);
      const i = n ? readScreens(n.params.screens).findIndex((s) => s.id === w.screenId) : -1;
      if (w.isOpen()) w.identify(String(i + 1 || w.st.slot));
    }
  }

  /** Close the windows whose screen (or node) is gone, or that belong to another project. */
  reconcile(): void {
    if (!this.wins.size) {
      this.project = this.ed.state.activeProject;
      return;
    }
    const other = this.ed.state.activeProject !== this.project;
    this.project = this.ed.state.activeProject;
    for (const w of [...this.wins.values()]) if (other || !this.screenOf(w.nodeId, w.screenId)?.wired || !w.isOpen()) this.stop(w.nodeId, w.screenId);
  }

  private release(nodeId: string): void {
    if (this.openCountFor(nodeId) > 0) return;
    this.streams.delete(nodeId);
    this.io.player.setNodeFeed(nodeId, false, `wallwin:${nodeId}`, undefined, 'wall'); // the last wired window of the node closed: its feed stops
  }

  /** The node's wall feed as a stream (made once per feed canvas), while a window needs it. */
  private streamOf(nodeId: string, quality: number): MediaStream | null {
    this.io.player.setNodeFeed(nodeId, true, `wallwin:${nodeId}`, quality, 'wall');
    const canvas = this.io.player.nodeFeedCanvas(nodeId, 'wall');
    if (!canvas) return null;
    const have = this.streams.get(nodeId);
    if (have && have.canvas === canvas) return have.stream;
    try {
      const stream = canvas.captureStream(WALL_FPS);
      this.streams.set(nodeId, { canvas, stream });
      return stream;
    } catch {
      return null;
    }
  }

  private lastRefresh = 0;
  /** Draw every open window from the node's list, report window sizes, keep the feed going. */
  tick(): void {
    const now = Date.now();
    const refresh = now - this.lastRefresh > 1000;
    if (refresh) this.lastRefresh = now;
    for (const w of [...this.wins.values()]) {
      if (!w.isOpen()) {
        this.stop(w.nodeId, w.screenId);
        continue;
      }
      const node = wallNodes(this.ed.state.graph.nodes).find((x) => x.id === w.nodeId);
      const size = w.size();
      if (!node || !size) continue;
      const list = readScreens(node.params.screens);
      const aspect = readAspect(node.params.aspect);
      const pic = pictureOf(node.params, aspect);
      const view = wiredView(list, w.screenId, aspect, pic.width, pic.height, wallModeOf(w.nodeId), size);
      if (!view) continue;
      const next = applySize(list, w.screenId, size.w, size.h);
      if (next) this.reportSize(w.nodeId, w.screenId, size.w, size.h);
      const stream = view.what === 'picture' ? this.streamOf(w.nodeId, Number(node.params.quality) || 1920) : null;
      if (refresh && view.what === 'picture') this.io.player.refreshNodeFeed(w.nodeId, 'wall'); // a still picture: one frame a second
      w.render(view, size, stream);
    }
  }

  /** The window's real size into the screen's w / h: bookkeeping, not an undo step. */
  private reportSize(nodeId: string, screenId: string, w: number, h: number): void {
    this.ed.quietEdit((g) =>
      updateNodeAtPath(g, nodeId, (n) => {
        const next = applySize(readScreens(n.params.screens), screenId, w, h);
        return next ? { ...n, params: { ...n.params, screens: next } } : n;
      }),
    );
  }

  dispose(): void {
    this.stopAll();
    if (this.timer) clearInterval(this.timer);
    this.timer = 0;
  }
}
