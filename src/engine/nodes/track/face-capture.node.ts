import { defineNode } from '../../define';
import { createLiveTracker, type LiveTracker } from '../../lib/live-detect';
import { HOLD_PARAM, runHeld } from '../../lib/live-hold';
import { gridLong, readGrid } from '../../lib/track-grid';
import { FACE_CAPTURE_MESSAGES, FACE_CAPTURE_MODEL, getFaceCaptureService } from '../../lib/face-capture-bridge';
import { FACE_DOTS, FACE_LINES, FACE_MESH_POINTS, createFaceSmoother, scaleExpressions, type FaceSmoother } from '../../lib/face-capture';
import type { FacePerson, FaceValue, NodeGpu } from '../../types';
import { wiredColors } from '../../lib/color-source';

/** One finder job at a time per node: live frames never wait for it (see lib/live-detect.ts). Reset when the service changes. */
const trackers = new WeakMap<object, LiveTracker<FacePerson[]>>();
const trackerFor = (service: object): LiveTracker<FacePerson[]> => {
  let t = trackers.get(service);
  if (!t) trackers.set(service, (t = createLiveTracker<FacePerson[]>()));
  return t;
};

/** One smoother per node (keyed by its path): the node is a function of the frame, the smoother only remembers the last frame it saw. */
const smoothers = new Map<string, FaceSmoother>();
const smootherFor = (key: string): FaceSmoother => {
  let s = smoothers.get(key);
  if (!s) {
    if (smoothers.size > 64) smoothers.delete(smoothers.keys().next().value as string);
    s = createFaceSmoother();
    smoothers.set(key, s);
  }
  return s;
};

const W = FACE_MESH_POINTS + 2;

/** Faces as a small data texture: one column per mesh point, one row per face; texel = (x, y, 0, 0). The last two columns hold the box corners. */
function pointTable(gpu: NodeGpu, faces: FacePerson[]) {
  const rows = Math.max(1, faces.length);
  const data = new Float32Array(W * rows * 4);
  faces.forEach((f, r) => {
    for (let i = 0; i < Math.min(FACE_MESH_POINTS, f.points.length); i++) {
      data[(r * W + i) * 4] = f.points[i][0];
      data[(r * W + i) * 4 + 1] = f.points[i][1];
    }
    const o = (r * W + FACE_MESH_POINTS) * 4;
    data[o] = f.box.x;
    data[o + 1] = f.box.y;
    data[o + 4] = f.box.x + f.box.w;
    data[o + 5] = f.box.y + f.box.h;
  });
  return gpu.dataTexture(data, W, rows);
}

export default defineNode({
  id: 'face-capture',
  title: 'Face Capture',
  category: 'track',
  description:
    'Finds a face in a video or live camera and tells the nodes after it how it moves: blinks, smiles, an open mouth, raised brows, and how the head turns. Wire Face into a 3D Character to make its face move like yours. The node shows the picture with a light outline on the face.',
  keywords: ['face', 'facial', 'mocap', 'motion capture', 'capture', 'expression', 'expressions', 'emotion', 'blink', 'mouth', 'smile', 'head', 'head turn', 'vtuber', 'avatar', 'puppet', 'character', 'tracking', 'camera', 'webcam', 'blend shapes', 'markerless'],
  previewOutput: 'image',
  optionalOutputs: ['drawing'],
  defaultPins: ['smoothing', 'draw'],
  guide: {
    does: 'Finds a face in a video or your live camera and follows blinks, smiles, mouth, brows, eyes and head turn. It shows the picture with a light outline on the face.',
    steps: [
      'Wire a video or a camera into Video or camera. An outline appears on the face. Face the camera with light on your face. For the lines alone on a see-through background, use the Face drawing output; Line color, Line width and Soft lines under Drawing change how they look.',
      'If it shakes, raise Steady tracking. If it follows blinks or quick moves too late, lower it.',
      'Press "Move a 3D character\'s face with this" to add a 3D Character that copies your face, or wire Face into the Face socket of a 3D Character yourself.',
      'More than one face in the picture? Raise Faces.',
    ],
    needs: [{ input: 'image', hint: 'The video or live camera to look for a face in.' }],
    seeAlso: ['character-3d', 'body-pose', 'camera-in'],
  },
  inputs: { image: { type: 'image', required: true, freshLive: true, label: 'Video or camera' } },
  outputs: {
    face: { type: 'face', label: 'Face' },
    image: { type: 'image', label: 'Picture with face outline' },
    drawing: { type: 'image', label: 'Face drawing' },
  },
  params: {
    faces: { type: 'number', default: 1, min: 1, max: 4, step: 1, integer: true, label: 'Faces', hint: 'How many faces to follow at once.' },
    smoothing: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Steady tracking', hint: 'Higher takes out the shaking but follows quick moves and blinks a little later. 0 is off.' },
    draw: { type: 'bool', default: true, label: 'Draw face', hint: 'Shows the outline on the picture. Turn off to see the plain picture; the Face output is the same either way.' },
    lineColor: { type: 'color', perPixel: 'new', default: [0.4, 0.95, 0.9, 1], label: 'Line color', group: 'Drawing', hint: 'The color of the face lines, on the picture and in the Face drawing output.' },
    lineWidth: { type: 'number', default: 1, min: 0.25, max: 4, step: 0.05, label: 'Line width', group: 'Drawing', hint: 'How thick the face lines are. 1 is normal.' },
    lineSoftness: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Soft lines', group: 'Drawing', hint: 'Makes the edges of the lines soft and blurry. 0 is crisp. This is only how the lines look; it does not change the tracking.' },
    strength: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Strength', group: 'Expressions', hint: 'Makes every expression bigger (above 1) or smaller (below 1). Use more if the character\'s face looks too calm.' },
    minConfidence: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Min confidence', group: 'Advanced', hint: 'How sure the finder must be that it sees a face. Raise it if it finds faces that are not there; lower it if it misses real ones.' },
    holdPicture: HOLD_PARAM,
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a video or camera into Video or camera';
    if (!getFaceCaptureService()) return FACE_CAPTURE_MESSAGES.noRuntime;
    return `Looks for ${p.faces === 1 ? 'one face' : `up to ${p.faces} faces`}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const img = ctx.in.image;
    const key = ctx.path;
    let faces: FacePerson[] = [];
    const service = getFaceCaptureService();
    if (service) {
      const timeMs = ctx.time.seconds * 1000;
      const liveInput = !!ctx.liveStamps('image')?.newest; // a live source is wired in
      faces = await runHeld(ctx, p.holdPicture, trackerFor(service), key, img, (pic) => ({
        timeMs,
        exact: ctx.quality === 'final',
        job: async (live) => {
          // The picture is shrunk and its read-back started right here, before anything is awaited: the frame may end while the finder works.
          const grid = readGrid({ gpu: ctx.gpu, src: pic, long: gridLong(FACE_CAPTURE_MODEL.long, live), label: 'face-capture-grid', user: key, seconds: ctx.time.seconds });
          const [rgba, engine] = await Promise.all([grid.rgba, service.open()]); // a readable error here shows on the node
          return engine.detect(rgba, grid.width, grid.height, timeMs, key, { max: p.faces, minConfidence: p.minConfidence, ...(liveInput ? { liveInput } : {}) });
        },
      }));
    }
    faces = smootherFor(key)
      .apply(faces, ctx.time.seconds, p.smoothing)
      .map((f) => ({ ...f, expressions: scaleExpressions(f.expressions, p.strength) }));
    const face: FaceValue = { kind: 'face', faces };

    const wantDrawing = ctx.wants('drawing');
    const showLines = p.draw && faces.length > 0;
    if (!showLines && !wantDrawing) return { face, image: img };
    const table = pointTable(ctx.gpu, faces);
    const m = Math.min(img.width, img.height);
    const soft = p.lineSoftness;
    const cs = wiredColors(ctx, ['lineColor']);
    const lineRgb = cs.at('lineColor', 'u.col');
    const painted = lineRgb !== 'u.col';
    const ink = painted ? `${lineRgb}.rgb` : lineRgb;
    const inkAlpha = painted ? `${lineRgb}.a` : 'u.alpha';
    const pass = (withPicture: boolean) =>
      ctx.gpu.pass({
        label: withPicture ? 'face-capture-preview' : 'face-capture-drawing',
        size: img,
        textures: { base: img, pts: table, ...cs.textures },
        uniforms: {
          n: faces.length,
          lw: Math.max(1.5, m * 0.004) * p.lineWidth,
          dotR: Math.max(2.5, m * 0.007) * Math.max(1, p.lineWidth),
          feather: 1 + soft * Math.max(1.5, m * 0.004) * p.lineWidth * 1.5,
          withPicture: withPicture ? 1 : 0,
          col: [p.lineColor[0], p.lineColor[1], p.lineColor[2]],
          alpha: p.lineColor[3],
        },
        wgsl:
          cs.wgsl +
          /* wgsl */ `
const NL = ${FACE_LINES.length};
const LINES = array<vec2i, ${FACE_LINES.length}>(${FACE_LINES.map(([a, b]) => `vec2i(${a}, ${b})`).join(', ')});
const ND = ${FACE_DOTS.length};
const DOTS = array<i32, ${FACE_DOTS.length}>(${FACE_DOTS.join(', ')});
fn over(top: vec4f, bottom: vec4f) -> vec4f { return top + bottom * (1.0 - top.a); }
fn cov(d: f32) -> f32 { return clamp(0.5 - d, 0.0, 1.0); }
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
    let lo = textureLoad(pts, vec2i(${FACE_MESH_POINTS}, i), 0).xy * u.size;
    let hi = textureLoad(pts, vec2i(${FACE_MESH_POINTS + 1}, i), 0).xy * u.size;
    let pad = u.lw * 4.0 + u.feather * 2.0;
    if (px.x < lo.x - pad || px.x > hi.x + pad || px.y < lo.y - pad || px.y > hi.y + pad) { continue; }
    for (var k = 0; k < NL; k++) {
      let ta = textureLoad(pts, vec2i(LINES[k].x, i), 0);
      let tb = textureLoad(pts, vec2i(LINES[k].y, i), 0);
      let d = segd(px, ta.xy * u.size, tb.xy * u.size);
      if (u.withPicture > 0.5) { ov = over(vec4f(0.0, 0.0, 0.0, 0.35 * covSoft(d - u.lw * 0.5 - 1.5)), ov); }
      let a = covSoft(d - u.lw * 0.5) * 0.9 * ${inkAlpha};
      ov = over(vec4f(${ink} * a, a), ov);
    }
    for (var k = 0; k < ND; k++) {
      let t = textureLoad(pts, vec2i(DOTS[k], i), 0);
      let a = covSoft(length(px - t.xy * u.size) - u.dotR);
      ov = over(vec4f(1.0, 1.0, 1.0, 1.0) * a, ov);
    }
  }
  if (u.withPicture > 0.5) { return over(ov, textureSampleLevel(base, smpNearest, uv, 0.0)); }
  return ov;
}`,
      });
    const image = showLines ? pass(true) : img;
    if (wantDrawing) return { face, image, drawing: pass(false) };
    return { face, image };
  },
});
