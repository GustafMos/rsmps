import { memo, useMemo } from 'react';
import { useApp, useDefs, useEd } from '../store/context';
import { useSelector } from '../store/createStore';
import { nodeViewStore } from '../store/nodeView';
import { edgeEndpoints } from '../lib/geometry';
import { layoutFor, wirePath, type NodeLayout } from '../lib/layout';
import type { SocketType } from '../../engine/types';
import { defOf } from '../../engine/group';
import type { Rect } from './wireRoute';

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
    router?.setNodes(rects);
    router?.retain(new Set(edges.map((e) => e.id)));
    const byId = new Map(nodes.map((n) => [n.id, n]));
    return edges.flatMap((e) => {
      const ep = edgeEndpoints(graph, io.registry, e, undefined, layouts);
      if (!ep) return [];
      const from = byId.get(e.from.node)!;
      const type: SocketType = defOf(io.registry, from)?.outputs[e.from.port]?.type ?? 'image';
      const r = router?.route(e.id, ep.from, ep.to, e.from.node, e.to.node);
      return [{ e, d: r ? r.d : wirePath(ep.from, ep.to), over: r?.kind === 'fallback', type }];
    });
  }, [nodes, edges, io, viewVersion, graphCtl]);

  const sel = useMemo(() => new Set(selection), [selection]);

  return (
    <>
      <svg className="rs-wires" width="1" height="1">
        {items.map(({ e, d, type }) => {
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
              <path className={`rs-wire rs-wire--${type}`} d={d} />
            </g>
          );
        })}
      </svg>
      <svg className="rs-wires rs-wires--over" width="1" height="1">
        {items.map(({ e, d, type, over }) => (
          <path
            key={e.id}
            className={`rs-wire rs-wire--${type} is-over`}
            d={over ? d : undefined}
            ref={(p) => {
              const els = graphCtl.edgeEls.get(e.id);
              if (p && els) els[2] = p;
            }}
          />
        ))}
      </svg>
    </>
  );
});
