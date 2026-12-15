/** The picture sent to the screens (pure): the wall's shape at `quality` pixels on the long side. */
export function wallPictureSize(aspect: number, quality: number): { width: number; height: number } {
  const long = Math.min(7680, Math.max(64, Math.round(Number.isFinite(quality) && quality > 0 ? quality : 1920)));
  const a = Number.isFinite(aspect) && aspect > 0.05 && aspect < 20 ? aspect : 16 / 9;
  const even = (n: number) => Math.max(2, Math.round(n / 2) * 2); // video encoders like even sizes
  return a >= 1 ? { width: even(long), height: even(long / a) } : { width: even(long * a), height: even(long) };
}
