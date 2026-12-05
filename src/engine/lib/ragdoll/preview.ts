/**
 * The Ragdoll node's picture: a flat front view of a plain figure, a red dot where the hit lands and a red arrow for the way it pushes.
 * Drawn on the CPU into a small picture (no 3D render), so it shows the moment the node is added. There is no text in it.
 */
import type { RagdollValue } from '../../types';
import { BODY_IDS, FIGURE, PART_POINT } from './parts';

const BG = [18, 20, 26], FIG = [150, 160, 178], RED = [235, 64, 52];

/** RGBA bytes (opaque), `w` x `h`. */
export function drawRagdollPreview(w: number, h: number, hit: RagdollValue['hit']): Uint8Array {
  const data = new Uint8Array(w * h * 4);
  for (let i = 0; i < w * h; i++) data.set([BG[0], BG[1], BG[2], 255], i * 4);
  const S = Math.min(h / 2.05, w / 1.5);
  const sx = (x: number) => w / 2 + x * S;
  const sy = (y: number) => h - (h - 1.85 * S) / 2 - y * S - 0.02 * S;
  const put = (x: number, y: number, c: number[], a = 1) => {
    if (x < 0 || y < 0 || x >= w || y >= h) return;
    const o = (y * w + x) * 4;
    for (let k = 0; k < 3; k++) data[o + k] = data[o + k] * (1 - a) + c[k] * a;
  };
  const capsule = (ax: number, ay: number, bx: number, by: number, r: number, c: number[]) => {
    const x0 = Math.max(0, Math.floor(Math.min(ax, bx) - r - 1)), x1 = Math.min(w - 1, Math.ceil(Math.max(ax, bx) + r + 1));
    const y0 = Math.max(0, Math.floor(Math.min(ay, by) - r - 1)), y1 = Math.min(h - 1, Math.ceil(Math.max(ay, by) + r + 1));
    const dx = bx - ax, dy = by - ay, l2 = dx * dx + dy * dy || 1e-9;
    for (let y = y0; y <= y1; y++)
      for (let x = x0; x <= x1; x++) {
        const t = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / l2));
        const d = Math.hypot(x - (ax + dx * t), y - (ay + dy * t));
        const a = Math.min(1, Math.max(0, r + 0.5 - d));
        if (a > 0) put(x, y, c, a);
      }
  };
  for (const id of BODY_IDS) {
    const [ax, ay, bx, by, r] = FIGURE[id];
    capsule(sx(ax), sy(ay), sx(bx), sy(by), Math.max(1.5, r * S), FIG);
  }
  // the floor line under the feet
  capsule(sx(-0.55), sy(0), sx(0.55), sy(0), 1, [70, 76, 90]);
  if (!hit) return data;

  const pp = PART_POINT[hit.part];
  const [ax, ay, bx, by] = FIGURE[pp.body];
  const hx = sx(ax + (bx - ax) * pp.t), hy = sy(ay + (by - ay) * pp.t);
  const rr = Math.max(3, 0.035 * S);
  const len = Math.hypot(hit.dir[0], hit.dir[1], hit.dir[2]) || 1;
  const d = [hit.dir[0] / len, hit.dir[1] / len, hit.dir[2] / len];
  // the front view: +x (the character's left) is the right of the picture, +y is up, +z (the way it faces) is toward the viewer
  const flat = Math.hypot(d[0], d[1]);
  if (flat < 0.5) {
    // mostly toward or away from the viewer: a ring with a dot (toward) or a cross (away)
    const R = 0.075 * S;
    for (let a = 0; a < 720; a++) put(Math.round(hx + Math.cos((a / 720) * Math.PI * 2) * R), Math.round(hy + Math.sin((a / 720) * Math.PI * 2) * R), RED);
    if (d[2] >= 0) capsule(hx, hy, hx, hy, rr * 0.7, RED);
    else {
      const k = R * 0.6;
      capsule(hx - k, hy - k, hx + k, hy + k, 1.2, RED);
      capsule(hx - k, hy + k, hx + k, hy - k, 1.2, RED);
    }
    capsule(hx, hy, hx, hy, rr * 0.55, RED);
    return data;
  }
  const L = (0.14 + 0.2 * flat) * S;
  const ex = hx + (d[0] / flat) * L, ey = hy - (d[1] / flat) * L;
  capsule(hx, hy, ex, ey, 1.6, RED);
  const ang = Math.atan2(ey - hy, ex - hx);
  const head = 0.07 * S;
  for (const s of [-1, 1]) capsule(ex, ey, ex - Math.cos(ang + s * 0.5) * head, ey - Math.sin(ang + s * 0.5) * head, 1.6, RED);
  capsule(hx, hy, hx, hy, rr, RED);
  return data;
}
