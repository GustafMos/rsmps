/**
 * Building blocks of the material presets. Colours are written the way they are measured: linear reflectance (`lin`) for the Color of a
 * surface, and near-white greys (`grey`, `tint`) for the pictures that vary it, so the one Color setting stays the surface's albedo.
 * Every preset has a Size setting: the width of one copy of its pictures, in scene units (1 = 1 m).
 */
import type { NodePresetDef, PresetNode, PresetShow } from '..';

export type RGBA = [number, number, number, number];

const enc = (v: number): number => Math.round((v <= 0.0031308 ? v * 12.92 : 1.055 * v ** (1 / 2.4) - 0.055) * 1000) / 1000;
/** Linear reflectance as the sRGB colour a Color setting holds. */
export const lin = (r: number, g: number = r, b: number = r): RGBA => [enc(r), enc(g), enc(b), 1];
export const rgb = (r: number, g: number, b: number): RGBA => [r, g, b, 1];
export const grey = (v: number): RGBA => [v, v, v, 1];

export const mat = (id: string, params: Record<string, unknown> = {}, label?: string): PresetNode => ({ id, type: 'material', params: { model: 'physical', ...params }, ...(label ? { label } : {}) });
export const noise = (id: string, a: RGBA, b: RGBA, params: Record<string, unknown> = {}): PresetNode => ({ id, type: 'texture-noise', params: { size: '512', colorA: a, colorB: b, ...params } });
export const wave = (id: string, params: Record<string, unknown>): PresetNode => ({ id, type: 'texture-wave', params });
export const tiles = (id: string, params: Record<string, unknown>): PresetNode => ({ id, type: 'texture-tiles', params });
export const weave = (id: string, params: Record<string, unknown>): PresetNode => ({ id, type: 'texture-weave', params });
export const scratches = (id: string, params: Record<string, unknown> = {}): PresetNode => ({ id, type: 'texture-scratches', params: { size: '1024', ...params } });
export const math = (id: string, op: string, params: Record<string, unknown> = {}): PresetNode => ({ id, type: 'picture-math', params: { op, ...params } });
export const gradient = (id: string, palette: RGBA[]): PresetNode => ({ id, type: 'gradient-map', params: { palette } });
export const wear = (id: string, params: Record<string, unknown>, label?: string): PresetNode => ({ id, type: 'wear-mask', params, ...(label ? { label } : {}) });
export const mix = (id: string, params: Record<string, unknown> = {}): PresetNode => ({ id, type: 'mix-material', params });

/** A picture spread between `lo` and `hi`: (picture x (hi - lo)) + lo. */
export const levels = (id: string, params: Record<string, unknown>): PresetNode => ({ id, type: 'levels', params });

export const colorShow = (node: string, label = 'Color', param = 'baseColor'): PresetShow => ({ node, param, label });
export const roughShow = (node: string, label = 'Roughness', advanced = false): PresetShow => ({ node, param: 'roughness', label, ...(advanced ? { advanced } : {}) });
/** More or less of a mask: the mask is shifted by -0.5..0.5 before it is used. */
export const amountShow = (node: string, label: string): PresetShow => ({ node, param: 'amount', label, min: -0.5, max: 0.5, hint: 'Higher = more of it.' });
export const bumpShow = (node: string, label = 'Bump height', max = 0.03, advanced = false): PresetShow => ({ node, param: 'bumpHeight', label, min: 0, max, hint: 'Depth at the usual Size: it grows and shrinks with Size.', ...(advanced ? { advanced } : {}) });

export interface MaterialRecipe extends Omit<NodePresetDef, 'kind' | 'output' | 'nodes' | 'show'> {
  nodes: PresetNode[];
  show: PresetShow[];
  /** Real width of one copy of the pictures, in scene units. */
  size: number;
  /** Brickwork: every Material is placed Fit to pieces, with this many bricks across and courses up in one copy. A string is the node that gives the number. */
  fit?: [number | string, number | string];
  /** The node that gives the finished material (default "m"). */
  out?: string;
}

/**
 * Adds the Size setting: a Value node, turned into "copies per unit" for every Material's Texture scale, and into "times the usual
 * size" for the Relief scale of every Material with a height or normal picture, so the depth follows the Size.
 */
export function material(r: MaterialRecipe): NodePresetDef {
  const { size, out = 'm', fit, ...rest } = r;
  const fitted: PresetNode[] = !fit ? r.nodes : r.nodes.map((n) => (n.type !== 'material' ? n : { ...n, params: { ...n.params, mapPlace: 'fit', ...(typeof fit[0] === 'number' ? { tilesAcross: fit[0] } : {}), ...(typeof fit[1] === 'number' ? { tilesUp: fit[1] } : {}) } }));
  const mats = r.nodes.filter((n) => n.type === 'material').map((n) => n.id);
  const relief = mats.filter((m) => r.wires.some((w) => w.endsWith(`-> ${m}.heightMap`) || w.endsWith(`-> ${m}.normalMap`)));
  const show = [...r.show];
  const first = show.findIndex((s) => s.advanced);
  show.splice(first < 0 ? show.length : first, 0, { node: 'size', param: 'value', label: 'Size', min: 0.02, max: Math.max(4, size * 4), hint: 'Width of one copy of the pattern, in scene units (1 = 1 m).' });
  return {
    ...rest,
    kind: 'material',
    output: `${out}.material`,
    nodes: [
      ...fitted,
      { id: 'size', type: 'value', params: { value: size }, label: 'Size' },
      { id: 'per', type: 'math', params: { op: 'divide', a: 1 }, label: 'Copies per unit' },
      ...(relief.length ? [{ id: 'relief', type: 'math', params: { op: 'divide', b: size }, label: 'Relief' }] : []),
    ],
    wires: [...r.wires, ...(['tilesAcross', 'tilesUp'] as const).flatMap((p, i) => (fit && typeof fit[i] === 'string' ? mats.map((m) => `${fit[i]}.value -> ${m}.${p}`) : [])), 'size.value -> per.b', ...mats.map((m) => `per.value -> ${m}.mapScale`), ...(relief.length ? ['size.value -> relief.a', ...relief.map((m) => `relief.value -> ${m}.reliefScale`)] : [])],
    show,
  };
}
