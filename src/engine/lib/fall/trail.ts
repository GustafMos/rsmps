/** Pointer Trail's push map: a 72 x 72 wake that follows the pointer and fades, with the pointer's velocity in it. Pure (CPU). */
export const TRAIL_SIZE = 72;
const N = TRAIL_SIZE * TRAIL_SIZE;

export interface Trail {
  wake: Float32Array;
  vx: Float32Array;
  vy: Float32Array;
}

export const emptyTrail = (): Trail => ({ wake: new Float32Array(N), vx: new Float32Array(N), vy: new Float32Array(N) });
export const copyTrail = (t: Trail): Trail => ({ wake: t.wake.slice(), vx: t.vx.slice(), vy: t.vy.slice() });

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));

/** Press the pointer in at (x, y), 0..1 from the bottom left, moving by (dx, dy). `aspect` keeps the mark round. */
export function stamp(t: Trail, x: number, y: number, dx: number, dy: number, radius: number, amount: number, aspect: number): void {
  const PW = TRAIL_SIZE;
  const rx = radius / aspect;
  const x0 = Math.max(0, Math.floor((x - rx) * PW));
  const x1 = Math.min(PW - 1, Math.ceil((x + rx) * PW));
  const y0 = Math.max(0, Math.floor((y - radius) * PW));
  const y1 = Math.min(PW - 1, Math.ceil((y + radius) * PW));
  for (let j = y0; j <= y1; j++) {
    for (let i = x0; i <= x1; i++) {
      const ex = ((i + 0.5) / PW - x) * aspect;
      const ey = (j + 0.5) / PW - y;
      const k = 1 - Math.hypot(ex, ey) / radius;
      if (k <= 0) continue;
      const c = j * PW + i;
      const f = k * k * (3 - 2 * k);
      t.wake[c] = Math.min(1.1, t.wake[c] + f * amount);
      t.vx[c] = clamp(t.vx[c] + dx * f * 9, -1, 1);
      t.vy[c] = clamp(t.vy[c] + dy * f * 9, -1, 1);
    }
  }
}

export function fade(t: Trail, dt: number, speed: number): void {
  const kw = Math.exp(-dt * speed);
  const kv = Math.exp(-dt * speed * 8);
  for (let c = 0; c < N; c++) {
    t.wake[c] *= kw;
    t.vx[c] *= kv;
    t.vy[c] *= kv;
    if (t.wake[c] < 0.012) t.wake[c] = 0;
  }
}

/** One step: fade, then draw the way from `from` to `to` (0..1, from the bottom left). */
export function stroke(t: Trail, from: [number, number], to: [number, number], dt: number, o: { radius: number; strength: number; speed: number; aspect: number; press: number }): void {
  fade(t, dt, o.speed);
  const dx = to[0] - from[0];
  const dy = to[1] - from[1];
  const dist = Math.hypot(dx * o.aspect, dy);
  // a finger that stands still adds nothing
  if (dist <= 0.001) return;
  const radius = o.radius * (1 + o.press * 0.3);
  stamp(t, to[0], to[1], clamp(dx, -0.1, 0.1), clamp(dy, -0.1, 0.1), radius, clamp(dist * (o.press > 0 ? 9 : 5), 0.04, 0.6) * o.strength, o.aspect);
}

/** The made-up gentle stroke of the editor, `u` = loop phase: a slow looping path around the middle. */
export const madeUpPointer = (u: number): [number, number] => {
  const a = u * Math.PI * 2;
  return [0.5 + 0.3 * Math.sin(a) + 0.08 * Math.sin(a * 3 + 1), 0.46 + 0.2 * Math.sin(a * 2 + 0.6)];
};

/** The made-up stroke's map at loop phase `phase`: the last few seconds replayed, so any frame can be asked for. */
export function madeUpTrail(phase: number, loopSeconds: number, o: { radius: number; strength: number; speed: number; aspect: number }): Trail {
  const t = emptyTrail();
  const loop = Math.max(0.5, loopSeconds);
  const span = Math.min(6, Math.max(1, 3 / Math.max(0.05, o.speed * 2)));
  const step = 1 / 30;
  const n = Math.round(span / step);
  let from = madeUpPointer(phase - (n * step) / loop);
  for (let i = n - 1; i >= 0; i--) {
    const to = madeUpPointer(phase - (i * step) / loop);
    stroke(t, from, to, step, { ...o, press: 0 });
    from = to;
  }
  return t;
}

/** RGBA bytes, top row first: r = wake, g = velocity right, b = velocity up (both around 128). */
export function trailBytes(t: Trail): Uint8Array {
  const PW = TRAIL_SIZE;
  const out = new Uint8Array(N * 4);
  for (let j = 0; j < PW; j++) {
    for (let i = 0; i < PW; i++) {
      const c = j * PW + i;
      const o = ((PW - 1 - j) * PW + i) * 4;
      out[o] = Math.min(255, t.wake[c] * 255);
      out[o + 1] = Math.round(128 + t.vx[c] * 127);
      out[o + 2] = Math.round(128 + t.vy[c] * 127);
      out[o + 3] = 255;
    }
  }
  return out;
}
