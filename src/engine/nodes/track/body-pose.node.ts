import { defineNode } from '../../define';
import { BODY_POSE_MESSAGES, BODY_POSE_MODEL, getBodyPoseService } from '../../lib/body-pose-bridge';
import { BODY_BONES, BODY_POINT_COUNT, createPoseSmoother, type PoseSmoother } from '../../lib/body-pose';
import type { BodyPerson, BodyValue, ImageValue, NodeGpu } from '../../types';

/** Area-average the picture down to the size the body model looks at (long side `BODY_POSE_MODEL.long`; never enlarged). */
function shrinkForModel(gpu: NodeGpu, src: ImageValue): ImageValue {
  const k = Math.min(1, BODY_POSE_MODEL.long / Math.max(src.width, src.height));
  if (k >= 1) return src;
  const size = { width: Math.max(8, Math.round(src.width * k)), height: Math.max(8, Math.round(src.height * k)) };
  const foot = Math.max(src.width / size.width, src.height / size.height);
  return gpu.pass({
    label: 'body-pose-grid',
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

/** One smoother per node (keyed by its path): the node is a function of the frame, the smoother only remembers the last frame it saw. */
const smoothers = new Map<string, PoseSmoother>();
const smootherFor = (key: string): PoseSmoother => {
  let s = smoothers.get(key);
  if (!s) {
    if (smoothers.size > 64) smoothers.delete(smoothers.keys().next().value as string);
    s = createPoseSmoother();
    smoothers.set(key, s);
  }
  return s;
};

/** People as a small data texture: one column per point, one row per person; texel = (x, y, visibility, 0). */
function pointTable(gpu: NodeGpu, people: BodyPerson[]) {
  const rows = Math.max(1, people.length);
  const data = new Float32Array(BODY_POINT_COUNT * rows * 4);
  people.forEach((p, r) => {
    for (let i = 0; i < BODY_POINT_COUNT; i++) {
      const o = (r * BODY_POINT_COUNT + i) * 4;
      data[o] = p.image[i][0];
      data[o + 1] = p.image[i][1];
      data[o + 2] = p.visibility[i];
    }
  });
  return gpu.dataTexture(data, BODY_POINT_COUNT, rows);
}

const PERSON_COLORS = [
  [0.25, 0.95, 0.85],
  [1.0, 0.82, 0.25],
  [1.0, 0.4, 0.75],
  [0.55, 0.6, 1.0],
];

export default defineNode({
  id: 'body-pose',
  title: 'Body Pose',
  category: 'track',
  description:
    'Finds a person in a video or live camera and tells the nodes after it where their head, arms, body and legs are, in 3D. Wire Body pose into a 3D Character to make it move like you. The node shows the picture with a stick figure drawn on the person.',
  keywords: ['body', 'pose', 'skeleton', 'mocap', 'motion capture', 'capture', 'person', 'people', 'human', 'tracking', 'camera', 'puppet', 'character', 'dance', 'arms', 'legs', 'bones', 'stick figure', 'markerless'],
  previewOutput: 'image',
  guide: {
    does: 'Finds a person in a video or your live camera and follows how they move, with no suits or markers. The node shows the picture with a stick figure on the person.',
    steps: [
      'Wire a video or a camera into Video or camera. A stick figure appears on the person. Stand back so your whole body is in the picture.',
      'If it jumps about, raise Smoothing. If it lags behind quick moves, lower it.',
      'Press "Move a 3D character with this" to add a 3D Character that copies the movement, or wire Body pose into the Pose socket of a 3D Character yourself.',
      'More than one person? Raise People.',
    ],
    needs: [{ input: 'image', hint: 'The video or live camera to look for a person in.' }],
    seeAlso: ['character-3d', 'camera-in', 'detect-faces'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Video or camera' } },
  outputs: {
    body: { type: 'body', label: 'Body pose' },
    image: { type: 'image', label: 'Picture with stick figure' },
  },
  params: {
    people: { type: 'number', default: 1, min: 1, max: 4, step: 1, integer: true, label: 'People', hint: 'How many people to follow at once.' },
    smoothing: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Smoothing', hint: 'Higher takes out the shaking but follows quick moves a little later. 0 is off.' },
    draw: { type: 'bool', default: true, label: 'Draw skeleton', hint: 'Shows the stick figure on the picture. Turn off to see the plain picture; the Body pose output is the same either way.' },
    minConfidence: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Min confidence', hint: 'How sure the finder must be that it sees a person. Raise it if it finds people that are not there; lower it if it misses real ones.' },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video or camera into Video or camera';
    if (!getBodyPoseService()) return BODY_POSE_MESSAGES.noRuntime;
    return `Looks for ${p.people === 1 ? 'one person' : `up to ${p.people} people`}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const img = ctx.in.image;
    const key = ctx.path;
    let people: BodyPerson[] = [];
    const service = getBodyPoseService();
    if (service) {
      const grid = shrinkForModel(ctx.gpu, img);
      const rgba = await ctx.gpu.read(grid, true);
      const engine = await service.open(); // a readable error here shows on the node
      people = await engine.detect(rgba, grid.width, grid.height, ctx.time.seconds * 1000, key, { max: p.people, minConfidence: p.minConfidence });
    }
    const smoother = smootherFor(key);
    people = smoother.apply(people, ctx.time.seconds, p.smoothing);
    const body: BodyValue = { kind: 'body', people };

    if (!p.draw) return { body, image: img };
    const table = pointTable(ctx.gpu, people);
    const image = ctx.gpu.pass({
      label: 'body-pose-preview',
      size: img,
      textures: { base: img, pts: table },
      uniforms: { n: people.length, lw: Math.max(2, Math.min(img.width, img.height) * 0.006), dotR: Math.max(3, Math.min(img.width, img.height) * 0.011) },
      wgsl: /* wgsl */ `
const NB = ${BODY_BONES.length};
const BONES = array<vec2i, ${BODY_BONES.length}>(${BODY_BONES.map(([a, b]) => `vec2i(${a}, ${b})`).join(', ')});
const COL = array<vec3f, 4>(${PERSON_COLORS.map((c) => `vec3f(${c[0]}, ${c[1]}, ${c[2]})`).join(', ')});
fn over(top: vec4f, bottom: vec4f) -> vec4f { return top + bottom * (1.0 - top.a); }
fn cov(d: f32) -> f32 { return clamp(0.5 - d, 0.0, 1.0); }
fn segd(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  return length(p - (a + ab * t));
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var ov = vec4f(0.0);
  let count = i32(u.n);
  for (var i = 0; i < count; i++) {
    let col = COL[i % 4];
    for (var k = 0; k < NB; k++) {
      let ta = textureLoad(pts, vec2i(BONES[k].x, i), 0);
      let tb = textureLoad(pts, vec2i(BONES[k].y, i), 0);
      let v = min(ta.z, tb.z);
      let d = segd(px, ta.xy * u.size, tb.xy * u.size);
      let a = cov(d - u.lw * 0.5) * (0.35 + 0.65 * clamp(v, 0.0, 1.0));
      ov = over(vec4f(0.0, 0.0, 0.0, 0.5 * cov(d - u.lw * 0.5 - 1.5)), ov);
      ov = over(vec4f(col * a, a), ov);
    }
    for (var k = 0; k < ${BODY_POINT_COUNT}; k++) {
      if (k >= 1 && k <= 10) { continue; }
      let t = textureLoad(pts, vec2i(k, i), 0);
      let dd = length(px - t.xy * u.size) - u.dotR;
      let a = cov(dd) * (0.35 + 0.65 * clamp(t.z, 0.0, 1.0));
      ov = over(vec4f(1.0, 1.0, 1.0, 1.0) * a, ov);
    }
  }
  return over(ov, textureSampleLevel(base, smpNearest, uv, 0.0));
}`,
    });
    return { body, image };
  },
});
