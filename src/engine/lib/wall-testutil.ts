/**
 * Test helpers for Screen Wall: draws screens (each showing its wall code) lying on a table as a tilted camera sees them. Not used by
 * the app. The table plane has x to the right and y DOWN as seen from straight above with a camera at azimuth 0.
 */
import { WALL_CODES, wallCellWhite } from './wall-code';
import { codeRectOnScreen } from './wall-layout';
import { MARKER_CELLS } from './marker-code';
import { homography, invert3, projectPoint, type MarkerPose, type Pt } from './marker-pose';

export interface TableScreen {
  code: number;
  /** Page size in CSS px. */
  w: number;
  h: number;
  /** Centre on the table (table units; the camera looks at 0, 0 from `distance`). */
  cx: number;
  cy: number;
  /** Clockwise turn in degrees as seen from above. */
  turn: number;
  /** Table units per screen pixel. */
  k: number;
}

/** The screen's own corners (TL, TR, BR, BL of its page) on the table. */
export function screenCornersOnTable(s: TableScreen): Pt[] {
  const t = (s.turn * Math.PI) / 180;
  const c = Math.cos(t), n = Math.sin(t);
  return ([[0, 0], [s.w, 0], [s.w, s.h], [0, s.h]] as Pt[]).map(([x, y]) => {
    const px = (x - s.w / 2) * s.k, py = (y - s.h / 2) * s.k;
    return [s.cx + px * c - py * n, s.cy + px * n + py * c] as Pt;
  });
}

const toPlane = ([x, y]: Pt): [number, number, number] => [x, 0, -y];

export function tablePhoto(screens: readonly TableScreen[], pose: Pick<MarkerPose, 'r' | 't'>, width: number, height: number, fov: number, samples = 2): { grey: Uint8Array; truth: Pt[][] } {
  const proj = (p: Pt) => projectPoint(pose, toPlane(p), width, height, fov)!;
  const square: Pt[] = [[-1, -1], [1, -1], [1, 1], [-1, 1]];
  const H = homography(square, square.map(proj));
  const inv = H && invert3(H);
  const grey = new Uint8Array(width * height).fill(110);
  const truth = screens.map((s) => screenCornersOnTable(s).map(proj));
  if (!inv) return { grey, truth };
  const centre = proj([0, 0]);
  const wSign = Math.sign(inv[6] * centre[0] + inv[7] * centre[1] + inv[8]) || 1;
  const inverse = screens.map((s) => {
    const t = (s.turn * Math.PI) / 180;
    return { s, c: Math.cos(t), n: Math.sin(t), code: codeRectOnScreen(s.w, s.h) };
  });
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      let sum = 0;
      for (let j = 0; j < samples; j++)
        for (let i = 0; i < samples; i++) {
          const px = x + (i + 0.5) / samples, py = y + (j + 0.5) / samples;
          const w = inv[6] * px + inv[7] * py + inv[8];
          let v = 110;
          if (w * wSign > 1e-9) {
            const X = (inv[0] * px + inv[1] * py + inv[2]) / w;
            const Y = (inv[3] * px + inv[4] * py + inv[5]) / w;
            v = 110 + (((Math.floor(X * 2) + Math.floor(Y * 2)) & 1) ? 8 : -8);
            for (const { s, c, n, code } of inverse) {
              // table point to the screen's pixel
              const dx = X - s.cx, dy = Y - s.cy;
              const sx = (dx * c + dy * n) / s.k + s.w / 2;
              const sy = (-dx * n + dy * c) / s.k + s.h / 2;
              const bezel = Math.min(s.w, s.h) * 0.03;
              if (sx < -bezel || sy < -bezel || sx > s.w + bezel || sy > s.h + bezel) continue;
              if (sx < 0 || sy < 0 || sx > s.w || sy > s.h) { v = 30; continue; }
              v = 238;
              const u = (sx - code.x) / code.size, vv = (sy - code.y) / code.size;
              if (u >= 0 && u < 1 && vv >= 0 && vv < 1) {
                const cx = Math.min(MARKER_CELLS - 1, Math.floor(u * MARKER_CELLS));
                const cy = Math.min(MARKER_CELLS - 1, Math.floor(vv * MARKER_CELLS));
                v = wallCellWhite(s.code, cx, cy) ? 238 : 22;
              }
            }
          }
          sum += v;
        }
      grey[y * width + x] = Math.round(sum / (samples * samples));
    }
  return { grey, truth };
}

export { WALL_CODES };
