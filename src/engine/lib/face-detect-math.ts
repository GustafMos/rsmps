/**
 * Pure maths for the YuNet face detector (OpenCV Zoo): preparing the picture, decoding the twelve outputs, non-maximum suppression.
 *
 * Measured on the pinned file (face_detection_yunet_2026may.onnx, run with onnxruntime):
 *   input  float32 [1, 3, H, W], BGR channel order, planar, raw 0..255 (no mean / std), H and W multiples of 32.
 *   output per stride s in 8, 16, 32 (cells = (H/s) * (W/s), row-major):
 *     cls_s [1, cells, 1], obj_s [1, cells, 1]  both 0..1 (score = sqrt(cls * obj))
 *     bbox_s [1, cells, 4]  cx = (col + b0) * s, cy = (row + b1) * s, w = exp(b2) * s, h = exp(b3) * s
 *     kps_s [1, cells, 10]  point n = ((col + k[2n]) * s, (row + k[2n+1]) * s), n = 0..4 =
 *                           eye on the picture's left, eye on its right, nose, mouth corner left, mouth corner right
 */
import type { FaceDetection } from './face-detect-bridge';

export const YUNET_STRIDES = [8, 16, 32] as const;

/** Size the model runs at for a picture: long side about `long`, aspect kept, both sides multiples of 32. */
export function yunetSize(width: number, height: number, long: number): { width: number; height: number } {
  const s = long / Math.max(1, Math.max(width, height));
  const r = (v: number) => Math.max(32, Math.round((v * s) / 32) * 32);
  return { width: r(width), height: r(height) };
}

/** Straight RGBA (any size) to the model's input: nearest-neighbour fit to `outW x outH`, BGR planar, 0..255. */
export function rgbaToYunetInput(rgba: ArrayLike<number>, width: number, height: number, outW: number, outH: number): Float32Array {
  const plane = outW * outH;
  const out = new Float32Array(3 * plane);
  for (let y = 0; y < outH; y++) {
    const sy = Math.min(height - 1, Math.floor(((y + 0.5) * height) / outH));
    for (let x = 0; x < outW; x++) {
      const sx = Math.min(width - 1, Math.floor(((x + 0.5) * width) / outW));
      const i = (sy * width + sx) * 4;
      const o = y * outW + x;
      out[o] = rgba[i + 2];
      out[plane + o] = rgba[i + 1];
      out[2 * plane + o] = rgba[i];
    }
  }
  return out;
}

export interface YunetOutputs {
  cls: ArrayLike<number>[];
  obj: ArrayLike<number>[];
  bbox: ArrayLike<number>[];
  kps: ArrayLike<number>[];
}

/** A face in INPUT pixels of the model (before mapping to normalised coordinates). */
export interface RawFace {
  score: number;
  /** x0, y0, x1, y1 */
  box: [number, number, number, number];
  points: [number, number][];
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Every candidate whose score reaches `threshold`, in model input pixels. `outs` holds the three strides in order 8, 16, 32. */
export function decodeYunet(outs: YunetOutputs, inW: number, inH: number, threshold: number): RawFace[] {
  const found: RawFace[] = [];
  YUNET_STRIDES.forEach((s, si) => {
    const cols = Math.floor(inW / s);
    const rows = Math.floor(inH / s);
    const cls = outs.cls[si];
    const obj = outs.obj[si];
    const bb = outs.bbox[si];
    const kp = outs.kps[si];
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const i = r * cols + c;
        const score = Math.sqrt(clamp01(cls[i]) * clamp01(obj[i]));
        if (!(score >= threshold)) continue;
        const cx = (c + bb[i * 4]) * s;
        const cy = (r + bb[i * 4 + 1]) * s;
        const w = Math.exp(bb[i * 4 + 2]) * s;
        const h = Math.exp(bb[i * 4 + 3]) * s;
        const points: [number, number][] = [];
        for (let n = 0; n < 5; n++) points.push([(c + kp[i * 10 + 2 * n]) * s, (r + kp[i * 10 + 2 * n + 1]) * s]);
        found.push({ score, box: [cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2], points });
      }
    }
  });
  return found;
}

export function boxIou(a: readonly number[], b: readonly number[]): number {
  const ix = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const iy = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = ix * iy;
  const union = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - inter;
  return union > 1e-12 ? inter / union : 0;
}

/** Greedy non-maximum suppression: best score first, drop whatever overlaps a kept face by more than `iouMax`. Keeps at most `max`. */
export function nmsFaces(list: RawFace[], iouMax: number, max: number): RawFace[] {
  const sorted = [...list].sort((a, b) => b.score - a.score || a.box[0] - b.box[0] || a.box[1] - b.box[1]);
  const kept: RawFace[] = [];
  for (const f of sorted) {
    if (kept.length >= max) break;
    if (kept.every((k) => boxIou(k.box, f.box) <= iouMax)) kept.push(f);
  }
  return kept;
}

/**
 * Raw faces (model input pixels) to normalised detections, boxes clamped to the frame, ordered left to right (so the index is steady
 * for a face that stays put). `inW x inH` is the size the model ran at.
 */
export function facesToDetections(faces: RawFace[], inW: number, inH: number): FaceDetection[] {
  const c = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
  return faces
    .map((f) => ({
      score: f.score,
      box: [c(f.box[0] / inW), c(f.box[1] / inH), c(f.box[2] / inW), c(f.box[3] / inH)] as [number, number, number, number],
      points: f.points.map(([x, y]) => [c(x / inW), c(y / inH)] as [number, number]),
    }))
    .filter((f) => f.box[2] > f.box[0] && f.box[3] > f.box[1])
    .sort((a, b) => a.box[0] + a.box[2] - (b.box[0] + b.box[2]));
}

/** The whole post-processing: outputs to the final list. */
export function yunetDetections(outs: YunetOutputs, inW: number, inH: number, threshold: number, max: number): FaceDetection[] {
  return facesToDetections(nmsFaces(decodeYunet(outs, inW, inH, threshold), 0.3, Math.max(1, max)), inW, inH);
}
