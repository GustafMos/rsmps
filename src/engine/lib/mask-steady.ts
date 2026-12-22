/**
 * A steady mask from a finder that judges every picture on its own (Person Mask): runs on the CPU on the model-size mask (256 px), well
 * under a millisecond, before it is enlarged. Three things, each in the order the results are found in:
 *  - dropouts: an area deep inside the person that turns to background for one or two results while everything around it stays person
 *    stays person. A real change is connected to what was background already, so it goes through at once.
 *  - smoothing: where the new and the previous result nearly agree they are blended; where they differ a lot (movement) the new one is
 *    taken as it is, so nothing trails.
 *  - holes: background enclosed by person and small beside the person is filled.
 */

export interface SteadyState {
  out: Float32Array;
  /** How many results in a row each pixel was kept as person against the finder. */
  kept: Uint8Array;
  width: number;
  height: number;
}

export interface SteadyOptions {
  /** 0..1: how much of the previous result stays where the two nearly agree (also turns on the dropout guard). */
  steady: number;
  /** 0..1: the largest hole filled, as a share of the person's area. */
  fillHoles: number;
}

/** Below this a pixel is not solidly person. */
const SOLID = 0.7;
/** A change this small is flicker, this large is movement. */
const FLICKER = 0.2;
const MOVED = 0.45;
/** Results a dropout is bridged for, and the largest share of the person it may be. */
const BRIDGED = 2;
const DROPOUT_MAX = 0.35;

/** One 4-connected area: its runs of pixels in the rows (`from` up to `to`, as indices), size, and whether it touches the frame's border. */
interface Area {
  runs: number[];
  size: number;
  border: boolean;
}

/** The areas where the value is below `below`: rows are cut into runs and runs that touch are joined (fast: large areas are a few runs). */
function areas(v: Float32Array, w: number, h: number, below: number): Area[] {
  const from: number[] = [];
  const to: number[] = [];
  const parent: number[] = [];
  const root = (i: number): number => {
    while (parent[i] !== i) i = parent[i] = parent[parent[i]];
    return i;
  };
  let prevFirst = 0;
  let prevEnd = 0;
  for (let y = 0; y < h; y++) {
    const row = y * w;
    let above = prevFirst;
    const first = from.length;
    for (let i = row; i < row + w; i++) {
      if (!(v[i] < below)) continue;
      const start = i;
      while (i + 1 < row + w && v[i + 1] < below) i++;
      const r = from.length;
      from.push(start);
      to.push(i + 1);
      parent.push(r);
      while (above < prevEnd && to[above] <= start - w) above++;
      for (let q = above; q < prevEnd && from[q] < i + 1 - w; q++) parent[root(q)] = root(r);
    }
    prevFirst = first;
    prevEnd = from.length;
  }
  const byRoot = new Map<number, Area>();
  for (let r = 0; r < from.length; r++) {
    const k = root(r);
    let a = byRoot.get(k);
    if (!a) byRoot.set(k, (a = { runs: [], size: 0, border: false }));
    a.runs.push(from[r], to[r]);
    a.size += to[r] - from[r];
    a.border ||= from[r] % w === 0 || to[r] % w === 0 || from[r] < w || from[r] >= w * (h - 1);
  }
  return [...byRoot.values()];
}

const each = (a: Area, use: (pixel: number) => void) => {
  for (let r = 0; r < a.runs.length; r += 2) for (let i = a.runs[r]; i < a.runs[r + 1]; i++) use(i);
};

/** Steps (chessboard, two sweeps) from each pixel to the nearest one that was not person. The frame's border is not an edge. */
function depthInside(prev: Float32Array, w: number, h: number): Uint16Array {
  const d = new Uint16Array(w * h);
  for (let i = 0; i < d.length; i++) d[i] = prev[i] < 0.5 ? 0 : 65000;
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const i = y * w + x;
      let v = d[i];
      if (x > 0) v = Math.min(v, d[i - 1] + 1);
      if (y > 0) v = Math.min(v, d[i - w] + 1, x > 0 ? d[i - w - 1] + 1 : v, x < w - 1 ? d[i - w + 1] + 1 : v);
      d[i] = v;
    }
  for (let y = h - 1; y >= 0; y--)
    for (let x = w - 1; x >= 0; x--) {
      const i = y * w + x;
      let v = d[i];
      if (x < w - 1) v = Math.min(v, d[i + 1] + 1);
      if (y < h - 1) v = Math.min(v, d[i + w] + 1, x > 0 ? d[i + w - 1] + 1 : v, x < w - 1 ? d[i + w + 1] + 1 : v);
      d[i] = v;
    }
  return d;
}

/**
 * The finder's result `data` made steady. `prev` is the state after the previous picture, or null when there is none (the first picture, a
 * jump in time): then only holes are filled. Returns the mask and the state for the next picture.
 */
export function steadyMask(prev: SteadyState | null, data: Float32Array, w: number, h: number, o: SteadyOptions): SteadyState {
  const n = w * h;
  const out = Float32Array.from(data.subarray(0, n));
  const kept = new Uint8Array(n);
  const before = prev && prev.width === w && prev.height === h ? prev : null;
  if (before && o.steady > 0) {
    const was = before.out;
    let person = 0;
    let dropped = false;
    for (let i = 0; i < n; i++) {
      if (was[i] >= 0.5) {
        person++;
        if (out[i] < 0.5) dropped = true;
      }
    }
    if (dropped) {
      let depth: Uint16Array | null = null;
      const deep = Math.max(3, Math.round(w * 0.02));
      for (const a of areas(out, w, h, SOLID)) {
        if (a.size > person * DROPOUT_MAX) continue;
        // it reaches what was background already: a real change
        let real = false;
        for (let r = 0; r < a.runs.length && !real; r += 2) for (let i = a.runs[r]; i < a.runs[r + 1] && !real; i++) real = was[i] < 0.5 || before.kept[i] >= BRIDGED;
        if (real) continue;
        const d = (depth ??= depthInside(was, w, h));
        let inner = 0;
        each(a, (i) => void (d[i] > deep && inner++));
        if (inner < a.size * 0.6) continue;
        each(a, (i) => {
          out[i] = Math.max(out[i], was[i]);
          kept[i] = before.kept[i] + 1;
        });
      }
    }
    for (let i = 0; i < n; i++) {
      const diff = was[i] - out[i];
      const d = Math.abs(diff);
      if (d >= MOVED) continue;
      const t = d <= FLICKER ? 0 : (d - FLICKER) / (MOVED - FLICKER);
      out[i] += o.steady * (1 - t * t * (3 - 2 * t)) * diff;
    }
  }
  if (o.fillHoles > 0) {
    let person = 0;
    for (let i = 0; i < n; i++) if (out[i] >= SOLID) person++;
    const most = person * o.fillHoles;
    for (const a of areas(out, w, h, SOLID)) if (!a.border && a.size <= most) each(a, (i) => void (out[i] = 1));
  }
  return { out, kept, width: w, height: h };
}
