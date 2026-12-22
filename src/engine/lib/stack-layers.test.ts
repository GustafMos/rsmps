import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, connect, createGraph, disconnect, moveWire, wiresInto } from '../graph';
import { registerBuiltins } from '../nodes';
import { reconcileStackLayers, remapLayers, setLayer } from './stack-layers';

describe('stack layer settings', () => {
  it('follow their wire when layers are reordered or removed', () => {
    const registry = new Registry();
    registerBuiltins(registry);
    let g = createGraph('t');
    const st = addNode(g, registry, 'stack', { x: 0, y: 0 }, { layers: [null, { blend: 'multiply' }, { hidden: true }] });
    g = st.graph;
    for (let i = 0; i < 3; i++) {
      const n = addNode(g, registry, 'noise', { x: 0, y: 0 });
      g = connect(n.graph, registry, { node: n.node.id, port: 'image' }, { node: st.node.id, port: 'images' });
    }
    const ids = wiresInto(g, st.node.id, 'images').map((e) => e.id);
    const layers = (x: typeof g) => x.nodes.find((n) => n.id === st.node.id)!.params.layers;
    expect(layers(reconcileStackLayers(g, moveWire(g, ids[1], 1)))).toEqual([null, { hidden: true }, { blend: 'multiply' }]);
    expect(layers(reconcileStackLayers(g, disconnect(g, ids[0])))).toEqual([{ blend: 'multiply' }, { hidden: true }]);
    expect(reconcileStackLayers(g, g)).toEqual(g);
  });

  it('a swapped wire keeps the settings; setting a default stores nothing', () => {
    expect(remapLayers([null, { opacity: 0.5 }], ['a', 'b'], ['a', 'x'])).toEqual([null, { opacity: 0.5 }]);
    expect(setLayer([null, { blend: 'screen' }], 1, { blend: 'normal' })).toEqual([]);
    expect(setLayer(null, 2, { hidden: true })).toEqual([null, null, { hidden: true }]);
  });
});
