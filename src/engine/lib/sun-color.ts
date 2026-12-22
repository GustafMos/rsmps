/** The sun's colour (3D Scene "Sun color"), for the shaders of the normal and the raytraced picture. */

/** From a colour setting (white when there is none). */
export const sunRgb = (c?: readonly number[]): [number, number, number] => [c?.[0] ?? 1, c?.[1] ?? 1, c?.[2] ?? 1];

/** sRGB to linear light; 1 stays exactly 1, so a white sun changes nothing. */
export const sunToLinear = (c: number): number => (c >= 1 ? c : c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
