/**
 * Layered materials (Mix Material with a surface mask) made ready for the renderer: the mesh gets finer where a mask's reach changes,
 * one number per vertex and term is worked out from the model's shape, and every layer becomes a part of its own over the same triangles
 * (`ModelPart.over`), drawn by lib/model-render.ts after its base.
 */
import { refineForMask, surfaceReach, type PictureData, type RefineReach } from './surface-reach';
import { toPhysical } from './mat-mix';
import { joinedWith, neighbourKey, neighboursOf } from './surface-near';
import { bottomOf, layerTerms, MAX_TERMS, reachKey, termNumbers, upOf, type V3 } from './surface-mask';
import type { ImageValue, MaterialValue, ModelPart, NodeGpu, SurfaceMaskTerm } from '../types';

export interface MaskPartsCtx {
  gpu: NodeGpu;
  quality?: string;
  host?: { canRaytrace?: () => boolean };
  note?: (text: string) => void;
  /** The picture will be asked for again: lets a moving neighbour's dirt catch up once it stands. */
  provisional?: (note: string) => void;
}

/** Triangles all layered parts of a picture share: the viewer, a phone, a finished export. A part never gets fewer than it has. */
export const MASK_BUDGET = { view: 200_000, phone: 80_000, final: 600_000 };
const PICTURE_SIDE = 512;
const KEPT = 8;
/** Above this many parts of one mesh they are read alone: each would need a reading and a mesh of its own. */
const MAX_NEAR_COPIES = 32;

type Mesh = ModelPart['mesh'];
interface Refined { mesh: Mesh; reach: Float32Array }
const refined = new WeakMap<Mesh, Map<string, Refined>>();
/** Per part (its mesh, which copy of it, and all of it but the neighbours): what its last picture showed and asked for. */
const last = new WeakMap<Mesh, Map<string, { r: Refined; asked: string }>>();
const pictures = new WeakMap<ImageValue, Promise<PictureData>>();
const split = new WeakMap<MaterialValue, { bottom: MaterialValue; layers: MaterialValue[] }>();
const ids = new WeakMap<object, number>();
let nextId = 0;
const idOf = (o: object): number => {
  let n = ids.get(o);
  if (n === undefined) ids.set(o, (n = ++nextId));
  return n;
};

/** The bottom material and the layers' own, the same objects every time, so that copies of one part are still drawn together. */
function materialsOf(m: MaterialValue): { bottom: MaterialValue; layers: MaterialValue[] } {
  let s = split.get(m);
  if (!s) split.set(m, (s = { bottom: toPhysical(bottomOf(m)), layers: m.layers!.map((l) => toPhysical(bottomOf(l.material))) }));
  return s;
}

/** A painted mask's picture on the processor, at most 512 a side; read once per picture. */
export function pictureData(gpu: NodeGpu, image: ImageValue): Promise<PictureData> {
  let p = pictures.get(image);
  if (!p) {
    p = (async () => {
      let from = image;
      const long = Math.max(image.width, image.height);
      if (long > PICTURE_SIDE) {
        from = gpu.pass({
          label: 'surface mask picture',
          size: { width: Math.max(1, Math.round((image.width * PICTURE_SIDE) / long)), height: Math.max(1, Math.round((image.height * PICTURE_SIDE) / long)), unit: 1 },
          textures: { src: image },
          wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }',
        });
      }
      const data = await gpu.read(from);
      const out = { data: new Uint8Array(data), width: from.width, height: from.height };
      if (from !== image) gpu.recycle(from);
      return out;
    })();
    pictures.set(image, p);
    p.catch(() => pictures.delete(image));
  }
  return p;
}

/**
 * The parts with every layered material spread out. `sources` = the same parts before displacement (same order): the shape is read on
 * the mesh as it came, not on the bumps of its relief.
 */
export async function surfaceMaskParts(ctx: MaskPartsCtx, parts: readonly ModelPart[], sources: readonly ModelPart[] = parts): Promise<readonly ModelPart[]> {
  const layeredPart = (q: ModelPart) => !!q.material?.layers?.length && !q.material.pictureOnly && !q.catcher && !q.liquid && !q.volume && !q.light && q.mesh.triangleCount > 0 && q.matrix.length === 16;
  if (!parts.some(layeredPart)) return parts;
  const moving = (q: ModelPart) => !!q.mesh.liveKey || !!q.mesh.skin;
  const count = parts.filter((q) => layeredPart(q) && !moving(q)).length;
  const total = ctx.quality === 'final' ? MASK_BUDGET.final : ctx.host?.canRaytrace?.() === false ? MASK_BUDGET.phone : MASK_BUDGET.view;
  const tolerance = ctx.quality === 'final' ? 0.03 : 0.045;
  const out: ModelPart[] = [];
  const shapes = sources.map((q) => q.mesh);
  const copies = new Map<Mesh, number>();
  const sharing = new Map<Mesh, number>();
  for (const q of parts) sharing.set(q.mesh, (sharing.get(q.mesh) ?? 0) + 1);
  for (let i = 0; i < parts.length; i++) {
    const q = parts[i];
    if (!layeredPart(q)) {
      out.push(q);
      continue;
    }
    const { bottom, layers: materials } = materialsOf(q.material!);
    if (moving(q)) {
      ctx.note?.('Layers placed by shape need a still model: a posed or rigged one shows the material underneath.');
      out.push({ ...q, material: bottom });
      continue;
    }
    const source = sources[i].mesh;
    const m = q.matrix;
    const size: V3 = [Math.hypot(m[0], m[1], m[2]) || 1e-6, Math.hypot(m[4], m[5], m[6]) || 1e-6, Math.hypot(m[8], m[9], m[10]) || 1e-6];
    const terms = layerTerms(q.material!.layers!);
    const dropped = terms.layers.some((l) => l.terms.length < l.layer.mask.terms.length);
    if (dropped) ctx.note?.(`One model can follow ${MAX_TERMS} different shape rules at once: further ones are left out.`);
    const ups = terms.reaches.map((t) => upOf(t, m, size));
    const budget = Math.max(q.mesh.triangleCount, Math.floor(total / count));
    const own = [idOf(source), ...size, budget, tolerance, ...terms.reaches.map((t, k) => `${reachKey(t)}|${ups[k].map((v) => v.toFixed(4)).join()}|${t.picture ? idOf(t.picture) : ''}`)].join(';');
    // the other objects near enough to be met, per term that looks for them (a gap of a tenth of the width still touches)
    const neighbours = terms.reaches.map((t) => (t.near && sharing.get(q.mesh)! <= MAX_NEAR_COPIES && (t.where === 'corners' || t.where === 'under') && t.width > 0 ? neighboursOf(parts, shapes, i, size, t.width * 1.1) : []));
    const key = [own, ...neighbours.map(neighbourKey)].join(';');
    const copy = copies.get(q.mesh) ?? 0;
    copies.set(q.mesh, copy + 1);
    let byMesh = refined.get(q.mesh);
    if (!byMesh) refined.set(q.mesh, (byMesh = new Map()));
    let r = byMesh.get(key);
    let byPart = last.get(q.mesh);
    if (!byPart) last.set(q.mesh, (byPart = new Map()));
    const part = `${copy};${own}`;
    const before = byPart.get(part);
    // Reading the shape again takes too long for every frame of a moving neighbour. So a new placement first shows what this part
    // had, and is worked out when it is asked for a second time: playing never stutters, a standing picture catches up, an export is exact.
    if (!r && before && before.asked !== key && ctx.quality !== 'final' && ctx.provisional) {
      r = before.r;
      ctx.provisional('Dirt between objects is catching up');
    } else if (!r) {
      const reaches: RefineReach[] = [];
      for (let k = 0; k < terms.reaches.length; k++) {
        const t = terms.reaches[k];
        const picture = t.picture ? await pictureData(ctx.gpu, t.picture) : undefined;
        const shape = neighbours[k].length ? joinedWith(source, size, neighbours[k], t.width, t.where as 'corners' | 'under') : source;
        reaches.push({ ...surfaceReach(shape, size, t, ups[k], picture), width: t.width });
      }
      r = refineForMask(q.mesh, size, reaches, { budget, tolerance });
      // (copies each have their own neighbours: room for all of them)
      const room = Math.max(KEPT, 2 * Math.min(MAX_NEAR_COPIES, sharing.get(q.mesh)!));
      if (byMesh.size >= room) byMesh.delete(byMesh.keys().next().value!);
      byMesh.set(key, r);
    } else if (byMesh.has(key)) {
      byMesh.delete(key);
      byMesh.set(key, r);
    }
    if (byPart.size >= 4 * KEPT && !byPart.has(part)) byPart.delete(byPart.keys().next().value!);
    byPart.set(part, { r, asked: key });
    const { lod: _lod, ...rest } = q;
    out.push({ ...rest, mesh: r.mesh, material: bottom });
    terms.layers.forEach((l, k) => {
      // a layer whose rules were all left out would cover everything
      if (!l.terms.length && l.layer.mask.terms.length) return;
      out.push({
        ...(q.name !== undefined ? { name: q.name } : {}),
        mesh: r.mesh,
        matrix: q.matrix,
        ...(q.tint ? { tint: q.tint } : {}),
        ...(q.shading ? { shading: q.shading } : {}),
        ...(q.vary ? { vary: q.vary } : {}),
        ...(q.speckle ? { speckle: q.speckle } : {}),
        material: materials[k],
        over: {
          reach: r.reach,
          terms: l.terms.map(({ term, slot }) => {
            const numbers = termNumbers(term, upOf(term, m, size));
            // the finer mesh holds a raw number for edges and inner corners: the pixel bends it (surface-mask.ts `maskValue`)
            if (term.where === 'edges' || term.where === 'corners') numbers[1] = -numbers[1];
            return { slot, numbers, high: term.where === 'edges' || term.where === 'top' };
          }),
          heightBlend: l.layer.heightBlend,
          ...(l.layer.raise ? { raise: l.layer.raise } : {}),
          under: bottom,
        },
      });
    });
  }
  return out;
}
