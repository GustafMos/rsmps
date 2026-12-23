/**
 * Layered materials (Mix Material with a surface mask) made ready for the renderer: the mesh gets finer where a mask's reach changes,
 * one number per vertex and term is worked out from the model's shape, and every layer becomes a part of its own over the same triangles
 * (`ModelPart.over`), drawn by lib/model-render.ts after its base.
 */
import { refineForMask, surfaceReach, type PictureData, type RefineReach } from './surface-reach';
import { toPhysical } from './mat-mix';
import { bottomOf, layerTerms, MAX_TERMS, reachKey, termNumbers, upOf, type V3 } from './surface-mask';
import type { ImageValue, MaterialValue, ModelPart, NodeGpu, SurfaceMaskTerm } from '../types';

export interface MaskPartsCtx {
  gpu: NodeGpu;
  quality?: string;
  host?: { canRaytrace?: () => boolean };
  note?: (text: string) => void;
}

/** Triangles all layered parts of a picture share: the viewer, a phone, a finished export. A part never gets fewer than it has. */
export const MASK_BUDGET = { view: 200_000, phone: 80_000, final: 600_000 };
const PICTURE_SIDE = 512;
const KEPT = 8;

type Mesh = ModelPart['mesh'];
interface Refined { mesh: Mesh; reach: Float32Array }
const refined = new WeakMap<Mesh, Map<string, Refined>>();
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
    const key = [idOf(source), ...size, budget, tolerance, ...terms.reaches.map((t, k) => `${reachKey(t)}|${ups[k].map((v) => v.toFixed(4)).join()}|${t.picture ? idOf(t.picture) : ''}`)].join(';');
    let byMesh = refined.get(q.mesh);
    if (!byMesh) refined.set(q.mesh, (byMesh = new Map()));
    let r = byMesh.get(key);
    if (!r) {
      const reaches: RefineReach[] = [];
      for (let k = 0; k < terms.reaches.length; k++) {
        const t = terms.reaches[k];
        const picture = t.picture ? await pictureData(ctx.gpu, t.picture) : undefined;
        reaches.push({ ...surfaceReach(source, size, t, ups[k], picture), width: t.width });
      }
      r = refineForMask(q.mesh, size, reaches, { budget, tolerance });
      if (byMesh.size >= KEPT) byMesh.delete(byMesh.keys().next().value!);
      byMesh.set(key, r);
    } else {
      byMesh.delete(key);
      byMesh.set(key, r);
    }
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
