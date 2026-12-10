/**
 * Animal pose helpers (pure): the 17 point names (AP-10K order), the bones for drawing, which COCO classes count as animals, the crop the
 * skeleton model expects (mirrors scripts/animal-pose/train.py `crop_matrix` / `to_input` / `decode`), and a smoother that follows each animal.
 */
import { OneEuro, smoothingParams } from './body-pose';
import type { AnimalFound, AnimalKind } from './animal-pose-bridge';
import type { Region } from '../types';

export const ANIMAL_POINTS = [
  'left eye', 'right eye', 'nose', 'neck', 'root of tail',
  'left shoulder', 'left elbow', 'left front paw',
  'right shoulder', 'right elbow', 'right front paw',
  'left hip', 'left knee', 'left back paw',
  'right hip', 'right knee', 'right back paw',
] as const;
export const ANIMAL_POINT_COUNT = ANIMAL_POINTS.length;

/** Pairs of point indices to join (head, spine, four legs). */
export const ANIMAL_BONES: readonly (readonly [number, number])[] = [
  [0, 2], [1, 2], [0, 1], [2, 3], [3, 4],
  [3, 5], [5, 6], [6, 7],
  [3, 8], [8, 9], [9, 10],
  [4, 11], [11, 12], [12, 13],
  [4, 14], [14, 15], [15, 16],
];

/** Which bones belong to which limb colour: 0 head, 1 spine, 2 front legs, 3 back legs. Same order as ANIMAL_BONES. */
export const ANIMAL_BONE_GROUP: readonly number[] = [0, 0, 0, 0, 1, 2, 2, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3];

/** Animal classes of the finder (COCO names) that the node keeps. */
const ANIMAL_CLASSES = ['cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe'] as const;

export function keepClass(name: string, kind: AnimalKind): boolean {
  const n = name.toLowerCase();
  if (kind === 'cat') return n === 'cat';
  if (kind === 'dog') return n === 'dog';
  return (ANIMAL_CLASSES as readonly string[]).includes(n);
}

const PAD = 0.25;
/** Colour of the padding, 0..255 (train.py FILL). */
export const CROP_FILL: readonly [number, number, number] = [124, 116, 104];
export const IMAGENET_MEAN = [0.485, 0.456, 0.406] as const;
export const IMAGENET_STD = [0.229, 0.224, 0.225] as const;

export interface CropRect {
  /** Centre of the crop, in the source picture's pixels. */
  cx: number;
  cy: number;
  /** Side of the square crop, in source pixels (1.25 x the box's longer side). */
  side: number;
}

/** The crop for a box [x0,y0,x1,y1] in pixels: square, centred on the box, side = 1.25 x the longer box side (train.py `crop_matrix`). */
export function cropRect(box: readonly [number, number, number, number]): CropRect {
  const w = box[2] - box[0];
  const h = box[3] - box[1];
  return { cx: box[0] + w / 2, cy: box[1] + h / 2, side: Math.max(1e-3, Math.max(w, h) * (1 + PAD)) };
}

/**
 * The model input: CHW float32, RGB, `(pixel/255 - mean) / std`, the crop resized to size x size with bilinear sampling,
 * grey fill outside the picture. `rgba` is straight RGBA `width x height`.
 */
export function cropToInput(rgba: Uint8ClampedArray, width: number, height: number, crop: CropRect, size: number): Float32Array {
  const out = new Float32Array(3 * size * size);
  const k = crop.side / size; // source pixels per crop pixel
  const x0 = crop.cx - crop.side / 2;
  const y0 = crop.cy - crop.side / 2;
  const plane = size * size;
  // Shrinking a lot: average several taps per crop pixel so thin legs do not alias away.
  const taps = Math.max(1, Math.min(4, Math.round(k)));
  for (let j = 0; j < size; j++) {
    for (let i = 0; i < size; i++) {
      let a0 = 0;
      let a1 = 0;
      let a2 = 0;
      for (let b = 0; b < taps; b++) {
        for (let a = 0; a < taps; a++) {
          const sx = x0 + (i + (a + 0.5) / taps) * k - 0.5;
          const sy = y0 + (j + (b + 0.5) / taps) * k - 0.5;
          if (sx < -0.5 || sy < -0.5 || sx > width - 0.5 || sy > height - 0.5) {
            a0 += CROP_FILL[0]; a1 += CROP_FILL[1]; a2 += CROP_FILL[2];
            continue;
          }
          const fx = Math.max(0, Math.min(width - 1, sx));
          const fy = Math.max(0, Math.min(height - 1, sy));
          const ix = Math.min(width - 2 < 0 ? 0 : width - 2, Math.floor(fx));
          const iy = Math.min(height - 2 < 0 ? 0 : height - 2, Math.floor(fy));
          const tx = fx - ix;
          const ty = fy - iy;
          const ix1 = Math.min(width - 1, ix + 1);
          const iy1 = Math.min(height - 1, iy + 1);
          const o00 = (iy * width + ix) * 4;
          const o10 = (iy * width + ix1) * 4;
          const o01 = (iy1 * width + ix) * 4;
          const o11 = (iy1 * width + ix1) * 4;
          a0 += (rgba[o00] * (1 - tx) + rgba[o10] * tx) * (1 - ty) + (rgba[o01] * (1 - tx) + rgba[o11] * tx) * ty;
          a1 += (rgba[o00 + 1] * (1 - tx) + rgba[o10 + 1] * tx) * (1 - ty) + (rgba[o01 + 1] * (1 - tx) + rgba[o11 + 1] * tx) * ty;
          a2 += (rgba[o00 + 2] * (1 - tx) + rgba[o10 + 2] * tx) * (1 - ty) + (rgba[o01 + 2] * (1 - tx) + rgba[o11 + 2] * tx) * ty;
        }
      }
      const n = taps * taps;
      const o = j * size + i;
      out[o] = (a0 / n / 255 - IMAGENET_MEAN[0]) / IMAGENET_STD[0];
      out[plane + o] = (a1 / n / 255 - IMAGENET_MEAN[1]) / IMAGENET_STD[1];
      out[2 * plane + o] = (a2 / n / 255 - IMAGENET_MEAN[2]) / IMAGENET_STD[2];
    }
  }
  return out;
}

/**
 * Heatmaps [K,H,W] (flat) to points in crop pixels and a peak confidence each (train.py `decode`): the argmax, moved 0.25 of a cell toward the
 * larger neighbour on each axis (not at the border), cell centre = (index + 0.5) x (size / cells).
 */
export function decodeHeatmaps(hm: ArrayLike<number>, K: number, H: number, W: number, size: number): { points: [number, number][]; conf: number[] } {
  const points: [number, number][] = [];
  const conf: number[] = [];
  for (let k = 0; k < K; k++) {
    const base = k * H * W;
    let best = -Infinity;
    let idx = 0;
    for (let i = 0; i < H * W; i++) {
      const v = hm[base + i];
      if (v > best) {
        best = v;
        idx = i;
      }
    }
    const py = Math.floor(idx / W);
    const px = idx % W;
    const at = (yy: number, xx: number) => hm[base + Math.max(0, Math.min(H - 1, yy)) * W + Math.max(0, Math.min(W - 1, xx))];
    const dx = px > 0 && px < W - 1 ? Math.sign(at(py, px + 1) - at(py, px - 1)) : 0;
    const dy = py > 0 && py < H - 1 ? Math.sign(at(py + 1, px) - at(py - 1, px)) : 0;
    points.push([(px + 0.5 + 0.25 * dx) * (size / W), (py + 0.5 + 0.25 * dy) * (size / H)]);
    conf.push(best);
  }
  return { points, conf };
}

/** Crop pixels back to normalised picture coordinates. */
export function cropPointToPicture(p: readonly [number, number], crop: CropRect, size: number, width: number, height: number): [number, number] {
  const k = crop.side / size;
  return [(crop.cx - crop.side / 2 + p[0] * k) / width, (crop.cy - crop.side / 2 + p[1] * k) / height];
}

/** A found animal as a Region (so Track, Region Overlay, Trails, Crop, Stamp... work with it). */
export function animalToRegion(a: AnimalFound, id: number): Region {
  return { id, label: a.label, score: a.score, box: [...a.box], points: a.points.map((p) => [p[0], p[1]] as [number, number]), pointScores: [...a.pointScores] };
}

const centre = (a: AnimalFound): [number, number] => [(a.box[0] + a.box[2]) / 2, (a.box[1] + a.box[3]) / 2];

interface Track {
  id: number;
  centre: [number, number];
  lastSeen: number;
  filters: OneEuro[]; // 17 * 2 points + 4 box edges
}

/**
 * Keeps one filter set per animal (One Euro, same as Body Pose). Animals are matched frame to frame by the nearest box centre, so the first
 * cat stays the first. Time that goes back (or leaps ahead) starts fresh. Ids are stable while an animal is followed.
 */
export function createAnimalSmoother() {
  let tracks: Track[] = [];
  let lastT = -Infinity;
  let nextId = 0;
  const reset = () => {
    tracks = [];
    lastT = -Infinity;
  };
  const apply = (animals: AnimalFound[], tSeconds: number, smoothing: number): { animal: AnimalFound; id: number }[] => {
    const params = smoothingParams(smoothing);
    const dt = tSeconds - lastT;
    if (!(dt > 0) || dt > 1) tracks = [];
    lastT = tSeconds;
    const used = new Set<Track>();
    const out: { track: Track; animal: AnimalFound }[] = [];
    animals.forEach((a) => {
      const c = centre(a);
      let best: Track | null = null;
      let bd = 0.3;
      for (const t of tracks) {
        if (used.has(t)) continue;
        const d = Math.hypot(t.centre[0] - c[0], t.centre[1] - c[1]);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      const track = best ?? { id: nextId++, centre: c, lastSeen: tSeconds, filters: Array.from({ length: ANIMAL_POINT_COUNT * 2 + 4 }, () => new OneEuro()) };
      if (!best) tracks.push(track);
      used.add(track);
      track.centre = c;
      track.lastSeen = tSeconds;
      if (!params) {
        out.push({ track, animal: a });
        return;
      }
      const step = best ? dt : 0;
      const f = track.filters;
      const points = a.points.map((p, i) => [f[i * 2].filter(p[0], step, params), f[i * 2 + 1].filter(p[1], step, params)] as [number, number]);
      const o = ANIMAL_POINT_COUNT * 2;
      const box: [number, number, number, number] = [0, 1, 2, 3].map((i) => f[o + i].filter(a.box[i], step, params)) as [number, number, number, number];
      out.push({ track, animal: { ...a, box, points } });
    });
    tracks = tracks.filter((t) => tSeconds - t.lastSeen < 0.5);
    out.sort((a, b) => a.track.id - b.track.id);
    return out.map((o) => ({ animal: o.animal, id: o.track.id }));
  };
  return { apply, reset };
}

export type AnimalSmoother = ReturnType<typeof createAnimalSmoother>;
