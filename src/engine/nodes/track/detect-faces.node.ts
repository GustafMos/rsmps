import { defineNode } from '../../define';
import { FACE_DETECT_MESSAGES, FACE_DETECT_MODEL, getFaceDetectService, type FaceDetection } from '../../lib/face-detect-bridge';
import { MAX_REGIONS, REGION_WGSL, regionTable } from '../../lib/track-gpu';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../../lib/live-hold';
import { yunetSize } from '../../lib/face-detect-math';
import type { ImageValue, NodeGpu, Region } from '../../types';

/** One finder job at a time per node: live frames never wait for it (lib/live-detect.ts); exports and scrubbing stay exact. */
const trackers = new WeakMap<object, LiveTracker<FaceDetection[]>>();
const trackerFor = (service: object): LiveTracker<FaceDetection[]> => {
  let t = trackers.get(service);
  if (!t) trackers.set(service, (t = createLiveTracker<FaceDetection[]>()));
  return t;
};

/** Area-average the picture down to the size the face model looks at (long side `FACE_DETECT_MODEL.long`, multiples of 32). */
function shrinkForModel(gpu: NodeGpu, src: ImageValue): ImageValue {
  const size = yunetSize(src.width, src.height, FACE_DETECT_MODEL.long);
  const foot = Math.max(src.width / size.width, src.height / size.height);
  return gpu.pass({
    label: 'detect-faces-grid',
    size: { ...size, unit: 1 },
    textures: { src },
    uniforms: { taps: Math.min(8, Math.max(1, Math.ceil(foot))) },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let dims = vec2f(textureDimensions(src));
  let foot = dims / u.size;
  let n = i32(u.taps);
  var acc = vec4f(0.0);
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      let o = (vec2f(f32(i), f32(j)) + 0.5) / u.taps - 0.5;
      acc += textureSampleLevel(src, smp, uv + o * foot / dims, 0.0);
    }
  }
  return acc / (u.taps * u.taps);
}`,
  });
}

/** Five landmark dot colors, in landmark order (the picture's left eye first). */
const DOTS: [number, number, number][] = [
  [0.25, 0.55, 1],
  [1, 0.3, 0.3],
  [0.3, 1, 0.45],
  [1, 0.4, 0.95],
  [1, 0.9, 0.25],
];

/** Faces as rows of a small data texture: row 2..4 = the five points (x, y, x, y), row 5 = ellipse (rx, ry in frame fractions, cos, sin of the tilt). */
function faceTable(gpu: NodeGpu, faces: Region[], aspect: number) {
  const pts = (r: Region, k: number): number[] => {
    const a = r.points?.[k * 2] ?? [0, 0];
    const b = r.points?.[k * 2 + 1] ?? [-9, -9];
    return [a[0], a[1], b[0], b[1]];
  };
  const rows: number[][][] = [0, 1, 2].map((k) => faces.map((r) => pts(r, k)));
  rows.push(
    faces.map((r) => {
      const [x0, y0, x1, y1] = r.box;
      let c = 1;
      let s = 0;
      if (r.points && r.points.length >= 2) {
        const dx = (r.points[1][0] - r.points[0][0]) * aspect;
        const dy = r.points[1][1] - r.points[0][1];
        const len = Math.hypot(dx, dy);
        if (len > 1e-6) {
          c = dx / len;
          s = dy / len;
        }
      }
      // The box is tight on the face; the ellipse is a little larger than the inscribed one so ears-to-chin and the forehead are inside.
      return [(x1 - x0) * 0.56, (y1 - y0) * 0.62, c, s];
    }),
  );
  return regionTable(gpu, faces.map((r) => r.box), rows);
}

export default defineNode({
  id: 'detect-faces',
  title: 'Face Tracker',
  category: 'track',
  description:
    'Finds the faces in a picture or live camera, and tells the nodes after it where each face, eye, nose and mouth is. Wire Faces into Effects On Regions to blur or pixelate faces, Stamp On Regions to put an emoji on them, or Face Warp.',
  keywords: ['face', 'faces', 'detect', 'selfie', 'filter', 'emoji', 'blur face', 'tiktok', 'eyes', 'nose', 'mouth', 'landmarks', 'person', 'people', 'portrait', 'Detect Faces'],
  optionalOutputs: ['mask', 'preview'],
  previewOutput: 'preview',
  guide: {
    does: 'Finds faces in a photo, a video or your live camera. Look at this node to see the boxes and the five dots (eyes, nose, mouth) it found.',
    steps: [
      'Wire a picture, video or camera into Picture. The node shows the picture with a box on every face.',
      'If a face is missed, raise Sensitivity. If it boxes things that are not faces, lower it.',
      'Wire Faces into Effects On Regions (blur or pixelate faces), Stamp On Regions (emoji on faces) or Face Warp.',
      'For a steady box on a moving face, wire Faces through Track first. For a soft oval instead, turn on Face mask and wire it into the Mask socket of any effect.',
    ],
    needs: [{ input: 'image', hint: 'The picture, video or camera to look for faces in.' }],
    seeAlso: ['region-fx', 'region-stamp', 'track', 'region-filter'],
  },
  inputs: { image: { type: 'image', required: true, freshLive: true, label: 'Picture' } },
  outputs: {
    regions: { type: 'regions', label: 'Faces' },
    mask: { type: 'mask', label: 'Face mask', visibleIf: (p) => p.maskOut === true },
    preview: { type: 'image', label: 'Picture with faces', visibleIf: () => false },
  },
  params: {
    sensitivity: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Sensitivity', hint: 'Higher finds more faces (and sometimes things that are not faces). Lower is stricter.' },
    max: { type: 'number', default: 8, min: 1, max: MAX_REGIONS, step: 1, integer: true, label: 'Most faces', hint: 'Keeps the clearest faces only.' },
    maskOut: { type: 'bool', default: false, label: 'Face mask', hint: 'Adds a Face mask output: a soft oval over every face, to use as the Mask of any effect.' },
    feather: { type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, label: 'Feather', hint: 'How soft the edge of the oval is, as a share of the face size.', visibleIf: (p) => p.maskOut === true },
    holdPicture: HOLD_PARAM,
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a picture in to find faces';
    if (!getFaceDetectService()) return FACE_DETECT_MESSAGES.noRuntime;
    return `Looks for up to ${p.max} face${p.max === 1 ? '' : 's'}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const img = ctx.in.image;
    let found: FaceDetection[] = [];
    const service = getFaceDetectService();
    if (service) {
      const threshold = 0.95 - 0.55 * p.sensitivity;
      found = await runHeld(ctx, p.holdPicture, trackerFor(service), ctx.path, img, (pic) => ({
        timeMs: ctx.time.seconds * 1000,
        exact: ctx.quality === 'final',
        signature: `${threshold}|${p.max}|${ctx.inputSignature('image', { ignoreLiveTick: true })}`,
        job: async () => {
          // The picture is shrunk and its read-back started right here, before anything is awaited: the frame may end while the finder works.
          const grid = shrinkForModel(ctx.gpu, pic);
          const readback = ctx.gpu.read(grid, true);
          const [rgba, engine] = await Promise.all([readback, service.open()]); // a readable error here shows on the node
          return engine.detect(rgba, grid.width, grid.height, { threshold, max: p.max });
        },
      }));
    }
    const items: Region[] = found.slice(0, MAX_REGIONS).map((f, i) => ({ id: i, label: 'face', score: f.score, box: f.box, points: f.points }));
    const out: { regions: { kind: 'regions'; items: Region[] }; mask?: unknown; preview?: unknown } = { regions: { kind: 'regions', items } };
    const aspect = img.width / Math.max(1, img.height);
    const table = faceTable(ctx.gpu, items, aspect);

    if (ctx.wants('mask')) {
      out.mask = ctx.gpu.passMask({
        label: 'detect-faces-mask',
        size: img,
        textures: { regs: table },
        uniforms: { n: items.length, feather: p.feather },
        wgsl: /* wgsl */ `
${REGION_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var m = 0.0;
  let count = i32(u.n);
  for (var i = 0; i < count; i++) {
    let b = regBox(i);
    let e = regExtra(i, 3);
    let c = (b.xy + b.zw) * 0.5 * u.size;
    let r = e.xy * u.size;
    let d0 = px - c;
    let d = vec2f(d0.x * e.z + d0.y * e.w, -d0.x * e.w + d0.y * e.z);
    let sd = sdEllipse(d, r);
    let f = max(1.0, u.feather * min(r.x, r.y));
    m = max(m, clamp(0.5 - sd / (2.0 * f), 0.0, 1.0));
  }
  return vec4f(m, m, m, 1.0);
}`,
      });
    }

    if (ctx.wants('preview')) {
      out.preview = ctx.gpu.pass({
        label: 'detect-faces-preview',
        size: img,
        textures: { base: img, regs: table },
        uniforms: { n: items.length, lw: Math.max(2, Math.min(img.width, img.height) * 0.005), dotR: Math.max(3, Math.min(img.width, img.height) * 0.012) },
        wgsl: /* wgsl */ `
${REGION_WGSL}
const DOT = array<vec3f, 5>(${DOTS.map((c) => `vec3f(${c[0]}, ${c[1]}, ${c[2]})`).join(', ')});
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var ov = vec4f(0.0);
  let count = i32(u.n);
  for (var i = 0; i < count; i++) {
    let b = regBox(i) * vec4f(u.size, u.size);
    let c = (b.xy + b.zw) * 0.5;
    let hs = max((b.zw - b.xy) * 0.5, vec2f(1.0));
    let d = sdRoundBox(px - c, hs, min(hs.x, hs.y) * 0.18);
    let line = cov(abs(d) - u.lw * 0.5);
    ov = over(vec4f(0.25, 0.95, 0.85, 1.0) * line, ov);
    for (var k = 0; k < 5; k++) {
      let row = regExtra(i, k / 2);
      var pt = row.xy;
      if (k % 2 == 1) { pt = row.zw; }
      let dd = length(px - pt * u.size) - u.dotR;
      let a = cov(dd);
      ov = over(vec4f(0.0, 0.0, 0.0, 0.55 * cov(dd - 1.5)), ov);
      ov = over(vec4f(DOT[k] * a, a), ov);
    }
  }
  return over(ov, textureSampleLevel(base, smpNearest, uv, 0.0));
}`,
      });
    }
    return out as never;
  },
});
