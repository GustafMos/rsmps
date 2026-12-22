/**
 * Specular antialiasing (Kaplanyan / Tokuyoshi) for the rasterised 3D Scene: where the normal turns a lot inside one pixel, the surface
 * is made rougher, so a thin highlight is a steady soft line instead of one that flickers on and off. One WGSL helper for every shading path.
 */
import { patchWgsl } from './scene-aa';

/** `gSpecVar` = the normal's variance over this pixel, set by the fragment stage (0 = off). Include once per shader module. */
export const SPEC_AA_WGSL = /* wgsl */ `
var<private> gSpecVar: f32;
// roughness is squared to the lobe's width, the width squared is what the pixel's spread of normals adds to
fn specAARough(rough: f32) -> f32 { let r2 = rough * rough; return pow(min(r2 * r2 + min(0.5 * gSpecVar, 0.18), 1.0), 0.25); }
// the same for a highlight given as a power (pow(n.h, gloss))
fn specAAGloss(gloss: f32) -> f32 { return gloss / (1.0 + gloss * min(0.25 * gSpecVar, 0.09)); }
`;

/** A Material's raster shader with its roughness passed through `specAARough` (the Material code itself stays as it is). */
export function withSpecularAA(wgsl: string): string {
  return patchWgsl(wgsl, 'let L = normalize(u.light);', 'rough = specAARough(rough);\n  let L = normalize(u.light);');
}
