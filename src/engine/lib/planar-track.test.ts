import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { PLANE_GOOD, PLANE_LOST, trackPlane, type GreyLike } from './planar-track';
import { openPlanarSession, threadPlanarSession } from './planar-track-session';
import { scene } from './stabilize-testkit';
import { applyH, homography, invert3, type M3, type Pt } from './warp';

const W = 640;
const H = 360;
/** The tracked quad, and the surface it sits on (a bit larger), 0..1 of the reference picture. */
const QUAD: Pt[] = [[0.28, 0.25], [0.72, 0.25], [0.72, 0.75], [0.28, 0.75]];
const EDGE = 0.06;

interface Shot {
  /** Where the four quad corners are in this frame. */
  quad: Pt[];
  gain?: number;
  noise?: number;
  /** An occluder: a textured box in picture coordinates. */
  box?: [number, number, number, number];
  hidden?: boolean;
  /** Where the corners are over the time the shutter is open (motion blur). */
  blur?: Pt[][];
}

/** The picture: the textured surface seen through the quad, over another texture that moves its own way; 2x2 samples per pixel. */
function render(s: Shot, i: number): GreyLike {
  const inverses = (s.blur ?? [s.quad]).map((q) => invert3(homography(QUAD, q)!)!);
  const d = new Uint8Array(W * H);
  let seed = 1234 + i * 7919;
  const rnd = () => (seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0) / 4294967296;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      let sum = 0;
      let n = 0;
      for (const inv of inverses) {
        for (const [ox, oy] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
          const u = (x + ox) / W;
          const v = (y + oy) / H;
          const b = s.box;
          const [a, c] = applyH(inv, [u, v]);
          if (b && u >= b[0] && u < b[2] && v >= b[1] && v < b[3]) sum += scene((u - b[0]) * 1.7 + 11.3, (v - b[1]) * 1.7 + 4.9, 41);
          else if (!s.hidden && a > QUAD[0][0] - EDGE && a < QUAD[1][0] + EDGE && c > QUAD[0][1] - EDGE && c < QUAD[2][1] + EDGE) sum += scene(a, (c * H) / W, 3);
          else sum += scene(u - 0.012 * i + 5.3, (v * H) / W + 0.007 * i + 9.7, 17); // shifted: the testkit's seeds alone give look-alike textures
          n++;
        }
      }
      let val = (sum / n) * (s.gain ?? 1);
      if (s.noise) val += s.noise * Math.sqrt(-2 * Math.log(1 - rnd())) * Math.cos(2 * Math.PI * rnd());
      d[y * W + x] = Math.max(0, Math.min(255, Math.round(val)));
    }
  }
  return { w: W, h: H, d };
}

/** The quad after zoom, roll, shift and a tilt (tx, ty shrink one side: perspective). */
function moved(zoom: number, roll: number, dx: number, dy: number, tx = 0, ty = 0): Pt[] {
  return QUAD.map(([x, y]) => {
    const px = x - 0.5;
    const py = ((y - 0.5) * H) / W;
    const w = 1 + tx * px + ty * py;
    const c = Math.cos(roll) * zoom;
    const s = Math.sin(roll) * zoom;
    return [0.5 + dx + (c * px - s * py) / w, 0.5 + dy + (((s * px + c * py) / w) * W) / H] as Pt;
  });
}
const gentle = (k: number): Pt[] => moved(1 + 0.02 * k, 0.008 * k, 0.012 * k, 0.006 * k, 0.03 * k, -0.02 * k);
const path = (n: number, f: (k: number) => Shot): Shot[] => Array.from({ length: n }, (_, k) => f(k));

/** Corner errors in pixels of a 1920 wide picture, over the frames that are not said to be lost. */
function errors(shots: Shot[], h: Float32Array, frames: number[]) {
  let sum = 0;
  let max = 0;
  let n = 0;
  for (const i of frames) {
    const m = Array.from(h.subarray(i * 9, i * 9 + 9)) as M3;
    QUAD.forEach((p, k) => {
      const [u, v] = applyH(m, p);
      const e = Math.hypot((u - shots[i].quad[k][0]) * 1920, (v - shots[i].quad[k][1]) * 1080);
      sum += e;
      max = Math.max(max, e);
      n++;
    });
  }
  return { mean: sum / n, max };
}

const table: string[] = [];
let ms = 0;
let msFrames = 0;

async function run(name: string, shots: Shot[], opts: { ref?: number; ignore?: (GreyLike | null)[]; lost?: number[] } = {}) {
  const frames = shots.map(render);
  const ref = opts.ref ?? 0;
  const t0 = performance.now();
  const r = await trackPlane(frames, ref, QUAD, { ignore: opts.ignore });
  ms += performance.now() - t0;
  msFrames += frames.length;
  for (const v of [...r.h, ...r.score]) expect(Number.isFinite(v)).toBe(true);
  const lost = opts.lost ?? [];
  const seen = shots.map((_, i) => i).filter((i) => !lost.includes(i));
  const e = errors(shots, r.h, seen);
  const state = Array.from(r.state);
  table.push(`| ${name} | ${e.mean.toFixed(2)} | ${e.max.toFixed(2)} | ${state.join('')} |`);
  expect(seen.map((i) => state[i]), `${name} lost a visible frame`).not.toContain(PLANE_LOST);
  for (const i of lost) expect(state[i], `${name} frame ${i}`).toBe(PLANE_LOST);
  return { ...e, state, r };
}

afterAll(() => {
  if (process.env.PLANAR_TABLE) process.stdout.write(['| case | mean px | max px | states |', '|---|---|---|---|', ...table, '', `ms per frame at ${W}x${H}: ${(ms / msFrames).toFixed(0)}`].join('\n') + '\n');
});

const clean = (e: { mean: number; max: number }) => {
  expect(e.mean).toBeLessThan(0.7);
  expect(e.max).toBeLessThan(2);
};

describe('Planar Track maths', () => {
  it('follows a slow pan, zoom and tilt', async () => {
    clean(await run('slow pan, zoom, tilt', path(10, (k) => ({ quad: gentle(k) }))));
  });

  it('follows strong perspective', async () => {
    clean(await run('strong perspective', path(10, (k) => ({ quad: moved(1, 0, 0, 0, 0.13 * k, 0.07 * k) }))));
  });

  it('holds through a brightness change to 0.6x', async () => {
    clean(await run('brightness 1 to 0.6', path(8, (k) => ({ quad: gentle(k), gain: 1 - (0.4 * k) / 7 }))));
  });

  it('keeps the middle reference both ways', async () => {
    clean(await run('reference in the middle', path(11, (k) => ({ quad: gentle(k - 5) })), { ref: 5 }));
  });

  const passing = path(10, (k): Shot => ({ quad: gentle(k), box: k ? [0.2 + 0.05 * k, 0.1, 0.35 + 0.05 * k, 0.9] : undefined }));

  it('follows while something crosses a third of it, with an ignore mask', async () => {
    const masks = passing.map((s): GreyLike | null => {
      if (!s.box) return null;
      const [x0, y0, x1, y1] = s.box;
      return { w: 160, h: 90, d: Uint8Array.from({ length: 160 * 90 }, (_, i) => ((i % 160) / 160 >= x0 - 0.01 && (i % 160) / 160 < x1 && Math.floor(i / 160) / 90 >= y0 - 0.02 && Math.floor(i / 160) / 90 < y1 ? 255 : 0)) };
    });
    clean(await run('occluder, ignore mask', passing, { ignore: masks }));
  });

  it('follows while something crosses a third of it, with no mask', async () => {
    expect((await run('occluder, no mask', passing)).mean).toBeLessThan(2);
  });

  it('follows through motion blur', async () => {
    const at = (t: number) => moved(1, 0, 0.02 * t, 0.008 * t);
    const shots = path(8, (k): Shot => ({ quad: at(k), blur: k ? Array.from({ length: 6 }, (_, j) => at(k + (j - 2.5) * 0.12)) : undefined }));
    expect((await run('motion blur', shots)).mean).toBeLessThan(2);
  });

  it('follows through noise', async () => {
    expect((await run('noise sigma 4', path(8, (k) => ({ quad: gentle(k), noise: 4 })))).mean).toBeLessThan(2);
  });

  it('follows the surface partly out of the frame', async () => {
    expect((await run('partly leaving the frame', path(10, (k) => ({ quad: moved(1, 0, 0.045 * k, 0) })))).mean).toBeLessThan(2);
  });

  it('follows a jump of 15% of the frame', async () => {
    clean(await run('jump of 15%', path(8, (k) => ({ quad: moved(1, 0, k >= 4 ? 0.15 : 0, k >= 4 ? 0.05 : 0) }))));
  });

  it('marks the plane lost while it is hidden and finds it again', async () => {
    const shots = path(12, (k) => ({ quad: moved(1, 0, 0.008 * k, 0.004 * k), hidden: k >= 3 && k < 8 }));
    const e = await run('hidden 5 frames', shots, { lost: [3, 4, 5, 6, 7] });
    clean(e);
    expect(e.state[11]).toBe(PLANE_GOOD);
  });

  it('says why an untextured quad cannot be tracked', async () => {
    const flat: GreyLike = { w: 320, h: 180, d: new Uint8Array(320 * 180).fill(90) };
    const r = await trackPlane([flat, flat], 0, QUAD);
    expect(r.reason).toMatch(/no detail/);
    expect(Array.from(r.state)).toEqual([PLANE_LOST, PLANE_LOST]);
    expect(Array.from(r.h).every(Number.isFinite)).toBe(true);
    const crossed = await trackPlane([flat], 0, [QUAD[0], QUAD[2], QUAD[1], QUAD[3]]);
    expect(crossed.reason).toMatch(/crossed/);
  });

  it('gives exactly the same shape for a held picture', async () => {
    const a = render({ quad: gentle(0) }, 0);
    const b = render({ quad: gentle(2) }, 1);
    const r = await trackPlane([a, b, b, b], 0, QUAD);
    expect(Array.from(r.h.subarray(18, 27))).toEqual(Array.from(r.h.subarray(9, 18)));
    expect(Array.from(r.h.subarray(27, 36))).toEqual(Array.from(r.h.subarray(9, 18)));
  });
});

describe('Planar Track session', () => {
  afterEach(() => vi.unstubAllGlobals());

  const rgba = (g: GreyLike) => {
    const out = new Uint8ClampedArray(g.w * g.h * 4);
    for (let i = 0; i < g.w * g.h; i++) out.set([g.d[i], g.d[i], g.d[i], 255], i * 4);
    return out;
  };

  it('runs through the real worker protocol, with progress and cancel', async () => {
    const frames = [0, 1, 2].map((k) => render({ quad: gentle(k) }, k));
    // run the worker module against a fake global scope and a fake Worker that talks to it (transfer = structured clone)
    const scope: { onmessage: ((e: { data: unknown }) => void) | null; postMessage: (m: unknown) => void } = { onmessage: null, postMessage: () => {} };
    vi.stubGlobal('self', scope);
    await import('./planar-track.worker');
    class FakeWorker {
      onmessage: ((e: { data: unknown }) => void) | null = null;
      onerror = null;
      constructor() {
        scope.postMessage = (m) => queueMicrotask(() => this.onmessage?.({ data: structuredClone(m) }));
      }
      postMessage(m: unknown) {
        const data = structuredClone(m);
        queueMicrotask(() => scope.onmessage?.({ data }));
      }
      terminate() {}
    }
    vi.stubGlobal('Worker', FakeWorker);

    const worker = await openPlanarSession(W);
    expect(worker.where).toBe('worker');
    const thread = threadPlanarSession(W);
    for (const f of frames) {
      await worker.push(rgba(f), W, H);
      await thread.push(rgba(f), W, H);
    }
    const seen: number[] = [];
    const a = await worker.track({ ref: 0, quad: QUAD, onProgress: (p) => seen.push(p) });
    const b = await thread.track({ ref: 0, quad: QUAD });
    expect(Array.from(a.h)).toEqual(Array.from(b.h));
    expect(seen).toEqual([1 / 3, 2 / 3, 1]);

    for (const s of [worker, thread]) {
      const stop = new AbortController();
      await expect(s.track({ ref: 0, quad: QUAD, signal: stop.signal, onProgress: () => stop.abort() })).rejects.toMatchObject({ name: 'AbortError' });
    }
    worker.close();
  });
});
