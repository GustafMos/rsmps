/** Which shape a 3D Modeler shows: its hand-edited `mesh`, or, with Start from = Recipe and no hand edit yet, what the recipe builds. */
import { startMesh, validMesh, type EditMesh } from '../mesh-edit';
import { recipeState } from './index';

const UNTOUCHED = JSON.stringify(startMesh('cube'));

/** Has the shape been edited by hand? A new node holds the plain cube (Start over puts it back). */
export function handEdited(mesh: unknown): boolean {
  const m = mesh as { v?: unknown[]; f?: unknown[] } | null | undefined;
  if (m === null || m === undefined) return false;
  return !(m.v?.length === 24 && m.f?.length === 6 && JSON.stringify(m) === UNTOUCHED);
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
