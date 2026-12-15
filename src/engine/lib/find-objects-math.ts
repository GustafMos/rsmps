/**
 * The maths of Object Detection, pure and tested without a model: the 80 everyday names, reading the shapes model's answer (boxes, class
 * logits, masks) into things with outlines, and the picking rules (How sure, Look for, Smallest size, At most, duplicates).
 */
import type { FindObjectsOptions, FoundObject } from './find-objects-bridge';
import { packShape, SHAPE_MAX } from './region-shape';

/** COCO category ids 0..90 as the model's class columns use them; '' = a gap the model never answers with. */
export const COCO_NAMES: readonly string[] = [
  '', 'person', 'bicycle', 'car', 'motorcycle', 'airplane', 'bus', 'train', 'truck', 'boat', 'traffic light', 'fire hydrant', '', 'stop sign',
  'parking meter', 'bench', 'bird', 'cat', 'dog', 'horse', 'sheep', 'cow', 'elephant', 'bear', 'zebra', 'giraffe', '', 'backpack', 'umbrella', '', '',
  'handbag', 'tie', 'suitcase', 'frisbee', 'skis', 'snowboard', 'sports ball', 'kite', 'baseball bat', 'baseball glove', 'skateboard', 'surfboard',
  'tennis racket', 'bottle', '', 'wine glass', 'cup', 'fork', 'knife', 'spoon', 'bowl', 'banana', 'apple', 'sandwich', 'orange', 'broccoli', 'carrot',
  'hot dog', 'pizza', 'donut', 'cake', 'chair', 'couch', 'potted plant', 'bed', '', 'dining table', '', '', 'toilet', '', 'tv', 'laptop', 'mouse',
  'remote', 'keyboard', 'cell phone', 'microwave', 'oven', 'toaster', 'sink', 'refrigerator', '', 'book', 'clock', 'vase', 'scissors', 'teddy bear',
  'hair drier', 'toothbrush',
];

/** The 80 names, for the "Look for" tap list. */
export const KNOWN_NAMES: readonly string[] = COCO_NAMES.filter(Boolean);

/** "Person, Bowls" -> ['person', 'bowl']. */
export function parseLookFor(text: string): string[] {
  return text
    .split(/[,;\n]/)
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean)
    .map((s) => (s.length > 3 && s.endsWith('s') && !KNOWN_NAMES.includes(s) ? s.slice(0, -1) : s));
}

export const sigmoid = (x: number): number => 1 / (1 + Math.exp(-x));

const area = (b: readonly number[]) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);

export function iou(a: readonly number[], b: readonly number[]): number {
  const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]);
  const h = Math.min(a[3], b[3]) - Math.max(a[1], b[1]);
  if (w <= 0 || h <= 0) return 0;
  const i = w * h;
  return i / (area(a) + area(b) - i);
}

/** Keep the things that pass the settings, best first: score, name, size, near-duplicates (overlap above 0.8, same name) dropped, at most `max`. */
export function pickObjects(found: FoundObject[], o: Pick<FindObjectsOptions, 'sure' | 'max' | 'minArea' | 'lookFor'>): FoundObject[] {
  const want = new Set(o.lookFor);
  const sorted = found
    .filter((f) => f.score >= o.sure && area(f.box) >= o.minArea && (want.size === 0 || want.has(f.label)))
    .sort((a, b) => b.score - a.score);
  const out: FoundObject[] = [];
  for (const f of sorted) {
    if (out.length >= o.max) break;
    if (out.some((k) => k.label === f.label && iou(k.box, f.box) > 0.8)) continue;
    out.push(f);
  }
  return out;
}

/** Squeeze an RGBA picture to a `size` x `size` square and make the model's input: planar RGB, (v / 255 - mean) / std. Bilinear. */
export function preprocessSquare(rgba: Uint8ClampedArray, w: number, h: number, size: number, mean: readonly number[], std: readonly number[]): Float32Array {
  const out = new Float32Array(3 * size * size);
  const plane = size * size;
  for (let y = 0; y < size; y++) {
    const sy = Math.min(h - 1, Math.max(0, ((y + 0.5) * h) / size - 0.5));
    const y0 = Math.floor(sy), y1 = Math.min(h - 1, y0 + 1), fy = sy - y0;
    for (let x = 0; x < size; x++) {
      const sx = Math.min(w - 1, Math.max(0, ((x + 0.5) * w) / size - 0.5));
      const x0 = Math.floor(sx), x1 = Math.min(w - 1, x0 + 1), fx = sx - x0;
      for (let c = 0; c < 3; c++) {
        const a = rgba[(y0 * w + x0) * 4 + c] * (1 - fx) + rgba[(y0 * w + x1) * 4 + c] * fx;
        const b = rgba[(y1 * w + x0) * 4 + c] * (1 - fx) + rgba[(y1 * w + x1) * 4 + c] * fx;
        out[c * plane + y * size + x] = ((a * (1 - fy) + b * fy) / 255 - mean[c]) / std[c];
      }
    }
  }
  return out;
}

/** One thing's outline: the mask logits (a `side` x `side` grid over the whole picture) cut to its box, as at most 64 x 64 yes/no cells. */
export function shapeFromLogits(logits: ArrayLike<number>, side: number, box: readonly number[]) {
  const bx0 = box[0] * side, by0 = box[1] * side;
  const bw = Math.max(1e-6, (box[2] - box[0]) * side), bh = Math.max(1e-6, (box[3] - box[1]) * side);
  const w = Math.max(1, Math.min(SHAPE_MAX, Math.round(bw)));
  const h = Math.max(1, Math.min(SHAPE_MAX, Math.round(bh)));
  const cells = new Uint8Array(w * h);
  for (let cy = 0; cy < h; cy++) {
    const gy = Math.min(side - 1, Math.max(0, Math.floor(by0 + ((cy + 0.5) / h) * bh)));
    for (let cx = 0; cx < w; cx++) {
      const gx = Math.min(side - 1, Math.max(0, Math.floor(bx0 + ((cx + 0.5) / w) * bw)));
      if (logits[gy * side + gx] > 0) cells[cy * w + cx] = 1;
    }
  }
  return packShape(cells, w, h);
}

export interface SegAnswer {
  /** [N, 4]: cx cy w h, 0..1. */
  dets: ArrayLike<number>;
  /** [N, classes]: logits. */
  labels: ArrayLike<number>;
  /** [N, side, side]: logits. */
  masks: Float32Array;
  n: number;
  classes: number;
  side: number;
}

/** Read the shapes model's answer into things (score = sigmoid of the best class; boxes to corners; each mask cut to its box). Unpicked: see `pickObjects`. */
export function decodeSeg(a: SegAnswer, minScore = 0.05): FoundObject[] {
  const out: FoundObject[] = [];
  for (let i = 0; i < a.n; i++) {
    let best = -1, bestV = -Infinity;
    for (let c = 0; c < a.classes; c++) {
      const v = a.labels[i * a.classes + c];
      if (v > bestV && COCO_NAMES[c]) {
        bestV = v;
        best = c;
      }
    }
    if (best < 0) continue;
    const score = sigmoid(bestV);
    if (score < minScore) continue;
    const cx = a.dets[i * 4], cy = a.dets[i * 4 + 1], w = a.dets[i * 4 + 2], h = a.dets[i * 4 + 3];
    const box: [number, number, number, number] = [Math.max(0, cx - w / 2), Math.max(0, cy - h / 2), Math.min(1, cx + w / 2), Math.min(1, cy + h / 2)];
    if (!(box[2] > box[0] && box[3] > box[1])) continue;
    const shape = shapeFromLogits(a.masks.subarray(i * a.side * a.side, (i + 1) * a.side * a.side), a.side, box);
    out.push({ label: COCO_NAMES[best], score, box, ...(shape ? { shape } : {}) });
  }
  return out;
}
