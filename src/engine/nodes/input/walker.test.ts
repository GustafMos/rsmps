import { describe, expect, it } from 'vitest';
import { harness, type Harness } from '../../testing';
import walker from './walker.node';
import { FLAT_GROUND, groundFromHeights, startWalker, stepWalker, type Ground, type WalkSettings, type WalkState } from '../../lib/walker-math';
import type { MotionValue, TerrainValue } from '../../types';

const S: WalkSettings = { turn: 0, forward: 0, run: 0, jump: 0, walkSpeed: 1.6, runSpeed: 4.5, jumpHeight: 1, turnSpeed: 140 };

function go(w: WalkState, s: Partial<WalkSettings>, seconds: number, g: Ground, fps = 60): WalkState {
  for (let i = 0; i < seconds * fps; i++) w = stepWalker(w, { ...S, ...s }, 1 / fps, g);
  return w;
}

/** A 64x64 height map rising toward +z (row 0 = the far edge = high): h = 1 at the far edge, 0 at the near edge. */
function ramp(): Float32Array {
  const n = 64;
  const hs = new Float32Array(n * n);
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) hs[y * n + x] = 1 - (y + 0.5) / n;
  return hs;
}
const land = { width: 20, height: 5, moveX: 0, moveY: 0, moveZ: 0 };

describe('Walker maths', () => {
  it('walks at walk speed, runs faster, turns, and backs up slowly', () => {
    const a = go(startWalker(FLAT_GROUND, 0, 0, 0), { forward: 1 }, 2, FLAT_GROUND);
    expect(a.z).toBeCloseTo(3.2, 1);
    expect(a.x).toBeCloseTo(0, 5);
    const r = go(startWalker(FLAT_GROUND, 0, 0, 0), { forward: 1, run: 1 }, 2, FLAT_GROUND);
    expect(r.z).toBeCloseTo(9, 1);
    const b = go(startWalker(FLAT_GROUND, 0, 0, 0), { forward: -1 }, 2, FLAT_GROUND);
    expect(b.z).toBeCloseTo(-1.6, 1);
    const t = go(startWalker(FLAT_GROUND, 0, 0, 0), { turn: 1 }, 0.5, FLAT_GROUND);
    expect(t.heading).toBeCloseTo(70, 0);
    expect(t.x).toBe(0);
    // heading 90 walks toward +x (the right of the screen)
    const e = go(startWalker(FLAT_GROUND, 0, 0, 90), { forward: 1 }, 1, FLAT_GROUND);
    expect(e.x).toBeCloseTo(1.6, 1);
  });
  it('stands still without input and is grounded', () => {
    const w = go(startWalker(FLAT_GROUND, 0, 0, 0), {}, 1, FLAT_GROUND);
    expect(w).toMatchObject({ x: 0, y: 0, z: 0, grounded: true });
  });
  it('jumps about jumpHeight high and lands again on flat ground', () => {
    let w = startWalker(FLAT_GROUND, 0, 0, 0);
    let top = 0;
    w = stepWalker(w, { ...S, jump: 1 }, 1 / 60, FLAT_GROUND);
    expect(w.grounded).toBe(false);
    for (let i = 0; i < 120; i++) {
      w = stepWalker(w, S, 1 / 60, FLAT_GROUND);
      top = Math.max(top, w.y);
    }
    expect(top).toBeGreaterThan(0.9);
    expect(top).toBeLessThan(1.1);
    expect(w).toMatchObject({ y: 0, grounded: true });
  });
  it('the ground is placed like Terrain 3D: lowest at -1.5, tile centred on the move, flipped so row 0 is far (+z)', () => {
    const g = groundFromHeights(ramp(), 64, land);
    expect(g.height(0, -9.9)).toBeCloseTo(-1.5 + 0.0, 0);
    expect(g.height(0, 9.9)).toBeGreaterThan(3);
    expect(g.half).toBe(10);
    const moved = groundFromHeights(ramp(), 64, { ...land, moveX: 5, moveY: 2, moveZ: -3 });
    expect(moved.height(5, -3)).toBeCloseTo(g.height(0, 0) + 2, 1);
    expect(moved.cx).toBe(5);
  });
  it('climbs a hill with its feet on the ground, slower than on the flat, and stays inside the land', () => {
    const g = groundFromHeights(ramp(), 64, land);
    let w = startWalker(g, 0, 0, 0);
    const y0 = w.y;
    w = go(w, { forward: 1 }, 3, g);
    expect(w.y).toBeGreaterThan(y0 + 0.5);
    expect(w.y).toBeCloseTo(g.height(w.x, w.z), 3);
    expect(w.grounded).toBe(true);
    w = go(w, { forward: 1, run: 1 }, 10, g);
    expect(w.z).toBeLessThanOrEqual(10 - 0.5 + 1e-9);
    expect(w.x).toBeGreaterThanOrEqual(-9.5);
  });
  it('falls off a ledge and lands', () => {
    const cliff: Ground = { cx: 0, cz: 0, half: 50, height: (_x, z) => (z < 1 ? 3 : 0) };
    let w = startWalker(cliff, 0, 0, 0);
    w = go(w, { forward: 1 }, 0.8, cliff);
    expect(w.grounded).toBe(false);
    w = go(w, {}, 1, cliff);
    expect(w).toMatchObject({ y: 0, grounded: true });
  });
});

let shared: Promise<Harness> | null = null;
const H = () => (shared ??= harness());

describe('Walker node', () => {
  it('reads the terrain back the right way up and walks on it, frame after frame', async () => {
    const t = await H();
    const size = 256;
    const img = t.gpu.pass({
      label: 'test ramp terrain',
      size: { width: size, height: size, unit: 1 },
      format: 'rgba16float',
      wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(1.0 - uv.y, 0.0, 0.0, 0.0); }',
    });
    t.gpu.retain(img.texture);
    const terrain: TerrainValue = { kind: 'terrain', texture: img.texture, size };
    let kept: { state: unknown; frame: number } | null = null;
    const params = { ...Object.fromEntries(Object.entries(walker.params).map(([k, d]) => [k, (d as { default: unknown }).default])), landWidth: 20, landHeight: 5, forward: 1, advOut: true };
    const frame = async (f: number) => {
      const out = (await (walker.render as never as (c: unknown) => Promise<Record<string, unknown>>)({
        params,
        in: { terrain },
        gpu: t.gpu,
        inputSignature: () => 'ramp',
        lastState: () => kept,
        time: { frame: f, fps: 60, seconds: f / 60 },
      })) as { motion: MotionValue; position: number[]; chase: number; state: unknown };
      kept = { state: out.state, frame: f };
      return out;
    };
    const first = await frame(0);
    expect(first.motion.pos[1]).toBeCloseTo(-1.5 + 5 * 0.5, 1); // the middle of the ramp is half way up
    let last = first;
    for (let f = 1; f <= 180; f++) last = await frame(f);
    expect(last.motion.pos[2]).toBeGreaterThan(2);
    expect(last.motion.pos[1]).toBeGreaterThan(first.motion.pos[1] + 0.5);
    expect(last.motion.grounded).toBe(true);
    expect(last.motion.vel![2]).toBeGreaterThan(0.5);
    expect(last.motion.rot).toEqual([0, 0, 0]);
    expect(last.position[1]).toBeCloseTo(last.motion.pos[1] + 1, 5);
    expect(last.chase).toBeCloseTo(0, 5);
  });
  it('without a terrain it walks on flat ground at y = 0', async () => {
    const t = await H();
    const out = await t.run('walker', { forward: 1, advOut: true }, {}, { seconds: 0 });
    expect((out.motion as MotionValue).pos).toEqual([0, 0, 0]);
  });
});

describe('Walker on Terrain Placement', () => {
  async function rampTerrain(): Promise<TerrainValue> {
    const t = await H();
    const size = 256;
    const img = t.gpu.pass({ label: 'land ramp', size: { width: size, height: size, unit: 1 }, format: 'rgba16float', wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(1.0 - uv.y, 0.0, 0.0, 0.0); }' });
    t.gpu.retain(img.texture);
    return { kind: 'terrain', texture: img.texture, size };
  }
  const defaults = Object.fromEntries(Object.entries(walker.params).map(([k, d]) => [k, (d as { default: unknown }).default]));
  /** The Walker's feet height at (x, z) when it starts there on the given wire (one frame, no walking). */
  async function feet(land: TerrainValue, x: number, z: number, sig: string): Promise<number> {
    const t = await H();
    const out = (await (walker.render as never as (c: unknown) => Promise<{ motion: MotionValue }>)({
      params: { ...defaults, startX: x, startZ: z },
      in: { terrain: land },
      gpu: t.gpu,
      inputSignature: () => sig,
      lastState: () => null,
      time: { frame: 0, fps: 60, seconds: 0 },
    })) as { motion: MotionValue };
    return out.motion.pos[1];
  }
  const draw = async (terrain: TerrainValue, params: Record<string, unknown>) => {
    const t = await H();
    const out = await t.run('terrain-place', params, { terrain } as never, { project: { width: 32, height: 32 } });
    return out.terrain as TerrainValue;
  };

  it('carries the placement, Terrain 3D draws exactly there, and the Walker stands on the drawn height at several points', async () => {
    const ramp = await rampTerrain();
    const place = { width: 40, height: 6, moveX: 3, moveY: 1, moveZ: -2 };
    const land = await draw(ramp, { width: 40, height: 6, moveX: 3, moveY: 1, moveZ: -2 });
    expect(land.place).toEqual(place);
    // Terrain 3D given the placed land draws the same picture as one given the plain terrain with the same numbers typed in
    const t = await H();
    const a = await t.pixels((await t.run('terrain-3d', { quality: 'draft', ...place }, { terrain: ramp } as never, { project: { width: 48, height: 48 } })).image as never);
    const b = await t.pixels((await t.run('terrain-3d', { quality: 'draft' }, { terrain: land } as never, { project: { width: 48, height: 48 } })).image as never);
    expect(Array.from(b.data)).toEqual(Array.from(a.data));
    for (const [dx, dz] of [[0, 0], [5, 10], [-8, -12], [12, 15]]) {
      const x = 3 + dx;
      const z = -2 + dz;
      const h = 1 - (0.5 - dz / 40); // ramp rises toward +z
      expect(await feet(land, x, z, 'a')).toBeCloseTo(-1.5 + 1 + Math.min(1.6, Math.max(-0.3, h)) * 6, 1);
    }
  });
  it('keeps the placement through edits placed after Terrain Placement (terraces), and the Walker uses it', async () => {
    const t = await H();
    const ramp = await rampTerrain();
    const place = { width: 100, height: 10, moveX: 4, moveY: 0, moveZ: 2 };
    const land = await draw(ramp, place);
    const edited = (await t.run('terrain-terraces', { steps: 4, sharpness: 1 }, { terrain: land } as never, { project: { width: 32, height: 32 } })).terrain as TerrainValue;
    expect(edited.place).toEqual(land.place);
    expect(edited.place).toEqual(place);
    const ref = await draw((await t.run('terrain-terraces', { steps: 4, sharpness: 1 }, { terrain: ramp } as never, { project: { width: 32, height: 32 } })).terrain as TerrainValue, place);
    for (const [x, z] of [[4, 2], [10, -15], [-20, 20]]) expect(await feet(edited, x, z, 'k1')).toBeCloseTo(await feet(ref, x, z, 'k2'), 3);
  });
  it('follows an edit placed before Terrain 3D (terraces) and a changed Width, with nothing typed into the Walker', async () => {
    const t = await H();
    const ramp = await rampTerrain();
    const steps = (await t.run('terrain-terraces', { steps: 4, sharpness: 1 }, { terrain: ramp } as never, { project: { width: 32, height: 32 } })).terrain as TerrainValue;
    const land = await draw(steps, { width: 100, height: 10 });
    const smooth = await draw(ramp, { width: 100, height: 10 });
    // on a ledge the terraced ground is flat while the plain ramp keeps climbing
    const a = await feet(land, 0, -20, 'e1');
    const b = await feet(land, 0, -15, 'e1');
    expect(Math.abs(a - b)).toBeLessThan(0.05);
    expect(await feet(smooth, 0, -15, 's1')).toBeGreaterThan((await feet(smooth, 0, -20, 's1')) + 0.4);
    // a wider land with the same terrain: the same hill is drawn wider, the Walker's ground at the same uv matches
    const wide = await draw(ramp, { width: 200, height: 10 });
    expect(await feet(wide, 0, 0, 'w1')).toBeCloseTo(await feet(smooth, 0, 0, 's2'), 1);
    expect(await feet(wide, 0, 60, 'w1')).toBeCloseTo(await feet(smooth, 0, 30, 's2'), 1);
  });
});
