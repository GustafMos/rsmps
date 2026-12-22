/** A model recipe: a few lines of text that make one part. See `recipeReference()` for the language. */
import { loadBooleans } from './booleans';
import { isCall, type Call, type Expr, type Pipe } from './parse';
import { BOOLEAN_WORDS, NeedsBooleans, parseRecipe, runStatements, type RecipeResult } from './run';

export { RecipeError } from './parse';
export { NeedsBooleans, runRecipe, type RecipeResult } from './run';
export { loadBooleans, booleansReady } from './booleans';
export { recipeReference, EXAMPLES } from './reference';

/** Run a recipe, loading the boolean engine first when it is needed. */
export async function buildRecipe(text: string): Promise<RecipeResult> {
  const statements = parseRecipe(text);
  const inPipe = (p: Pipe): boolean => (isCall(p.head) ? p.head.word === 'text' || p.head.args.some(inExpr) : inExpr(p.head)) || p.ops.some(inCall);
  const inCall = (c: Call): boolean => BOOLEAN_WORDS.includes(c.word) || c.args.some(inExpr);
  const inExpr = (e: Expr): boolean => e.t === 'pipe' && inPipe(e.pipe);
  if (statements.some((s) => inPipe(s.pipe))) await loadBooleans();
  return runStatements(statements);
}

/**
 * The same, without waiting, remembered by text: `result`, or what is wrong, or `pending` while the boolean engine still loads
 * (await `loadBooleans()` and ask again).
 */
export type RecipeState = { result: RecipeResult; error?: undefined; pending?: false } | { result?: undefined; error: string; pending?: false } | { result?: undefined; error?: undefined; pending: true };

const cache = new Map<string, RecipeState>();
/**
 * How much is kept: a project can hold dozens of recipe shapes, and each node face, the render and the panels all ask. A count limit
 * below the number of shapes would miss on every ask (they are asked for in turn), so the limit is what the kept meshes weigh.
 */
export const MAX_CACHED_FACES = 1_000_000;
const MAX_CACHED = 1024;
let cachedFaces = 0;
const facesOf = (s: RecipeState): number => s.result?.mesh.f.length ?? 0;

export function recipeState(text: string): RecipeState {
  let hit = cache.get(text);
  if (hit) cache.delete(text);
  else {
    try {
      hit = { result: runStatements(parseRecipe(text)) };
    } catch (e) {
      if (e instanceof NeedsBooleans) return { pending: true };
      hit = { error: e instanceof Error ? e.message : String(e) };
    }
    cachedFaces += facesOf(hit);
  }
  cache.set(text, hit);
  // the newest one always stays, however big it is
  for (const [key, old] of cache) {
    if (cache.size <= 1 || (cache.size <= MAX_CACHED && cachedFaces <= MAX_CACHED_FACES)) break;
    cache.delete(key);
    cachedFaces -= facesOf(old);
  }
  return hit;
}
