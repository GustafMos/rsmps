import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { connect, createGraph } from '../../engine/graph';
import { registerBuiltins } from '../../engine/nodes';
import type { DepthAiService } from '../../engine/lib/depth-ai-bridge';
import type { AssetInfo, GraphDoc } from '../../engine/types';
import { depthMapName, runDepthMaps, type DepthMapDeps } from './depth-maps';

const registry = new Registry();
registerBuiltins(registry);

function setup(opts: { ready?: boolean; fail?: string; during?: (n: number, w: World) => void } = {}) {
  const base: GraphDoc = {
    ...createGraph('t'),
    nodes: [
      { id: 'pics', type: 'media-pick', x: 0, y: 0, params: { assets: ['a', 'b'] } },
      { id: 'fly', type: 'depth-flight', x: 400, y: 0, params: {} },
    ],
  };
  const world = { graph: connect(base, registry, { node: 'pics', port: 'image' }, { node: 'fly', port: 'image' }) as GraphDoc | null, edits: 0, files: [] as File[], inferred: 0 };
  const service: DepthAiService = {
    modelReady: async () => opts.ready ?? true,
    open: async () => ({
      provider: 'fake',
      async infer() {
        world.inferred++;
        opts.during?.(world.inferred, world);
        return { data: new Float32Array([0, 1, 2, 3]), width: 2, height: 2 };
      },
    }),
  };
  const deps: DepthMapDeps = {
    registry,
    made: new Map(),
    level: () => world.graph,
    info: (id) => ({ id, name: `${id}.jpg`, kind: 'image' }) as AssetInfo,
    service: () => service,
    picture: async (id) => {
      if (id === opts.fail) throw new Error('It could not be read.');
      return { rgba: new Uint8ClampedArray(8 * 4 * 4), width: 8, height: 4 };
    },
    png: async (rgba) => new Uint8Array(rgba),
    add: async (file) => (world.files.push(file), `map${world.files.length}`),
    apply: (fn) => {
      world.graph = fn(world.graph!);
      world.edits++;
    },
  };
  return { world, deps };
}
type World = ReturnType<typeof setup>['world'];

const maps = (g: GraphDoc) => g.nodes.find((n) => n.label === 'Depth maps')?.params.assets;
const go = (deps: DepthMapDeps, abort = new AbortController(), seen: string[] = []) => runDepthMaps(deps, 'pics', abort.signal, (n, of) => seen.push(`${n} of ${of}`));

describe('make depth maps: the run', () => {
  it('makes one grey PNG per picture, counts them and edits the graph once', async () => {
    const { world, deps } = setup();
    const seen: string[] = [];
    expect(await go(deps, undefined, seen)).toEqual({ kind: 'done', made: 2 });
    expect([...new Set(seen)]).toEqual(['1 of 2', '2 of 2']);
    expect(world.files.map((f) => f.name)).toEqual(['a depth.png', 'b depth.png']);
    const px = new Uint8Array(await world.files[0].arrayBuffer());
    expect(px.length).toBe(8 * 4 * 4);
    // grey, opaque, far (first) darker than near (last)
    expect([px[0] === px[1], px[1] === px[2], px[3], px[0] < px[px.length - 4]]).toEqual([true, true, 255, true]);
    expect(maps(world.graph!)).toEqual(['map1', 'map2']);
    expect(world.edits).toBe(1);
  });

  it('leaves the graph alone when cancelled, and does not make a finished map twice', async () => {
    const abort = new AbortController();
    const { world, deps } = setup({ during: (n) => n === 2 && abort.abort() });
    expect(await go(deps, abort)).toEqual({ kind: 'cancelled' });
    expect([world.edits, world.files.length]).toEqual([0, 1]);
    expect(await go(deps)).toEqual({ kind: 'done', made: 1 });
    expect(maps(world.graph!)).toEqual(['map1', 'map2']);
  });

  it('stops at a picture that fails and names it', async () => {
    const { world, deps } = setup({ fail: 'b' });
    await expect(go(deps)).rejects.toThrow('Could not make a depth map for "b.jpg": It could not be read.');
    expect(world.edits).toBe(0);
  });

  it('asks for the model instead of guessing', async () => {
    const { world, deps } = setup({ ready: false });
    expect(await go(deps)).toEqual({ kind: 'no-model' });
    expect([world.inferred, world.files.length, world.edits]).toEqual([0, 0, 0]);
    expect(await go({ ...deps, service: () => null })).toEqual({ kind: 'no-runtime' });
  });

  it('wires for the pictures there are at the end', async () => {
    const { world, deps } = setup({
      during: (n, w) => {
        if (n === 1) w.graph = { ...w.graph!, nodes: w.graph!.nodes.map((x) => (x.id === 'pics' ? { ...x, params: { assets: ['b', 'c'] } } : x)) };
      },
    });
    expect(await go(deps)).toEqual({ kind: 'done', made: 3 });
    expect(maps(world.graph!)).toEqual(['map2', 'map3']);
  });

  it('does nothing when the switcher is deleted during the run', async () => {
    const { world, deps } = setup({ during: (_, w) => (w.graph = { ...w.graph!, nodes: [], edges: [] }) });
    expect(await go(deps)).toEqual({ kind: 'gone' });
    expect(world.edits).toBe(0);
  });

  it('names maps after their picture', () => {
    expect(depthMapName('Harbour at night.jpeg')).toBe('Harbour at night depth.png');
  });
});
