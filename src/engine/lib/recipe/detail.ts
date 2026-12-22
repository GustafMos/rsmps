/**
 * Round enough for the picture: writes the counts a recipe left out (sides, segs, steps) into its text, from how big each round
 * part comes out in the picture. A recipe on its own keeps the language's defaults, so a saved project never changes.
 */
import { buildRecipe, loadBooleans } from './index';
import { parseRecipe, runStatements, type Round } from './run';

/** Most a flat side may miss the true circle by, in picture pixels. */
export const CHORD = 0.4;

/** Sides a circle of `radius` pixels needs so that no side is farther than `chord` from it. */
export const sidesFor = (radius: number, chord = CHORD): number => (radius > chord ? Math.ceil(Math.PI / Math.acos(1 - chord / radius) / 4) * 4 : 8);

/**
 * `text` with the counts filled in; `pixels` = picture pixels per recipe unit. `copies`: many of these are drawn, so they are kept
 * light. Throws what the recipe throws.
 */
export async function detailed(text: string, pixels: number, copies = false): Promise<string> {
  await loadBooleans();
  const found = new Map<string, Round>();
  runStatements(parseRecipe(text), (r) => {
    const key = `${r.line}:${r.column}:${r.name}`;
    if (!found.has(key) || found.get(key)!.radius < r.radius) found.set(key, r);
  });
  const lines = text.split('\n');
  // from the back, so earlier places stay where they are
  for (const r of [...found.values()].sort((a, b) => b.line - a.line || b.column - a.column)) {
    const circle = sidesFor(r.radius * pixels, copies ? CHORD * 3 : CHORD);
    // a bend or a corner is a quarter turn
    const quarter = r.name === 'steps' && r.word !== 'lathe' ? true : r.name === 'bends';
    let n = quarter ? Math.ceil(circle / 4) : circle;
    const low = quarter ? (copies ? 3 : r.normal) : copies ? 12 : Math.max(24, r.normal);
    const high = quarter ? (copies ? r.normal : 24) : copies ? r.normal : 192;
    n = Math.min(r.max, Math.max(low, Math.min(high, n)));
    if (n === r.normal) continue;
    const at = r.column - 1 + r.word.length;
    const line = lines[r.line - 1];
    lines[r.line - 1] = `${line.slice(0, at)} ${r.name}=${n}${line.slice(at)}`;
  }
  return lines.join('\n');
}

/** The radius hard edges get when the request says nothing, as a part of the part's longest side. */
export const EDGE_ROUND = 0.004;
/** Words whose shapes are soft already, or whose edges are not there to be rounded. */
const SOFT_WORDS = /\b(subd|smooth|soft|flat|bevel|ground|blob|text|sheet)\b|\bsoft=/;
/** More faces than this are left alone, and more for a part drawn many times. */
const MAX_PLAIN_FACES = 1500;

/**
 * A small rounding of the hard edges, written onto the recipe's shape line, so they catch the light like a made thing. `radius`: as
 * asked; absent: the small default, only for plain solids and booleans that are not copied. The text as it was when the shape does
 * not allow it (never an error).
 */
export async function roundedEdges(text: string, radius: number | undefined, copies = false): Promise<string> {
  // decided from the words first: building a soft shape takes a moment
  if (radius === undefined && (copies || SOFT_WORDS.test(text))) return text;
  try {
    const { mesh } = await buildRecipe(text);
    if (radius === undefined && mesh.f.length > MAX_PLAIN_FACES) return text;
    const span = [0, 1, 2].map((a) => mesh.v.reduce(([lo, hi], x, i) => (i % 3 === a ? [Math.min(lo, x), Math.max(hi, x)] : [lo, hi]), [Infinity, -Infinity]));
    const size = Math.max(...span.map(([lo, hi]) => hi - lo));
    // the shape line is the one without a name; it ends where the next statement starts
    const statements = parseRecipe(text);
    const main = statements.findIndex((s) => s.name === undefined);
    const lines = text.split('\n');
    let end = (statements[main + 1]?.line ?? lines.length + 1) - 2;
    while (end > 0 && /^\s*(#.*)?$/.test(lines[end])) end--;
    const r = radius ?? size * EDGE_ROUND;
    for (const width of [r, r / 3]) {
      const out = lines.slice();
      out[end] = `${out[end].replace(/\s*#[^"]*$/, '')} | bevel sharp ${Number(width.toPrecision(3))} ${copies ? 1 : 2}`;
      try {
        await buildRecipe(out.join('\n'));
        return out.join('\n');
      } catch {
        // too wide for this shape: try a third
      }
    }
  } catch {
    // the recipe's own errors are told elsewhere
  }
  return text;
}
