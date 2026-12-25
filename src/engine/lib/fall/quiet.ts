/**
 * What a node knows about a picture it made and a later node may use to skip work: "nothing is in it" and how strong a push map is at most.
 * Only a saving: the picture drawn is the same without it.
 */
import type { ImageValue } from '../../types';

const blank = new WeakSet<ImageValue>();
const wake = new WeakMap<ImageValue, number>();

/** Fully transparent. */
export const markBlank = (image: ImageValue): void => void blank.add(image);
export const isBlank = (image: ImageValue): boolean => blank.has(image);

/** The strongest wake anywhere in a push map (0 = nothing pushes). */
export const markWake = (map: ImageValue, max: number): void => void wake.set(map, max);
/** 1 when nobody said. */
export const wakeOf = (map: ImageValue): number => wake.get(map) ?? 1;
