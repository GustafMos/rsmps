/** `index` of `n`, wrapping both ways. Pure. */
export function wrapIndex(index: number, n: number): number {
  const i = Number.isFinite(index) ? Math.floor(index + 1e-6) : 0;
  return ((i % n) + n) % n;
}
