import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { regularMesh } from '../../lib/warp';

const W = 64;
const H = 64;
const make = (t: Awaited<ReturnType<typeof harness>>) => t.fromFn(W, H, (x, y) => [Math.round((x / (W - 1)) * 255), Math.round((y / (H - 1)) * 255), 80, 255]);

describe('mesh-warp', () => {
  it('an untouched mesh hands the picture back; a drawn regular mesh is the same picture', async () => {
    const t = await harness();
    const src = make(t);
    expect((await t.run('mesh-warp', {}, { image: src })).image).toBe(src);
    // force the drawing path with guides off by nudging a point by less than a texel is not a regular mesh: use 1/10 texel
    const mesh = regularMesh(4, 4);
    mesh[0][0] = [0.0001, 0];
    const out = (await t.run('mesh-warp', { mesh }, { image: src })).image as never;
    const a = await t.pixels(src);
    const b = await t.pixels(out);
    let worst = 0;
    for (let y = 2; y < H - 2; y++) for (let x = 2; x < W - 2; x++) for (let k = 0; k < 3; k++) worst = Math.max(worst, Math.abs(a.at(x, y)[k] - b.at(x, y)[k]));
    expect(worst).toBeLessThanOrEqual(3);
  });

  it('moving one inner point moves the pixels near it only', async () => {
    const t = await harness();
    const src = make(t);
    const mesh = regularMesh(5, 5);
    mesh[1][1] = [0.4, 0.4]; // was (0.25, 0.25)
    const out = await t.pixels((await t.run('mesh-warp', { cols: 5, rows: 5, mesh }, { image: src })).image as never);
    const a = await t.pixels(src);
    const dist = (x: number, y: number) => {
      const p = out.at(x, y);
      const q = a.at(x, y);
      return Math.abs(p[0] - q[0]) + Math.abs(p[1] - q[1]);
    };
    // near the moved point the picture changed a lot
    expect(dist(Math.round(0.3 * W), Math.round(0.3 * H))).toBeGreaterThan(20);
    // far corner is untouched
    expect(dist(W - 4, H - 4)).toBeLessThanOrEqual(4);
    expect(dist(W - 4, 3)).toBeLessThanOrEqual(4);
    expect(dist(3, H - 4)).toBeLessThanOrEqual(4);
    // the point itself carries the picture colour that used to sit at (0.25, 0.25)
    const at = out.at(Math.round(0.4 * W), Math.round(0.4 * H));
    expect(Math.abs(at[0] - 0.25 * 255)).toBeLessThan(14);
    expect(Math.abs(at[1] - 0.25 * 255)).toBeLessThan(14);
  });

  it('a changed grid size keeps the shape (resampled) and renders', async () => {
    const t = await harness();
    const src = make(t);
    const mesh = regularMesh(4, 4);
    mesh[1][1] = [0.45, 0.45];
    const a = await t.pixels((await t.run('mesh-warp', { cols: 4, rows: 4, mesh }, { image: src })).image as never);
    const b = await t.pixels((await t.run('mesh-warp', { cols: 7, rows: 7, mesh }, { image: src })).image as never);
    let sum = 0;
    for (let y = 4; y < H - 4; y++) for (let x = 4; x < W - 4; x++) sum += Math.abs(a.at(x, y)[0] - b.at(x, y)[0]);
    expect(sum / ((W - 8) * (H - 8))).toBeLessThan(6);
  });

  it('Proportional Edit and Falloff Radius are editing aids: they do not change the picture', async () => {
    const t = await harness();
    const src = make(t);
    const mesh = regularMesh(4, 4);
    mesh[1][1] = [0.4, 0.4];
    const a = await t.pixels((await t.run('mesh-warp', { mesh }, { image: src })).image as never);
    const b = await t.pixels((await t.run('mesh-warp', { mesh, soft: true, softRadius: 1.2 }, { image: src })).image as never);
    for (let y = 0; y < H; y += 3) for (let x = 0; x < W; x += 3) expect(b.at(x, y)).toEqual(a.at(x, y));
  });

  it('guides draw the mesh lines', async () => {
    const t = await harness();
    const out = await t.pixels((await t.run('mesh-warp', { guides: true }, { image: t.solid(W, H, [0, 0, 0, 255]) })).image as never);
    let lit = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (out.at(x, y)[0] > 128) lit++;
    expect(lit).toBeGreaterThan(40);
  });

  it('repeated renders keep nothing beyond what any node leaves in the test harness (compared with Flip)', async () => {
    const t = await harness();
    const src = make(t);
    const mesh = regularMesh(4, 4);
    mesh[1][1] = [0.4, 0.4];
    const growth = async (type: string, params: (i: number) => Record<string, unknown>) => {
      const once = async (i: number) => void (await t.pixels((await t.run(type, params(i), { image: src })).image as never));
      for (let i = 0; i < 4; i++) await once(i); // warm up the pools and pipelines
      const before = t.gpu.stats().objects;
      for (let i = 0; i < 20; i++) await once(i);
      const after = t.gpu.stats().objects;
      return { tex: after.liveTextures - before.liveTextures, buf: after.liveBuffers - before.liveBuffers, created: after.texturesCreated - before.texturesCreated };
    };
    const control = await growth('flip', () => ({ horizontal: true }));
    const warp = await growth('mesh-warp', (i) => ({ mesh, guides: i % 2 === 0 }));
    expect(warp.tex).toBeLessThanOrEqual(control.tex);
    expect(warp.buf).toBeLessThanOrEqual(control.buf);
    expect(warp.created).toBeLessThanOrEqual(control.created);
  });
});

describe('mesh-warp Mesh input', () => {
  it('a points wire of cols x rows points replaces the Mesh setting (same picture), a wrong count is ignored', async () => {
    const t = await harness();
    const src = make(t);
    const mesh = regularMesh(5, 5);
    mesh[1][1] = [0.4, 0.4];
    const viaSetting = await t.pixels((await t.run('mesh-warp', { cols: 5, rows: 5, mesh }, { image: src })).image as never);
    const viaWire = await t.pixels((await t.run('mesh-warp', { cols: 5, rows: 5 }, { image: src, points: { node: 'keyframes-mesh', params: { cols: 5, rows: 5, aspect: H / W, keys: [{ t: 0, mesh }] } } })).image as never);
    let worst = 0;
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) worst = Math.max(worst, Math.abs(viaSetting.at(x, y)[0] - viaWire.at(x, y)[0]));
    expect(worst).toBeLessThanOrEqual(2);
    // 4 x 4 points into a 5 x 5 warp: ignored, the picture comes back untouched
    const wrong = (await t.run('mesh-warp', { cols: 5, rows: 5 }, { image: src, points: { node: 'keyframes-mesh', params: { cols: 4, rows: 4, keys: [] } } })).image;
    expect(wrong).toBe(src);
  });
});
