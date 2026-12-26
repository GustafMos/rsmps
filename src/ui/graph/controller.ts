import { appSettingsStore } from '../settings/prefs';
import { FIT_MIN_ZOOM, fitView } from './floatViewer';
import { WireRouter, type Rect, type WireStyle } from './wireRoute';
import { nextWindow, type CullWindow } from './cull';

/** The wire style: Curved (smooth bends) or Straight (right angles). Stored under the old key: '1' means Straight. */
export function wireStyle(): WireStyle {
  try {
    return localStorage.getItem('rsmps.ui.plainWires') === '1' ? 'square' : 'curved';
  } catch {
    return 'curved';
  }
}

/** Remember the wire style (the Settings page). */
export function saveWireStyle(style: WireStyle): void {
  try {
    if (style === 'curved') localStorage.removeItem('rsmps.ui.plainWires');
    else localStorage.setItem('rsmps.ui.plainWires', '1');
  } catch {
    /* lasts for this session only */
  }
}

/**
 * Imperative handle on the node-graph view. Pan/zoom, drags and wire previews live here (refs and
 * CSS transforms), so pointer events never go through React or the store.
 */
export class GraphController {
  view = { x: 60, y: 60, zoom: 1 };
  private _root: HTMLElement | null = null;
  /** The graph's root element (null while unmounted). Setting a different element calls every `rootListeners` entry. */
  get root(): HTMLElement | null {
    return this._root;
  }
  set root(el: HTMLElement | null) {
    if (el === this._root) return;
    this._root = el;
    this.rootListeners.forEach((l) => l());
  }
  /** Called whenever `root` changes (e.g. the graph panel mounts later, or remounts with a new element). */
  readonly rootListeners = new Set<() => void>();
  layer: HTMLElement | null = null;
  pending: SVGPathElement | null = null;
  hint: HTMLElement | null = null;
  box: HTMLElement | null = null;
  cut: SVGLineElement | null = null;
  readonly nodeEls = new Map<string, HTMLElement>();
  readonly frameEls = new Map<string, HTMLElement>();
  /** Per wire: [hit path, drawn path, the copy drawn above the nodes (only used when no clean route exists)]. */
  readonly edgeEls = new Map<string, SVGPathElement[]>();
  /** Float look only: per wire the group of extra paths (glow, glow, flow dots) drawn on top of it; wireFlow.ts sets their state. Their `d` follows the drawn path. */
  readonly edgeFx = new Map<string, SVGGElement>();
  /** Called when a wire's extra paths are mounted (wireFlow gives it its state at once). */
  onFxMount: ((id: string, g: SVGGElement) => void) | null = null;
  /** The blend gradient of each wire whose two ends differ in type (kept in step with the path while dragging). */
  readonly edgeGrads = new Map<string, SVGLinearGradientElement>();
  /** Change how wires are drawn now (the caller redraws the wires). */
  setWireStyle(style: WireStyle): void {
    this.router.setStyle(style);
  }
  /** Routes wires around the nodes they are not connected to, in the chosen style. */
  readonly router: WireRouter = (() => {
    const r = new WireRouter();
    r.setStyle(wireStyle());
    return r;
  })();
  pointer = { x: 0, y: 0 };
  /** An output clicked (not dragged): the next click on another output merges the two. */
  pendingOut: { node: string; port: string } | null = null;
  hovering = false;
  /** True until the graph has been framed with a real panel size. A pan or zoom by the user clears it. */
  needsFit = true;
  /** A fit asked for while the graph was hidden (another tab on a phone): what to frame when it gets a size. Null = the whole graph. */
  private fitLater: { bounds: Rect; maxZoom: number } | null = null;
  /** The view as last set by an automatic fit; while the view still equals it, a panel resize refits. */
  fitView: { x: number; y: number; zoom: number } | null = null;
  /** The part of the graph (graph-local px) that is not covered by a floating card: fits frame the nodes there. Null = the whole graph. */
  freeRect: (() => { x: number; y: number; w: number; h: number } | null) | null = null;
  spaceDown = false;
  spaceUsed = false;
  /** Binding that started the current hold-to-pan (so its release can be matched). */
  spaceKey: string | null = null;
  /** `code` of the key that started hold-to-pan, to re-validate against keys really held. */
  spaceCode: string | null = null;
  /** Keys currently held (by `code`); cleared on blur so a lost keyup cannot leave Space stuck. */
  readonly keysDown = new Set<string>();
  private listeners = new Set<() => void>();
  /** Called whenever pan/zoom changes (the selection toolbar follows it). */
  readonly viewListeners = new Set<() => void>();
  private zoomPct = 100;
  /** Panel size, kept by the view's resize observer (so panning never has to measure the page). */
  size = { w: 1280, h: 800 };
  /** Node rectangles (world) from the last wire pass: what culling uses for a node's size. */
  rects: ReadonlyMap<string, Rect> = new Map();
  /** The part of the graph that is drawn (the screen plus a margin); null until the view has a size. Nodes and wires outside it are not mounted. */
  private cull: CullWindow | null = null;
  private cullListeners = new Set<() => void>();
  subscribeCull = (fn: () => void) => {
    this.cullListeners.add(fn);
    return () => this.cullListeners.delete(fn);
  };
  getCull = () => this.cull;

  subscribeZoom = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getZoomPct = () => this.zoomPct;

  applyView(): void {
    const { x, y, zoom } = this.view;
    this.viewListeners.forEach((l) => l());
    if (this.layer) this.layer.style.transform = `translate(${x}px, ${y}px) scale(${zoom})`;
    if (this.root) {
      const g = 24 * zoom;
      this.root.style.setProperty('--grid', `${g}px`);
      this.root.toggleAttribute('data-nogrid', g < 10);
      this.root.style.setProperty('--gx', `${x}px`);
      this.root.style.setProperty('--gy', `${y}px`);
      this.root.style.setProperty('--zoom', String(zoom));
    }
    if (this.root) {
      const w = nextWindow(this.cull, this.view, this.size);
      if (w !== this.cull) {
        this.cull = w;
        this.cullListeners.forEach((l) => l());
      }
    }
    const pct = Math.round(zoom * 100);
    if (pct !== this.zoomPct) {
      this.zoomPct = pct;
      this.listeners.forEach((l) => l());
    }
  }

  rect(): DOMRect {
    return this.root?.getBoundingClientRect() ?? new DOMRect(0, 0, 800, 600);
  }

  toWorld(clientX: number, clientY: number): { x: number; y: number } {
    const r = this.rect();
    return { x: (clientX - r.left - this.view.x) / this.view.zoom, y: (clientY - r.top - this.view.y) / this.view.zoom };
  }

  zoomAt(clientX: number, clientY: number, factor: number): void {
    this.needsFit = false;
    const r = this.rect();
    const mx = clientX - r.left;
    const my = clientY - r.top;
    const z = Math.min(2.5, Math.max(0.15, this.view.zoom * factor));
    const k = z / this.view.zoom;
    this.view.x = mx - (mx - this.view.x) * k;
    this.view.y = my - (my - this.view.y) * k;
    this.view.zoom = z;
    this.applyView();
  }

  /** Slide the view by screen pixels (two fingers on a trackpad). */
  panBy(dx: number, dy: number): void {
    this.needsFit = false;
    this.view.x += dx;
    this.view.y += dy;
    this.applyView();
  }

  /** The Floating cards look keeps the automatic fit at a readable zoom (70%); classic and the phone shell (which shows the whole graph in a small window) keep the 15% floor. */
  private readableFloor(): boolean {
    return appSettingsStore.get().look === 'float' && (typeof document === 'undefined' || document.documentElement.dataset.vp !== 'phone');
  }

  /** Forget a waiting fit (another document is shown) and frame the whole graph as soon as there is a size. */
  resetFit(): void {
    this.needsFit = true;
    this.fitLater = null;
  }

  /** The panel has a real size: the fit that is owed (once), or null when none is. */
  takeFit(): { later: { bounds: Rect; maxZoom: number } | null } | null {
    if (!this.needsFit) return null;
    const later = this.fitLater;
    this.needsFit = false;
    this.fitLater = null;
    return { later };
  }

  /** Fit a world rectangle into the view. While the graph is hidden this is only remembered: fitting into nothing would shrink it into a corner. */
  fit(bounds: Rect, maxZoom = 1.2, everything = false): void {
    const r = this.rect();
    if (r.width < 50 || r.height < 50) {
      this.needsFit = true;
      this.fitLater = { bounds, maxZoom };
      return;
    }
    this.fitLater = null;
    const whole = { x: 0, y: 0, w: r.width, h: r.height };
    const v = fitView(bounds, this.freeRect?.() ?? whole, whole, maxZoom, 56, everything ? 0.15 : this.readableFloor() ? FIT_MIN_ZOOM : undefined);
    this.view.zoom = v.zoom;
    this.view.x = v.x;
    this.view.y = v.y;
    this.applyView();
  }

  centerOn(world: { x: number; y: number }): void {
    const r = this.rect();
    this.view.x = r.width / 2 - world.x * this.view.zoom;
    this.view.y = r.height / 2 - world.y * this.view.zoom;
    this.applyView();
  }
}
