/** Wear Mask "Other objects too": inner corners and ledges seen across parts (CPU only). */
import { describe, expect, it, vi } from 'vitest';
import { PHYS_DEFAULTS } from './gen-physical';
import { toParsedModel } from './mesh-edit';
import { buildRecipe } from './recipe';
import { MASK_DEFAULTS } from './surface-mask';
import { surfaceMaskParts, type MaskPartsCtx } from './surface-mask-parts';
import { joinedWith, neighbourKey, neighboursOf } from './surface-near';
import { surfaceReach } from './surface-reach';
import type { MaterialValue, ModelPart, SurfaceMaskTerm } from '../types';

const I = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const moved = (x: number, y: number, z: number): number[] => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const build = async (recipe: string) => toParsedModel((await buildRecipe(recipe)).mesh, { smooth: 0, flat: true });
const WALL = 'box 2 1 0.4';
const SLAB = 'box 2 0.2 0.6';
const SIZE: [number, number, number] = [1, 1, 1];
const term = (where: 'corners' | 'under', near = true): SurfaceMaskTerm => ({ ...MASK_DEFAULTS, where, width: where === 'under' ? 0.3 : 0.1, ...(near ? { near } : {}) });

const flat: MaterialValue = {
  kind: 'material', model: 'physical', phys: { ...PHYS_DEFAULTS }, flags: { clay: false, triplanar: true, emission: false, rim: false, sky: false, envAmbient: false },
  base: [1, 1, 1], a: [1, 0, 0, 1], b: [0, 0, 0, 0], c: [0, 0, 0, 0], d: [0.5, 0, 0, 0], e: [0, 0, 0, 0], f: [0, 0, 0, 0], skyTop: [0, 0, 0], skyHorizon: [0, 0, 0], skyBottom: [0, 0, 0],
  maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null },
};
const layered = (t: SurfaceMaskTerm): MaterialValue => ({ ...flat, layers: [{ material: flat, mask: { kind: 'surfaceMask', terms: [t] }, heightBlend: 0 }] });
const ctx = (more: Partial<MaskPartsCtx> = {}): MaskPartsCtx => ({ gpu: {} as MaskPartsCtx['gpu'], ...more });

/** Places down the front face of the wall (its top is at y = 0.5). */
const PLACES = [0.49, 0.47, 0.45, 0.42, 0.38, 0.3, 0.2, 0].flatMap((y) => [-0.6, 0, 0.45].map((x) => [x, y] as const));

async function setup() {
  const wall = await build(WALL), slab = await build(SLAB), one = await build(`w = ${WALL}\nw | join (${SLAB} | at 0 0.6 0)`);
  const parts = (gap = 0): ModelPart[] => [{ mesh: wall, matrix: I }, { mesh: slab, matrix: moved(0, 0.6 + gap, 0) }];
  return { wall, slab, one, parts };
}
/** The reach down the wall's front (z = -0.2), read on `shape`. */
const down = (shape: ModelPart['mesh'], t: SurfaceMaskTerm) => {
  const reach = surfaceReach(shape, SIZE, t, [0, 1, 0]);
  return PLACES.map(([x, y]) => reach.at(x, y, -0.2, 0, 0, -1, 0, 0));
};

describe('Wear Mask: other objects too', () => {
  for (const where of ['corners', 'under'] as const) {
    it(`${where}: a slab lying on a wall as a second part counts as if the two were one model`, async () => {
      const { wall, parts, one } = await setup();
      const t = term(where);
      const near = neighboursOf(parts(), parts().map((p) => p.mesh), 0, SIZE, t.width * 1.1);
      expect(near).toHaveLength(1);
      const got = down(joinedWith(wall, SIZE, near, t.width, where), t), joined = down(one, t), alone = down(wall, t);
      expect(Math.max(...got)).toBeGreaterThan(where === 'under' ? 0.8 : 0.2);
      expect(Math.max(...alone)).toBeLessThan(0.05);
      // (the slab is grown by a tenth of the width, which moves the reading by up to about that)
      got.forEach((v, i) => expect(Math.abs(v - joined[i])).toBeLessThan(0.25));
    });

    it(`${where}: a 5 mm gap still counts as touching`, async () => {
      const { wall, parts } = await setup();
      const t = term(where), list = parts(0.005);
      const got = down(joinedWith(wall, SIZE, neighboursOf(list, list.map((p) => p.mesh), 0, SIZE, t.width * 1.1), t.width, where), t);
      expect(Math.max(...got)).toBeGreaterThan(where === 'under' ? 0.8 : 0.2);
    });
  }

  it('a box standing on a floor gets dirt at its foot, also turned and scaled', async () => {
    const box = await build('box 1 1 1'), floor = await build('box 6 0.2 6');
    // the box twice as large and a quarter turn round, its underside on the floor's top (y = 0)
    const list: ModelPart[] = [{ mesh: box, matrix: [0, 0, -2, 0, 0, 2, 0, 0, 2, 0, 0, 0, 3, 1, 0, 1] }, { mesh: floor, matrix: moved(2, -0.1, 0) }];
    const t = term('corners'), size: [number, number, number] = [2, 2, 2];
    const near = neighboursOf(list, [box, floor], 0, size, 0.11);
    const reach = surfaceReach(joinedWith(box, size, near, t.width, 'corners'), size, t, [0, 1, 0]);
    expect(reach.at(0, -0.49, -0.5, 0, 0, -1, 0, 0)).toBeGreaterThan(0.2);
    expect(reach.at(0, -0.2, -0.5, 0, 0, -1, 0, 0)).toBeLessThan(0.05);
  });

  it('off, or nothing near: the same reach as before, and a far part is not in the key', async () => {
    const { wall, slab, parts } = await setup();
    const shapes = parts().map((p) => p.mesh);
    const far: ModelPart[] = [parts()[0], { mesh: slab, matrix: moved(0, 5, 0) }];
    expect(neighbourKey(neighboursOf(far, shapes, 0, SIZE, 0.11))).toBe('');
    expect(joinedWith(wall, SIZE, [], 0.1, 'corners')).toBe(wall);
    const reachOf = async (list: ModelPart[]) => (await surfaceMaskParts(ctx(), list))[1].over!.reach;
    const alone = await reachOf([{ mesh: wall, matrix: I, material: layered(term('corners', false)) }]);
    const off = await reachOf([{ mesh: wall, matrix: I, material: layered(term('corners', false)) }, parts()[1]]);
    const distant = await reachOf([{ mesh: wall, matrix: I, material: layered(term('corners')) }, far[1]]);
    const on = await reachOf([{ mesh: wall, matrix: I, material: layered(term('corners')) }, parts()[1]]);
    expect(off).toEqual(alone);
    expect(distant).toEqual(alone);
    expect(on).not.toEqual(alone);
  });

  it('glass, catchers and posed parts are not neighbours', async () => {
    const { parts } = await setup();
    const [wall, slab] = parts();
    for (const other of [{ ...slab, catcher: true }, { ...slab, lampBody: true }, { ...slab, material: { ...flat, model: 'glass' as const } }, { ...slab, mesh: { ...slab.mesh, liveKey: 'x' } }]) {
      expect(neighboursOf([wall, other], [wall.mesh, other.mesh], 0, SIZE, 0.11)).toHaveLength(0);
    }
  });

  it('a moving neighbour keeps the last reach while playing and is worked out once it stands', async () => {
    const { wall, parts } = await setup();
    const provisional = vi.fn();
    const material = layered(term('corners'));
    const at = async (y: number, quality = 'preview') => (await surfaceMaskParts(ctx({ quality, provisional }), [{ mesh: wall, matrix: I, material }, { ...parts()[1], matrix: moved(0, y, 0) }]))[0].mesh;
    const first = await at(0.6);
    // every frame somewhere else: nothing is read again
    for (const y of [0.59, 0.58, 0.57, 0.56]) expect(await at(y)).toBe(first);
    expect(provisional).toHaveBeenCalledTimes(4);
    const stood = await at(0.56);
    expect(stood).not.toBe(first);
    expect(await at(0.56)).toBe(stood);
    expect(provisional).toHaveBeenCalledTimes(4);
    // an export is always exact
    expect(await at(0.55, 'final')).not.toBe(stood);
    expect(provisional).toHaveBeenCalledTimes(4);
  });
});
