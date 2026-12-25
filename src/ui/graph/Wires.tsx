import { memo, useCallback, useMemo, useRef, useSyncExternalStore, type ReactElement } from 'react';
import { useApp, useDefs, useEd } from '../store/context';
import { useAppSettings } from '../settings/prefs';
import { useSelector } from '../store/createStore';
import { nodeViewStore } from '../store/nodeView';
import { layoutFor, socketWorld, type NodeLayout } from '../lib/layout';
import { wireTypes } from '../lib/wireTypes';
import { defOf } from '../../engine/group';
import type { AnyNodeDef, Edge, GraphDoc, NodeInstance, SocketType } from '../../engine/types';
import type { Rect, WireStyle } from './wireRoute';
import { chipFor, midpointOf } from './wireChipModel';
import { slotPerPixel } from '../lib/colorSlot';
import { WireChip } from './WireChip';
import type { ChipInfo } from './wireChipModel';
import { wireInWindow } from './cull';
import type { GraphController } from './controller';

const KNOWN = new Set(['image', 'mask', 'palette', 'number', 'vector', 'motion', 'color', 'audio', 'midi', 'regions', 'camera', 'material', 'sdf', 'water', 'blast', 'body', 'face', 'model', 'terrain', 'track', 'blocks', 'crowd', 'ragdoll', 'path', 'sky', 'animal', 'letters', 'points', 'curve', 'plane', 'page', 'surface', 'room', 'visitor', 'projects', 'part']);
const sockVar = (t: string) => `var(--sock-${KNOWN.has(t) ? t : 'unknown'})`;
const mixStyle = (id: string) => ({ ['--wire-mix' as string]: `url(#${id})` });

type Pt = { x: number; y: number };

/** What is drawn for one wire. The object is reused (same identity) while nothing about the wire changed, so React skips it. */
interface WireItem {
  e: Edge;
  d: string;
  over: boolean;
  type: SocketType;
  mix: { from: Pt; to: Pt; inType: SocketType; id: string } | null;
  chip: { info: ChipInfo; at: Pt } | null;
  /** What the item was made from, to know when it can be kept. */
  from: Pt;
  to: Pt;
  inType: SocketType;
  convert: Edge['convert'];
}

interface LayoutEntry {
  node: NodeInstance;
  def: AnyNodeDef | undefined;
  edges: Edge[];
  pins: unknown;
  near: unknown;
  expanded: boolean;
  bundles: boolean;
  layout: NodeLayout;
}

/** Memory of the last pass: per node its layout, per wire its drawn item, and the rectangles the router knows. */
interface Memory {
  key: unknown[];
  layouts: Map<string, LayoutEntry>;
  rects: Map<string, Rect>;
  items: Map<string, WireItem>;
}

const sameArr = (a: readonly unknown[], b: readonly unknown[]) => a.length === b.length && a.every((x, i) => x === b[i]);
const sameRect = (a: Rect, b: Rect) => a.x === b.x && a.y === b.y && a.w === b.w && a.h === b.h;

/** One wire in the main SVG. Memo: only wires whose item (or highlight) changed are rendered again. */
const WireG = memo(function WireG({ item, hot, fx, graphCtl }: { item: WireItem; hot: boolean; fx: boolean; graphCtl: GraphController }) {
  const { e, d, type, mix } = item;
  const ref = useCallback(
    (g: SVGGElement | null) => {
      if (g) graphCtl.edgeEls.set(e.id, Array.from(g.querySelectorAll(':scope > path')));
      else graphCtl.edgeEls.delete(e.id);
    },
    [graphCtl, e.id],
  );
  return (
    <g className={`rs-wire-g${hot ? ' is-hot' : ''}`} ref={ref}>
      <path className="rs-wire__hit" data-edge={e.id} d={d} />
      <path className={`rs-wire rs-wire--${type}${mix ? ' rs-wire--mix' : ''}`} style={mix ? mixStyle(mix.id) : undefined} d={d} />
      {fx && <WireFx item={item} graphCtl={graphCtl} />}
    </g>
  );
});

/**
 * Floating cards look: the extra paths of a wire, drawn once and hidden by CSS until wireFlow.ts gives the wire a state (`data-ws`):
 * two wider faint copies (the glow), and a dotted copy (the flow). They use the wire's own colour classes.
 * Their `d` is kept in step with the wire by the controller (`edgeFx`) like the wire's own paths.
 */
const WireFx = memo(function WireFx({ item, graphCtl }: { item: WireItem; graphCtl: GraphController }) {
  const { e, d, type, mix } = item;
  const ref = useCallback(
    (g: SVGGElement | null) => {
      if (g) {
        graphCtl.edgeFx.set(e.id, g);
        graphCtl.onFxMount?.(e.id, g);
      } else graphCtl.edgeFx.delete(e.id);
    },
    [graphCtl, e.id],
  );
  const cls = `rs-wire--${type}${mix ? ' rs-wire--mix' : ''}`;
  const style = { ['--wc' as string]: sockVar(type), ...(mix ? mixStyle(mix.id) : null) };
  return (
    <g className="rs-wfx-g" ref={ref} style={style}>
      <path className={`rs-wfx rs-wfx--gb ${cls}`} d={d} />
      <path className={`rs-wfx rs-wfx--ga ${cls}`} d={d} />
      <path className={`rs-wfx rs-wfx--fl ${cls}`} d={d} />
    </g>
  );
});

/** The copy above the nodes: only drawn for a wire with no clean route. */
const WireOver = memo(function WireOver({ item, graphCtl }: { item: WireItem; graphCtl: GraphController }) {
  const { e, d, type, over, mix } = item;
  const ref = useCallback(
    (p: SVGPathElement | null) => {
      const els = graphCtl.edgeEls.get(e.id);
      if (p && els) els[2] = p;
    },
    [graphCtl, e.id],
  );
  return <path className={`rs-wire rs-wire--${type}${mix ? ' rs-wire--mix' : ''} is-over`} style={mix ? mixStyle(mix.id) : undefined} d={over ? d : undefined} ref={ref} />;
});

const WireGrad = memo(function WireGrad({ item, graphCtl }: { item: WireItem; graphCtl: GraphController }) {
  const { e, type, mix } = item;
  const ref = useCallback(
    (g: SVGLinearGradientElement | null) => {
      if (g) graphCtl.edgeGrads.set(e.id, g);
      else graphCtl.edgeGrads.delete(e.id);
    },
    [graphCtl, e.id],
  );
  if (!mix) return null;
  return (
    <linearGradient id={mix.id} gradientUnits="userSpaceOnUse" x1={mix.from.x} y1={mix.from.y} x2={mix.to.x} y2={mix.to.y} ref={ref}>
      <stop offset="0" style={{ stopColor: sockVar(type) }} />
      <stop offset="1" style={{ stopColor: sockVar(mix.inType) }} />
    </linearGradient>
  );
});

/**
 * The React element of a wire, made once per item (and highlight): while a wire is unchanged its element is the same object, so React
 * skips it without even being asked, and building 3 elements for each of 250+ wires on every edit is not paid for (it is not cheap in a dev build).
 */
const elems = { g: new WeakMap<WireItem, ReactElement>(), hot: new WeakMap<WireItem, ReactElement>(), over: new WeakMap<WireItem, ReactElement>(), grad: new WeakMap<WireItem, ReactElement>(), gfx: new WeakMap<WireItem, ReactElement>(), hotfx: new WeakMap<WireItem, ReactElement>() };
function elOf(kind: keyof typeof elems, item: WireItem, make: () => ReactElement): ReactElement {
  let el = elems[kind].get(item);
  if (!el) elems[kind].set(item, (el = make()));
  return el;
}

/**
 * Wires live in two SVGs inside the transformed layer, each 1x1 with visible overflow so it is never clipped. The main one sits
 * under the nodes. Wires go around the nodes they are not connected to (see wireRoute.ts); the rare wire that has no clean
 * route is also drawn in the second one, above the nodes with a halo, so it can still be followed.
 *
 * Speed: an edit redoes only what it touched. A node's layout is kept while the node, its own wires and its view settings are the
 * same; the router is told only of rectangles that moved; a wire keeps its drawn item while its ends, its types and the router
 * (`touched`: did a node move near it) say it is unchanged. Wires are memo components, so React skips the rest.
 */
export const Wires = memo(function Wires() {
  const { io, graphCtl } = useApp();
  const nodes = useEd((s) => s.level.nodes);
  const edges = useEd((s) => s.level.edges);
  const selection = useEd((s) => s.selection);
  const defs = useDefs();
  // only the parts of the view settings that change a node's layout (not the wire-drag hints: they do not move any wire)
  const pins = useSelector(nodeViewStore, (s) => s.pins);
  const near = useSelector(nodeViewStore, (s) => s.near);
  const expanded = useSelector(nodeViewStore, (s) => s.expanded);
  const bundles = useSelector(nodeViewStore, (s) => s.bundles);
  const mem = useRef<Memory | null>(null);

  const items = useMemo(() => {
    const router = graphCtl.router;
    const style: WireStyle = router.getStyle();
    const key = [io, defs, graphCtl, style];
    let m = mem.current;
    const fresh = !m || !sameArr(m.key, key);
    if (!m || fresh) m = mem.current = { key, layouts: new Map(), rects: new Map(), items: new Map() };

    // one pass over the wires: which wires touch each node, and the slot of each wire on its (multi) input
    const touching = new Map<string, Edge[]>();
    const slots = new Map<string, number>();
    const counts = new Map<string, number>();
    for (const e of edges) {
      (touching.get(e.from.node) ?? touching.set(e.from.node, []).get(e.from.node)!).push(e);
      if (e.to.node !== e.from.node) (touching.get(e.to.node) ?? touching.set(e.to.node, []).get(e.to.node)!).push(e);
      const k = `${e.to.node}\u0000${e.to.port}`;
      const c = counts.get(k) ?? 0;
      slots.set(e.id, c);
      counts.set(k, c + 1);
    }

    const byId = new Map<string, NodeInstance>();
    const layouts = new Map<string, LayoutEntry>();
    const none: Edge[] = [];
    for (const n of nodes) {
      byId.set(n.id, n);
      const def = defOf(io.registry, n);
      const mine = touching.get(n.id) ?? none;
      const p = pins[n.id];
      const nr = near[n.id];
      const ex = !!expanded[n.id];
      const old = m.layouts.get(n.id);
      if (old && old.node === n && old.def === def && old.pins === p && old.near === nr && old.expanded === ex && old.bundles === bundles && sameArr(old.edges, mine)) {
        layouts.set(n.id, old);
        continue;
      }
      // layoutFor only reads the wires of this node, and the types of the nodes at their other ends
      const layout = layoutFor({ nodes, edges: mine } as unknown as GraphDoc, n, def);
      layouts.set(n.id, { node: n, def, edges: mine, pins: p, near: nr, expanded: ex, bundles, layout });
    }
    m.layouts = layouts;

    // tell the router only about rectangles that changed (it re-routes only wires near them)
    const rects = new Map<string, Rect>();
    for (const n of nodes) {
      const l = layouts.get(n.id)!.layout;
      const r = { x: n.x, y: n.y, w: l.width, h: l.height };
      rects.set(n.id, r);
    }
    if (fresh) router.setNodes(rects);
    else {
      for (const [id, r] of rects) {
        const was = m.rects.get(id);
        if (!was || !sameRect(was, r)) router.setRect(id, r);
      }
      for (const id of m.rects.keys()) if (!rects.has(id)) router.setRect(id, null);
    }
    m.rects = rects;
    graphCtl.rects = rects;
    router.retain(new Set(edges.map((e) => e.id)));

    const out: WireItem[] = [];
    const nextItems = new Map<string, WireItem>();
    for (const e of edges) {
      const a = byId.get(e.from.node);
      const b = byId.get(e.to.node);
      if (!a || !b) continue;
      const bdef = io.registry.get(b.type);
      const multi = !!bdef && !!(bdef.inputs as Record<string, { multi?: boolean }>)[e.to.port]?.multi;
      const from = socketWorld(a, layouts.get(a.id)!.layout, 'out', e.from.port);
      const to = socketWorld(b, layouts.get(b.id)!.layout, 'in', e.to.port, undefined, multi ? slots.get(e.id) : undefined);
      const t = wireTypes(io.registry, byId, e);
      const prev = m.items.get(e.id);
      if (prev && !fresh && prev.e === e && prev.from.x === from.x && prev.from.y === from.y && prev.to.x === to.x && prev.to.y === to.y && prev.type === t.out && prev.inType === t.in && !router.touched(e.id)) {
        out.push(prev);
        nextItems.set(e.id, prev);
        continue;
      }
      const mix = t.mixed ? { from, to, inType: t.in, id: `rs-wg-${e.id.replace(/[^A-Za-z0-9_-]/g, '_')}` } : null;
      const r = router.route(e.id, from, to, e.from.node, e.to.node);
      const info = chipFor(t.out, t.in, e.convert, t.in === 'color' && t.out !== 'color' ? slotPerPixel({ nodes, edges }, io.registry, e.to) : undefined);
      const item: WireItem = { e, d: r.d, over: r.kind === 'fallback', type: t.out, mix, chip: info ? { info, at: midpointOf(r.pts) } : null, from, to, inType: t.in, convert: e.convert };
      out.push(item);
      nextItems.set(e.id, item);
    }
    m.items = nextItems;
    router.clearDirty();
    return out;
  }, [nodes, edges, io, defs, pins, near, expanded, bundles, graphCtl]);

  const fx = useAppSettings().look === 'float';
  const sel = useMemo(() => new Set(selection), [selection]);
  // only wires near the screen are drawn (the routing above still covers every wire, so a wire is right the moment it scrolls in)
  const win = useSyncExternalStore(graphCtl.subscribeCull, graphCtl.getCull);
  const shown = useMemo(() => items.filter((i) => wireInWindow(win, i.from, i.to)), [items, win]);

  return (
    <>
      <svg className="rs-wires" width="1" height="1">
        {shown.some((i) => i.mix) && (
          <defs>
            {shown.map((item) => (item.mix ? elOf('grad', item, () => <WireGrad key={item.e.id} item={item} graphCtl={graphCtl} />) : null))}
          </defs>
        )}
        {shown.map((item) => {
          const hot = sel.has(item.e.from.node) || sel.has(item.e.to.node);
          return elOf(fx ? (hot ? 'hotfx' : 'gfx') : hot ? 'hot' : 'g', item, () => <WireG key={item.e.id} item={item} hot={hot} fx={fx} graphCtl={graphCtl} />);
        })}
      </svg>
      <svg className="rs-wires rs-wires--over" width="1" height="1">
        {shown.map((item) => elOf('over', item, () => <WireOver key={item.e.id} item={item} graphCtl={graphCtl} />))}
      </svg>
      {shown.map((i) => (i.chip ? <WireChip key={i.e.id} edgeId={i.e.id} info={i.chip.info} at={i.chip.at} /> : null))}
    </>
  );
});
