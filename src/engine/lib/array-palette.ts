/**
 * Color choices of Model Array (pure): one line a part, `walls: #c0392b, #f3d9b1`. Each copy takes one color per line, never the same as
 * the copy before it. The color really replaces the part's own: no mesh is copied, a part is drawn with its flat color overridden and its
 * Material's color set to white (both go per copy or per draw group, so copies stay instanced).
 */
import { mulberry32 } from './prng';
import type { MaterialValue, ModelPart } from '../types';
import type { ModelMaterial, ParsedModel } from './gen-model';

type Rgb = [number, number, number];

export interface PaletteLine {
  /** A part name (lower case), `*` for every part, or `#rrggbb` for the parts (or mesh materials) of that color. */
  key: string;
  colors: Rgb[];
}

const HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;

export function hexRgb(text: string): Rgb | null {
  const m = HEX.exec(text.trim());
  if (!m) return null;
  const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1];
  return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16) / 255) as Rgb;
}

/** The lines of the text, or a readable message about the first one that cannot be read. */
export function parsePalette(text: string): PaletteLine[] | string {
  const out: PaletteLine[] = [];
  for (const [n, raw] of String(text ?? '').split('\n').entries()) {
    const line = raw.trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    const key = line.slice(0, colon).trim().toLowerCase();
    const list = line.slice(colon + 1).split(/[,\s]+/).filter(Boolean);
    const colors = list.map(hexRgb);
    if (colon < 1 || !key || !list.length || colors.some((c) => !c)) return `Line ${n + 1}: write it like "walls: #c0392b, #f3d9b1" ("*:" means every part).`;
    out.push({ key, colors: colors as Rgb[] });
  }
  return out;
}

const hash = (s: string): number => [...s].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);

/** Which color of a line each copy takes: seeded, and with 2 or more colors never the one of the copy before. */
export function picks(seed: number, key: string, choices: number, copies: number): number[] {
  const rand = mulberry32((hash(key) ^ Math.imul(Math.round(seed) + 1, 0x9e3779b1)) >>> 0);
  const out: number[] = [];
  for (let i = 0; i < copies; i++) {
    const r = rand();
    out.push(i === 0 || choices < 2 ? Math.floor(r * choices) : (out[i - 1] + 1 + Math.floor(r * (choices - 1))) % choices);
  }
  return out;
}

/** A part's name without the copy numbers arrays put behind it ("walls 3" is "walls"), lower case. */
export const bareName = (name: string | undefined): string => (name ?? '').trim().replace(/( \d+)+$/, '').toLowerCase();

const realOf = (m: MaterialValue | null | undefined): MaterialValue | null => (m && !m.pictureOnly ? m : null);

/** The color each material of the part's mesh is drawn with (before maps and vertex colors). */
function shownColors(q: ModelPart): Rgb[] {
  const base = realOf(q.material)?.base ?? [1, 1, 1];
  const files = q.mesh.materials.length ? q.mesh.materials.map((m) => m.baseColor) : [[0.8, 0.8, 0.8, 1]];
  return files.map((f) => {
    const c = q.tint?.mode === 'override' ? q.tint.color : f;
    const t = q.tint?.mode === 'tint' ? q.tint.color : [1, 1, 1];
    return [0, 1, 2].map((k) => c[k] * base[k] * t[k]) as Rgb;
  });
}

const near = (a: Rgb, b: Rgb): boolean => a.every((v, k) => Math.abs(v - b[k]) < 2.5 / 255);

/** The Material with a white color (the chosen one then comes from the part), one object per Material so copies share their draw. */
const whites = new WeakMap<MaterialValue, MaterialValue>();
function white(m: MaterialValue): MaterialValue {
  let w = whites.get(m);
  if (!w) whites.set(m, (w = { ...m, base: [1, 1, 1] }));
  return w;
}

const swapped = new WeakMap<ParsedModel, Map<string, ParsedModel>>();
/** The mesh with these material colors; the arrays are shared, one object per choice. */
function meshWith(mesh: ParsedModel, colors: Rgb[], matched: boolean[]): ParsedModel {
  let byChoice = swapped.get(mesh);
  if (!byChoice) swapped.set(mesh, (byChoice = new Map()));
  const key = colors.join(';') + matched.join();
  let out = byChoice.get(key);
  if (!out) {
    const materials: ModelMaterial[] = mesh.materials.map((m, i) => ({ ...m, baseColor: [...colors[i], m.baseColor[3]], ...(matched[i] ? { texture: null } : {}) }));
    byChoice.set(key, (out = { ...mesh, materials }));
  }
  return out;
}

/** `q` really in `color`: the whole part. */
function painted(q: ModelPart, color: Rgb): ModelPart {
  const real = realOf(q.material);
  return { ...q, ...(real ? { material: white(real) } : {}), tint: { mode: 'override', color: [...color, q.tint?.color[3] ?? 1] } };
}

/**
 * The parts of one copy with the lines' colors. `chosen` = the color of each line for this copy. A named line beats a color line, which
 * beats `*`. `used` collects the lines that matched a part.
 */
export function paintPart(q: ModelPart, lines: readonly PaletteLine[], chosen: readonly Rgb[], used: Set<number>): ModelPart {
  if (q.light || q.volume || q.liquid || q.catcher || q.mesh.triangleCount === 0) return q;
  const name = bareName(q.name);
  const own = (q.name ?? '').trim().toLowerCase();
  const byName = lines.findIndex((l) => l.key === own || l.key === name);
  if (byName >= 0) {
    used.add(byName);
    return painted(q, chosen[byName]);
  }
  const shown = shownColors(q);
  for (let i = 0; i < lines.length; i++) {
    const want = hexRgb(lines[i].key);
    if (!want) continue;
    const matched = shown.map((c) => near(c, want));
    if (!matched.some(Boolean)) continue;
    used.add(i);
    if (matched.every(Boolean)) return painted(q, chosen[i]);
    // one mesh with several looks: only the named one changes
    const real = realOf(q.material);
    const colors = shown.map((c, k) => (matched[k] ? chosen[i] : c));
    return { ...q, mesh: meshWith(q.mesh, colors, matched), ...(real ? { material: white(real) } : {}), tint: undefined };
  }
  const all = lines.findIndex((l) => l.key === '*');
  if (all < 0) return q;
  used.add(all);
  return painted(q, chosen[all]);
}
