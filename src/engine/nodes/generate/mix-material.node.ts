import { defineNode } from '../../define';
import { mixMaterials } from '../../lib/mat-mix';
import type { MaterialValue } from '../../types';

export default defineNode({
  id: 'mix-material',
  title: 'Mix Material',
  category: 'generate',
  description:
    'Two materials in one: by a slider, or place by place with a picture or mask (black = A, white = B), such as rust patches on steel or moss on brick. Put several in a row for more layers. The result is a Physical material; Toon, Hologram, Matcap and Wire grid give only their color.',
  guide: {
    does: 'Mixes two materials, by a slider or place by place with a picture. Rust on steel, moss on brick, paint worn off wood.',
    steps: [
      'Wire a Material into A and another into B, then the Material output into a 3D Object.',
      'Wire a picture (Texture Noise) into Mix: black shows A, white shows B.',
      'With a Height map on both, raise Blend by height: the higher surface breaks through at the edges.',
    ],
    needs: [
      { input: 'a', hint: 'Wire a Material here.' },
      { input: 'b', hint: 'Wire a second Material here.' },
    ],
    seeAlso: ['material', 'texture-noise', 'texture-tiles'],
  },
  keywords: ['layer', 'layered material', 'blend material', 'mix shader', 'combine', 'mask', 'rust', 'moss', 'dirt', 'wear', 'height blend', 'material', 'pbr'],
  inputs: {
    a: { type: 'material', label: 'A' },
    b: { type: 'material', label: 'B' },
  },
  outputs: { material: { type: 'material', label: 'Material' } },
  params: {
    mask: { type: 'number', perPixel: true, default: 0.5, min: 0, max: 1, step: 0.01, label: 'Mix', hint: '0 = all A, 1 = all B. A picture or mask wired here decides it pixel by pixel over one texture tile: black = A, white = B. Settings without a picture of their own, such as IOR and tints, take the average.' },
    heightBlend: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Blend by height', hint: 'Where both materials have a Height map, the higher one wins near the edge of the mix.' },
    fill: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Fill low spots', aka: ['water level', 'flood', 'puddle', 'gaps', 'sand', 'snow'], hint: 'B lies on A like water: Mix is its level, so joints and dents fill first and the tops stay dry longest. Needs a Height map on A. 0 = off.' },
    mirrors: { type: 'bool', default: false, label: 'Puddles mirror', aka: ['wet', 'puddle', 'water', 'reflective ground'], hint: "For water over a ground: a 3D Scene's Reflections mirrors in the smooth places, even where the ground itself is rough or bumped." },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('a')) return 'wire a material into A';
    if (wired && !wired.has('b')) return 'wire a material into B';
    return wired?.has('mask') ? 'by picture' : `${Math.round(p.mask * 100)}% B`;
  },
  async render(ctx) {
    const a = ctx.in.a as MaterialValue | null;
    const b = ctx.in.b as MaterialValue | null;
    // with one side missing the other passes through
    if (!a || !b) return { material: (a ?? b)! };
    const material = await mixMaterials(ctx.gpu, a, b, { amount: ctx.params.mask, mask: ctx.numberMaps?.mask ?? null, heightBlend: ctx.params.heightBlend, fill: ctx.params.fill, maskMoves: ctx.inputVaries('mask' as never) });
    return { material: ctx.params.mirrors ? { ...material, flags: { ...material.flags, mirrors: true } } : material };
  },
});
