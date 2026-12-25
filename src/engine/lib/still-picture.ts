/**
 * Pictures that never change once made (a decoded photo on a live page): work done on one can be kept for as long as the very same
 * picture comes back, whatever the graph around it does. A video's picture is changed in place, so it is never marked.
 */
import type { ImageValue } from '../types';

const marks = new WeakMap<ImageValue, number>();
let next = 0;

export function markStill(image: ImageValue): void {
  marks.set(image, ++next);
}

/** A name for this picture, or null when it was not marked. */
export const stillKey = (image: ImageValue): string | null => {
  const n = marks.get(image);
  return n === undefined ? null : `still ${n}`;
};

/** `to` shows the very same texture as `from` (a node handing a file's picture on): it keeps the name. */
export function carryStill<T extends ImageValue>(from: object, to: T): T {
  const n = marks.get(from as ImageValue);
  if (n !== undefined) marks.set(to, n);
  return to;
}
