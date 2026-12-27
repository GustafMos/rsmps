/**
 * AI Depth's "Passes" setting. In one look at the whole picture a close subject in front of a deep background gets little relief (a face can
 * come out nearly flat), so the picture is split by depth: the near part (and with three passes the middle one) is cut out, the model is run
 * on that cut-out alone, and the answer is fitted back onto the whole-picture result by one scale and shift, only inside that part.
 * Also here: the "Near range" curve that gives the near subject a larger share of 0..1 when the depth is shown. Pure code, no GPU.
 */
import { resizeChannels } from './depth-ai-math';

export interface DepthRegion {
  /** 1 where the pixel belongs to the region, `width * height`. */
  mask: Uint8Array;
  /** The region's bounding box with some surroundings, in map pixels. */
  box: { x: number; y: number; width: number; height: number };
}

/** The threshold that best splits the values into two groups (Otsu), over the finite ones. */
export function splitDepth(values: ArrayLike<number>): number {
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (v < lo) lo = v;
    if (v > hi) hi = v;
  }
  if (!(hi > lo)) return lo;
  const bins = new Float64Array(256);
  const k = 255 / (hi - lo);
  let n = 0;
  let sum = 0;
  for (let i = 0; i < values.length; i++) {
    const v = values[i];
    if (!Number.isFinite(v)) continue;
    const b = Math.round((v - lo) * k);
    bins[b]++;
    sum += b;
    n++;
  }
  let below = 0;
  let belowSum = 0;
  let best = 0;
  let at = 127;
  for (let b = 0; b < 255; b++) {
    below += bins[b];
    belowSum += b * bins[b];
    if (!below || below === n) continue;
    const d = belowSum / below - (sum - belowSum) / (n - below);
    const score = below * (n - below) * d * d;
    if (score > best) {
      best = score;
      at = b;
    }
  }
  return lo + (at + 0.5) / k;
}

/**
 * The main connected piece of the pixels with `from < value <= to` (the largest, counting the middle of the picture for more than its
 * edges, where the ground and frames are); null when it is too small to be worth a pass or is nearly everything. */
export function depthRegion(d: Float32Array, width: number, height: number, from: number, to: number, margin = 0.08): DepthRegion | null {
  const n = width * height;
  const label = new Uint8Array(n); // 0 unseen, 1 seen
  const stack = new Int32Array(n);
  const piece = new Int32Array(n);
  let best: Int32Array | null = null;
  let bestScore = 0;
  const weight = (i: number) => {
    const dx = ((i % width) + 0.5) / width - 0.5;
    const dy = (((i / width) | 0) + 0.5) / height - 0.5;
    return Math.max(0.05, 1 - 2.2 * (dx * dx + dy * dy) * 2);
  };
  const inside = (i: number) => d[i] > from && d[i] <= to;
  for (let s = 0; s < n; s++) {
    if (label[s] || !inside(s)) continue;
    let top = 0;
    let count = 0;
    stack[top++] = s;
    label[s] = 1;
    while (top) {
      const i = stack[--top];
      piece[count++] = i;
      const x = i % width;
      for (const j of [x > 0 ? i - 1 : -1, x < width - 1 ? i + 1 : -1, i - width, i + width]) {
        if (j >= 0 && j < n && !label[j] && inside(j)) {
          label[j] = 1;
          stack[top++] = j;
        }
      }
    }
    let score = 0;
    for (let k = 0; k < count; k++) score += weight(piece[k]);
    if (score > bestScore) {
      bestScore = score;
      best = piece.slice(0, count);
    }
  }
  if (!best || best.length < n * 0.02 || best.length > n * 0.9) return null;
  const mask = new Uint8Array(n);
  let x0 = width;
  let y0 = height;
  let x1 = 0;
  let y1 = 0;
  for (const i of best) {
    mask[i] = 1;
    const x = i % width;
    const y = (i - x) / width;
    x0 = Math.min(x0, x);
    x1 = Math.max(x1, x + 1);
    y0 = Math.min(y0, y);
    y1 = Math.max(y1, y + 1);
  }
  const m = Math.round(margin * Math.max(x1 - x0, y1 - y0));
  x0 = Math.max(0, x0 - m);
  y0 = Math.max(0, y0 - m);
  return { mask, box: { x: x0, y: y0, width: Math.min(width, x1 + m) - x0, height: Math.min(height, y1 + m) - y0 } };
}

function within(mask: Uint8Array, width: number, box: DepthRegion['box']): Uint8Array {
  return mask.map((v, i) => {
    const x = i % width;
    const y = (i - x) / width;
    return v && x >= box.x && x < box.x + box.width && y >= box.y && y < box.y + box.height ? 1 : 0;
  });
}

/**
 * The part to look at again: the near side of `values <= to`. When that still covers most of the picture (the ground runs from the far
 * distance right up to the subject), it is split again, so the cut-out closes in on the subject.
 */
export function passRegion(d: Float32Array, width: number, height: number, to = Infinity): { region: DepthRegion | null; from: number } {
  let from = splitDepth(to === Infinity ? d : d.filter((v) => v <= to));
  let region = depthRegion(d, width, height, from, to);
  const subject = region?.mask;
  for (let i = 0; i < 2 && to === Infinity && region && region.box.width * region.box.height > 0.45 * width * height; i++) {
    const next = splitDepth(d.filter((v) => v > from));
    const closer = depthRegion(d, width, height, next, to, 0.2);
    if (!closer) break;
    from = next;
    // Cut closer, but merge over the whole subject inside the cut: a mask ending at an inner depth line would leave a step there.
    region = { box: closer.box, mask: within(subject!, width, closer.box) };
  }
  return { region, from };
}

/**
 * Take the steps out of a half-precision answer. The large model's output is rounded to 16 bit floats, which leaves a close face as a
 * staircase that shows as rings when lit. Each value is smoothed with its neighbours but held within half a step of what the model said,
 * so nothing moves further than the rounding did. In place.
 */
export function smoothHalfSteps(d: Float32Array, width: number, height: number, rounds = 8): Float32Array {
  const half = new Float32Array(d.length);
  for (let i = 0; i < d.length; i++) {
    const v = Math.abs(d[i]);
    half[i] = v > 0 && Number.isFinite(v) ? 2 ** (Math.max(-14, Math.floor(Math.log2(v))) - 11) : 0;
  }
  const said = d.slice();
  for (let round = 0; round < rounds; round++) {
    const soft = boxBlur(d, width, height, round < rounds / 2 ? 4 : 2);
    for (let i = 0; i < d.length; i++) d[i] = Math.min(said[i] + half[i], Math.max(said[i] - half[i], soft[i]));
  }
  return d;
}

/** Mean over a (2r+1) square, edges repeated. */
function boxBlur(src: Float32Array, width: number, height: number, r: number): Float32Array {
  const pass = (from: Float32Array, along: number, across: number, step: number, line: number) => {
    const out = new Float32Array(from.length);
    for (let a = 0; a < across; a++) {
      const base = a * line;
      const at = (i: number) => from[base + Math.max(0, Math.min(along - 1, i)) * step];
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += at(i);
      for (let i = 0; i < along; i++) {
        out[base + i * step] = sum / (2 * r + 1);
        sum += at(i + r + 1) - at(i - r);
      }
    }
    return out;
  };
  return pass(pass(src, width, height, 1, width), height, width, width, 1);
}

/**
 * Put the cut-out's answer (`crop`, `cw x ch`, covering `region.box`) into `base`. The model's answers differ in scale and offset, so the
 * cut-out is first fitted to what the base already says inside the region. The change fades in from the region's edge (nothing outside it
 * moves) and from the box's own cut edges.
 */
export function mergeRegion(base: Float32Array, width: number, height: number, crop: Float32Array, cw: number, ch: number, region: DepthRegion): Float32Array {
  const { box, mask } = region;
  const c = resizeChannels(crop, cw, ch, box.width, box.height, 1);
  // least squares base = s * crop + t over the region, once more without the worst tenth (edges the two answers disagree on)
  let s = 1;
  let t = 0;
  let limit = Infinity;
  for (let round = 0; round < 2; round++) {
    let n = 0;
    let sx = 0;
    let sy = 0;
    let sxx = 0;
    let sxy = 0;
    const errs: number[] = [];
    for (let y = 0; y < box.height; y++) {
      for (let x = 0; x < box.width; x++) {
        const i = (box.y + y) * width + box.x + x;
        if (!mask[i]) continue;
        const a = c[y * box.width + x];
        const b = base[i];
        if (Math.abs(s * a + t - b) > limit) continue;
        sx += a;
        sy += b;
        sxx += a * a;
        sxy += a * b;
        n++;
      }
    }
    const det = n * sxx - sx * sx;
    if (n < 16 || det <= 1e-12) return base;
    s = (n * sxy - sx * sy) / det;
    t = (sy - s * sx) / n;
    if (!(s > 0)) return base; // the two answers disagree altogether: keep the base
    if (round === 0) {
      for (let y = 0; y < box.height; y += 3) for (let x = 0; x < box.width; x += 3) {
        const i = (box.y + y) * width + box.x + x;
        if (mask[i]) errs.push(Math.abs(s * c[y * box.width + x] + t - base[i]));
      }
      errs.sort((p, q) => p - q);
      limit = errs[Math.floor(errs.length * 0.9)] ?? Infinity;
    }
  }
  const r = Math.max(1, Math.round(0.015 * Math.max(box.width, box.height)));
  const soft = boxBlur(Float32Array.from(mask), width, height, r);
  const out = base.slice();
  const fade = Math.max(4 * r, 0.1 * Math.min(box.width, box.height));
  const edge = (p: number, len: number, openStart: boolean, openEnd: boolean) => Math.min(1, openStart ? (p + 0.5) / fade : 1, openEnd ? (len - p - 0.5) / fade : 1);
  for (let y = 0; y < box.height; y++) {
    const wy = edge(y, box.height, box.y > 0, box.y + box.height < height);
    for (let x = 0; x < box.width; x++) {
      const i = (box.y + y) * width + box.x + x;
      if (!mask[i]) continue;
      // blurred mask is 0.5 on a straight edge of the region and 1 well inside it
      const w = Math.min(1, Math.max(0, 2 * soft[i] - 1)) * wy * edge(x, box.width, box.x > 0, box.x + box.width < width);
      if (w > 0) out[i] += w * (s * c[y * box.width + x] + t - base[i]);
    }
  }
  return out;
}

/** Where the near subject starts, in the finished 0..1 depth (white = near): a low percentile of the near region. Null without one. */
export function nearStart(d: Float32Array, width: number, height: number): number | null {
  const { region } = passRegion(d, width, height);
  if (!region) return null;
  const v: number[] = [];
  for (let i = 0; i < d.length; i += 3) if (region.mask[i]) v.push(d[i]);
  v.sort((a, b) => a - b);
  return v.length ? v[Math.floor(v.length * 0.05)] : null;
}

/**
 * "Near range": give everything from `from` upwards more of 0..1 (up to 60% at amount 1) and squeeze what is behind into the rest.
 * One rising curve, so nothing changes order and there are no seams. In place.
 */
export function nearCurve(d: Float32Array, from: number, amount: number): Float32Array {
  const have = 1 - from;
  if (!(amount > 0) || !(from > 0) || have <= 0 || have >= 0.6) return d;
  const share = have + (0.6 - have) * Math.min(1, amount);
  const knee = 1 - share;
  for (let i = 0; i < d.length; i++) d[i] = d[i] < from ? (d[i] * knee) / from : knee + ((d[i] - from) * share) / have;
  return d;
}
