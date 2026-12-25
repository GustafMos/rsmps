/**
 * The Projects wire's socket (`NodeDef.projects`): the port is `list` on every node that takes one, because "projects" is already a
 * setting of Flower Net and Page. Hidden until wired or every socket is shown, so nodes without the wire look as before.
 */
import type { InputDef } from '../types';

export const PROJECT_LIST_TYPE = 'project-list';
export const LIST_PORT = 'list';
export const LIST_HINT = 'One wire from a Project List: names, words and pictures.';

export const listInput = (): InputDef & { hint: string } => ({
  type: 'projects',
  label: 'Projects',
  hint: LIST_HINT,
  visibleIf: (p) => !!p.__advanced || !!p.__expanded || (Array.isArray(p.__wired) && (p.__wired as string[]).includes(`in:${LIST_PORT}`)),
});
