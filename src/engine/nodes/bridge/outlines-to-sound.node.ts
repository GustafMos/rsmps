import { defineNode } from '../../define';
import { defineAudio, type OutlinePathData } from '../../audio/types';
import { traceOutlinePath } from '../../lib/outline-path';
import type { ImageValue, NodeGpu } from '../../types';

/** Most points of one drawing the sound side keeps (the picture side simplifies the drawing until it fits). */
export const MAX_POINTS = 4096;
/** The jumps between separate lines may take at most this share of one draw, so the lines that connect them stay faint. */
const JUMP_SHARE = 0.02;
/** Longest side of the picture that is read back to the CPU before it is traced (the tracer shrinks it further). */
const READ_SIDE = 512;

/** Area-average a picture to `width` x `height` on the GPU, so only a small one has to be read back. */
function shrink(gpu: NodeGpu, src: ImageValue, width: number, height: number): ImageValue {
  const foot = Math.max(src.width / width, src.height / height);
  return gpu.pass({
    label: 'outlines-to-sound-grid',
    size: { width, height, unit: 1 },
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

/**
 * Outlines to Audio: turns a picture into a sound that an oscilloscope in XY mode (a real one, an app, or the Oscilloscope node)
 * draws as the picture's outlines. Left channel = X, right channel = Y of the beam. Moving pictures move on the scope.
 *
 * Picture side (`render`, one call per frame): shrinks the picture, reads it back, traces its outlines into ONE continuous path
 * (lib/outline-path.ts) and hands it over with `Host.publishPath`. It has no picture output, so nothing in the picture graph asks for
 * it: the host evaluates it itself (`pictureTap`, docs/ENGINE.md "Picture to sound").
 * Sound side (`audio`, runs in the AudioWorklet): plays the latest path over and over. One walk along the whole path takes
 * sampleRate / drawSpeed samples; the beam moves at an even speed along drawn lines and nearly instantly across jumps. A newer path
 * is picked up only when the walk is at its end (no click). No allocation in `process`.
 * The tracer is pure TypeScript with no imports, so it adds nothing but its size to the worklet bundle.
 */
export default defineNode({
  id: 'outlines-to-sound',
  title: 'Outlines to Audio',
  category: 'audio-source',
  description: 'Turns the outlines of a picture into a sound that draws them on an oscilloscope. Left sound = across, right sound = up and down.',
  keywords: ['oscilloscope', 'xy', 'vector', 'lissajous', 'scope music', 'outline', 'wireframe', 'line art', 'edges', 'draw', 'picture to sound', 'image to audio', 'sonify', 'Outlines to Sound'],
  guide: {
    does: 'Turns the outlines of any picture (a 3D Object, a Shape, Text, a video) into a sound. On an oscilloscope set to XY, that sound draws the outlines.',
    steps: [
      'Wire a picture into Picture. Wire a 3D Object\'s Depth into Depth as well to draw its inner edges too.',
      'Wire Sound into an Audio Out to hear it, and into an Oscilloscope to see it drawn.',
      'Lower Draw speed for more detail (it flickers more). Raise it for a steadier, higher sound.',
      'Moving pictures move on the scope. The easy way to set all this up: select a 3D Object, Shape or Text and press Draw on oscilloscope.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture in. Any node that makes a picture will do.' }],
    seeAlso: ['oscilloscope', 'audio-out', 'object-3d'],
  },
  pictureTap: true,
  defaultPins: ['speed', 'size'], // the node's face stays small; everything else is in the inspector
  inputs: {
    image: { type: 'image', label: 'Picture', required: true },
    depth: { type: 'image', label: 'Depth', visibleIf: (p) => p.inner === true },
  },
  outputs: { audio: { type: 'audio', label: 'Sound' } },
  params: {
    speed: { type: 'number', default: 50, min: 20, max: 200, step: 1, label: 'Draw speed', hint: 'How many times a second the whole drawing is drawn. Lower: more detail but more flicker. It is also the pitch you hear.' },
    detail: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Detail', hint: 'How many small lines to keep. More detail takes longer to draw, so it flickers more.' },
    sensitivity: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Edge sensitivity', hint: 'How faint a change in color still counts as an edge. Higher finds more edges.' },
    size: { type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Size', hint: 'How big the drawing is on the scope, and how loud the sound is.' },
    inner: { type: 'bool', default: false, label: 'Inner edges', hint: 'Shows the Depth socket. Wire a 3D Object\'s Depth there to draw its inner edges, not just its outline.' },
  },
  summary: (p, wired) => (wired && !wired.has('image') ? 'Wire a picture in' : `Draws ${p.speed} times a second`),
  audio: defineAudio({
    usesPath: true,
    create: () => ({
      // the drawing being played (copied from the host's at the end of a draw, so it never changes under the walk)
      pts: new Float32Array(MAX_POINTS * 2),
      jump: new Uint8Array(MAX_POINTS),
      cum: new Float64Array(MAX_POINTS + 1), // time-weight at the start of each segment; segment k runs point k -> point k+1 (the last closes the loop)
      n: 0,
      total: 0,
      k: 0, // the segment the beam is in
      phase: 0, // 0..1 through the current draw
      seen: null as OutlinePathData | null, // the host's drawing that was copied last
    }),
    process(st, io) {
      const n = io.frames;
      const [ol, or] = io.out.audio;
      // like an Oscillator, the drawing sounds whether or not the transport plays: a still picture draws a still shape
      // nothing playing yet: take the first drawing at once (silence cannot click)
      if (st.n === 0 && io.path && io.path !== st.seen) adopt(st, io.path);
      if (st.n === 0) return;
      const size = io.params.size;
      const perSample = io.params.speed / io.sampleRate; // share of one draw per sample
      const pts: Float32Array = st.pts;
      const cum: Float64Array = st.cum;
      for (let i = 0; i < n; i++) {
        st.phase += perSample;
        if (st.phase >= 1) {
          // end of a draw: the one moment a changed drawing (or none) may take over
          st.phase -= 1;
          if (st.phase >= 1) st.phase = 0;
          if (io.path !== st.seen) adopt(st, io.path ?? null);
          st.k = 0;
          if (st.n === 0) return;
        }
        const at = st.phase * st.total;
        let k: number = st.k;
        while (k < st.n - 1 && cum[k + 1] <= at) k++;
        st.k = k;
        const a = k * 2;
        const b = k + 1 < st.n ? a + 2 : 0;
        const w = cum[k + 1] - cum[k];
        const t = w > 1e-12 ? (at - cum[k]) / w : 0;
        ol[i] = (pts[a] + (pts[b] - pts[a]) * t) * size;
        or[i] = (pts[a + 1] + (pts[b + 1] - pts[a + 1]) * t) * size;
      }
    },
    reset(st) {
      st.phase = 0;
      st.k = 0;
    },
  }),
  async render(ctx) {
    const p = ctx.params;
    const img = ctx.in.image;
    const long = Math.max(img.width, img.height);
    const s = Math.min(1, READ_SIDE / long);
    const w = Math.max(1, Math.round(img.width * s));
    const h = Math.max(1, Math.round(img.height * s));
    const rgba = await ctx.gpu.read(shrink(ctx.gpu, img, w, h), true);
    const depth = ctx.in.depth ? await ctx.gpu.read(shrink(ctx.gpu, ctx.in.depth, w, h), true) : null;
    const path = traceOutlinePath(
      rgba,
      w,
      h,
      // sensitivity 0.5 is the tracer's own default threshold (0.25); more sensitive = a smaller step counts as an edge
      { edgeThreshold: 0.5 - 0.5 * p.sensitivity, detail: p.detail, workSize: 256, maxPoints: MAX_POINTS },
      depth,
    );
    ctx.host.publishPath?.(ctx.nodeId, path, ctx.time.seconds);
    return {};
  },
});

/**
 * Take over a drawing at the end of a draw: copy its points into the preallocated buffers and work out how long each segment
 * takes. Drawn segments take time in proportion to their length (an even beam speed); jump segments (and the closing step back to
 * the start) are squeezed so that all of them together take at most JUMP_SHARE of the draw. A null drawing means silence.
 */
function adopt(st: { pts: Float32Array; jump: Uint8Array; cum: Float64Array; n: number; total: number; k: number; seen: OutlinePathData | null }, path: OutlinePathData | null): void {
  st.seen = path;
  st.k = 0;
  const n = path ? Math.min(MAX_POINTS, path.points.length >> 1) : 0;
  st.n = n;
  if (!path || n === 0) {
    st.total = 0;
    return;
  }
  st.pts.set(path.points.subarray(0, n * 2));
  st.jump.set(path.jump.subarray(0, n));
  const pts = st.pts;
  const cum = st.cum;
  // pass 1: lengths of the segments into cum[k + 1], and their sums by kind
  let drawn = 0;
  let jumped = 0;
  for (let k = 0; k < n; k++) {
    const a = k * 2;
    const b = k + 1 < n ? a + 2 : 0;
    const len = Math.hypot(pts[b] - pts[a], pts[b + 1] - pts[a + 1]);
    const isJump = k + 1 >= n || st.jump[k + 1] === 1;
    cum[k + 1] = isJump ? -len : len; // the sign remembers the kind until pass 2
    if (isJump) jumped += len;
    else drawn += len;
  }
  const squeeze = drawn > 1e-9 ? Math.min(1, (JUMP_SHARE * drawn) / Math.max(jumped, 1e-9)) : 1;
  // pass 2: running time-weights
  let at = 0;
  cum[0] = 0;
  for (let k = 0; k < n; k++) {
    const v = cum[k + 1];
    at += v < 0 ? -v * squeeze : v;
    cum[k + 1] = at;
  }
  st.total = at > 1e-9 ? at : 1e-9;
}
