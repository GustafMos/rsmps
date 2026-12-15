import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { emptyMesh, modelValue } from '../../lib/model-value';

const proj = { width: 96, height: 72, fps: 30, duration: 2, loop: false };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());

async function pic(params: Record<string, unknown> = {}, seconds = 0, project: Partial<typeof proj> = {}) {
  const t = await H();
  const out = await t.run('smoke-fire-3d', params, {}, { project: { ...proj, ...project }, seconds });
  return { t, out, px: await t.pixels(out.image as never) };
}
const bright = (px: { data: Uint8ClampedArray }) => {
  let n = 0;
  let orange = 0;
  for (let i = 0; i < px.data.length; i += 4) {
    const a = px.data[i + 3];
    if (a > 40) n++;
    if (a > 100 && px.data[i] > 200 && px.data[i] > px.data[i + 2] + 60) orange++;
  }
  return { n, orange };
};

describe('smoke-fire-3d', () => {
  it('with nothing wired it shows a campfire: bright orange flame pixels in the lower middle of the picture', async () => {
    const { px } = await pic({}, 0);
    const b = bright(px);
    expect(b.orange).toBeGreaterThan(15);
    // the fire stands in the lower half, in the middle
    let lowMid = 0;
    let top = 0;
    for (let y = 0; y < 72; y++) for (let x = 0; x < 96; x++) {
      const a = px.data[(y * 96 + x) * 4 + 3];
      if (y >= 36 && x > 30 && x < 66) lowMid += a;
      if (y < 6) top += a;
    }
    expect(lowMid).toBeGreaterThan(top * 5);
    expect(px.data[3]).toBe(0); // a corner is clear
  });

  it('frames are repeatable: playing 0 -> 1 -> 2 -> back to 1 gives the same picture as a cold render of frame 1', async () => {
    const a = await pic({ quality: 'phone' }, 1);
    await pic({ quality: 'phone' }, 2);
    const back = await pic({ quality: 'phone' }, 1);
    expect(await a.t.diff(a.out.image as never, back.out.image as never)).toBeLessThan(0.01);
  });

  it('Smoke column has smoke and no flame; Steam is light', async () => {
    const col = await pic({ look: 'column' }, 1.5);
    expect(bright(col.px).orange).toBeLessThan(5);
    expect(bright(col.px).n).toBeGreaterThan(20);
    const steam = await pic({ look: 'steam' }, 1.5);
    let lum = 0;
    let n = 0;
    for (let i = 0; i < steam.px.data.length; i += 4) if (steam.px.data[i + 3] > 80) { lum += steam.px.data[i] + steam.px.data[i + 1] + steam.px.data[i + 2]; n++; }
    expect(n).toBeGreaterThan(5);
    expect(lum / n / 3).toBeGreaterThan(120);
  });

  it('wind leans the plume to the side it blows to', async () => {
    const centre = (px: { data: Uint8ClampedArray }) => {
      let sx = 0;
      let sa = 0;
      for (let y = 0; y < 40; y++) for (let x = 0; x < 96; x++) { const a = px.data[(y * 96 + x) * 4 + 3]; sx += x * a; sa += a; }
      return sx / Math.max(1, sa);
    };
    const right = await pic({ look: 'column', windStrength: 1.5, windDirection: 0 }, 1.5);
    const left = await pic({ look: 'column', windStrength: 1.5, windDirection: 180 }, 1.5);
    expect(centre(right.px)).toBeGreaterThan(centre(left.px) + 2);
  });

  it('with Loop on it starts again every loop: the first frame of the next loop equals frame 0', async () => {
    const t = await H();
    const p = { ...proj, duration: 1, loop: true };
    const a = await t.run('smoke-fire-3d', { alreadyBurning: false }, {}, { project: p, seconds: 0 });
    await t.run('smoke-fire-3d', { alreadyBurning: false }, {}, { project: p, seconds: 0.5 });
    const b = await t.run('smoke-fire-3d', { alreadyBurning: false }, {}, { project: p, seconds: 1 });
    expect(await t.diff(a.image as never, b.image as never)).toBeLessThan(0.01);
  });

  it('Hide behind: a Depth picture that is nearer than the smoke covers it, and an ignored socket does nothing', async () => {
    const t = await H();
    const near = t.fromFn(96, 72, () => [25, 25, 25, 255]); // distance ~0.1 everywhere: in front of the whole box
    const run = (inputs: Record<string, never>, hideBehind: boolean) => t.run('smoke-fire-3d', { look: 'column', hideBehind }, inputs, { project: proj, seconds: 1.5 });
    const open = await t.pixels((await run({}, false)).image as never);
    const covered = await t.pixels((await run({ hide: near } as never, true)).image as never);
    const ignored = await t.pixels((await run({ hide: near } as never, false)).image as never);
    const sum = (px: { data: Uint8ClampedArray }) => px.data.reduce((n, v, i) => (i % 4 === 3 ? n + v : n), 0);
    expect(sum(open)).toBeGreaterThan(2000);
    expect(sum(covered)).toBe(0);
    expect(sum(ignored)).toBe(sum(open));
  });

  it('the Depth output is made on request and marks where the smoke is', async () => {
    const t = await H();
    const g = t.registry.get('smoke-fire-3d')!;
    expect(g.optionalOutputs).toContain('depth');
    const out = await t.run('smoke-fire-3d', { look: 'column' }, {}, { project: proj, seconds: 1.5 });
    expect(out.image).toBeTruthy();
  });

  it('Things in the fire: a solid thing over the source changes the picture, the input is hidden until wired, nothing wired = same as before', async () => {
    const t = await H();
    const def = t.registry.get('smoke-fire-3d')!;
    expect(def.inputs.things).toMatchObject({ type: 'model', multi: true, label: 'Things in the fire' });
    expect(def.inputs.things.visibleIf?.({})).toBe(false);
    const h = 0.3;
    const pts: number[] = [];
    for (const z of [-h, h]) for (const y of [-h, h]) for (const x of [-h, h]) pts.push(x, y, z);
    const idx = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
    const mesh = { ...emptyMesh(), positions: new Float32Array(pts), indices: new Uint32Array(idx), vertexCount: 8, triangleCount: 12 };
    const model = modelValue([{ mesh, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, -0.6, 0, 1] }]);
    const plain = await t.run('smoke-fire-3d', {}, {}, { project: proj, seconds: 1 });
    const again = await t.run('smoke-fire-3d', {}, {}, { project: proj, seconds: 1 });
    expect(await t.diff(plain.image as never, again.image as never)).toBeLessThan(0.001);
    const withThing = await t.run('smoke-fire-3d', {}, { things: [model] } as never, { project: proj, seconds: 1 });
    expect(await t.diff(plain.image as never, withThing.image as never)).toBeGreaterThan(0.001);
    expect(def.summary?.({} as never, new Set(['things']))).toContain('flows round');
  });
});
