/**
 * The dots Camera Tracker draws over the footage, as a small grid the shader can look up: every dot is put in the cell of the picture it falls in
 * (cell side >= the dot's reach), so a pixel only looks at the 3x3 cells around it instead of at every dot. Pure; tested in camera-track.test.ts.
 */
export const DOT_SLOTS = 4;

export interface DotGrid {
  /** rgba32f texels, `DOT_SLOTS` per cell across, one cell per row-column: texel (cx * DOT_SLOTS + slot, cy) = (x, y, 1, 0) or zeros. */
  data: Float32Array;
  /** Texture size. */
  width: number;
  height: number;
  /** Cell side in pixels and cells across / down. */
  cell: number;
  gx: number;
  gy: number;
  /** How many dots made it into the grid (a crowded cell keeps its first `DOT_SLOTS`). */
  placed: number;
}

/** `xy` = x y per dot in pixels (NaN = no dot). `reach` = the largest distance a dot is drawn at, in pixels. */
export function buildDotGrid(xy: ArrayLike<number>, width: number, height: number, reach: number): DotGrid {
  const cell = Math.max(8, Math.ceil(reach + 1));
  const gx = Math.max(1, Math.ceil(width / cell));
  const gy = Math.max(1, Math.ceil(height / cell));
  const data = new Float32Array(gx * DOT_SLOTS * gy * 4);
  const fill = new Uint8Array(gx * gy);
  let placed = 0;
  for (let i = 0; i < xy.length / 2; i++) {
    const x = xy[i * 2];
    const y = xy[i * 2 + 1];
    if (!(x >= -reach && y >= -reach && x < width + reach && y < height + reach)) continue;
    const cx = Math.min(gx - 1, Math.max(0, Math.floor(x / cell)));
    const cy = Math.min(gy - 1, Math.max(0, Math.floor(y / cell)));
    const c = cy * gx + cx;
    if (fill[c] >= DOT_SLOTS) continue;
    const o = (cy * gx * DOT_SLOTS + cx * DOT_SLOTS + fill[c]) * 4;
    data[o] = x;
    data[o + 1] = y;
    data[o + 2] = 1;
    fill[c]++;
    placed++;
  }
  return { data, width: gx * DOT_SLOTS, height: gy, cell, gx, gy, placed };
}
