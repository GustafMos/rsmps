import { memo, useMemo } from 'react';
import { useApp, useDefs, useEd } from '../store/context';
import { useSelector } from '../store/createStore';
import { nodeViewStore } from '../store/nodeView';
import { edgeEndpoints } from '../lib/geometry';
import { layoutFor, type NodeLayout } from '../lib/layout';
import { wireTypes } from '../lib/wireTypes';
import { defOf } from '../../engine/group';
import type { Rect } from './wireRoute';
import { chipFor, midpointOf } from './wireChipModel';
import { WireChip } from './WireChip';

const KNOWN = new Set(['image', 'mask', 'palette', 'number', 'vector', 'motion', 'color', 'audio', 'midi', 'regions', 'camera', 'material', 'sdf', 'water', 'body', 'face', 'model', 'terrain', 'track', 'blocks', 'crowd', 'ragdoll', 'path', 'sky', 'animal', 'letters', 'points']);
const sockVar = (t: string) => `var(--sock-${KNOWN.has(t) ? t : 'unknown'})`;
const mixStyle = (id: string) => ({ ['--wire-mix' as string]: `url(#${id})` });

/**
 * Wires live in two SVGs inside the transformed layer, each 1x1 with visible overflow so it is never clipped. The main one sits
 * under the nodes. Wires go around the nodes they are not connected to (see wireRoute.ts); the rare wire that has no clean
 * route is also drawn in the second one, above the nodes with a halo, so it can still be followed.
 */
export const Wires = memo(function Wires() {
  const { io, graphCtl } = useApp();
  const nodes = useEd((s) => s.level.nodes);
  const edges = useEd((s) => s.level.edges);
  const selection = useEd((s) => s.selection);
  useDefs();
  const viewVersion = useSelector(nodeViewStore, (s) => s);

  const items = useMemo(() => {
    const graph = { nodes, edges } as Parameters<typeof edgeEndpoints>[0];
    const layouts = new Map<string, NodeLayout>();
    const rects = new Map<string, Rect>();
    for (const n of nodes) {
      const l = layoutFor(graph, n, defOf(io.registry, n));
      layouts.set(n.id, l);
      rects.set(n.id, { x: n.x, y: n.y, w: l.width, h: l.height });
    }
    const router = graphCtl.router;
    router.setNodes(rects);
    router.retain(new Set(edges.map((e) => e.id)));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    return edges.flatMap((e) => {
      const ep = edgeEndpoints(graph, io.registry, e, undefined, layouts);
      if (!ep) return [];
      const t = wireTypes(io.registry, byId, e);
      const type = t.out;
      const mix = t.mixed ? { from: ep.from, to: ep.to, inType: t.in, id: `rs-wg-${e.id.replace(/[^A-Za-z0-9_-]/g, '_')}` } : null;
      const r = router.route(e.id, ep.from, ep.to, e.from.node, e.to.node);
      const info = chipFor(t.out, t.in, e.convert);
      return [{ e, d: r.d, over: r.kind === 'fallback', type, mix, chip: info ? { info, at: midpointOf(r.pts) } : null }];
    });
  }, [nodes, edges, io, viewVersion, graphCtl]);

  const sel = useMemo(() => new Set(selection), [selection]);

  return (
    <>
      <svg className="rs-wires" width="1" height="1">
        {items.some((i) => i.mix) && (
          <defs>
            {items.map(({ e, type, mix }) =>
              mix ? (
                <linearGradient
                  key={e.id}
                  id={mix.id}
                  gradientUnits="userSpaceOnUse"
                  x1={mix.from.x}
                  y1={mix.from.y}
                  x2={mix.to.x}
                  y2={mix.to.y}
                  ref={(g) => {
                    if (g) graphCtl.edgeGrads.set(e.id, g);
                    else graphCtl.edgeGrads.delete(e.id);
                  }}
                >
                  <stop offset="0" style={{ stopColor: sockVar(type) }} />
                  <stop offset="1" style={{ stopColor: sockVar(mix.inType) }} />
                </linearGradient>
              ) : null,
            )}
          </defs>
        )}
        {items.map(({ e, d, type, mix }) => {
          const hot = sel.has(e.from.node) || sel.has(e.to.node);
          return (
            <g
              key={e.id}
              className={`rs-wire-g${hot ? ' is-hot' : ''}`}
              ref={(g) => {
                if (g) graphCtl.edgeEls.set(e.id, Array.from(g.querySelectorAll('path')));
                else graphCtl.edgeEls.delete(e.id);
              }}
            >
              <path className="rs-wire__hit" data-edge={e.id} d={d} />
              <path className={`rs-wire rs-wire--${type}${mix ? ' rs-wire--mix' : ''}`} style={mix ? mixStyle(mix.id) : undefined} d={d} />
            </g>
          );
        })}
      </svg>
      <svg className="rs-wires rs-wires--over" width="1" height="1">
        {items.map(({ e, d, type, over, mix }) => (
          <path
            key={e.id}
            className={`rs-wire rs-wire--${type}${mix ? ' rs-wire--mix' : ''} is-over`}
            style={mix ? mixStyle(mix.id) : undefined}
            d={over ? d : undefined}
            ref={(p) => {
              const els = graphCtl.edgeEls.get(e.id);
              if (p && els) els[2] = p;
            }}
          />
        ))}
      </svg>
      {items.map((i) => (i.chip ? <WireChip key={i.e.id} edgeId={i.e.id} info={i.chip.info} at={i.chip.at} /> : null))}
    </>
  );
});
