/**
 * The Parts wire's socket (lib/part.ts): the port is `parts` on every node that takes parts. Several wires; hidden until wired, every
 * socket is shown or a dragged wire comes near, so nodes without parts look as before.
 */
import type { InputDef } from '../types';

export const PARTS_PORT = 'parts';
export const PARTS_HINT = 'One wire from each part node: it sets its own settings here.';

const has = (list: unknown, v: string): boolean => Array.isArray(list) && list.includes(v);

export const partsInput = (): InputDef & { hint: string; multi: true } => ({
  type: 'part',
  label: 'Parts',
  multi: true,
  hint: PARTS_HINT,
  visibleIf: (p) => !!p.__advanced || !!p.__expanded || has(p.__wired, `in:${PARTS_PORT}`) || has(p.__pinned, PARTS_PORT),
});
