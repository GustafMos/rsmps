/** Deterministic value noise (no Math.random): the gusts and turbulence of the wind. */

function hash(ix: number, iy: number, iz: number, seed: number): number {
  let h = Math.imul(ix, 0x27d4eb2d) ^ Math.imul(iy, 0x165667b1) ^ Math.imul(iz, 0x9e3779b1) ^ Math.imul(seed | 0, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  h = Math.imul(h ^ (h >>> 12), 0x297a2d39);
  h ^= h >>> 15;
  return (h >>> 0) / 4294967296;
}
const fade = (t: number): number => t * t * (3 - 2 * t);

/** Smooth noise in -1..1 at a 3D point. */
export function noise3(x: number, y: number, z: number, seed: number): number {
  const fx = Math.floor(x), fy = Math.floor(y), fz = Math.floor(z);
  const tx = fade(x - fx), ty = fade(y - fy), tz = fade(z - fz);
  const h = (a: number, b: number, c: number) => hash(fx + a, fy + b, fz + c, seed);
  const x00 = h(0, 0, 0) + (h(1, 0, 0) - h(0, 0, 0)) * tx;
  const x10 = h(0, 1, 0) + (h(1, 1, 0) - h(0, 1, 0)) * tx;
  const x01 = h(0, 0, 1) + (h(1, 0, 1) - h(0, 0, 1)) * tx;
  const x11 = h(0, 1, 1) + (h(1, 1, 1) - h(0, 1, 1)) * tx;
  const y0 = x00 + (x10 - x00) * ty;
  const y1 = x01 + (x11 - x01) * ty;
  return (y0 + (y1 - y0) * tz) * 2 - 1;
}
