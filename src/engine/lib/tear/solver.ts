/**
 * Tear Apart: the solver for a sheet. Paper (a torn sheet of triangles, see paper.ts) and Goo (a lump of linked particles, see goo.ts)
 * share one face (TearSim) and the same fixed-step time.
 */
import { FibreSolver } from './fibre';
import { GooSolver } from './goo';
import { PaperSolver } from './paper';
import type { TearSim } from './common';
import type { TearMask, TearSettings, TearSheet } from './types';

export { FibreSolver, GooSolver, PaperSolver };
export { hash01 } from './common';
export type { TearSim };

export function createSolver(sheet: TearSheet, s: TearSettings, mask: TearMask | null): TearSim {
  return s.material === 'goo' ? new GooSolver(sheet, s, mask) : s.material === 'stringy' ? new FibreSolver(sheet, s, mask) : new PaperSolver(sheet, s, mask);
}
