import { hexOf } from './drag';

/** A color-list stop: [r, g, b] (full opacity) or [r, g, b, opacity]. A 5th number (the old picture flag) is read but never written. */
export type Stop = number[];

export const stopAlpha = (c: readonly number[]): number => c[3] ?? 1;
/** Keep a stop short when nothing extra is set, so old files stay as they were. */
export const makeStop = (rgb: readonly number[], alpha: number): Stop => (alpha < 1 ? [rgb[0], rgb[1], rgb[2], alpha] : [rgb[0], rgb[1], rgb[2]]);
const cssOf = (c: readonly number[]) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${stopAlpha(c)})`;
/** Colour over a checkerboard so a see-through stop reads as see-through. */
export const swatchBg = (c: readonly number[]): string => (stopAlpha(c) < 1 ? `linear-gradient(${cssOf(c)},${cssOf(c)}), repeating-conic-gradient(#888 0 25%, #ccc 0 50%) 0 0 / 8px 8px` : hexOf(c));
/** "#1A2B3C" or "#1A2B3C · 50%". */
export const stopText = (c: readonly number[]): string => `${hexOf(c).toUpperCase()}${stopAlpha(c) < 1 ? ` · ${Math.round(stopAlpha(c) * 100)}%` : ''}`;
