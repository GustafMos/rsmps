/** The Crop node's Shape setting: the rectangle of a chosen aspect ratio inside the box its Top-left and Size give. */
export const CROP_SHAPES = ['free', '9:16', '4:5', '1:1', '16:9'] as const;
export type CropShape = (typeof CROP_SHAPES)[number];

/** Width / height of a shape, or null when the crop is free (or the value is unknown). */
export function shapeRatio(shape: unknown): number | null {
  if (shape === 'free' || !CROP_SHAPES.includes(shape as CropShape)) return null;
  const [a, b] = (shape as string).split(':').map(Number);
  return a / b;
}

/** Nearest even number (video codecs need even sides), never above `max` and never below 1. */
const even = (v: number, max: number) => Math.max(1, Math.min(max - (max % 2), Math.round(v / 2) * 2));

/** The largest rectangle of `ratio` that fits in the whole-pixel box, centred in it. */
export function fitShape(box: { x0: number; y0: number; x1: number; y1: number }, ratio: number): { x0: number; y0: number; x1: number; y1: number } {
  const bw = box.x1 - box.x0;
  const bh = box.y1 - box.y0;
  const wide = bw / bh > ratio;
  const w = wide ? even(bh * ratio, bw) : even(bw, bw);
  const h = wide ? even(bh, bh) : even(bw / ratio, bh);
  const x0 = box.x0 + Math.floor((bw - w) / 2);
  const y0 = box.y0 + Math.floor((bh - h) / 2);
  return { x0, y0, x1: x0 + w, y1: y0 + h };
}

/** The full-size result of a shaped crop set to "1080 px": short side 1080, so 9:16 is 1080 x 1920. */
export function shapeOutputSize(ratio: number): { width: number; height: number } {
  const long = Math.round((1080 * Math.max(ratio, 1 / ratio)) / 2) * 2;
  return ratio < 1 ? { width: 1080, height: long } : { width: long, height: 1080 };
}
