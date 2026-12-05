/**
 * Cliffs: the shared shader pieces. Steep slopes (steeper than a limit, in degrees as Terrain 3D draws them) are turned into layered
 * rock: the height is cut into layers, each a flat ledge and a near-vertical wall. Flat land has no cliff weight and is left alone.
 * The slope measure is the same as Slope Mask, so a Cliff mask matches what Slope Mask would show.
 */

/** WGSL: `cliffWeight(uv)` 0..1 from the slope of the land at uv; needs `th` (TERRAIN_SPLIT_WGSL, which terrainPass already includes) and uniforms `texel` (1 / texels per side), `ext` (1 / window extent in world units), `lo`, `soft`. */
export const CLIFF_WEIGHT_WGSL = /* wgsl */ `
fn cliffWeight(uv: vec2f) -> f32 {
  let e = u.texel;
  // a rise of 1 over the whole tile is a slope of 0.25 at Terrain 3D's default size
  let gx = (th(textureSampleLevel(src, smp, uv + vec2f(e, 0.0), 0.0)) - th(textureSampleLevel(src, smp, uv - vec2f(e, 0.0), 0.0))) / (2.0 * e) * 0.25 * u.ext;
  let gy = (th(textureSampleLevel(src, smp, uv + vec2f(0.0, e), 0.0)) - th(textureSampleLevel(src, smp, uv - vec2f(0.0, e), 0.0))) / (2.0 * e) * 0.25 * u.ext;
  let deg = degrees(atan(length(vec2f(gx, gy))));
  return smoothstep(u.lo - u.soft, u.lo + u.soft, deg);
}`;

/** The slope (deg) limit and the softness around it that a Steepness setting stands for. */
export const cliffSoftness = (fromDeg: number): number => Math.max(3, Math.min(10, fromDeg * 0.25));

/** Pure version of one layer step, for tests and docs: height h (0..1) cut into `layers` layers, `flat` 0..1 = how flat the ledges are. */
export function strataHeight(h: number, layers: number, flat: number): number {
  const x = h * layers;
  const f = x - Math.floor(x);
  const wall = 1 - flat * 0.94;
  const t = Math.min(1, Math.max(0, (f - (1 - wall)) / wall));
  const s = t * t * (3 - 2 * t);
  return (Math.floor(x) + s) / layers;
}
