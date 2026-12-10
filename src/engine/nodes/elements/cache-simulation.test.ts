import { describe, expect, it } from 'vitest';
import { Registry } from '../../define';
import { addNode, createGraph } from '../../graph';
import { registerBuiltins } from '../index';
import { withProcessResult } from '../../process';
import type { ProcessResult } from '../../types';

const registry = new Registry();
registerBuiltins(registry);
const result: ProcessResult = { signature: 's', items: {}, meta: {}, bytes: 1, createdAt: 1, seconds: 1 };

describe('Cache simulation switches the node to its cache', () => {
  for (const type of ['smoke-fire-3d', 'explosion-3d']) {
    it(`${type}: storing the result sets Simulation to Use cache, clearing it leaves the choice`, () => {
      const r = addNode(createGraph('t'), registry, type, { x: 0, y: 0 }, {});
      const id = r.node.id;
      const done = withProcessResult(r.graph, registry, id, result);
      expect(done.nodes.find((n) => n.id === id)!.params.simulation).toBe('cache');
      const cleared = withProcessResult(done, registry, id, null);
      expect(cleared.nodes.find((n) => n.id === id)!.params.simulation).toBe('cache');
      expect(r.graph.nodes.find((n) => n.id === id)!.params.simulation ?? 'live').toBe('live');
    });
  }
});
