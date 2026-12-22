import { defineNode } from '../../define';
import { gpuPointsRows, gpuPointsTextures, gpuPointsWidth, pointsOnCpu } from '../../lib/points-gpu';
import { GPU_OPS_MIN_POINTS } from '../../lib/points-gpu-ops';
import type { NodeGpu, PointAttr, PointsValue } from '../../types';

/** What a point gets for a value its input does not carry. Anything not listed (a custom value) is 0. */
const DEFAULTS: Record<string, number[]> = { Cd: [1, 1, 1, 1], size: [1], N: [0, 1, 0], uv: [0, 0], age: [0], v: [0, 0, 0] };

/**
 * Joins point sets into one, in wire order. Pure CPU part: the union of values; a set without a value gives its points the default.
 * When two sets use the same name with different sizes, the largest size wins and the shorter ones are padded with the default.
 */
export function combinePointSets(sets: PointsValue[]): PointsValue {
  const total = sets.reduce((n, s) => n + s.count, 0);
  const P = new Float32Array(total * 3);
  const sizes = new Map<string, number>();
  for (const s of sets) for (const [k, a] of Object.entries(s.attrs)) sizes.set(k, Math.max(sizes.get(k) ?? 0, a.size));
  const attrs: Record<string, PointAttr> = {};
  for (const [k, size] of sizes) if (k !== 'id') attrs[k] = { size: size as PointAttr['size'], data: new Float32Array(total * size) };
  const idData = sizes.has('id') ? new Float32Array(total) : null;
  let at = 0;
  let idOffset = 0;
  for (const s of sets) {
    P.set(s.P.subarray(0, s.count * 3), at * 3);
    for (const [k, out] of Object.entries(attrs)) {
      const def = DEFAULTS[k] ?? [];
      const src = s.attrs[k];
      for (let i = 0; i < s.count; i++)
        for (let c = 0; c < out.size; c++) out.data[(at + i) * out.size + c] = src && c < src.size ? src.data[i * src.size + c] : (def[c] ?? 0);
    }
    if (idData) {
      // ids stay unique: each set continues after the biggest id used so far. A set without ids is numbered 0, 1, 2...
      const src = s.attrs.id;
      let top = -1;
      for (let i = 0; i < s.count; i++) {
        const id = src ? src.data[i * src.size] : i;
        idData[at + i] = id + idOffset;
        if (id > top) top = id;
      }
      idOffset += top + 1;
    }
    at += s.count;
  }
  if (idData) attrs.id = { size: 1, data: idData };
  return { kind: 'points', count: total, P, attrs };
}

/** Copies texels [0, count) of `src` (width sw) to texel `at` onward of `dst` (width dw), cutting at the end of every row on either side. */
function copyRange(enc: GPUCommandEncoder, src: GPUTexture, sw: number, dst: GPUTexture, dw: number, at: number, count: number): void {
  let k = 0;
  while (k < count) {
    const o = at + k;
    const n = Math.min(count - k, sw - (k % sw), dw - (o % dw));
    enc.copyTextureToTexture({ texture: src, origin: [k % sw, Math.floor(k / sw)] }, { texture: dst, origin: [o % dw, Math.floor(o / dw)] }, [n, 1]);
    k += n;
  }
}

/** On the card: new pooled textures, every input copied in by texel ranges. Only for inputs that carry nothing but the card's own values. */
function combineOnGpu(gpu: NodeGpu, sets: PointsValue[], total: number): PointsValue {
  const withVel = sets.every((s) => s.gpu!.vel);
  const t = gpuPointsTextures(gpu, total, withVel);
  const enc = gpu.device.createCommandEncoder({ label: 'combine points' });
  let at = 0;
  for (const s of sets) {
    const g = s.gpu!;
    if (s.count > 0) {
      copyRange(enc, g.pos, g.width, t.pos, t.width, at, s.count);
      copyRange(enc, g.col, g.width, t.col, t.width, at, s.count);
      if (withVel && g.vel && t.vel) copyRange(enc, g.vel, g.width, t.vel, t.width, at, s.count);
    }
    at += s.count;
  }
  gpu.device.queue.submit([enc.finish()]);
  // filler only where every set had filler (else the values are what the joined set carries)
  const made = sets[0].gpu!.made?.filter((k) => sets.every((s) => s.gpu!.made?.includes(k)));
  const cpuLike = sets.some((s) => s.gpu!.cpuLike);
  return { kind: 'points', count: total, P: new Float32Array(0), attrs: {}, gpu: { ...t, ...(made?.length ? { made } : {}), ...(cpuLike ? { cpuLike } : {}) } };
}

/** Puts several sets of points into one set. */
export default defineNode({
  id: 'combine-points',
  title: 'Combine Points',
  category: 'points',
  description: 'Joins several sets of points into one, in the order you wire them. Every color and value is kept.',
  keywords: ['combine', 'join', 'merge', 'add', 'together', 'points', 'union', 'group', 'one'],
  guide: {
    does: 'Puts all the points you wire in into one set, so you can move, color or draw them together.',
    steps: [
      'Wire a set of points into Points.',
      'Wire more sets in. The order of the wires is the order of the points.',
      'Points that lack a color or value get a plain default, so nothing is lost.',
      'Wire the result into any points node, such as Draw Points.',
    ],
    seeAlso: ['delete-points', 'jitter-points'],
  },
  inputs: { points: { type: 'points', multi: true, label: 'Points', addLabel: '+ add points' } },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {},
  summary: (_p, wired) => (wired?.has('points') ? 'Joins the wired points into one set' : 'Wire point sets in to join them into one'),
  async render(ctx) {
    const sets = ((ctx.in.points as PointsValue[] | PointsValue | null | undefined) ?? []);
    const list = (Array.isArray(sets) ? sets : [sets]).filter((s): s is PointsValue => !!s);
    if (list.length === 0) return { points: null };
    if (list.length === 1) return { points: list[0] };
    const total = list.reduce((n, s) => n + s.count, 0);
    // other values, and a filler size that must be worked out from where the points are now, need the processor's join
    const bare = (s: PointsValue) => !!s.gpu && s.P.length === 0 && Object.keys(s.attrs).length === 0 && !s.gpu.extra && !(s.gpu.cpuLike && s.gpu.made?.includes('size'));
    const velAgree = list.every((s) => !!s.gpu?.vel) || list.every((s) => !s.gpu?.vel);
    if (total >= GPU_OPS_MIN_POINTS && velAgree && list.every(bare) && gpuPointsRows(total, gpuPointsWidth(total)) <= ctx.gpu.device.limits.maxTextureDimension2D)
      return { points: combineOnGpu(ctx.gpu, list, total) };
    const cpu = await Promise.all(list.map((s) => pointsOnCpu(ctx.gpu, s)));
    return { points: combinePointSets(cpu) };
  },
});
