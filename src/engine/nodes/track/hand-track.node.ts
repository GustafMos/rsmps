import { defineNode } from '../../define';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../../lib/live-hold';
import { gridLong, readGrid } from '../../lib/track-grid';
import { HAND_MESSAGES, HAND_MODEL, getHandService } from '../../lib/hands-bridge';
import { HAND_BONES, HAND_POINT_COUNT, createHandSmoother, fingerFrame, type Hand, type HandSmoother, type Pt } from '../../lib/hands';

/** One finder job at a time per node: live frames never wait for it. */
const trackers = new WeakMap<object, LiveTracker<Hand[]>>();
const trackerFor = (service: object): LiveTracker<Hand[]> => {
  let t = trackers.get(service);
  if (!t) trackers.set(service, (t = createLiveTracker<Hand[]>()));
  return t;
};

const smoothers = new Map<string, HandSmoother>();
const smootherFor = (key: string): HandSmoother => {
  let s = smoothers.get(key);
  if (!s) {
    if (smoothers.size > 64) smoothers.delete(smoothers.keys().next().value as string);
    s = createHandSmoother();
    smoothers.set(key, s);
  }
  return s;
};

/** Signed distance from `px` to the four-cornered outline `q0..q3` (negative inside), in pixels. */
const FRAME_SDF = /* wgsl */ `
fn frameDist(p: vec2f) -> f32 {
  var v = array<vec2f, 4>(u.q0 * u.size, u.q1 * u.size, u.q2 * u.size, u.q3 * u.size);
  var d = dot(p - v[0], p - v[0]);
  var s = 1.0;
  var j = 3;
  for (var i = 0; i < 4; i++) {
    let e = v[j] - v[i];
    let w = p - v[i];
    let b = w - e * clamp(dot(w, e) / max(dot(e, e), 1e-6), 0.0, 1.0);
    d = min(d, dot(b, b));
    let c = vec3<bool>((p.y >= v[i].y), (p.y < v[j].y), e.x * w.y > e.y * w.x);
    if (all(c) || !any(c)) { s = -s; }
    j = i;
  }
  return s * sqrt(d);
}`;

const NO_QUAD: Pt[] = [[0, 0], [0, 0], [0, 0], [0, 0]];
const HAND_COLORS = 'vec3f(0.25, 0.95, 0.85), vec3f(1.0, 0.82, 0.25), vec3f(1.0, 0.4, 0.75), vec3f(0.55, 0.6, 1.0)';

export default defineNode({
  id: 'hand-track',
  title: 'Hand Tracking',
  category: 'track',
  description:
    'Finds your hands and fingers in a camera or video. Hold up your thumbs and index fingers and their tips make a frame: wire Finger frame into the Mask of an effect and the effect shows only inside it. The node shows the picture with lines drawn on your hands.',
  keywords: ['hand', 'hands', 'finger', 'fingers', 'fingertip', 'gesture', 'tracking', 'camera', 'webcam', 'frame', 'rectangle', 'window', 'mocap', 'markerless', 'air', 'interactive'],
  previewOutput: 'image',
  skippableOutputs: ['image', 'mask'],
  defaultPins: ['frameFrom', 'feather'],
  guide: {
    does: 'Finds your hands and fingers, and makes a frame out of four fingertips that any effect can be limited to.',
    steps: [
      'Wire a camera or a video into Video or camera. Lines appear on your hands.',
      'Hold up both hands and point your thumbs and index fingers. A frame appears between the four tips.',
      'Add an effect to the same picture, such as Pixelate, and wire Finger frame into its Mask: the effect stays inside your fingers.',
      'Only one hand free? Set Frame from to One hand: thumb, index, middle and little finger make the frame.',
    ],
    needs: [{ input: 'image', hint: 'The video or live camera to look for hands in.' }],
    seeAlso: ['camera-in', 'body-pose', 'face-capture'],
  },
  inputs: { image: { type: 'image', required: true, freshLive: true, label: 'Video or camera' } },
  outputs: {
    image: { type: 'image', label: 'Hands picture' },
    mask: { type: 'mask', label: 'Finger frame' },
  },
  params: {
    frameFrom: {
      type: 'enum',
      default: 'two',
      label: 'Frame from',
      options: [
        { value: 'two', label: 'Both hands' },
        { value: 'one', label: 'One hand' },
      ],
      hint: 'Both hands: the two thumb tips and two index tips. One hand: thumb, index, middle and little finger.',
    },
    feather: { type: 'number', default: 1, min: 1, max: 200, softMax: 60, step: 1, unit: 'px', label: 'Soft edge', hint: 'Softens the edge of the finger frame.' },
    smoothing: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Smoothing', hint: 'Higher takes out the shaking but follows quick moves a little later. 0 is off.' },
    draw: { type: 'bool', default: true, label: 'Draw hands', hint: 'Shows the lines and the frame outline on the picture. Turn off to see the plain picture; Finger frame is the same either way.' },
    hands: { type: 'number', default: 2, min: 1, max: 4, step: 1, integer: true, label: 'Hands', hint: 'How many hands to follow at once.' },
    holdPicture: HOLD_PARAM,
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video or camera into Video or camera';
    if (!getHandService()) return HAND_MESSAGES.noRuntime;
    return p.frameFrom === 'two' ? 'Frame between both hands' : 'Frame from one hand';
  },
  async render(ctx) {
    const p = ctx.params;
    const img = ctx.in.image;
    const key = ctx.path;
    let hands: Hand[] = [];
    const service = getHandService();
    if (service) {
      const timeMs = ctx.time.seconds * 1000;
      const liveInput = !!ctx.liveStamps('image')?.newest;
      hands = await runHeld(ctx, p.holdPicture, trackerFor(service), key, img, (pic) => ({
        timeMs,
        exact: ctx.quality === 'final',
        job: async (live) => {
          // The read-back starts before anything is awaited: the frame may end while the finder works.
          const grid = readGrid({ gpu: ctx.gpu, src: pic, long: gridLong(HAND_MODEL.long, live), label: 'hand-grid', user: key, seconds: ctx.time.seconds });
          const [rgba, engine] = await Promise.all([grid.rgba, service.open()]); // a readable error here shows on the node
          return engine.detect(rgba, grid.width, grid.height, timeMs, key, { max: p.hands, ...(liveInput ? { liveInput } : {}) });
        },
      }));
    }
    hands = smootherFor(key).apply(hands, ctx.time.seconds, p.smoothing, p.hands);
    const quad = fingerFrame(hands, p.frameFrom);
    const [q0, q1, q2, q3] = quad ?? NO_QUAD;
    const frame = { q0, q1, q2, q3, on: !!quad };

    const out: Record<string, unknown> = {};
    if (ctx.wants('mask')) {
      out.mask = ctx.gpu.passMask({
        label: 'hand-frame',
        size: img,
        uniforms: { ...frame, feather: Math.max(1, p.feather) },
        wgsl: /* wgsl */ `
${FRAME_SDF}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var cov = 0.0;
  if (u.on > 0.5) { cov = clamp(0.5 - frameDist(px) / u.feather, 0.0, 1.0); }
  return vec4f(vec3f(cov), 1.0);
}`,
      });
    }
    if (ctx.wants('image')) {
      if (!p.draw || hands.length === 0) out.image = img;
      else {
        const data = new Float32Array(HAND_POINT_COUNT * hands.length * 4);
        hands.forEach((h, r) => h.image.forEach(([x, y], i) => data.set([x, y, 0, 0], (r * HAND_POINT_COUNT + i) * 4)));
        const short = Math.min(img.width, img.height);
        out.image = ctx.gpu.pass({
          label: 'hand-preview',
          size: img,
          textures: { base: img, pts: ctx.gpu.dataTexture(data, HAND_POINT_COUNT, hands.length) },
          uniforms: { ...frame, n: hands.length, lw: Math.max(2, short * 0.005), dotR: Math.max(2.5, short * 0.008) },
          wgsl: /* wgsl */ `
const BONES = array<vec2i, ${HAND_BONES.length}>(${HAND_BONES.map(([a, b]) => `vec2i(${a}, ${b})`).join(', ')});
const COL = array<vec3f, 4>(${HAND_COLORS});
${FRAME_SDF}
fn over(top: vec4f, bottom: vec4f) -> vec4f { return top + bottom * (1.0 - top.a); }
fn cov(d: f32) -> f32 { return clamp(0.5 - d, 0.0, 1.0); }
fn segd(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  return length(p - (a + ab * t));
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var ov = vec4f(0.0);
  for (var i = 0; i < i32(u.n); i++) {
    let col = COL[i % 4];
    for (var k = 0; k < ${HAND_BONES.length}; k++) {
      let a = textureLoad(pts, vec2i(BONES[k].x, i), 0).xy * u.size;
      let b = textureLoad(pts, vec2i(BONES[k].y, i), 0).xy * u.size;
      ov = over(vec4f(col, 1.0) * cov(segd(px, a, b) - u.lw * 0.5), ov);
    }
    for (var k = 0; k < ${HAND_POINT_COUNT}; k++) {
      let c = textureLoad(pts, vec2i(k, i), 0).xy * u.size;
      ov = over(vec4f(1.0) * cov(length(px - c) - u.dotR), ov);
    }
  }
  if (u.on > 0.5) { ov = over(vec4f(1.0) * cov(abs(frameDist(px)) - u.lw * 0.6), ov); }
  return over(ov, textureSampleLevel(base, smpNearest, uv, 0.0));
}`,
        });
      }
    }
    return out;
  },
});
