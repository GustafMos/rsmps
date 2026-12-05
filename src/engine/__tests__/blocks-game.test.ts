import { describe, expect, it } from 'vitest';
import { numberEngine } from './no-gpu';
import { burrowGraph } from '../../io/templates';
import { AIR, BEDROCK, BUILT, CRYSTAL, DEFAULT_LOOK, GRASS, applyEdits, blockAt, makeWorld, stepWorld, type WorldState } from '../lib/block-world';
import { BODY_H, HALF_W, aimCell, overlapsBody, spawnState, stepPlayer, type PlayerState } from '../lib/platformer';
import type { BlocksValue } from '../types';

const world = (seed = 1) => {
  const base = makeWorld(seed);
  return { base, blocks: applyEdits(base, {}, 0, `${seed}`, DEFAULT_LOOK) };
};
const SET = { speed: 7, jumpHeight: 2.6, gravity: 40 };
const run = (c: PlayerState, g: BlocksValue, inp: { move?: number; jump?: number; look?: number }, seconds: number): PlayerState => {
  for (let i = 0; i < Math.round(seconds * 60); i++) c = stepPlayer(c, { move: 0, jump: 0, look: 0, ...inp }, SET, g, 1 / 60);
  return c;
};

describe('block world generation', () => {
  it('is the same for the same seed and different for another', () => {
    const a = makeWorld(3);
    const b = makeWorld(3);
    expect(Array.from(a.cells)).toEqual(Array.from(b.cells));
    expect(Array.from(makeWorld(4).cells)).not.toEqual(Array.from(a.cells));
  });
  it('has a grassy surface, sky above it, bedrock at the bottom, caves and crystals', () => {
    const { base } = world(1);
    for (let x = 0; x < base.w; x++) {
      const s = base.surface[x];
      expect(base.cells[s * base.w + x]).toBe(GRASS);
      expect(base.cells[(s + 1) * base.w + x]).toBe(AIR);
      expect(base.cells[x]).toBe(BEDROCK);
    }
    const count = (id: number) => base.cells.reduce((n, c) => n + (c === id ? 1 : 0), 0);
    expect(count(CRYSTAL)).toBeGreaterThan(20);
    expect(count(AIR)).toBeGreaterThan(base.w * 30); // sky and caves
    const underground = (() => { let n = 0; for (let x = 0; x < base.w; x++) for (let y = 2; y < base.surface[x]; y++) if (base.cells[y * base.w + x] === AIR) n++; return n; })();
    expect(underground).toBeGreaterThan(200);
  });
});

describe('digging and building', () => {
  const { base } = world(1);
  const x = 128;
  const top = base.surface[x];
  it('dig removes a block and it stays removed in later frames', () => {
    let st: WorldState | null = stepWorld(null, base, { digAt: [x, top], dig: 1, build: 0, seconds: 0 });
    expect(applyEdits(base, st.edits, st.version, 'a', DEFAULT_LOOK).cells[top * base.w + x]).toBe(AIR);
    for (let f = 1; f < 30; f++) st = stepWorld(st, base, { digAt: [x, 0], dig: 0, build: 0, seconds: f / 60 });
    expect(blockAt(applyEdits(base, st.edits, st.version, 'a', DEFAULT_LOOK), x, top)).toBe(AIR);
    expect(blockAt(applyEdits(base, st.edits, st.version, 'a', DEFAULT_LOOK), x, top - 1)).not.toBe(AIR);
  });
  it('digging repeats while held, not every frame, and bedrock cannot be dug', () => {
    let st: WorldState | null = null;
    for (let f = 0; f < 10; f++) st = stepWorld(st, base, { digAt: [x, top - f], dig: 1, build: 0, seconds: f / 60 });
    expect(st!.version).toBe(2); // ~0.14 s between digs
    const b = stepWorld(null, base, { digAt: [x, 0], dig: 1, build: 0, seconds: 0 });
    expect(b.version).toBe(0);
  });
  it('counts crystals dug', () => {
    const i = base.cells.indexOf(CRYSTAL);
    const cx = i % base.w;
    const cy = Math.floor(i / base.w);
    const st = stepWorld(null, base, { digAt: [cx, cy], dig: 1, build: 0, seconds: 0 });
    expect(st.collected).toBe(1);
    const again = stepWorld(st, base, { digAt: [cx, cy], dig: 1, build: 0, seconds: 1 });
    expect(again.collected).toBe(1); // already dug
  });
  it('build places only into empty space', () => {
    const solid = stepWorld(null, base, { buildAt: [x, top], dig: 0, build: 1, seconds: 0 });
    expect(solid.version).toBe(0);
    const air = stepWorld(null, base, { buildAt: [x, top + 1], dig: 0, build: 1, seconds: 0 });
    expect(blockAt(applyEdits(base, air.edits, air.version, 'b', DEFAULT_LOOK), x, top + 1)).toBe(BUILT);
  });
  it('the aim is never a cell inside the character, standing or in the air', () => {
    const { blocks } = world(1);
    let c = spawnState(blocks, 128);
    for (const look of [0, -1, 1]) {
      for (const facing of [1, -1] as const) {
        for (const dx of [0, 0.1, 0.25, 0.4, 0.5, 0.75, 0.9]) {
          for (const dy of [0, 0.3, 0.7]) {
            const s = { ...c, x: 128 + dx, y: c.y + dy, facing };
            const [ax, ay] = aimCell(s, look, 0, blocks);
            expect(overlapsBody(s, ax, ay), `${look} ${facing} ${dx} ${dy}`).toBe(false);
          }
        }
      }
    }
    c = { ...c, facing: 1 };
  });
});

describe('platformer', () => {
  const { blocks } = world(1);
  const start = spawnState(blocks, 128);
  it('spawns on the surface and stays standing on it', () => {
    expect(start.y).toBe(blocks.surface[128] + 1);
    const c = run(start, blocks, {}, 1);
    expect(c.y).toBeCloseTo(start.y, 3);
    expect(c.ground).toBe(true);
  });
  it('walks right and is stopped by a wall', () => {
    // a flat floor with a 3 block wall
    const g: BlocksValue = { ...blocks, cells: new Uint8Array(blocks.w * blocks.h) };
    for (let x = 0; x < g.w; x++) for (let y = 0; y < 10; y++) g.cells[y * g.w + x] = 3;
    for (let y = 10; y < 13; y++) g.cells[y * g.w + 40] = 3;
    const c0 = { ...spawnState(g, 30) };
    const c = run(c0, g, { move: 1 }, 3);
    expect(c.x).toBeCloseTo(40 - HALF_W, 2);
    expect(c.vx).toBe(0);
    // it can't pass even if it keeps pushing, and can't climb a 3 high wall by jumping 2.6
    const j = run(c, g, { move: 1, jump: 1 }, 1);
    expect(j.x).toBeLessThan(40 - HALF_W + 0.01);
  });
  it('a jump goes about the set height', () => {
    const g: BlocksValue = { ...blocks, cells: new Uint8Array(blocks.w * blocks.h) };
    for (let x = 0; x < g.w; x++) for (let y = 0; y < 10; y++) g.cells[y * g.w + x] = 3;
    let c = spawnState(g, 30);
    let peak = c.y;
    for (let i = 0; i < 120; i++) {
      c = stepPlayer(c, { move: 0, jump: i < 40 ? 1 : 0, look: 0 }, SET, g, 1 / 60);
      peak = Math.max(peak, c.y);
    }
    expect(peak - 10).toBeGreaterThan(2.3);
    expect(peak - 10).toBeLessThan(2.8);
    expect(c.ground).toBe(true);
  });
  it('walks up a one block step but not a two block wall', () => {
    const g: BlocksValue = { ...blocks, cells: new Uint8Array(blocks.w * blocks.h) };
    for (let x = 0; x < g.w; x++) for (let y = 0; y < 10; y++) g.cells[y * g.w + x] = 3;
    for (let y = 10; y < 11; y++) g.cells[y * g.w + 35] = 3;
    for (let y = 10; y < 12; y++) g.cells[y * g.w + 38] = 3;
    let c = spawnState(g, 33);
    let peak = c.y;
    for (let i = 0; i < 90; i++) {
      c = stepPlayer(c, { move: 1, jump: 0, look: 0 }, SET, g, 1 / 60);
      peak = Math.max(peak, c.y);
    }
    expect(peak).toBeCloseTo(11, 2); // up over the one block bump
    expect(c.x).toBeCloseTo(38 - HALF_W, 2); // stopped by the two block wall
  });
  it('falls into a hole that was dug and cannot pass a one block gap', () => {
    const g: BlocksValue = { ...blocks, cells: new Uint8Array(blocks.w * blocks.h) };
    for (let x = 0; x < g.w; x++) for (let y = 0; y < 10; y++) g.cells[y * g.w + x] = 3;
    g.cells[9 * g.w + 30] = 0;
    g.cells[8 * g.w + 30] = 0;
    const c = run({ ...spawnState(g, 30), x: 30.5 }, g, {}, 1);
    expect(c.y).toBeCloseTo(8, 2);
    expect(BODY_H).toBeGreaterThan(1);
    // a gap one block high: a ceiling block at row 11 above the floor 10 stops walking in
    const g2: BlocksValue = { ...g, cells: g.cells.slice() };
    g2.cells[9 * g2.w + 30] = 3;
    for (let y = 11; y < 20; y++) for (let x = 40; x < 60; x++) g2.cells[y * g2.w + x] = 3;
    const w = run(spawnState(g2, 35), g2, { move: 1 }, 2);
    expect(w.x).toBeLessThan(40);
  });
});

describe('the Burrow game graph runs as a loop', () => {
  it('walking, digging down and collecting through the real nodes', async () => {
    const ctl: Record<string, number> = {};
    const t = numberEngine([], { assetInfo: () => null, assetFrame: async () => null, signal: (_n: string, k: string) => ctl[k] ?? 0 } as never);
    const graph = burrowGraph();
    const FPS = graph.project.fps;
    let frame = 0;
    const at = async (node: string, port: string) => {
      const r = await t.engine.evaluate({ graph, node, port, seconds: frame / FPS });
      if (r.errors.size) throw new Error([...r.errors.values()].join());
      return r.value as never;
    };
    const play = async (frames: number) => {
      for (let i = 0; i < frames; i++) {
        await at('hero', 'position');
        await at('world', 'collected');
        frame++;
      }
    };
    await play(10);
    const p0 = (await at('hero', 'position')) as number[];
    Object.assign(ctl, { steer: 1 });
    await play(60);
    const p1 = (await at('hero', 'position')) as number[];
    expect(p1[0]).toBeGreaterThan(p0[0] + 3);
    // stand still, point down and dig for 3 seconds: the character sinks
    Object.assign(ctl, { steer: 0, gas: -1, b: 1 });
    await play(180);
    const p2 = (await at('hero', 'position')) as number[];
    expect(p2[1]).toBeLessThan(p1[1] - 3);
    const w = (await at('world', 'blocks')) as BlocksValue;
    expect(w.cells.filter((c) => c === AIR).length).toBeGreaterThan(makeWorld(1).cells.filter((c) => c === AIR).length + 3);
    // build above: stick up and build puts blocks over the head
    Object.assign(ctl, { gas: 1, b: 0, c: 1 });
    await play(60);
    const w2 = (await at('world', 'blocks')) as BlocksValue;
    expect(w2.cells.filter((c) => c === BUILT).length).toBeGreaterThan(0);
  });
});
