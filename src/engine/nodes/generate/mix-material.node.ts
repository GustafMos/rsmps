import { defineNode } from '../../define';
import { mixLayered, mixMaterials } from '../../lib/mat-mix';
import type { MaterialValue, SurfaceMaskValue } from '../../types';

export default defineNode({
  id: 'mix-material',
  title: 'Mix Material',
  category: 'generate',
  description:
    'Two materials in one: by a slider, place by place with a picture or mask (black = A, white = B), or by the shape of the model with a Wear Mask wired into Where: worn edges, dirt in corners, moss on top. Put several in a row for more layers. The result is a Physical material; Toon, Hologram, Matcap and Wire grid give only their color. Layers placed by shape show in the 3D Scene, normal and Raytraced; Edge height shows in the normal picture only.',
  guide: {
    does: 'Mixes two materials: by a slider, by a picture, or by the shape of the model. Rust on steel, moss on brick, paint worn off edges.',
    steps: [
      'Wire a Material into A and another into B, then the Material output into a 3D Object.',
      'Wire a picture (Texture Noise) into Mix: black shows A, white shows B.',
      'With a Height map on both, raise Blend by height: the higher surface breaks through at the edges.',
      'For worn edges or dirt that follow the model\'s shape, wire a Wear Mask into Where.',
    ],
    needs: [
      { input: 'a', hint: 'Wire a Material here.' },
      { input: 'b', hint: 'Wire a second Material here.' },
    ],
    seeAlso: ['material', 'wear-mask', 'texture-noise', 'texture-tiles'],
  },
  keywords: ['layer', 'layered material', 'blend material', 'mix shader', 'combine', 'mask', 'rust', 'moss', 'dirt', 'wear', 'worn edges', 'grime', 'weathering', 'snow', 'height blend', 'material', 'pbr'],
  inputs: {
    a: { type: 'material', label: 'A' },
    b: { type: 'material', label: 'B' },
    where: { type: 'surface', label: 'Where' },
  },
  outputs: { material: { type: 'material', label: 'Material' } },
  params: {
    mask: { type: 'number', perPixel: true, default: 0.5, min: 0, max: 1, step: 0.01, label: 'Mix', hideWhenWired: 'where', hint: '0 = all A, 1 = all B. A picture or mask wired here decides it pixel by pixel over one texture tile: black = A, white = B. Settings without a picture of their own, such as IOR and tints, take the average.' },
    heightBlend: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Blend by height', hint: 'Where both materials have a Height map, the higher one wins near the edge of the mix. With Where wired, the Height map of the material underneath shapes the border.' },
    raise: { type: 'number', default: 0, min: -0.2, max: 0.2, softMin: -0.05, softMax: 0.05, step: 0.001, label: 'Edge height', showWhenWired: 'where', aka: ['thickness', 'raise', 'bevel', 'chipped paint'], hint: 'Above 0, B lies on top of A with a thick edge, like moss, snow or mud. Below 0 it lies deeper, like paint chipped down to the metal. 0 = flat. In scene units.' },
    fill: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Fill low spots', hideWhenWired: 'where', aka: ['water level', 'flood', 'puddle', 'gaps', 'sand', 'snow'], hint: 'B lies on A like water: Mix is its level, so joints and dents fill first and the tops stay dry longest. Needs a Height map on A. 0 = off.' },
    mirrors: { type: 'bool', default: false, label: 'Puddles mirror', aka: ['wet', 'puddle', 'water', 'reflective ground'], hint: "For water over a ground: a 3D Scene's Reflections mirrors in the smooth places, even where the ground itself is rough or bumped." },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('a')) return 'wire a material into A';
    if (wired && !wired.has('b')) return 'wire a material into B';
    if (wired?.has('where')) return 'by shape';
    return wired?.has('mask') ? 'by picture' : `${Math.round(p.mask * 100)}% B`;
  },
  async render(ctx) {
    const a = ctx.in.a as MaterialValue | null;
    const b = ctx.in.b as MaterialValue | null;
    // with one side missing the other passes through
    if (!a || !b) return { material: (a ?? b)! };
    const where = ctx.in.where as SurfaceMaskValue | null;
    const note = (text: string) => ctx.note(text);
    const material = where
      ? mixLayered(ctx.gpu, a, b, { mask: where, heightBlend: ctx.params.heightBlend, raise: ctx.params.raise, note })
      : await mixMaterials(ctx.gpu, a, b, { amount: ctx.params.mask, mask: ctx.numberMaps?.mask ?? null, heightBlend: ctx.params.heightBlend, fill: ctx.params.fill, maskMoves: ctx.inputVaries('mask' as never), note });
    if (!ctx.params.mirrors) return { material };
    // the water is whichever layer it was made of, so every one may mirror
    const wet = (m: MaterialValue): MaterialValue => ({ ...m, flags: { ...m.flags, mirrors: true } });
    return { material: { ...wet(material), ...(material.layers ? { layers: material.layers.map((l) => ({ ...l, material: wet(l.material) })) } : {}) } };
  },
});
