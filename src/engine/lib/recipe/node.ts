/** Which shape a 3D Modeler shows: its hand-edited `mesh`, or, with Start from = Recipe and no hand edit yet, what the recipe builds. */
import { startMesh, validMesh, type EditMesh } from '../mesh-edit';
import { recipeState } from './index';

const CUBE = startMesh('cube');
const same = (a: unknown, b: readonly number[]) => Array.isArray(a) && a.length === b.length && b.every((n, i) => a[i] === n);

/**
 * Has the shape been edited by hand? A new node holds the plain cube (Start over puts it back). By its numbers, not its text: a program
 * that writes a project file again may order the keys another way.
 */
export function handEdited(mesh: unknown): boolean {
  const m = mesh as { v?: unknown; f?: unknown; c?: object } | null | undefined;
  if (m === null || m === undefined) return false;
  const creased = !!m.c && Object.keys(m.c).length > 0;
  return creased || !same(m.v, CUBE.v) || !Array.isArray(m.f) || m.f.length !== CUBE.f.length || !CUBE.f.every((f, i) => same((m.f as unknown[])[i], f));
}

export interface ModelerShape {
  /** Null: the saved mesh is damaged, or the boolean engine is still loading (`pending`). */
  mesh: EditMesh | null;
  fromRecipe: boolean;
  soft: boolean;
  error?: string;
  pending?: boolean;
}

export function modelerShape(p: { mesh?: unknown; startShape?: unknown; recipe?: unknown }): ModelerShape {
  if (p.startShape !== 'recipe' || handEdited(p.mesh)) return { mesh: validMesh(p.mesh), fromRecipe: false, soft: false };
  const text = typeof p.recipe === 'string' ? p.recipe : '';
  const r = recipeState(text);
  if (r.pending) return { mesh: null, fromRecipe: true, soft: false, pending: true };
  if (r.result) return { mesh: r.result.mesh, fromRecipe: true, soft: r.result.shading === 'soft' };
  return { mesh: startMesh('cube'), fromRecipe: true, soft: false, error: r.error };
}
