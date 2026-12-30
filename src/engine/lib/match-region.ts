/**
 * Match Cut's "Custom region" search (pure; the model comes in as `FeatureModel`). The drawn region of the reference picture is read at
 * several sizes and angles into small grids of image features (one per 14 x 14 patch); each is slid over the feature grid of every other
 * picture, and the window with the highest cosine similarity gives the pattern's centre, size, angle and score.
 */
import type { Match } from './match-find';

/** One model patch, pixels. */
export const PATCH = 14;
/** Long side of a picture as the model looks at it (37 patches). */
export const CANDIDATE_LONG = 518;
/** Patches of surroundings read around the region, so plain background cells in it can be told from the pattern. */
const MARGIN = 2;
/** Pattern long sides looked for, in patches. */
export const SCALES = [3, 4, 5, 6, 7, 8.5, 10, 12, 14, 17, 20, 24, 29] as const;
/** Turns looked for with Level on, degrees (0 first). */
export const ANGLES = [0, -30, -15, 15, 30] as const;

/** A grid of feature vectors: `data[(y * w + x) * dim + k]`. */
export interface FeatureMap {
  data: Float32Array;
  w: number;
  h: number;
  dim: number;
}

export interface FeatureModel {
  /** `pixels`: normalised picture, planes [3, height, width], both sides multiples of `PATCH`. */
  features(pixels: Float32Array, width: number, height: number): Promise<FeatureMap>;
}

export interface Picture {
  /** Straight sRGB RGBA. */
  rgba: ArrayLike<number>;
  width: number;
  height: number;
}

/** A box in pixels of a picture. */
export interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

const MEAN = [0.485, 0.456, 0.406];
const STD = [0.229, 0.224, 0.225];

/** A picture's size as the model takes it: long side about `long`, both sides whole patches. */
export function inputSize(width: number, height: number, long = CANDIDATE_LONG): [number, number] {
  const k = long / Math.max(width, height);
  const side = (v: number) => Math.max(4, Math.round((v * k) / PATCH)) * PATCH;
  return [side(width), side(height)];
}

/**
 * The model's input: `box` of the picture, turned clockwise by `angle` about its centre, resampled to `outW` x `outH` (averaging when it
 * shrinks). Outside the picture the edge pixels repeat.
 */
export function modelPixels(pic: Picture, box: Box, angle: number, outW: number, outH: number): Float32Array {
  const { rgba, width, height } = pic;
  const out = new Float32Array(3 * outW * outH);
  const kx = box.w / outW;
  const ky = box.h / outH;
  const n = Math.max(1, Math.min(4, Math.ceil(Math.max(kx, ky) - 0.25)));
  const cx = box.x + box.w / 2;
  const cy = box.y + box.h / 2;
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  const sum = [0, 0, 0];
  for (let y = 0; y < outH; y++)
    for (let x = 0; x < outW; x++) {
      sum[0] = sum[1] = sum[2] = 0;
      for (let j = 0; j < n; j++)
        for (let i = 0; i < n; i++) {
          const dx = (x + (i + 0.5) / n) * kx - box.w / 2;
          const dy = (y + (j + 0.5) / n) * ky - box.h / 2;
          const px = Math.min(width - 1, Math.max(0, cx + c * dx + s * dy - 0.5));
          const py = Math.min(height - 1, Math.max(0, cy - s * dx + c * dy - 0.5));
          const x0 = px | 0;
          const y0 = py | 0;
          const fx = px - x0;
          const fy = py - y0;
          const a = (y0 * width + x0) * 4;
          const b = (y0 * width + Math.min(width - 1, x0 + 1)) * 4;
          const d = Math.min(height - 1, y0 + 1) * width;
          const e = (d + x0) * 4;
          const f = (d + Math.min(width - 1, x0 + 1)) * 4;
          for (let k = 0; k < 3; k++) sum[k] += (rgba[a + k] * (1 - fx) + rgba[b + k] * fx) * (1 - fy) + (rgba[e + k] * (1 - fx) + rgba[f + k] * fx) * fy;
        }
      for (let k = 0; k < 3; k++) out[k * outW * outH + y * outW + x] = (sum[k] / (255 * n * n) - MEAN[k]) / STD[k];
    }
  return out;
}

/** The average feature of a grid. */
export function meanFeature(map: FeatureMap): Float32Array {
  const mean = new Float32Array(map.dim);
  const n = map.w * map.h;
  for (let i = 0; i < n; i++) for (let k = 0; k < map.dim; k++) mean[k] += map.data[i * map.dim + k] / n;
  return mean;
}

/** Every vector with `mean` taken away (what all of the picture shares says nothing about where the pattern is), at length 1. */
export function centred(map: FeatureMap, mean: Float32Array = meanFeature(map)): FeatureMap {
  const { dim } = map;
  const data = new Float32Array(map.data.length);
  for (let o = 0; o < data.length; o += dim) {
    let len = 0;
    for (let k = 0; k < dim; k++) {
      const v = map.data[o + k] - mean[k];
      data[o + k] = v;
      len += v * v;
    }
    const inv = len > 1e-12 ? 1 / Math.sqrt(len) : 0;
    for (let k = 0; k < dim; k++) data[o + k] *= inv;
  }
  return { data, w: map.w, h: map.h, dim };
}

function dot(a: Float32Array, ao: number, b: Float32Array, bo: number, dim: number): number {
  let s = 0;
  let k = 0;
  // four at a time: this is where a search spends its time
  for (; k + 3 < dim; k += 4) s += a[ao + k] * b[bo + k] + a[ao + k + 1] * b[bo + k + 1] + a[ao + k + 2] * b[bo + k + 2] + a[ao + k + 3] * b[bo + k + 3];
  for (; k < dim; k++) s += a[ao + k] * b[bo + k];
  return s;
}

export interface Template {
  /** Size of the window, patches. */
  tw: number;
  th: number;
  /** Index into `SCALES`. */
  scale: number;
  /** Radians, clockwise. */
  angle: number;
  /** A turned window is the box around the turned region: size of the region = size of the window times this. */
  shrink: number;
  /** The cells compared: place in the window, weight (they add up to 1) and vector. */
  cells: { x: number; y: number; weight: number; at: number }[];
  data: Float32Array;
  dim: number;
}

/** Most cells compared per window (a big window is sampled evenly). */
const MAX_CELLS = 64;

/**
 * A template from the feature grid of a crop that has `margin` patches of surroundings around a `tw` x `th` window. A cell that looks
 * like the surroundings (background inside the drawn box) counts little; what only the inside has counts most.
 */
export function makeTemplate(map: FeatureMap, tw: number, th: number, margin: number, scale: number, angle: number, shrink = 1): Template {
  const { dim } = map;
  const outside: number[] = [];
  for (let y = 0; y < map.h; y++)
    for (let x = 0; x < map.w; x++) if (x < margin || y < margin || x >= margin + tw || y >= margin + th) outside.push((y * map.w + x) * dim);
  const step = Math.max(1, Math.sqrt((tw * th) / MAX_CELLS));
  const cells: Template['cells'] = [];
  let total = 0;
  for (let fy = step / 2 - 0.5; fy < th - 0.5 + 1e-6; fy += step)
    for (let fx = step / 2 - 0.5; fx < tw - 0.5 + 1e-6; fx += step) {
      const x = Math.min(tw - 1, Math.max(0, Math.round(fx)));
      const y = Math.min(th - 1, Math.max(0, Math.round(fy)));
      const at = ((y + margin) * map.w + x + margin) * dim;
      let like = 0;
      for (const o of outside) like = Math.max(like, dot(map.data, at, map.data, o, dim));
      const weight = Math.max(0.02, 1 - like) ** 2;
      total += weight;
      cells.push({ x, y, weight, at });
    }
  for (const c of cells) c.weight /= total;
  return { tw, th, scale, angle, shrink, cells, data: map.data, dim };
}

/** Window size in patches of a region `aspect` (width / height) wide, its long side `k` patches. */
export function windowSize(aspect: number, k: number): [number, number] {
  const tw = aspect >= 1 ? k : k * aspect;
  const th = aspect >= 1 ? k / aspect : k;
  return [Math.max(2, Math.round(tw)), Math.max(2, Math.round(th))];
}

export interface RegionTemplates {
  /** Level, one per size. */
  level: Template[];
  /** The region turned by `ANGLES[angle]` at the size of `level[i]`, made when first asked for. Empty when Process does not level. */
  turned(i: number): Promise<Template[]>;
  /** The reference picture's average feature. */
  mean: Float32Array;
}

/** Read the drawn region at every size (and, with `turns`, later at the angles) into templates. Once per Process. */
export async function buildTemplates(model: FeatureModel, reference: Picture, region: Box, turns: boolean, pause: () => Promise<void> = async () => {}): Promise<RegionTemplates> {
  const [w, h] = inputSize(reference.width, reference.height);
  const all = await model.features(modelPixels(reference, { x: 0, y: 0, w: reference.width, h: reference.height }, 0, w, h), w, h);
  const mean = meanFeature(all);
  const read = async (k: number, deg: number): Promise<Template> => {
    const angle = (deg * Math.PI) / 180;
    const c = Math.abs(Math.cos(angle));
    const s = Math.abs(Math.sin(angle));
    // the box around the turned region
    const bw = region.w * c + region.h * s;
    const bh = region.w * s + region.h * c;
    const [tw, th] = windowSize(bw / Math.max(1, bh), (SCALES[k] * Math.max(bw, bh)) / Math.max(region.w, region.h));
    await pause();
    const gw = tw + 2 * MARGIN;
    const gh = th + 2 * MARGIN;
    const px = bw / tw;
    const py = bh / th;
    const box = { x: region.x + region.w / 2 - (gw * px) / 2, y: region.y + region.h / 2 - (gh * py) / 2, w: gw * px, h: gh * py };
    const map = await model.features(modelPixels(reference, box, angle, gw * PATCH, gh * PATCH), gw * PATCH, gh * PATCH);
    return makeTemplate(centred(map, mean), tw, th, MARGIN, k, angle, Math.sqrt((region.w * region.h) / (bw * bh)));
  };
  const level: Template[] = [];
  const sizes = new Set<string>();
  const aspect = region.w / Math.max(1, region.h);
  for (let k = 0; k < SCALES.length; k++) {
    const key = windowSize(aspect, SCALES[k]).join('x');
    if (sizes.has(key)) continue;
    sizes.add(key);
    level.push(await read(k, 0));
  }
  const made = new Map<number, Template[]>();
  return {
    level,
    mean,
    async turned(i) {
      if (!turns) return [];
      let list = made.get(i);
      if (!list) {
        list = [];
        for (const deg of ANGLES.slice(1)) list.push(await read(level[i].scale, deg));
        made.set(i, list);
      }
      return list;
    },
  };
}

export interface Hit {
  /** Window centre, patches. */
  x: number;
  y: number;
  score: number;
}

/** The best place of one template on a picture's centred grid. A window may hang a quarter over the edge. Null when it cannot fit. */
export function searchTemplate(map: FeatureMap, t: Template): Hit | null {
  const { dim } = t;
  const overX = Math.floor(t.tw / 4);
  const overY = Math.floor(t.th / 4);
  const x0 = -overX;
  const y0 = -overY;
  const nx = map.w - t.tw + 2 * overX + 1;
  const ny = map.h - t.th + 2 * overY + 1;
  if (nx < 1 || ny < 1) return null;
  const scores = new Float32Array(nx * ny).fill(-2);
  // Each template cell against each patch once: windows then only add up.
  const sim = new Float32Array(t.cells.length * map.w * map.h);
  t.cells.forEach((c, i) => {
    for (let p = 0; p < map.w * map.h; p++) sim[i * map.w * map.h + p] = dot(t.data, c.at, map.data, p * dim, dim);
  });
  let best = -1;
  for (let j = 0; j < ny; j++)
    for (let i = 0; i < nx; i++) {
      let sum = 0;
      let seen = 0;
      for (let n = 0; n < t.cells.length; n++) {
        const c = t.cells[n];
        const x = x0 + i + c.x;
        const y = y0 + j + c.y;
        if (x < 0 || y < 0 || x >= map.w || y >= map.h) continue;
        sum += c.weight * sim[n * map.w * map.h + y * map.w + x];
        seen += c.weight;
      }
      if (seen < 0.7) continue;
      // what hangs outside counts as half a match, so a cut-off window never beats a whole one of the same quality
      const at = j * nx + i;
      scores[at] = (sum / seen) * (0.5 + 0.5 * seen);
      if (best < 0 || scores[at] > scores[best]) best = at;
    }
  if (best < 0) return null;
  const bx = best % nx;
  const by = (best / nx) | 0;
  const near = (i: number, j: number) => (i < 0 || j < 0 || i >= nx || j >= ny ? -2 : scores[j * nx + i]);
  return {
    x: x0 + bx + vertex(near(bx - 1, by), scores[best], near(bx + 1, by)) + t.tw / 2,
    y: y0 + by + vertex(near(bx, by - 1), scores[best], near(bx, by + 1)) + t.th / 2,
    score: scores[best],
  };
}

/** Where a parabola through three neighbouring scores peaks, -0.5..0.5 from the middle one. */
export function vertex(a: number, b: number, c: number): number {
  const d = a - 2 * b + c;
  if (a <= -2 || c <= -2 || d >= -1e-9) return 0;
  return Math.max(-0.5, Math.min(0.5, (0.5 * (a - c)) / d));
}

/** How alike a window read on its own (with its margin, as a template is) and a template are, cell by cell. */
export function compareWindow(t: Template, window: FeatureMap): number {
  let sum = 0;
  for (const c of t.cells) sum += c.weight * dot(t.data, c.at, window.data, ((c.y + MARGIN) * window.w + c.x + MARGIN) * t.dim, t.dim);
  return sum;
}

/** Sizes tried around a found window. */
const REFINE = [0.85, 1, 1.12, 1.25, 1.4];

/**
 * The size more exactly. Sliding a window over the whole picture favours small ones (less background to disagree with), so the place
 * found is read again on its own at a few sizes, each like a template, and compared cell by cell. Returns the factor for the size.
 */
export async function refineSize(model: FeatureModel, templates: RegionTemplates, t: Template, picture: Picture, centre: [number, number], window: [number, number]): Promise<number> {
  const gw = t.tw + 2 * MARGIN;
  const gh = t.th + 2 * MARGIN;
  const scores: number[] = [];
  for (const f of REFINE) {
    const w = window[0] * f * (gw / t.tw);
    const h = window[1] * f * (gh / t.th);
    const box = { x: centre[0] - w / 2, y: centre[1] - h / 2, w, h };
    const map = await model.features(modelPixels(picture, box, 0, gw * PATCH, gh * PATCH), gw * PATCH, gh * PATCH);
    scores.push(compareWindow(t, centred(map, templates.mean)));
  }
  const i = scores.indexOf(Math.max(...scores));
  const shift = i > 0 && i < scores.length - 1 ? vertex(scores[i - 1], scores[i], scores[i + 1]) : 0;
  const step = shift < 0 ? REFINE[i] / REFINE[i - 1] : shift > 0 ? REFINE[i + 1] / REFINE[i] : 1;
  return REFINE[i] * Math.pow(step, Math.abs(shift));
}

/**
 * The most similar place on a picture (`map` as the model gave it; `width` x `height` the picture's own shape). All sizes are tried level,
 * then the turns around the best two sizes.
 */
export async function findRegion(
  templates: RegionTemplates,
  map: FeatureMap,
  width: number,
  height: number,
  pause: () => Promise<void> = async () => {},
  /** With the picture itself and the model, the size is measured again where the pattern was found. */
  closer?: { model: FeatureModel; picture: Picture },
): Promise<Match | null> {
  const grid = centred(map);
  const level = templates.level;
  const first: (Hit | null)[] = [];
  for (const t of level) {
    await pause();
    first.push(searchTemplate(grid, t));
  }
  const order = first.map((_, i) => i).filter((i) => first[i]).sort((a, b) => first[b]!.score - first[a]!.score);
  if (!order.length) return null;
  let best = { t: level[order[0]], hit: first[order[0]]! };
  const near = new Set<number>();
  for (const i of order.slice(0, 2)) for (const d of [-1, 0, 1]) if (level[i + d]) near.add(i + d);
  for (const i of near)
    for (const t of await templates.turned(i)) {
      await pause();
      const hit = searchTemplate(grid, t);
      if (hit && hit.score > best.hit.score) best = { t, hit };
    }
  const { t, hit } = best;
  // size between two looked-at ones
  const i = level.findIndex((o) => o.scale === t.scale);
  const shift = vertex(first[i - 1]?.score ?? -2, first[i]?.score ?? -2, first[i + 1]?.score ?? -2);
  const other = level[i + Math.sign(shift)];
  const grow = other ? Math.pow(Math.sqrt((other.tw * other.th) / (level[i].tw * level[i].th)), Math.abs(shift)) : 1;
  let size = Math.sqrt((t.tw / grid.w) * (t.th / grid.h) * (width / height)) * grow;
  if (closer) {
    const { width: pw, height: ph } = closer.picture;
    size *= await refineSize(closer.model, templates, t, closer.picture, [(hit.x / grid.w) * pw, (hit.y / grid.h) * ph], [(t.tw / grid.w) * pw * grow, (t.th / grid.h) * ph * grow]);
  }
  return { cx: hit.x / grid.w, cy: hit.y / grid.h, size: size * t.shrink, angle: t.angle, score: Math.min(1, Math.max(0.01, hit.score)) };
}
