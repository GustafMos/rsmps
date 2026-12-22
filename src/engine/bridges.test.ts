import { describe, expect, it } from 'vitest';
import { BRIDGES, bridgeFor, bridgeInput, isBridge } from './bridges';
import { canConnect } from './define';
import { createRegistry } from '../cli/nodes';
import type { SocketType } from './types';

const reg = createRegistry();

describe('bridges', () => {
  it('every curated node exists and really turns the first kind into the second', () => {
    for (const [key, id] of Object.entries(BRIDGES)) {
      const [from, to] = key.split('>') as [SocketType, SocketType];
      const def = reg.get(id);
      expect(def, id).toBeTruthy();
      expect(isBridge(def!, from, to), `${id}: ${key}`).toBe(true);
    }
  });
  it('a picture into a mask is a rulebook conversion now, so it is no curated bridge', () => {
    expect(canConnect('image', 'mask')).toBe(true);
    expect(Object.keys(BRIDGES)).not.toContain('image>mask');
  });
  it('bridgeFor gives the curated node, and null for pairs with no node or the same kind', () => {
    expect(bridgeFor(reg, 'audio', 'number')).toBe('audio-level');
    expect(bridgeFor(reg, 'image', 'image')).toBeNull();
    expect(bridgeFor(reg, 'ragdoll', 'water')).toBeNull();
  });
  it('whatever it returns never needs a second bridge', () => {
    const kinds = Object.keys(createKinds()) as SocketType[];
    let found = 0;
    for (const from of kinds) for (const to of kinds) {
      const id = bridgeFor(reg, from, to);
      if (!id) continue;
      found++;
      const def = reg.get(id)!;
      const port = bridgeInput(def, from);
      expect(port, `${id} ${from}>${to}`).toBeTruthy();
      expect(canConnect(from, (def.inputs as Record<string, { type: SocketType }>)[port!].type)).toBe(true);
      expect(canConnect(Object.values(def.outputs as Record<string, { type: SocketType }>)[0].type, to)).toBe(true);
    }
    expect(found).toBeGreaterThan(10);
  });
});

function createKinds() {
  const k: Record<string, true> = {};
  for (const d of reg.list()) {
    for (const i of Object.values(d.inputs as Record<string, { type: string }>)) k[i.type] = true;
    for (const o of Object.values(d.outputs as Record<string, { type: string }>)) k[o.type] = true;
  }
  return k;
}
