import { KIND_INFO } from '../../engine/families';
import type { SocketType } from '../../engine/types';

/** "sound", "picture", "3D model", "mask": the plain name of a kind in the middle of a sentence. */
export function kindWord(type: SocketType): string {
  const name = (KIND_INFO[type]?.name ?? String(type)).replace(/\s*\(.*\)\s*$/, '');
  return /^[A-Z][a-z]/.test(name) ? name[0].toLowerCase() + name.slice(1) : name;
}

const PLURAL = /(?:s|ces)$/i;

/** "A sound cannot go into a picture input." (plural kinds read "Points cannot go into a picture input."). */
export function wireWhy(from: SocketType, to: SocketType): string {
  const f = kindWord(from);
  const t = kindWord(to);
  const art = (w: string) => (/^[aeiou]/i.test(w) ? 'an' : 'a');
  const subject = PLURAL.test(f) && !/ss$/i.test(f) ? f : `${art(f)} ${f}`;
  return `${subject[0].toUpperCase()}${subject.slice(1)} cannot go into ${art(t)} ${t} input.`;
}
