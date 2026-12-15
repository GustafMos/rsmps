import { beforeEach, describe, expect, it, vi } from 'vitest';
import { clearTerrainGridCache, readTerrainGridCached, type TerrainGridCtx } from './terrain-mesh';

/** A fake graphics card: the "land" is a single height that the test sets; a read returns a grid of that height, and counts. */
function rig(opts: { sig?: () => string; varies?: boolean; node?: string } = {}) {
  let height = 0.25;
  let frame = 0;
  const read = vi.fn(async () => {
    const v = Math.round(((height + 0.5) / 2.5) * 65535);
    const px = new Uint8Array(4 * 4);
    for (let i = 0; i < 4; i++) {
      px[i * 4] = Math.floor(v / 256);
      px[i * 4 + 1] = v % 256;
    }
    return px;
  });
  const ctx: TerrainGridCtx = {
    nodeId: opts.node ?? 'n1',
    quality: 'preview',
    gpu: { pass: (() => ({ texture: {} })) as never, read: read as never, recycle: (() => {}) as never },
    time: { get frame() { return frame; } },
    item: { index: 0 },
    inputSignature: opts.sig ?? (() => 'sigA'),
    inputVaries: () => !!opts.varies,
    inputProcessKey: () => '',
  };
  const terr = { texture: {} as GPUTexture, size: 64 };
  return { ctx, terr, read, setHeight: (h: number) => (height = h), setFrame: (f: number) => (frame = f) };
}

describe('readTerrainGridCached', () => {
  beforeEach(() => clearTerrainGridCache());

  it('reads a still terrain once, however many frames ask', async () => {
    const r = rig();
    const a = await readTerrainGridCached(r.ctx, r.terr, 2);
    r.setFrame(1);
    const b = await readTerrainGridCached(r.ctx, r.terr, 2);
    r.setFrame(2);
    const c = await readTerrainGridCached(r.ctx, r.terr, 2);
    expect(r.read).toHaveBeenCalledTimes(1);
    expect(b).toBe(a);
    expect(c).toBe(a);
    expect(a.h[0]).toBeCloseTo(0.25, 3);
  });

  it('reads again when something upstream changes', async () => {
    let sig = 'sigA';
    const r = rig({ sig: () => sig });
    await readTerrainGridCached(r.ctx, r.terr, 2);
    r.setHeight(0.75);
    sig = 'sigB';
    const g = await readTerrainGridCached(r.ctx, r.terr, 2);
    expect(r.read).toHaveBeenCalledTimes(2);
    expect(g.h[0]).toBeCloseTo(0.75, 3);
  });

  it('reads again for another size, another node or another texture size', async () => {
    const r = rig();
    await readTerrainGridCached(r.ctx, r.terr, 2);
    await readTerrainGridCached(r.ctx, r.terr, 3);
    await readTerrainGridCached(r.ctx, { ...r.terr, size: 128 }, 2);
    await readTerrainGridCached({ ...r.ctx, nodeId: 'other' }, r.terr, 2);
    expect(r.read).toHaveBeenCalledTimes(4);
  });

  it('moving land is read every frame and each frame gets its own heights', async () => {
    const r = rig({ varies: true });
    const seen: number[] = [];
    for (let f = 0; f < 4; f++) {
      r.setFrame(f);
      r.setHeight(0.1 * f);
      seen.push((await readTerrainGridCached(r.ctx, r.terr, 2)).h[0]);
    }
    expect(r.read).toHaveBeenCalledTimes(4);
    seen.forEach((h, f) => expect(h).toBeCloseTo(0.1 * f, 3));
    // the same frame again (paused, or two things asking) does not read again
    await readTerrainGridCached(r.ctx, r.terr, 2);
    expect(r.read).toHaveBeenCalledTimes(4);
  });

  it('keeps only a few grids, dropping the oldest', async () => {
    const r = rig({ varies: true });
    for (let f = 0; f < 20; f++) {
      r.setFrame(f);
      await readTerrainGridCached(r.ctx, r.terr, 2);
    }
    expect(r.read).toHaveBeenCalledTimes(20);
    r.setFrame(0); // long gone: read again
    await readTerrainGridCached(r.ctx, r.terr, 2);
    expect(r.read).toHaveBeenCalledTimes(21);
    r.setFrame(19); // recent: still kept
    await readTerrainGridCached(r.ctx, r.terr, 2);
    expect(r.read).toHaveBeenCalledTimes(21);
  });
});
