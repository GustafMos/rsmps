/**
 * The tile that fills the button words of a live page with liquid chrome: wavy bands of hard colours that come round
 * on every side, drawn once on a small canvas. Nothing is downloaded.
 */
const BANDS: [string, number][] = [
  ['#000', 16], ['#0a3cff', 13], ['#fff', 7], ['#ff6a00', 14], ['#000', 9], ['#ff1f8f', 13], ['#bfe4ff', 6], ['#00a844', 15],
  ['#000', 8], ['#0a3cff', 12], ['#ffb000', 13], ['#fff', 9], ['#000', 11], ['#ff6a00', 10], ['#ff1f8f', 9], ['#00a844', 7], ['#000', 6],
];
export const TILE_SIZE = 150;

/** The top edge of the band that starts at `at`, across one tile: whole waves only, so the tile repeats. Pure. */
export function edge(at: number, x: number): number {
  const a = (x / TILE_SIZE) * Math.PI * 2;
  const t = (at / TILE_SIZE) * Math.PI * 2;
  return at + 17 * Math.sin(a + t) + 9 * Math.sin(2 * a - 2 * t + 1.3) + 4 * Math.sin(3 * a + 3 * t + 4);
}

export function liquidTile(doc: Document): string {
  const c = doc.createElement('canvas');
  c.width = c.height = TILE_SIZE * 2;
  const g = c.getContext('2d');
  if (!g) return '';
  g.scale(2, 2);
  const total = BANDS.reduce((a, b) => a + b[1], 0);
  let at = 0;
  const starts = BANDS.map(([, w]) => {
    const s = at;
    at += (w * TILE_SIZE) / total;
    return s;
  });
  // each band paints everything below its edge; a copy above and below closes the seam
  for (let turn = -1; turn <= 1; turn++) {
    BANDS.forEach(([color], i) => {
      g.fillStyle = color;
      g.beginPath();
      for (let x = 0; x <= TILE_SIZE; x += 5) g.lineTo(x, edge(starts[i], x) + turn * TILE_SIZE);
      g.lineTo(TILE_SIZE, TILE_SIZE * 2);
      g.lineTo(0, TILE_SIZE * 2);
      g.fill();
    });
  }
  return c.toDataURL();
}
