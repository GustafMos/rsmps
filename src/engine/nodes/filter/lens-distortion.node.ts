import { defineNode } from '../../define';
import type { CameraValue, ImageValue, NodeGpu } from '../../types';

/**
 * Radial lens distortion, one-parameter division model (Fitzgibbon): with positions measured from the centre in units of
 * the half diagonal, a straight-lens point at radius ru lands at radius rd where ru = rd / (1 + k rd²). Negative k is
 * barrel distortion (wide lenses, action cameras), positive k is pincushion (long lenses). The model has an exact inverse,
 * rd = 2 ru / (1 + sqrt(1 - 4 k ru²)), so Distort followed by Undistort with the same amount gives the picture back.
 */
/**
 * Amount (-1..1) to k. Not linear: small amounts stay fine enough to correct a real lens, the top of the range is a full
 * fisheye bulge. Pincushion (below 0) is kept gentler, it folds the picture over itself much sooner.
 */
export const lensK = (amount: number): number => (amount >= 0 ? -amount * (0.5 + 2.5 * amount) : -amount * (0.5 - 0.5 * amount));

/** Looks: a preset sets mode, amount, fill, zoom and outside; choose Custom to set them yourself. */
export const LENS_PRESETS: Record<string, { label: string; mode: 'distort' | 'undistort'; amount: number; fill: boolean; zoom: number; edge: 'clear' | 'repeat' | 'mirror' }> = {
  wide: { label: 'Wide lens', mode: 'distort', amount: 0.3, fill: true, zoom: 1, edge: 'clear' },
  action: { label: 'Action camera', mode: 'distort', amount: 0.5, fill: true, zoom: 1, edge: 'clear' },
  fisheye: { label: 'Fisheye', mode: 'distort', amount: 0.8, fill: true, zoom: 1, edge: 'clear' },
  extreme: { label: 'Extreme fisheye', mode: 'distort', amount: 1, fill: true, zoom: 1, edge: 'clear' },
  peephole: { label: 'Door peephole', mode: 'distort', amount: 1, fill: false, zoom: 1.6, edge: 'clear' },
  tele: { label: 'Pincushion', mode: 'distort', amount: -0.5, fill: true, zoom: 1, edge: 'clear' },
  fixPhone: { label: 'Fix: phone wide lens', mode: 'undistort', amount: 0.15, fill: true, zoom: 1, edge: 'clear' },
  fixAction: { label: 'Fix: action camera', mode: 'undistort', amount: 0.45, fill: true, zoom: 1, edge: 'clear' },
};
const custom = (p: Record<string, unknown>): boolean => p.preset === 'custom' || p.preset === undefined;

/**
 * The bend of a camera (CameraValue.lensK, COLMAP's radial term in focal lengths) in this node's own units (centre = the camera's
 * principal point, radius in half diagonals). To first order the two models agree: r_straight = r_bent / (1 + k r_bent^2).
 * Null when the camera carries no bend.
 */
export function cameraLens(cam: CameraValue | null | undefined, w: number, h: number): { k: number; center: [number, number] } | null {
  const k = cam?.lensK;
  if (!cam || !k || !Number.isFinite(k)) return null;
  const short = Math.min(w, h);
  const f = short / 2 / Math.tan((cam.fov * Math.PI) / 360);
  const half = 0.5 * Math.hypot(w, h);
  const sx = cam.shift?.[0] ?? 0;
  const sy = cam.shift?.[1] ?? 0;
  return { k: k * (half / f) * (half / f), center: [0.5 + (sx * short) / w, 0.5 - (sy * short) / h] };
}

/** Where an output position (centre units) reads the source. `null`: nothing of the source lands there. */
export function lensSource(x: number, y: number, k: number, undistort: boolean): [number, number] | null {
  const r2 = x * x + y * y;
  if (!undistort) {
    const d = 1 + k * r2;
    return d <= 0.02 ? null : [x / d, y / d];
  }
  const disc = 1 - 4 * k * r2;
  if (disc < 0) return null;
  const f = 2 / (1 + Math.sqrt(disc));
  return [x * f, y * f];
}

/**
 * The zoom (1 or less: zoom in) at which no empty edge shows: every point on the border of the output reads inside the
 * source. `cx, cy` is the centre (0..1), `w, h` the picture size.
 */
export function lensFillScale(k: number, undistort: boolean, w: number, h: number, cx = 0.5, cy = 0.5): number {
  const half = 0.5 * Math.hypot(w, h);
  const inside = (s: number): boolean => {
    for (let i = 0; i < 64; i++) {
      const t = i / 16;
      const side = Math.floor(t);
      const f = t - side;
      const u = side === 0 ? f : side === 1 ? 1 : side === 2 ? 1 - f : 0;
      const v = side === 0 ? 0 : side === 1 ? f : side === 2 ? 1 : 1 - f;
      const q = lensSource(((u - cx) * w * s) / half, ((v - cy) * h * s) / half, k, undistort);
      if (!q) return false;
      const su = (q[0] * half) / w + cx;
      const sv = (q[1] * half) / h + cy;
      if (su < -1e-4 || su > 1 + 1e-4 || sv < -1e-4 || sv > 1 + 1e-4) return false;
    }
    return true;
  };
  if (inside(1)) return 1;
  let lo = 0.05;
  let hi = 1;
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (inside(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function bendPass(gpu: NodeGpu, src: ImageValue, k: number, undistort: boolean, center: [number, number], scale: number, edge: number): ImageValue {
  return gpu.pass({
    label: 'lens-distortion',
    size: src,
    textures: { src },
    uniforms: { k, undistort, center, scale, edge },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let half = 0.5 * length(u.size);
  let p = (uv - u.center) * u.size / half * u.scale;
  let r2 = dot(p, p);
  var q = p;
  if (u.undistort > 0.5) {
  let disc = 1.0 - 4.0 * u.k * r2;
  if (disc < 0.0) { return vec4f(0.0); }
  q = p * 2.0 / (1.0 + sqrt(disc));
  } else {
  let d = 1.0 + u.k * r2;
  if (d <= 0.02) { return vec4f(0.0); }
  q = p / d;
  }
  var st = q * half / u.size + u.center;
  if (u.edge < 0.5) {
  // half a pixel of soft edge so the border of the bent picture is not jagged
  let e = min(min(st.x, 1.0 - st.x) * u.size.x, min(st.y, 1.0 - st.y) * u.size.y);
  if (e <= -0.5) { return vec4f(0.0); }
  return textureSampleLevel(src, smp, clamp(st, vec2f(0.0), vec2f(1.0)), 0.0) * clamp(e + 0.5, 0.0, 1.0);
  }
  if (u.edge > 1.5) { st = 1.0 - abs(1.0 - fract(st * 0.5) * 2.0); }
  return textureSampleLevel(src, smp, clamp(st, vec2f(0.0), vec2f(1.0)), 0.0);
}`,
  });
}

export default defineNode({
  id: 'lens-distortion',
  title: 'Lens Distortion',
  category: 'filter',
  description: 'Bends the picture like a lens does (barrel, fisheye or pincushion), or removes that bend from footage so straight lines are straight again.',
  guide: {
    does: 'Bends the picture like a lens does (barrel, fisheye or pincushion), or removes that bend from footage so straight lines are straight again.',
    steps: [
      'Wire a picture into Image.',
      'To match footage: wire the Camera from Camera Tracker into Camera. A 3D picture then gets the same lens bend as the footage; choose Undistort to straighten the footage instead.',
      'Without a Camera, change Look, Mode and Amount until it looks right. Choose Custom to set them yourself.',
      'Wire the Image output into the next effect, or into Output.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['displace-map', 'displace', 'glass'],
  },
  keywords: ['undistort', 'barrel', 'pincushion', 'fisheye', 'fish eye', 'wide angle', 'gopro', 'action camera', 'lens correction', 'straighten', 'bulge', 'warp', 'curvature'],
  inputs: { image: { type: 'image', required: true, label: 'Image' }, camera: { type: 'camera', label: 'Camera (optional)' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    cameraBend: { aka: ['Add the bend', 'Straighten footage'], type: 'enum', default: 'add', options: [{ value: 'add', label: 'Distort' }, { value: 'undo', label: 'Undistort' }], label: 'Camera mode', hint: 'Only used when a Camera is wired in: the Look and Amount below are then ignored. Add the bend for a 3D picture that goes over footage; undo it to straighten the footage itself. A camera with no lens bend leaves the picture alone.' },
    preset: { type: 'enum', default: 'fisheye', options: [...Object.entries(LENS_PRESETS).map(([value, v]) => ({ value, label: v.label })), { value: 'custom', label: 'Custom' }], label: 'Look', hint: 'Ready-made lenses. Choose Custom to set mode, amount and zoom yourself.' },
    mode: { type: 'enum', visibleIf: custom, default: 'distort', options: [{ value: 'distort', label: 'Distort' }, { value: 'undistort', label: 'Undistort' }], label: 'Mode', hint: 'Distort adds the bend of a lens. Undistort removes it: the same amount undoes what Distort did.' },
    amount: { type: 'number', visibleIf: custom, default: 0.5, min: -1, max: 1, step: 0.005, label: 'Amount', hint: 'Above 0: barrel, the bulge of a wide lens; 1 is a full fisheye. Below 0: pincushion. To correct footage, choose Undistort and raise this until straight lines are straight.' },
    center: { type: 'vec2', default: [0.5, 0.5], unit: 'norm', min: 0, max: 1, step: 0.001, label: 'Center', hint: 'The middle of the lens. 0.5, 0.5 is the middle of the picture.' },
    fill: { type: 'bool', visibleIf: custom, default: true, label: 'Auto scale', aka: ['Fill the frame'], hint: 'Zooms in just enough that no empty edge shows.' },
    zoom: { type: 'number', visibleIf: custom, default: 1, min: 0.25, max: 4, step: 0.005, label: 'Zoom' },
    edge: { aka: ['Repeat the edge'], type: 'enum', visibleIf: custom, default: 'clear', options: [{ value: 'clear', label: 'Transparent' }, { value: 'repeat', label: 'Clamp' }, { value: 'mirror', label: 'Mirror' }], label: 'Outside', hint: 'What shows where the bent picture does not reach.' },
  },
  summary: (p) => (LENS_PRESETS[p.preset as string] ? LENS_PRESETS[p.preset as string].label : `${p.mode === 'undistort' ? 'undistort' : 'distort'} ${p.amount}`),
  render(ctx) {
    const p = { ...ctx.params, ...(LENS_PRESETS[ctx.params.preset as string] ?? {}) };
    const src = ctx.in.image;
    if (!src) return { image: src };
    if (ctx.in.camera) {
      const lens = cameraLens(ctx.in.camera, src.width, src.height);
      if (!lens) return { image: src };
      return { image: bendPass(ctx.gpu, src, lens.k, p.cameraBend === 'undo', lens.center, 1, 0) };
    }
    if (Math.abs(p.amount) < 1e-4 && Math.abs(p.zoom - 1) < 1e-4) return { image: src };
    const k = lensK(p.amount);
    const undistort = p.mode === 'undistort';
    const c = p.center as [number, number];
    const fit = p.fill ? lensFillScale(k, undistort, src.width, src.height, c[0], c[1]) : 1;
    return { image: bendPass(ctx.gpu, src, k, undistort, c, fit / p.zoom, p.edge === 'clear' ? 0 : p.edge === 'repeat' ? 1 : 2) };
  },
});
