/**
 * Round enough for the picture: writes the counts a recipe left out (sides, segs, steps) into its text, from how big each round
 * part comes out in the picture. A recipe on its own keeps the language's defaults, so a saved project never changes.
 */
import { buildRecipe } from './index';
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
  await buildRecipe(text);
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
