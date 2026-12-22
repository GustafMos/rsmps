import { defineNode } from '../../define';
import { mod } from '../../lib/util-time';
import type { ImageValue } from '../../types';

/**
 * Video feedback: out[n] = over(in[n], T(out[n-1])), T = warp + zoom + rotate + shift + hue + blur + gain.
 *
 * Nodes are stateless, so the recursion is a BOUNDED FOLD that is a pure function of the frame number: with K = Memory, time is cut into
 * epochs of K frames and out[f] folds the input frames from the start of the PREVIOUS epoch up to f, starting from transparent (the trail
 * remembers K to 2K frames). With Loop on the epochs are those of the loop (the last one takes the remainder) and the fold wraps around the
 * seam, so frame N is frame 0 exactly.
 * Playing forward is one constant cost with no restarts: the node keeps TWO windows, A (the output) and B (the one that starts with the
 * current epoch), as the picture and a hidden `carry` picture of its cache entry. Each frame both advance one pass (2 passes, one input
 * evaluation); at an epoch start A continues from B's state and B starts over (also 2 passes). `ctx.previous({ wrap: true })` and
 * `previous({ carry: true })` give last frame's states; they are the same pixels the fold produces (bit for bit, tested), so the
 * cache is purely an optimisation. After a scrub the fold costs up to ~3K passes and up to 2K input evaluations once.
 * A still input needs no pulls and no clock: the fold of identical frames, K passes, cached like any static result.
 */
export default defineNode({
  id: 'feedback',
  title: 'Feedback',
  category: 'time',
  description:
    'Endless video feedback: every frame is laid over a zoomed, turned, shifted, recolored and softened copy of the previous result, so trails spiral into tunnels. Memory is a bounded number of frames, so any frame renders the same in any order, and a looping project loops. For a fixed number of fading copies use Echo or Feedback Warp.',
  guide: {
    does: 'Endless video feedback: every frame is laid over a zoomed, turned, shifted, recolored and softened copy of the previous result, so trails spiral into tunnels.',
    steps: [
      'Wire a picture into Image. You can also wire a picture into Warp (optional).',
      'Change Memory, Gain and Zoom per frame in the panel until it looks right. Turn on Live trail to smear what you do while it plays, like a video mixer.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
      'To let the trail pass through effects, press Loop through an effect on the Do more page. It wires Last result through a Blur and back into Feedback. Swap the Blur for any chain of effects.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['echo', 'time-displace', 'frame-array'],
  },
  keywords: ['video feedback', 'trails', 'recursive', 'tunnel', 'smear', 'echo', 'infinite', 'droste', 'ghost', 'afterimage'],
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    warp: { type: 'image', label: 'Warp (optional)' },
    loopBack: {
      type: 'image',
      label: 'Feedback',
      aka: ['Loop back'],
      lazy: true,
      hint: 'Wire the end of a chain of effects that starts at Last result. The trail then passes through those effects every frame, so the damage builds up. Nothing wired: the node loops by itself.',
    },
  },
  outputs: {
    image: { type: 'image', label: 'Image' },
    lastResult: {
      type: 'image',
      label: 'Last result',
      delayed: true,
      visibleIf: () => true,
    },
  },
  usesPrevious: true,
  // Live trail: the history is identified by the wiring alone, so editing any setting (here or upstream) keeps the trail.
  previousLoose: (p) => !!p.live,
  params: {
    live: {
      type: 'bool',
      default: false,
      label: 'Live trail',
      hint: 'Smears whatever happens while it plays: moving the picture by hand, changing settings. The trail is not rebuilt from the timeline, so a jump in time starts it fresh.',
    },
    memory: {
      type: 'number', perFrame: 'count',
      default: 24,
      min: 1,
      max: 240,
      softMax: 120,
      step: 1,
      integer: true,
      label: 'Memory',
      hint: 'In frames. The trail remembers this many to twice this many frames. While you watch, a jump in time or a change shows a quick version of the trail; exports always use the exact trail.',
    },
    decay: { type: 'number', perFrame: 'multiply', default: 0.92, min: 0, max: 1, step: 0.005, label: 'Gain', aka: ['Gain per frame'], hint: 'How much of the previous result survives each frame. 1 never fades.' },
    zoom: { type: 'number', perFrame: 'multiply', default: 1.02, min: 0.8, max: 1.25, step: 0.001, label: 'Zoom per frame', hint: 'Above 1 the trail grows outward, below 1 it sinks into a tunnel.' },
    rotate: { type: 'number', perFrame: 'add', default: 0, min: -45, max: 45, step: 0.05, unit: 'deg', label: 'Turn per frame' },
    shiftX: { type: 'number', perFrame: 'add', default: 0, min: -200, max: 200, softMax: 50, step: 0.25, unit: 'px', label: 'Shift X per frame' },
    shiftY: { type: 'number', perFrame: 'add', default: 0, min: -200, max: 200, softMax: 50, step: 0.25, unit: 'px', label: 'Shift Y per frame' },
    pivotX: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, unit: 'norm', label: 'Pivot X' },
    pivotY: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, unit: 'norm', label: 'Pivot Y' },
    hueShift: { type: 'number', perFrame: 'add', default: 0, min: -180, max: 180, step: 0.5, unit: 'deg', label: 'Hue shift', hint: 'Per frame.' },
    blur: { type: 'number', perFrame: 'spread', default: 0, min: 0, max: 20, softMax: 6, step: 0.1, unit: 'px', label: 'Blur per frame' },
    warpMode: {
      type: 'enum',
      default: 'picture',
      label: 'Warp Mode',
      hint: 'What the Warp picture means. Picture: its red and green push the trail around (0.5 = no push). Motion Vectors: for the Flow output of Optical Flow, the trail is pushed along the motion in the picture.',
      options: [
        { value: 'picture', label: 'Picture' },
        { value: 'motion', label: 'Motion Vectors', hint: 'For the Flow output of Optical Flow: the trail is pushed along the motion in the picture.' },
      ],
    },
    warpAmount: { type: 'number', perFrame: 'add', perFrameWhen: (p: Record<string, unknown>) => p.warpMode !== 'motion', default: 8, min: 0, max: 100, softMax: 40, step: 0.5, unit: 'px', label: 'Warp amount', hint: 'Used when an image is wired to Warp. Picture mode: how far its red and green push the trail around (0.5 = no push). Motion Vectors mode: 8 follows the measured motion exactly, more overshoots, less lags.' },
  },
  summary: (p, wired) =>
    wired?.has('loopBack') ? `loops through your effects · x${p.zoom} · gain ${p.decay}` : `${p.memory} frames · x${p.zoom} · gain ${p.decay}`,
  async render(ctx) {
    // Last result is this node's own picture (the engine hands it on one frame late through its delayed wires, and the viewer shows it one frame late too).
    const made = (await (async () => {
    const p = ctx.params;
    const src = ctx.in.image;
    const gpu = ctx.gpu;
    const warp = ctx.in.warp ?? null;
    const K = Math.max(1, Math.round(p.memory));
    const rot = (p.rotate * Math.PI) / 180;

    const step = (cur: ImageValue, acc: ImageValue | null): ImageValue =>
      gpu.pass({
        label: 'feedback',
        size: src,
        format: 'rgba16float',
        textures: { cur, acc, warp },
        uniforms: {
          gain: p.decay,
          scl: Math.max(0.05, p.zoom),
          rot,
          shf: [p.shiftX, p.shiftY],
          piv: [p.pivotX, p.pivotY],
          hue: p.hueShift / 360,
          blur: p.blur,
          wamt: p.warpAmount,
          wmot: p.warpMode === 'motion' ? 1 : 0,
        },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let a = textureSampleLevel(cur, smpNearest, uv, 0.0);
  ${acc ? '' : 'return a;'}
  ${
    acc
      ? `var tuv = uv;
  ${warp ? `let wrg = textureSampleLevel(warp, smp, uv, 0.0).rg;
  // Motion Vectors: wrg is signed motion as a fraction of the picture per frame, so the trail (read from where it came from) steps back by it
  if (u.wmot > 0.5) { tuv -= wrg * (u.wamt / 8.0); } else { tuv += (wrg - 0.5) * 2.0 * u.wamt / u.size; }` : ''}
  let pp = (tuv - u.piv) * u.size - u.shf;
  let c = cos(-u.rot); let s = sin(-u.rot);
  let r = vec2f(c * pp.x - s * pp.y, s * pp.x + c * pp.y) / u.scl;
  let q = u.piv + r / u.size;
  var e = textureSampleLevel(acc, smp, q, 0.0);
  if (u.blur > 0.3) {
    let t = u.blur / u.size;
    e = e * 0.25
      + (textureSampleLevel(acc, smp, q + vec2f(t.x, 0.0), 0.0) + textureSampleLevel(acc, smp, q - vec2f(t.x, 0.0), 0.0)
       + textureSampleLevel(acc, smp, q + vec2f(0.0, t.y), 0.0) + textureSampleLevel(acc, smp, q - vec2f(0.0, t.y), 0.0)) * 0.1875;
  }
  if (abs(u.hue) > 0.00001) {
    var sc = unpremul(e);
    var hsv = rgbToHsv(clamp(sc.rgb, vec3f(0.0), vec3f(1.0)));
    hsv.x = fract(hsv.x + u.hue + 1.0);
    sc = vec4f(hsvToRgb(hsv), sc.a);
    e = premul(sc);
  }
  let inside = f32(all(q >= vec2f(0.0)) && all(q <= vec2f(1.0)));
  e = e * (u.gain * inside);
  return a + e * (1.0 - a.a);`
      : ''
  }
}`,
      });

    // Feedback wired: the trail passes through the wired effects. Last result (delayed: the engine hands the chain this node's picture from
    // the previous frame) -> effects -> Feedback; each frame lays the incoming picture over that chain's result. The history is limited to
    // Memory frames (this frame is depth 0, each delayed step back is one deeper; at Memory - 1 the node starts fresh). With Loop on, frame 0
    // follows the LAST frame (the engine wraps the delayed read), so the seam closes the way the plain mode closes it; with Loop off, frame 0
    // starts fresh. A preview that started cold has less history (the engine caps delayed steps); an export is exact.
    if (ctx.inputSignature('loopBack') !== '') {
      const t = ctx.time;
      const total = Math.max(1, Math.round(t.loopSeconds * t.fps));
      const depth = ctx.delayDepth;
      const room = Math.min(K, t.loop ? total : K) - 1;
      const hasPast = t.loop ? total > 1 : Math.round(t.frame) > 0;
      const back = hasPast && depth < room ? ((await ctx.pull('loopBack')) as ImageValue | null) : null;
      const out = step(src, back && back.width === src.width && back.height === src.height ? back : null);
      return { image: out, lastResult: out } as never;
    }

    // Live trail: one step from last frame's picture, whatever the input is. No fold and no still shortcut, so edits made while playing smear.
    if (p.live) {
      const prev = ctx.previous({ wrap: true });
      return { image: step(src, prev && prev.width === src.width && prev.height === src.height ? prev : null) };
    }

    // A still input: the fold of identical frames. No input evaluation beyond the one the kernel already did, and no clock read.
    if (!ctx.inputVaries('image')) {
      let acc: ImageValue | null = null;
      for (let i = 0; i < K; i++) {
        const next: ImageValue = step(src, acc);
        if (acc) gpu.recycle(acc);
        acc = next;
      }
      return { image: acc as ImageValue };
    }

    const t = ctx.time;
    const total = Math.max(1, Math.round(t.loopSeconds * t.fps));
    const loop = t.loop;
    const f = loop ? mod(t.frame, total) : Math.max(0, t.frame);

    // Epochs of K frames (with Loop on: floor(N / K) of them, the last one takes the remainder, so the schedule is periodic in N and the loop closes).
    // The output is the fold of the PREVIOUS epoch's start up to f (window A, K to 2K frames); window B starts with the current epoch and becomes
    // the output at the next one. Both advance one pass per frame, so playing forward costs a constant 2 passes and no restart ever happens.
    const epochs = loop ? Math.max(1, Math.floor(total / K)) : Infinity;
    const epochOf = (g: number) => Math.min(epochs - 1, Math.floor(g / K));
    const e = epochOf(f);
    const aStart = loop ? (e >= 1 ? (e - 1) * K : (epochs - 1) * K - total) : Math.max(0, (e - 1) * K);
    const bStart = e * K;
    // A new epoch begins at f (or the loop wraps): A continues from B's state of f - 1, B starts over.
    const restart = loop ? f === 0 || epochOf(f - 1) !== e : f > 0 && epochOf(f - 1) !== e;

    // A wired number (or a warp picture) that moves with time changes the recursion itself: a cached previous frame would be stale.
    const paramsMove = Object.keys(p).some((k) => ctx.inputVaries(k as never)) || ctx.inputVaries('warp');
    const fits = (v: ImageValue | null): v is ImageValue => !!v && v.width === src.width && v.height === src.height;
    if (!paramsMove && (loop ? total > 1 : f > 0)) {
      const prevB = ctx.previous({ wrap: true, carry: true });
      const prevA = restart ? null : ctx.previous({ wrap: true });
      if (fits(prevB) && (restart || fits(prevA))) {
        const a = step(src, restart ? prevB : prevA);
        const b = step(src, restart ? null : prevB);
        return { image: a, carry: b } as never;
      }
    }

    // The viewer's player follows the wall clock and SKIPS frames when the graph is slower than the project, so frame f - 1 is often
    // never rendered and the cache misses. The exact fold would then pull up to 2K input frames (each one re-renders the whole upstream
    // chain), which makes the frame slower still and the player skip even more. So the preview approximates; an export (quality 'final') is
    // always exact and never takes these paths.
    const preview = ctx.quality === 'preview';
    const canStep = !paramsMove && (loop ? total > 1 : f > 0);
    if (preview && canStep) {
      // a) The nearest earlier frame g = f - d with both windows cached: advance ONE step from it with the current input only (2 passes, 0 pulls).
      const dMax = Math.min(f - aStart, 2 * K);
      for (let d = 2; d <= dMax; d++) {
        const g = f - d;
        if (!loop && g < 0) break;
        const gA = ctx.previous({ wrap: true, back: d });
        const gB = ctx.previous({ wrap: true, carry: true, back: d });
        if (!fits(gA) || !fits(gB)) continue;
        // A restart lies in (g, f] when g is in another epoch (a wrap around the loop counts as one).
        const crossed = g < 0 || epochOf(g) !== e;
        if (crossed && !loop && e - epochOf(g) > 1) continue; // more than one epoch back: B_g does not start where A must
        const a = step(src, crossed ? gB : gA);
        const b = step(src, crossed ? null : gB);
        return { image: a, carry: b } as never;
      }
    }
    // b) Nothing cached nearby (after a scrub or a settings edit): the same fold as below, but pulling at most 3 input frames, spread evenly
    // over the window; every step uses the nearest sample at or before it. Same number of passes, far fewer upstream renders.
    const span = f - aStart;
    const samples: number[] = [];
    if (preview && canStep && span > 1) {
      const n = Math.min(3, span);
      for (let i = 0; i < n; i++) {
        const g = aStart + (n === 1 ? 0 : Math.round((i * (span - 1)) / (n - 1)));
        if (!samples.includes(g)) samples.push(g);
      }
    }
    const sampled = new Map<number, ImageValue>();
    if (samples.length) {
      for (const g of samples) {
        const at = loop ? mod(g, total) : g;
        const v = (await ctx.pull('image', { seconds: at / t.fps })) as ImageValue | null;
        if (fits(v)) sampled.set(g, v);
      }
    }

    // From scratch: the same folds, A from its start and B from its own, sharing every pulled frame.
    const share = aStart === bStart;
    let accA: ImageValue | null = null;
    let accB: ImageValue | null = null;
    for (let g = aStart; g <= f; g++) {
      let frame: ImageValue = src;
      if (samples.length) {
        if (g !== f) {
          let near: ImageValue | undefined;
          for (const sg of samples) if (sg <= g && sampled.has(sg)) near = sampled.get(sg);
          frame = near ?? sampled.get(samples.find((x) => sampled.has(x)) ?? NaN) ?? src;
        }
      } else if (g !== f) {
        const at = loop ? mod(g, total) : g;
        const v = (await ctx.pull('image', { seconds: at / t.fps })) as ImageValue | null;
        if (fits(v)) frame = v;
      }
      const nextA: ImageValue = step(frame, accA);
      if (accA) gpu.recycle(accA);
      accA = nextA;
      if (!share && g >= bStart) {
        const nextB: ImageValue = step(frame, accB);
        if (accB) gpu.recycle(accB);
        accB = nextB;
      }
    }
    return { image: accA as ImageValue, carry: (share ? accA : accB) as ImageValue } as never;
    })()) as unknown as Record<string, unknown>;
    return { ...made, lastResult: made.image } as never;
  },
});
