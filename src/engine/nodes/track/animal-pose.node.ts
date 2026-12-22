import { defineNode } from '../../define';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../../lib/live-hold';
import { readGrid } from '../../lib/track-grid';
import { ANIMAL_POSE_MESSAGES, ANIMAL_POSE_SLOW_NOTE, animalPoseProvider, getAnimalPoseService, setAnimalPoseProvider, type AnimalFound } from '../../lib/animal-pose-bridge';
import { ANIMAL_BONES, ANIMAL_BONE_GROUP, ANIMAL_POINT_COUNT, animalToRegion, createAnimalSmoother, type AnimalSmoother } from '../../lib/animal-pose';
import type { AnimalValue, NodeGpu, Region } from '../../types';
import { wiredColors } from '../../lib/color-source';

/** Longest side of the picture handed to the finders (the skeleton model needs enough pixels on a small animal). */
const LONG = 960;
/** Live frames (a camera, a playing video) use a smaller picture: the result is shown a few frames late anyway, and the read-back and the crop cost less. */
const LIVE_LONG = 640;

/** One finder job at a time per node: live frames never wait for it (see lib/live-detect.ts). Reset when the service changes. */
const trackers = new WeakMap<object, LiveTracker<AnimalFound[]>>();
const trackerFor = (service: object): LiveTracker<AnimalFound[]> => {
  let t = trackers.get(service);
  if (!t) trackers.set(service, (t = createLiveTracker<AnimalFound[]>()));
  return t;
};

/** One smoother per node (keyed by its path); the node is a function of the frame, the smoother only remembers the last frame it saw. */
const smoothers = new Map<string, AnimalSmoother>();
const smootherFor = (key: string): AnimalSmoother => {
  let s = smoothers.get(key);
  if (!s) {
    if (smoothers.size > 64) smoothers.delete(smoothers.keys().next().value as string);
    s = createAnimalSmoother();
    smoothers.set(key, s);
  }
  return s;
};


/** Animals as a small data texture: one column per point, one row per animal; texel = (x, y, point confidence, 0). */
function pointTable(gpu: NodeGpu, animals: Region[]) {
  const rows = Math.max(1, animals.length);
  const data = new Float32Array(ANIMAL_POINT_COUNT * rows * 4);
  animals.forEach((a, r) => {
    for (let i = 0; i < ANIMAL_POINT_COUNT; i++) {
      const o = (r * ANIMAL_POINT_COUNT + i) * 4;
      data[o] = a.points?.[i]?.[0] ?? 0;
      data[o + 1] = a.points?.[i]?.[1] ?? 0;
      data[o + 2] = a.pointScores?.[i] ?? 1;
    }
  });
  return gpu.dataTexture(data, ANIMAL_POINT_COUNT, rows);
}

/** Colours of the limb groups: head, spine, front legs, back legs. The "line color" param tints them all toward itself (see the shader). */
const GROUPS = [
  [1.0, 0.82, 0.25],
  [0.4, 0.95, 0.9],
  [0.55, 0.6, 1.0],
  [1.0, 0.4, 0.75],
];

export default defineNode({
  id: 'animal-pose',
  title: 'Animal Pose',
  category: 'track',
  description:
    'Finds cats, dogs and other four-legged animals in a video, live camera or picture, and draws their skeleton: eyes, nose, neck, tail, and each leg to the paw. Wire Animals into Region Overlay, Trails or Track to draw, follow or crop the animal.',
  keywords: ['animal', 'cat', 'dog', 'pet', 'horse', 'pose', 'skeleton', 'paws', 'legs', 'tail', 'tracking', 'track movement', 'mocap', 'motion capture', 'camera', 'kitten', 'puppy', 'bones', 'stick figure'],
  previewOutput: 'image',
  optionalOutputs: ['drawing'],
  defaultPins: ['animal', 'smoothing'],
  guide: {
    does: 'Finds a cat, a dog or another four-legged animal in a video, live camera or picture and shows its skeleton, every leg down to the paws. It works best seen from the side.',
    steps: [
      'Wire a video, a camera or a picture into Video or camera. A skeleton appears on the animal.',
      'If it jumps about, raise Steady tracking. If it lags behind quick moves, lower it.',
      'To draw on the animal, follow it or cut it out, wire Animals into Region Overlay, Trails, Track or Crop. Wire Animal pose into a 3D Animal to make a 3D animal copy the moves.',
      'For only the lines on a see-through background, use the Animal drawing output. Line color, Line width and Soft lines under Drawing change how they look.',
    ],
    needs: [{ input: 'image', hint: 'The video, live camera or picture to look for animals in.' }],
    seeAlso: ['animal-3d', 'body-pose', 'region-overlay', 'region-trails', 'track', 'camera-in'],
  },
  inputs: { image: { type: 'image', required: true, freshLive: true, label: 'Video or camera' } },
  outputs: {
    animal: { type: 'animal', label: 'Animal pose' },
    regions: { type: 'regions', label: 'Animals' },
    image: { type: 'image', label: 'Picture with skeleton' },
    drawing: { type: 'image', label: 'Animal drawing' },
  },
  params: {
    animal: {
      type: 'enum',
      default: 'all',
      options: [
        { value: 'all', label: 'All four-legged' },
        { value: 'cat', label: 'Cats only' },
        { value: 'dog', label: 'Dogs only' },
      ],
      label: 'Animals',
      hint: 'Which animals to look for. "All four-legged" also finds horses, cows, sheep, bears, elephants, zebras and giraffes.',
    },
    count: { type: 'number', default: 1, min: 1, max: 4, step: 1, integer: true, label: 'How many', hint: 'How many animals to follow at once.' },
    smoothing: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Steady tracking', hint: 'Higher takes out the shaking but follows quick moves a little later. 0 is off.' },
    draw: { type: 'bool', default: true, label: 'Draw skeleton', hint: 'Shows the skeleton on the picture. Turn off to see the plain picture; the Animals output is the same either way.' },
    lineColor: { type: 'color', perPixel: 'new', default: [1, 1, 1, 1], label: 'Line color', group: 'Drawing', hint: 'Tints the skeleton lines. White keeps the colors: head yellow, back teal, front legs blue, back legs pink.' },
    lineWidth: { type: 'number', default: 1, min: 0.25, max: 4, step: 0.05, label: 'Line width', group: 'Drawing', hint: 'How thick the skeleton lines are. 1 is normal.' },
    lineSoftness: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Soft lines', group: 'Drawing', hint: 'Makes the edges of the lines soft and blurry. 0 is crisp. This is only how the lines look; it does not change the tracking.' },
    findEvery: { type: 'number', default: 6, min: 1, max: 30, step: 1, integer: true, label: 'Detection interval', group: 'Advanced', hint: 'While playing, the animal finder looks for animals on every this-many pictures; in between the skeleton just follows the animal. Higher is smoother on a slow computer but notices a new animal later. 1 looks at every picture. Paused and exported pictures always look fully.' },
    minConfidence: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Min confidence', group: 'Advanced', hint: 'How sure the finder must be that it sees an animal. Raise it if it finds animals that are not there; lower it if it misses real ones.' },
    holdPicture: HOLD_PARAM,
  },
  heavy: {
    liveWarning: () => (animalPoseProvider() === 'wasm' ? ANIMAL_POSE_SLOW_NOTE : null),
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video or camera into Video or camera';
    if (!getAnimalPoseService()) return ANIMAL_POSE_MESSAGES.noRuntime;
    const what = p.animal === 'cat' ? 'cat' : p.animal === 'dog' ? 'dog' : 'animal';
    if (animalPoseProvider() === 'wasm') return ANIMAL_POSE_SLOW_NOTE;
    return `Looks for ${p.count === 1 ? `one ${what}` : `up to ${p.count} ${what}s`}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const img = ctx.in.image;
    const key = ctx.path;
    let found: AnimalFound[] = [];
    const service = getAnimalPoseService();
    if (service) {
      const timeMs = ctx.time.seconds * 1000;
      const o = { kind: p.animal, max: p.count, minConfidence: p.minConfidence };
      found = await runHeld(ctx, p.holdPicture, trackerFor(service), key, img, (pic) => ({
        timeMs,
        exact: ctx.quality === 'final',
        signature: `${o.kind}|${o.max}|${o.minConfidence}`,
        job: async (live) => {
          // The picture is shrunk and its read-back started right here, before anything is awaited: the frame may end while the finder works.
          const grid = readGrid({ gpu: ctx.gpu, src: pic, long: live ? LIVE_LONG : LONG, label: 'animal-pose-grid', user: key, seconds: ctx.time.seconds });
          const [rgba, engine] = await Promise.all([grid.rgba, service.open()]); // a readable error here shows on the node
          const animals = await engine.detect(rgba, grid.width, grid.height, timeMs, key, { ...o, live, findEvery: p.findEvery });
          setAnimalPoseProvider(engine.provider);
          return animals;
        },
      }));
    }
    const followed = smootherFor(key).apply(found, ctx.time.seconds, p.smoothing);
    const items: Region[] = followed.map((f) => animalToRegion(f.animal, f.id));
    const regions = { kind: 'regions' as const, items };
    // The same animals (same smoothing) as one pose wire for a 3D Animal; the points are normalised, so `aspect` lets angles be measured true.
    const aspect = img.width / Math.max(1, img.height);
    const animal: AnimalValue = {
      kind: 'animal',
      animals: followed.map((f) => ({
        points: f.animal.points.map((q) => [q[0], q[1]] as [number, number]),
        scores: [...f.animal.pointScores],
        box: [...f.animal.box] as [number, number, number, number],
        score: f.animal.score,
        aspect,
      })),
    };

    const wantDrawing = ctx.wants('drawing');
    const showLines = p.draw && items.length > 0;
    if (!showLines && !wantDrawing) return { animal, regions, image: img };
    const table = pointTable(ctx.gpu, items);
    const m = Math.min(img.width, img.height);
    const soft = p.lineSoftness;
    const cs = wiredColors(ctx, ['lineColor']);
    const lineRgb = cs.at('lineColor', 'u.tint');
    const painted = lineRgb !== 'u.tint';
    const ink = painted ? `${lineRgb}.rgb` : lineRgb;
    const inkAlpha = painted ? `${lineRgb}.a` : 'u.alpha';
    const pass = (withPicture: boolean) =>
      ctx.gpu.pass({
        label: withPicture ? 'animal-pose-preview' : 'animal-pose-drawing',
        size: img,
        textures: { base: img, pts: table, ...cs.textures },
        uniforms: {
          n: items.length,
          lw: Math.max(2, m * 0.006) * p.lineWidth,
          dotR: Math.max(3, m * 0.01) * Math.max(1, p.lineWidth),
          feather: 1 + soft * Math.max(2, m * 0.006) * p.lineWidth * 1.5,
          withPicture: withPicture ? 1 : 0,
          tint: [p.lineColor[0], p.lineColor[1], p.lineColor[2]],
          alpha: p.lineColor[3],
        },
        wgsl:
          cs.wgsl +
          /* wgsl */ `
const NB = ${ANIMAL_BONES.length};
const BONES = array<vec2i, ${ANIMAL_BONES.length}>(${ANIMAL_BONES.map(([a, b]) => `vec2i(${a}, ${b})`).join(', ')});
const GRP = array<i32, ${ANIMAL_BONES.length}>(${ANIMAL_BONE_GROUP.join(', ')});
const COL = array<vec3f, 4>(${GROUPS.map((c) => `vec3f(${c[0]}, ${c[1]}, ${c[2]})`).join(', ')});
fn over(top: vec4f, bottom: vec4f) -> vec4f { return top + bottom * (1.0 - top.a); }
fn covSoft(d: f32) -> f32 { return clamp(0.5 - d / u.feather, 0.0, 1.0); }
fn segd(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let t = clamp(dot(p - a, ab) / max(dot(ab, ab), 1e-6), 0.0, 1.0);
  return length(p - (a + ab * t));
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var ov = vec4f(0.0);
  let count = i32(u.n);
  for (var i = 0; i < count; i++) {
    for (var k = 0; k < NB; k++) {
      let ta = textureLoad(pts, vec2i(BONES[k].x, i), 0);
      let tb = textureLoad(pts, vec2i(BONES[k].y, i), 0);
      let v = clamp(min(ta.z, tb.z), 0.0, 1.0);
      let d = segd(px, ta.xy * u.size, tb.xy * u.size);
      if (u.withPicture > 0.5) { ov = over(vec4f(0.0, 0.0, 0.0, 0.5 * covSoft(d - u.lw * 0.5 - 1.5)), ov); }
      let a = covSoft(d - u.lw * 0.5) * (0.3 + 0.7 * v) * ${inkAlpha};
      ov = over(vec4f(COL[GRP[k]] * ${ink} * a, a), ov);
    }
    for (var k = 0; k < ${ANIMAL_POINT_COUNT}; k++) {
      let t = textureLoad(pts, vec2i(k, i), 0);
      let a = covSoft(length(px - t.xy * u.size) - u.dotR) * (0.3 + 0.7 * clamp(t.z, 0.0, 1.0)) * ${inkAlpha};
      ov = over(vec4f(a, a, a, a), ov);
    }
  }
  if (u.withPicture > 0.5) { return over(ov, textureSampleLevel(base, smpNearest, uv, 0.0)); }
  return ov;
}`,
      });
    const image = showLines ? pass(true) : img;
    if (wantDrawing) return { animal, regions, image, drawing: pass(false) };
    return { animal, regions, image };
  },
});
