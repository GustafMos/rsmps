import { defineNode } from '../../define';
import { FLAME_COLORS, renderGas, type GasLook } from '../../lib/gas/render';
import { fogAtlas, fogFromPoints, type FogGrid } from '../../lib/points-fog';
import { framePointsCamera } from '../../lib/points-draw';
import { pointsOnCpu } from '../../lib/points-gpu';
import { gasPart, modelValue } from '../../lib/model-value';
import { gasPointsGpu } from '../../lib/volume-points';
import type { PointsValue } from '../../types';

/**
 * Volume from Points: a cloud of points becomes a cloud of smoke. Each point is a soft puff (the size of the point, times Softness); the puffs add
 * up into a density field that rides on the 3D Model wire as a gas part (lib/points-fog.ts), so a 3D Scene draws it with its own camera and
 * sun, hidden behind nearer models, like Fog and Smoke & Fire 3D. The colour is the points' Cd (one colour for the whole cloud).
 * Nothing here reads the clock: the cloud is as still as the points (move the points to move the cloud). The picture output is the same cloud seen from the front-ish, so the node shows something as soon as points are wired.
 */
const cache = new WeakMap<object, Map<string, Promise<FogGrid | null>>>();
function memo(src: PointsValue, key: string, make: () => Promise<FogGrid | null>): Promise<FogGrid | null> {
  let byKey = cache.get(src);
  if (!byKey) cache.set(src, (byKey = new Map()));
  let hit = byKey.get(key);
  if (!hit) {
    if (byKey.size > 6) byKey.clear();
    byKey.set(key, (hit = make()));
    hit.catch(() => byKey!.delete(key));
  }
  return hit;
}

/** How see-through the cloud is at Thickness 1, for a ray across its whole width (the cloud's own size is divided out). */
const SIGMA_AT_ONE = 4.2;
const LIGHT: [number, number, number] = [0.35, 0.8, -0.45];

export default defineNode({
  id: 'fog-from-points',
  title: 'Volume from Points',
  category: 'points',
  description: 'Turns a cloud of points into a cloud of smoke or fog. Wire the 3D Model output into a 3D Scene and the cloud is lit and hidden by other things in the scene like any fog. The color comes from the points.',
  keywords: ['fog', 'smoke', 'cloud', 'mist', 'volume', 'points', 'steam', 'puff', 'density', 'volumetric', 'dust', 'Fog from Points'],
  guide: {
    does: 'Makes a soft cloud of smoke out of points. Add it with points wired in and a picture of the cloud shows at once.',
    steps: [
      'Wire points into Points (for example from To Points, or points you moved with Noise Move). The picture shows the cloud.',
      'Thickness is how solid the cloud looks (low is thin mist, high is thick smoke). Softness is how big and wispy each puff is.',
      'To use it among 3D things: wire the 3D Model output into a 3D Scene. The scene\'s camera and light then show it, and objects in front hide it.',
      'The color comes from the points\' Color values (one average color for the whole cloud). Points of size 0 make no fog.',
    ],
    needs: [{ input: 'points', hint: 'Wire points in, for example from To Points.' }],
    seeAlso: ['to-points', 'fog-3d', 'smoke-fire-3d', 'scene-3d'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true }, camera: { type: 'camera', label: 'Camera' } },
  outputs: {
    model: { type: 'model', label: '3D Model' },
    image: { type: 'image', label: 'Picture' },
    points: { type: 'points', label: 'Points', hint: 'A point wherever the cloud is thick enough, coloured like the cloud. Its Color alpha is how thick it is there.' },
  },
  optionalOutputs: ['image', 'points'],
  previewOutput: 'image',
  defaultPins: ['thickness', 'softness'],
  params: {
    thickness: { type: 'number', default: 1, min: 0, max: 4, softMax: 3, step: 0.01, label: 'Thickness', hint: 'How solid the cloud looks. 0 is no fog, 1 is a soft cloud you can see into, higher is thick smoke.' },
    softness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Softness', hint: 'How big and wispy each puff is. Low keeps the shape of the points, high melts them into one soft cloud.' },
    wisps: { advanced: true, type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Wisps', hint: 'How much fine wispy texture the cloud has. 0 is perfectly smooth.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points in to make them a cloud of fog';
    if (p.thickness <= 0) return 'Thickness is 0: no fog';
    return `A cloud made from the points · thickness ${Math.round(p.thickness * 100) / 100}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    const W = Math.max(1, Math.round(ctx.canvas.width));
    const H = Math.max(1, Math.round(ctx.canvas.height));
    const empty = { model: modelValue([]), points: null, image: ctx.wants('image') ? ctx.gpu.alloc(W, H, ctx.canvas.unit) : null };
    if (!raw || raw.count <= 0) return empty;
    const p = ctx.params;
    const grid = await memo(raw, `${p.softness}`, async () => fogFromPoints(await pointsOnCpu(ctx.gpu, raw), { softness: p.softness }));
    if (!grid || p.thickness <= 0) return empty;
    const sigma = (SIGMA_AT_ONE * p.thickness) / Math.max(grid.extent, 1e-3);
    const look: GasLook = { smoke: grid.color, sigma, flameGain: 0, fireSigma: 0, detail: p.wisps, ambient: 0.55, exposure: 1, flame: FLAME_COLORS.natural };
    const atlas = fogAtlas(ctx.gpu, grid, ctx.canvas.unit);
    const maxSteps = 110;
    const model = modelValue([gasPart({ atlas: atlas.image, cols: atlas.cols, nx: grid.nx, ny: grid.ny, nz: grid.nz, lo: grid.lo, hi: grid.hi, look, time: 0, maxSteps, lights: false })]);
    let image = null;
    if (ctx.wants('image')) {
      const cpu = await pointsOnCpu(ctx.gpu, raw);
      const camera = ctx.in.camera ?? framePointsCamera(cpu, W, H);
      image = renderGas(ctx.gpu, {
        atlas,
        nx: grid.nx,
        ny: grid.ny,
        nz: grid.nz,
        lo: grid.lo,
        hi: grid.hi,
        camera,
        size: { width: W, height: H, unit: ctx.canvas.unit },
        light: LIGHT,
        time: 0,
        look,
        hide: null,
        wantDepth: false,
        maxSteps,
      }).image;
    }
    const points = ctx.wants('points')
      ? gasPointsGpu(ctx.gpu, { atlas: atlas.image, cols: atlas.cols, nx: grid.nx, ny: grid.ny, nz: grid.nz, lo: grid.lo, hi: grid.hi, look, densityIs: 'unit', scale: p.thickness })
      : null;
    return { model, image, points };
  },
});
