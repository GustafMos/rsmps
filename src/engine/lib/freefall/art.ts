/** Pictures the Free Fall makes itself: a puffy cloud, tree tops and a made-up falling person. Plain numbers, the same everywhere. */
export interface Art {
  data: Uint8Array;
  width: number;
  height: number;
}

type V3 = [number, number, number];

const rng = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Premultiplied paint onto an array. `at` gives the cover 0..1 of a pixel and its colour. */
function stamp(a: Art, x0: number, y0: number, x1: number, y1: number, at: (x: number, y: number) => [number, V3]): void {
  for (let y = Math.max(0, Math.floor(y0)); y < Math.min(a.height, Math.ceil(y1)); y++) {
    for (let x = Math.max(0, Math.floor(x0)); x < Math.min(a.width, Math.ceil(x1)); x++) {
      const [k, c] = at(x + 0.5, y + 0.5);
      if (k <= 0) continue;
      const i = (y * a.width + x) * 4;
      for (let n = 0; n < 3; n++) a.data[i + n] = c[n] * k + a.data[i + n] * (1 - k);
      a.data[i + 3] = 255 * k + a.data[i + 3] * (1 - k);
    }
  }
}

const blank = (width: number, height: number): Art => ({ data: new Uint8Array(width * height * 4), width, height });

export function cloudArt(): Art {
  const a = blank(384, 224);
  const rnd = rng(7);
  const rr = (p: number, q: number) => p + rnd() * (q - p);
  const puff = (x: number, y: number, r: number, al: number) =>
    stamp(a, x - r, y - r * 1.3, x + r, y + r, (px, py) => {
      const d = Math.hypot(px - x, py - (y - r * 0.3)) / r;
      if (Math.hypot(px - x, py - y) > r || d > 1) return [0, [0, 0, 0]];
      const k = d < 0.62 ? al * (1 - (d / 0.62) * 0.45) : al * 0.55 * (1 - (d - 0.62) / 0.38);
      const t = Math.min(1, d / 0.62);
      return [k, [255 - 19 * t, 255 - 13 * t, 255 - 5 * t]];
    });
  for (const [bx, by, br] of [[150, 118, 58], [222, 108, 46], [96, 140, 34], [276, 136, 36], [190, 146, 40]]) {
    for (let i = 0; i < 34; i++) {
      const t = rr(0, 6.283);
      const d = Math.sqrt(rnd()) * br * 0.8;
      puff(bx + Math.cos(t) * d * 1.25, by + Math.sin(t) * d * 0.6, rr(10, br * 0.5), 0.55);
    }
  }
  for (let i = 0; i < 60; i++) puff(rr(46, 338), rr(132, 172), rr(5, 17), 0.22);
  return a;
}

function hsl(h: number, s: number, l: number): V3 {
  const f = (n: number) => {
    const k = (n + h / 30) % 12;
    return 255 * (l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)));
  };
  return [f(0), f(8), f(4)];
}

/** A tree crown seen from above: lumps of leaves, lit from one side. */
export function treeArt(hue: number, seed = 11): Art {
  const a = blank(256, 256);
  const rnd = rng(seed);
  const rr = (p: number, q: number) => p + rnd() * (q - p);
  const lobes: [number, number, number][] = [[128, 128, 62]];
  for (let i = 0; i < 8; i++) {
    const t = (i / 8) * 6.283 + rr(-0.3, 0.3);
    const r = rr(48, 72);
    lobes.push([128 + Math.cos(t) * r, 128 + Math.sin(t) * r, rr(24, 44)]);
  }
  lobes.push([108, 104, 46]);
  for (const [lx, ly, lr] of lobes) {
    for (let i = 0; i < lr * 3.4; i++) {
      const t = rr(0, 6.283);
      const r = Math.sqrt(rnd()) * lr;
      const x = lx + Math.cos(t) * r;
      const y = ly + Math.sin(t) * r;
      const lit = Math.max(0, Math.min(1, 0.55 - ((x - lx + (y - ly)) / lr) * 0.5));
      const col = hsl(hue + rr(-14, 14) - lit * 18, rr(46, 70) / 100, (13 + lit * lit * 44 + rr(-4, 6)) / 100);
      const turn = t + rr(-0.8, 0.8);
      const [c, s] = [Math.cos(turn), Math.sin(turn)];
      const [w, h] = [rr(4, 9), rr(2, 4.5)];
      stamp(a, x - 10, y - 10, x + 10, y + 10, (px, py) => {
        const u = (px - x) * c + (py - y) * s;
        const v = -(px - x) * s + (py - y) * c;
        return [Math.max(0, Math.min(1, (1 - Math.hypot(u / w, v / h)) * h + 0.5)), col];
      });
    }
  }
  return a;
}

/** A made-up person in a red suit, arms and legs spread. */
export function figureArt(): Art {
  const n = 640;
  const a = blank(n, n);
  const k = n / 100;
  const shade = (c: V3, by: number): V3 => [Math.min(255, c[0] * by), Math.min(255, c[1] * by), Math.min(255, c[2] * by)];
  /** A limb: a capsule from p to q, thinner at the far end. */
  const limb = (p: [number, number], q: [number, number], r0: number, r1: number, col: V3) => {
    const [dx, dy] = [q[0] - p[0], q[1] - p[1]];
    const len = dx * dx + dy * dy || 1e-6;
    const pad = Math.max(r0, r1) + 1;
    stamp(a, (Math.min(p[0], q[0]) - pad) * k, (Math.min(p[1], q[1]) - pad) * k, (Math.max(p[0], q[0]) + pad) * k, (Math.max(p[1], q[1]) + pad) * k, (px, py) => {
      const [x, y] = [px / k, py / k];
      const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / len));
      const r = r0 + (r1 - r0) * t;
      const d = Math.hypot(x - p[0] - dx * t, y - p[1] - dy * t);
      // light from the upper left
      const side = ((x - p[0] - dx * t) + (y - p[1] - dy * t)) / (r * 2 || 1);
      return [Math.max(0, Math.min(1, (r - d) * k + 0.5)), shade(col, 1.04 - side * 0.42)];
    });
  };
  const red: V3 = [204, 36, 26];
  const dark: V3 = [150, 20, 20];
  const skin: V3 = [222, 158, 122];
  const boot: V3 = [34, 26, 32];
  limb([46, 56], [31, 72], 7.2, 5.4, dark);
  limb([31, 72], [27, 89], 5.4, 3.6, dark);
  limb([27, 89], [21, 93], 4.4, 3.6, boot);
  limb([55, 56], [72, 68], 7.2, 5.4, red);
  limb([72, 68], [86, 81], 5.4, 3.6, red);
  limb([86, 81], [91, 87], 4.4, 3.6, boot);
  limb([50, 36], [50, 56], 11.5, 8.6, red);
  limb([42, 40], [25, 37], 5.6, 4.2, red);
  limb([25, 37], [12, 23], 4.2, 3, red);
  limb([12, 23], [9, 18], 3.6, 2.6, skin);
  limb([58, 40], [74, 28], 5.6, 4.2, red);
  limb([74, 28], [85, 13], 4.2, 3, red);
  limb([85, 13], [87, 8], 3.6, 2.6, skin);
  limb([46, 38], [46, 53], 2.2, 1.6, [244, 196, 40]);
  limb([50, 22], [50, 24], 9, 8.6, skin);
  limb([46, 17], [56, 17], 7.2, 6, [46, 30, 28]);
  return a;
}
