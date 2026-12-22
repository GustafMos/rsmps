import { defineNode } from '../../define';
import { colorSources } from '../../lib/color-source';
import { defineAudio } from '../../audio/types';
import { dbToLin } from '../../audio/dsp';

/** Points of the wave handed from the sound side to the picture side. */
export const SCOPE_POINTS = 96;
export const RING = 32768; // samples kept (power of two): twice the longest window, so a trigger point can be looked for
export const MASK = RING - 1;
const NAMES = Array.from({ length: SCOPE_POINTS }, (_, i) => `p${i}`);
const NAMES_L = Array.from({ length: SCOPE_POINTS }, (_, i) => `l${i}`);
const NAMES_R = Array.from({ length: SCOPE_POINTS }, (_, i) => `r${i}`);
/** Pitch bars: how many, and the sound-side settings of the small FFT behind them. */
export const SPECTRUM_BARS = 48;
export const FFT_N = 2048;
const FFT_LOG = 11;
const SPEC_RATE = 30; // updates per second
const NAMES_S = Array.from({ length: SPECTRUM_BARS }, (_, i) => `s${i}`);
/** Most past screenfuls the 3D styles keep. */
const MAX_HISTORY = 48;
const MAX_TUNNEL = 24;

/** Auto level: the peak every sound is brought to before Input boost, the most it may be turned up, and how slowly it lets go (seconds). */
const AUTO_PEAK = 0.25;
const AUTO_MAX = 32;
const AUTO_HOLD = 3;

/** Styles that need each extra set of numbers from the sound side. */
const isXY = (style: unknown) => style === 'xy' || style === 'xyDepth';
const isSpectrum = (style: unknown) => style === 'bars' || style === 'spectrumRing';
const isHistory = (style: unknown) => style === 'waterfall' || style === 'xyDepth';

const STYLE_WORDS: Record<string, string> = {
  line: 'Line',
  filled: 'Filled',
  mirror: 'Mirrored',
  dots: 'Dots',
  ring: 'Ring',
  xy: 'Stereo XY',
  bars: 'Pitch bars',
  spectrumRing: 'Pitch ring',
  waterfall: '3D waterfall',
  xyDepth: '3D stereo tunnel',
};

/**
 * Oscilloscope: draws the wave of a sound as a glowing line, like the screen of a sampler or a lab scope.
 *
 * Sound side (`audio`, runs in the AudioWorklet): keeps the last half second of the sound and, a hundred times a second,
 * publishes one screenful of it as 96 numbers `p0..p95`. With Steady on, the screenful starts where the wave crosses zero going up,
 * which is what makes a held note stand still instead of sliding sideways. Each number is the strongest sample of its
 * slice of time, so a long window still shows the outline of the sound instead of a random thin trace.
 * Extra numbers are published ONLY when a style needs them:
 *   - Stereo XY styles: `l0..l95` and `r0..r95`, consecutive decimated left and right samples (not strongest-sample).
 *   - Pitch styles: `s0..s47`, the loudness of 48 log-spaced pitch bands (0..1), from a 2048-point FFT 30 times a second,
 *     with a smoothed fall-off.
 * Picture side (`render`): reads the numbers through `Host.signal` and draws with its glow. The 3D styles (waterfall, tunnel) keep
 * their history as a hidden picture (`usesPrevious` + `carry`): 96 wide, one row per past frame, shifted one row each frame; with no
 * previous frame every row is the current one. The `wave` output is always the wave itself: 96 x 1 pixels, grey 0.5 = silence.
 * This file must only import audio code: it is bundled into the AudioWorklet.
 */
export default defineNode({
  id: 'oscilloscope',
  title: 'Oscilloscope',
  category: 'generate',
  description: 'Draws a sound as a glowing picture: its wave, a ring, a stereo trace, pitch bars, or a 3D landscape of the last moments. Wire any sound in: a clip, the microphone, a synth.',
  keywords: ['waveform', 'scope', 'audio', 'sound', 'wave', 'visualizer', 'visualiser', 'audio reactive', 'music', 'line', 'sampler', 'sp-404', 'lissajous', 'audio to video', 'meter', 'signal', 'spectrum', 'equalizer', 'bars', 'waterfall', 'vectorscope', 'stereo', 'ring', 'pitch'],
  guide: {
    does: 'Draws the sound you wire in as a glowing picture that moves with it, and gives the wave out as a thin strip other nodes can follow.',
    steps: [
      'Wire a sound (a clip, the microphone or a synth) into Sound. The picture starts moving at once.',
      'Pick a Style: a line, a ring, pitch bars, a stereo trace, or a 3D landscape of the last moments.',
      'Raise Input boost for a taller wave, and Glow for a brighter light. Auto level keeps quiet and loud sounds the same size.',
      'To let another node follow the sound (for example the spiral\'s Edge wobble), wire Wave into it.',
    ],
    needs: [{ input: 'audio', hint: 'Wire the sound you want to see into Sound.' }],
    seeAlso: ['infinite-zoom', 'echo', 'feedback'],
  },
  inputs: { audio: { type: 'audio', label: 'Sound' }, size: { type: 'image', label: 'Size from' } },
  outputs: { image: { type: 'image', label: 'Image' }, wave: { type: 'image', label: 'Wave' } },
  optionalOutputs: ['wave'],
  usesPrevious: true,
  params: {
    gain: { type: 'number', default: 6, min: -24, max: 48, step: 0.5, unit: 'db', label: 'Input boost', hint: 'How big the picture is drawn.' },
    auto: { type: 'bool', default: true, absent: false, label: 'Auto level', hint: 'Turns a quiet sound up and a loud one down before Input boost, so a phone microphone draws as big a wave as a song. Off: a quiet sound draws a small wave.', visibleIf: (p) => !isXY(p.style) },
    style: {
      type: 'enum',
      default: 'line',
      options: [
        { value: 'line', label: 'Line' },
        { value: 'filled', label: 'Filled' },
        { value: 'mirror', label: 'Mirrored' },
        { value: 'dots', label: 'Dots' },
        { value: 'ring', label: 'Ring' },
        { value: 'xy', label: 'Stereo XY' },
        { value: 'bars', label: 'Bars' },
        { value: 'spectrumRing', label: 'Pitch ring' },
        { value: 'waterfall', label: '3D waterfall' },
        { value: 'xyDepth', label: '3D stereo tunnel' },
      ],
      label: 'Style',
      hint: 'Stereo XY: left sound goes across, right sound goes up and down (a mono sound is a diagonal line). Bars: low pitches on the left, high on the right.',
    },
    window: { type: 'number', default: 25, min: 2, max: 250, step: 1, label: 'Time shown ms', hint: 'How much sound fits across the screen. Short: single waves. Long: the outline of the sound.', visibleIf: (p) => !isSpectrum(p.style) },
    steady: { advanced: true, type: 'bool', default: true, label: 'Steady', hint: 'Starts the picture where the wave crosses zero going up, so a held note stands still.', visibleIf: (p) => !isSpectrum(p.style) && !isXY(p.style) },
    direction: { advanced: true, type: 'enum', default: 'across', options: [{ value: 'across', label: 'Left to right' }, { value: 'down', label: 'Top to bottom' }], label: 'Direction', visibleIf: (p) => ['line', 'filled', 'mirror', 'dots', 'bars'].includes(String(p.style ?? 'line')) },
    depth: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Depth', hint: 'How far into the distance the past moments reach.', visibleIf: (p) => isHistory(p.style) },
    history: { type: 'number', perFrame: 'count', default: 16, min: 4, max: MAX_HISTORY, step: 1, integer: true, label: 'Trail length', hint: 'How many past moments stay visible, one per frame. The tunnel keeps at most 24.', visibleIf: (p) => isHistory(p.style) },
    tilt: { type: 'number', default: 0, min: -40, max: 40, step: 1, unit: 'deg', label: 'Tilt', hint: 'How high you look down on the waterfall. 0 is the usual view; higher spreads the lines out, lower squeezes them flat.', visibleIf: (p) => p.style === 'waterfall' },
    side: { type: 'number', default: 0, min: -40, max: 40, step: 1, unit: 'deg', label: 'Turn', hint: 'Looks at the waterfall from the side: the far lines slide left (negative) or right (positive).', visibleIf: (p) => p.style === 'waterfall' },
    turn: { advanced: true, type: 'number', default: 20, min: -180, max: 180, step: 1, unit: 'deg', label: 'Turn speed', hint: 'Degrees per second the tunnel slowly turns.', visibleIf: (p) => p.style === 'xyDepth' },
    thickness: { type: 'number', default: 3, min: 0.5, max: 40, step: 0.5, unit: 'px', label: 'Thickness' },
    glow: { type: 'number', default: 0.6, min: 0, max: 2, step: 0.01, label: 'Glow' },
    glowSize: { advanced: true, type: 'number', default: 14, min: 1, max: 120, step: 1, unit: 'px', label: 'Glow size' },
    pixels: { advanced: true, type: 'number', default: 0, min: 0, max: 64, step: 1, unit: 'px', label: 'Pixel size', artPixel: true, hint: 'Above 0 the picture is drawn in blocks, like a small low-resolution screen. Wire Pixelate\'s Pixel size in, or pick it under Same pixel size as..., to line up with other pixel effects.' },
    color: { type: 'color', default: [0.82, 0.88, 1, 1], label: 'Line color', perPixel: true },
    glowColor: { advanced: true, type: 'color', default: [0.25, 0.45, 1, 1], label: 'Glow color', perPixel: true },
    background: {
      type: 'color',
      default: [0, 0, 0, 0],
      // Saved before the background became see-through: those scopes were drawn on black.
      absent: [0, 0, 0, 1],
      label: 'Background',
      perPixel: true,
      hint: 'See-through by default, so the scope lies over whatever is behind it. Raise its alpha for a solid background.',
    },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('audio')) return 'needs a sound';
    const style = String(p.style ?? 'line');
    const word = STYLE_WORDS[style] ?? style;
    return isSpectrum(style) ? word : `${word} · ${p.window} ms`;
  },
  audio: defineAudio({
    create: (ctx) => {
      const { hann, rev, cos, sin } = makeFftTables();
      // band edges in bins: log-spaced from 40 Hz up to 16 kHz (or just under the top of what the sound card can carry)
      const fmin = 40;
      const fmax = Math.min(16000, ctx.sampleRate * 0.45);
      const binHz = ctx.sampleRate / FFT_N;
      const edges = new Float32Array(SPECTRUM_BARS + 1);
      for (let k = 0; k <= SPECTRUM_BARS; k++) edges[k] = (fmin * Math.pow(fmax / fmin, k / SPECTRUM_BARS)) / binHz;
      return {
        ring: new Float32Array(RING),
        ringL: new Float32Array(RING),
        ringR: new Float32Array(RING),
        n: 0,
        peak: 0,
        level: 1,
        since: 0,
        every: Math.max(64, Math.round(ctx.sampleRate / 100)),
        sinceS: 0,
        everyS: Math.max(256, Math.round(ctx.sampleRate / SPEC_RATE)),
        hann,
        rev,
        cos,
        sin,
        edges,
        re: new Float32Array(FFT_N),
        im: new Float32Array(FFT_N),
        mag: new Float32Array(FFT_N / 2 + 1),
        smooth: new Float32Array(SPECTRUM_BARS),
      };
    },
    process(st, io) {
      const p = io.params;
      const src = io.in.audio;
      const frames = io.frames;
      const boost = dbToLin(p.gain);
      const xy = isXY(p.style);
      // Auto level: follow the loudest recent moment (up at once, down slowly) and scale it to AUTO_PEAK; near-silence is not blown up
      let to = 1;
      if (p.auto && !xy) {
        let top = 0;
        if (src) for (let i = 0; i < frames; i++) top = Math.max(top, Math.abs(src[0][i] + src[1][i]) * 0.5);
        st.peak = Math.max(top, st.peak * Math.exp(-frames / (AUTO_HOLD * io.sampleRate)));
        to = Math.min(AUTO_MAX, AUTO_PEAK / Math.max(st.peak, 1e-6));
      }
      const from = p.auto && !xy ? Math.min(st.level, to * 4) : to;
      st.level = to;
      for (let i = 0; i < frames; i++) {
        const g = boost * (from + ((to - from) * (i + 1)) / frames);
        const l = src ? src[0][i] * g : 0;
        const r = src ? src[1][i] * g : 0;
        const at = (st.n + i) & MASK;
        st.ring[at] = (l + r) * 0.5;
        if (xy) {
          st.ringL[at] = l;
          st.ringR[at] = r;
        }
      }
      st.n += frames;
      st.since += frames;
      st.sinceS += frames;
      if (isSpectrum(p.style) && st.sinceS >= st.everyS) {
        st.sinceS = 0;
        spectrum(st);
        for (let k = 0; k < SPECTRUM_BARS; k++) io.signal(NAMES_S[k], st.smooth[k]);
      }
      if (st.since < st.every) return;
      st.since = 0;
      const w = Math.min(RING / 2 - 1, Math.max(SCOPE_POINTS, Math.round((p.window / 1000) * io.sampleRate)));
      let start = st.n - w;
      if (p.steady) {
        // the latest upward zero crossing that still leaves a whole window after it
        for (let j = st.n - w; j > st.n - 2 * w && j > 0; j--) {
          if (st.ring[(j - 1) & MASK] < 0 && st.ring[j & MASK] >= 0) {
            start = j;
            break;
          }
        }
      }
      if (start < 0) start = 0;
      const step = w / SCOPE_POINTS;
      for (let k = 0; k < SCOPE_POINTS; k++) {
        const a = Math.floor(start + k * step);
        const b = Math.max(a + 1, Math.floor(start + (k + 1) * step));
        let best = 0;
        for (let j = a; j < b; j++) {
          const v = st.ring[j & MASK];
          if (Math.abs(v) > Math.abs(best)) best = v;
        }
        io.signal(NAMES[k], best < -1 ? -1 : best > 1 ? 1 : best);
      }
      if (xy) {
        // the stereo trace: raw left and right samples, always the latest window (no zero-crossing search)
        const from = st.n - w;
        for (let k = 0; k < SCOPE_POINTS; k++) {
          const j = Math.max(0, Math.floor(from + k * step));
          const l = st.ringL[j & MASK];
          const r = st.ringR[j & MASK];
          io.signal(NAMES_L[k], l < -1 ? -1 : l > 1 ? 1 : l);
          io.signal(NAMES_R[k], r < -1 ? -1 : r > 1 ? 1 : r);
        }
      }
    },
  }),
  render(ctx) {
    const p = ctx.params;
    const t = ctx.time.seconds; // reading the clock makes this node re-render every frame
    const style = String(p.style);
    const sig = (name: string): number => ctx.host.signal?.(ctx.nodeId, name, t) ?? 0;
    const size = ctx.in.size ?? ctx.canvas;
    const gpu = ctx.gpu;
    const m = Math.min(size.width, size.height);
    const mono = (): Float32Array => {
      const d = new Float32Array(SCOPE_POINTS * 4);
      for (let k = 0; k < SCOPE_POINTS; k++) d[k * 4] = sig(NAMES[k]);
      return d;
    };

    // The numbers this style draws from: the wave, or left (red) and right (green), or the pitch bars.
    let data: Float32Array;
    let count = SCOPE_POINTS;
    if (isXY(style)) {
      data = new Float32Array(SCOPE_POINTS * 4);
      for (let k = 0; k < SCOPE_POINTS; k++) {
        data[k * 4] = sig(NAMES_L[k]);
        data[k * 4 + 1] = sig(NAMES_R[k]);
      }
    } else if (isSpectrum(style)) {
      count = SPECTRUM_BARS;
      data = new Float32Array(SPECTRUM_BARS * 4);
      for (let k = 0; k < SPECTRUM_BARS; k++) data[k * 4] = sig(NAMES_S[k]);
    } else data = mono();
    const wave = gpu.dataTexture(data, count, 1);

    const outputs: Record<string, unknown> = {};
    if (ctx.wants('wave')) {
      const strip = count === SCOPE_POINTS && !isXY(style) ? wave : gpu.dataTexture(mono(), SCOPE_POINTS, 1);
      outputs.wave = gpu.pass({
        label: 'oscilloscope wave',
        size: { width: SCOPE_POINTS, height: 1 },
        textures: { strip },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let v = clamp(textureLoad(strip, vec2i(i32(px.x), 0), 0).r, -1.0, 1.0);
  let g = 0.5 + 0.5 * v;
  return vec4f(g, g, g, 1.0);
}`,
      });
    }

    const down = p.direction === 'down' && ['line', 'filled', 'mirror', 'dots', 'bars'].includes(style);
    const along = down ? size.height : size.width;
    const glowR = (p.glow > 0 ? p.glowSize * 3 : 0) + p.thickness + p.pixels;
    const cs = colorSources(ctx, ['color', 'glowColor', 'background']);
    const base = {
      n: count,
      thick: Math.max(0.25, p.thickness / 2),
      glow: p.glow,
      glowSize: Math.max(0.5, p.glowSize),
      cell: p.pixels,
      ...cs.uniforms,
    };

    if (isHistory(style)) {
      const rows = Math.max(2, Math.min(style === 'xyDepth' ? MAX_TUNNEL : MAX_HISTORY, Math.round(p.history)));
      // the hidden history: 96 wide, one row per past frame (row 0 = now), shifted one row every frame
      const prev = ctx.previous({ carry: true });
      const fits = !!prev && prev.width === SCOPE_POINTS && prev.height === rows;
      const hist = gpu.pass({
        label: fits ? 'oscilloscope history' : 'oscilloscope history start',
        size: { width: SCOPE_POINTS, height: rows },
        format: 'rgba16float',
        textures: { cur: wave, prev: fits ? prev : null },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let col = i32(px.x);
  let row = i32(px.y);
  let c = textureLoad(cur, vec2i(col, 0), 0);
  ${fits ? 'if (row > 0) { return textureLoad(prev, vec2i(col, row - 1), 0); }' : ''}
  return vec4f(c.r, c.g, 0.0, 1.0);
}`,
      });
      let image;
      if (style === 'waterfall') {
        image = gpu.pass({
          label: 'oscilloscope waterfall',
          size,
          textures: { hist, ...cs.textures },
          uniforms: { ...base, rows, depthK: p.depth * 3, spread: Math.max(0.05, 1 + p.tilt / 45), slide: p.side / 45, reach: Math.min(8, Math.ceil((glowR * 1.5) / Math.max(1, (size.width * 0.96 * 0.5) / (SCOPE_POINTS - 1))) + 1) },
          wgsl: cs.wgsl + COMMON + WATERFALL,
        });
      } else {
        // the tunnel has many segments to test per pixel: draw its light at a smaller size and enlarge it (the glow is soft anyway)
        const sc = Math.min(1, 640 / Math.max(size.width, size.height));
        const small = { width: Math.max(2, Math.round(size.width * sc)), height: Math.max(2, Math.round(size.height * sc)) };
        const turn = (p.turn * Math.PI * t) / 180;
        const scene = gpu.pass({
          label: 'oscilloscope tunnel',
          size: small,
          textures: { hist, ...cs.textures },
          uniforms: {
            ...base,
            thick: Math.max(0.25, (p.thickness / 2) * sc),
            glowSize: Math.max(0.5, p.glowSize * sc),
            cell: 0,
            rows,
            depthK: p.depth * 3,
            cs: Math.cos(turn),
            sn: Math.sin(turn),
            marg: (p.glow > 0 ? p.glowSize * 4.5 : 0) * sc + (p.thickness / 2) * sc + 1,
          },
          wgsl: cs.wgsl + COMMON + TUNNEL,
        });
        image = gpu.pass({ label: 'oscilloscope enlarge', size, textures: { scene, ...cs.textures }, uniforms: { ...cs.uniforms, cell: p.pixels }, wgsl: cs.wgsl + ENLARGE });
        gpu.recycle(scene);
      }
      outputs.image = image;
      outputs.carry = hist;
      return outputs as never;
    }

    // how many neighbouring pieces of the line a pixel can be near: the glow radius, in points
    const reachOf = (pieceLen: number) => Math.min(24, Math.ceil(glowR / Math.max(1, pieceLen)) + 1);
    let wgsl = LINES;
    const uniforms: Record<string, number | boolean | number[]> = { ...base, down, reach: reachOf(along / (SCOPE_POINTS - 1)) };
    if (style === 'ring') {
      wgsl = RING_WGSL;
      uniforms.reach = reachOf((2 * Math.PI * 0.3 * m) / SCOPE_POINTS);
    } else if (style === 'xy') {
      wgsl = XY;
      uniforms.marg = (p.glow > 0 ? p.glowSize * 4.5 : 0) + base.thick + p.pixels;
    } else if (style === 'bars') wgsl = BARS;
    else if (style === 'spectrumRing') wgsl = PITCH_RING;
    else uniforms.style = style === 'filled' ? 1 : style === 'mirror' ? 2 : style === 'dots' ? 3 : 0;
    outputs.image = gpu.pass({ label: `oscilloscope ${style === 'filled' || style === 'mirror' || style === 'dots' ? 'line' : style}`, size, textures: { wave, ...cs.textures }, uniforms, wgsl: cs.wgsl + COMMON + wgsl });
    return outputs as never;
  },
});

/* ---- picture side shaders. Every loop is bounded (a few neighbours, 96 points or 48 bars at most) so 1080p stays cheap. ---- */

/** Shared by every style: the distance to the drawing becomes a line, a glow, and the light over the background. */
const COMMON = /* wgsl */ `
// where in the output frame this pixel is: the per-pixel colors are read there
var<private> g_uv: vec2f;
fn segDist(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let ab = b - a;
  let h = clamp(dot(p - a, ab) / max(dot(ab, ab), 0.0001), 0.0, 1.0);
  return length(p - a - ab * h);
}
fn qpos(px: vec2f) -> vec2f {
  if (u.cell >= 1.0) { return (floor(px / u.cell) + 0.5) * u.cell; }
  return px;
}
// distance d to the drawing -> (line, glow); fillH is a faint area glow
fn lh(d: f32, thick: f32, fillH: f32) -> vec2f {
  let aa = max(1.0, u.cell * 0.02);
  var line = 1.0 - smoothstep(thick - aa * 0.5, thick + aa * 0.5, d);
  if (u.cell >= 1.0) { line = step(d, thick + u.cell * 0.35); }
  let halo = max(exp(-max(d - thick, 0.0) / u.glowSize) * u.glow, fillH);
  return vec2f(line, min(halo, 1.0));
}
// premultiplied light and its coverage
fn lightOf(l: vec2f) -> vec4f {
  let rgb = color_at(g_uv).rgb * l.x + glowColor_at(g_uv).rgb * l.y * (1.0 - l.x);
  return vec4f(rgb, clamp(max(l.x, l.y), 0.0, 1.0));
}
fn compose(l: vec2f) -> vec4f {
  let li = lightOf(l);
  let bg = premul(background_at(g_uv));
  let rgb = min(bg.rgb * (1.0 - l.x) + li.rgb, vec3f(1.0));
  let a = clamp(bg.a + li.a * (1.0 - bg.a), 0.0, 1.0);
  return vec4f(min(rgb, vec3f(a)), a);
}
`;

/** Reading one point of the wave texture. */
const WAVE_FNS = /* wgsl */ `
fn wv(i: i32) -> f32 { return textureLoad(wave, vec2i(clamp(i, 0, i32(u.n) - 1), 0), 0).r; }
fn wvw(i: i32) -> f32 { let n = i32(u.n); return wv(((i % n) + n) % n); }
`;

/** Line, Filled, Mirrored, Dots. */
const LINES = WAVE_FNS + /* wgsl */ `
// position of point i in pixels: along the screen, and up or down from the middle by its value
fn pt(i: i32, sz: vec2f) -> vec2f { return vec2f(f32(i) / (u.n - 1.0) * sz.x, (0.5 - 0.46 * wv(i)) * sz.y); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  g_uv = uv;
  var q = qpos(px);
  var sz = u.size;
  if (u.down > 0.5) { q = q.yx; sz = sz.yx; }
  let fi = q.x / sz.x * (u.n - 1.0);
  let i0 = i32(floor(fi));
  let r = i32(u.reach);
  var d = 1.0e9;
  for (var k = -r; k <= r; k++) {
    let i = i0 + k;
    if (i < 0 || i >= i32(u.n) - 1) { continue; }
    let a = pt(i, sz);
    let b = pt(i + 1, sz);
    if (u.style > 2.5) { d = min(d, length(q - a)); } else { d = min(d, segDist(q, a, b)); }
    if (u.style > 1.5 && u.style < 2.5) {
      // mirrored: the same wave upside down
      d = min(d, segDist(q, vec2f(a.x, sz.y - a.y), vec2f(b.x, sz.y - b.y)));
    }
  }
  // filled / mirrored: the area between the wave and the middle line glows faintly
  var fillH = 0.0;
  if (u.style > 0.5 && u.style < 2.5) {
    let v = mix(wv(i0), wv(i0 + 1), fract(fi));
    let y = (0.5 - 0.46 * v) * sz.y;
    let mid = 0.5 * sz.y;
    // within the wave's distance from the middle, and (unless mirrored) on the wave's side of it
    var inside = step(abs(q.y - mid), abs(y - mid));
    if (u.style < 1.5 && (q.y - mid) * (y - mid) < 0.0) { inside = 0.0; }
    fillH = inside * 0.45;
  }
  return compose(lh(d, u.thick, fillH));
}`;

/** The wave wrapped round a circle. */
const RING_WGSL = WAVE_FNS + /* wgsl */ `
fn rp(i: i32, c: vec2f, r0: f32, amp: f32) -> vec2f {
  let rad = r0 + amp * wvw(i);
  let th = f32(i) / u.n * 6.2831853;
  return c + rad * vec2f(sin(th), -cos(th));
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  g_uv = uv;
  let q = qpos(px);
  let c = u.size * 0.5;
  let m = min(u.size.x, u.size.y);
  let r0 = 0.30 * m;
  let amp = 0.18 * m;
  let v = q - c;
  var ang = atan2(v.x, -v.y);
  if (ang < 0.0) { ang += 6.2831853; }
  let fi = ang / 6.2831853 * u.n;
  let i0 = i32(floor(fi));
  let r = i32(u.reach);
  var d = 1.0e9;
  for (var k = -r; k <= r; k++) {
    let i = i0 + k;
    d = min(d, segDist(q, rp(i, c, r0, amp), rp(i + 1, c, r0, amp)));
  }
  let rad = r0 + amp * mix(wvw(i0), wvw(i0 + 1), fract(fi));
  let fillH = step(length(v), rad) * 0.3 * min(u.glow, 1.0);
  return compose(lh(d, u.thick, fillH));
}`;

/** Stereo XY: left across, right up and down. */
const XY = /* wgsl */ `
fn xp(i: i32, c: vec2f, s: f32) -> vec2f {
  let t = textureLoad(wave, vec2i(i, 0), 0);
  return c + vec2f(t.r, -t.g) * s;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  g_uv = uv;
  let q = qpos(px);
  let c = u.size * 0.5;
  let s = 0.46 * min(u.size.x, u.size.y);
  var d = 1.0e9;
  var a = xp(0, c, s);
  for (var i = 0; i < i32(u.n) - 1; i++) {
    let b = xp(i + 1, c, s);
    // pieces too far away to reach the glow are skipped without measuring
    let lo = min(a, b) - u.marg;
    let hi = max(a, b) + u.marg;
    if (all(q >= lo) && all(q <= hi)) { d = min(d, segDist(q, a, b)); }
    a = b;
  }
  return compose(lh(d, u.thick, 0.0));
}`;

/** Pitch bars: low pitches left, high right. */
const BARS = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  g_uv = uv;
  var q = qpos(px);
  var sz = u.size;
  if (u.down > 0.5) { q = q.yx; sz = sz.yx; q.y = sz.y - q.y; }
  let cw = sz.x / u.n;
  let i0 = i32(floor(q.x / cw));
  let base = sz.y * 0.95;
  var d = 1.0e9;
  for (var k = -1; k <= 1; k++) {
    let i = i0 + k;
    if (i < 0 || i >= i32(u.n)) { continue; }
    let h = clamp(textureLoad(wave, vec2i(i, 0), 0).r, 0.0, 1.0) * 0.9 * sz.y;
    let ctr = vec2f((f32(i) + 0.5) * cw, base - h * 0.5);
    let e = abs(q - ctr) - vec2f(cw * 0.39, h * 0.5);
    let sd = length(max(e, vec2f(0.0))) + min(max(e.x, e.y), 0.0);
    d = min(d, max(sd + u.thick, 0.0));
  }
  return compose(lh(d, u.thick, 0.0));
}`;

/** The same bars standing round a circle. */
const PITCH_RING = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  g_uv = uv;
  let q = qpos(px);
  let c = u.size * 0.5;
  let m = min(u.size.x, u.size.y);
  let r0 = 0.22 * m;
  let lmax = 0.26 * m;
  let v = q - c;
  let rr = length(v);
  var ang = atan2(v.x, -v.y);
  if (ang < 0.0) { ang += 6.2831853; }
  let i0 = i32(floor(ang / 6.2831853 * u.n));
  var d = 1.0e9;
  for (var k = -1; k <= 1; k++) {
    let i = i0 + k;
    let n = i32(u.n);
    let h = clamp(textureLoad(wave, vec2i(((i % n) + n) % n, 0), 0).r, 0.0, 1.0) * lmax;
    let da = ang - (f32(i) + 0.5) / u.n * 6.2831853;
    let loc = vec2f(rr * sin(da), rr * cos(da));
    let e = abs(loc - vec2f(0.0, r0 + h * 0.5)) - vec2f(r0 * 3.14159 / u.n * 0.78, h * 0.5);
    let sd = length(max(e, vec2f(0.0))) + min(max(e.x, e.y), 0.0);
    d = min(d, max(sd + u.thick, 0.0));
  }
  return compose(lh(d, u.thick, 0.0));
}`;

/** Past screenfuls stacked into the distance, newest at the front, hiding what is behind a ridge. */
const WATERFALL = /* wgsl */ `
fn hv(i: i32, row: i32) -> f32 { return textureLoad(hist, vec2i(clamp(i, 0, 95), row), 0).r; }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  g_uv = uv;
  let q = qpos(px);
  let sz = u.size;
  let rows = i32(u.rows);
  let last = max(f32(rows - 1), 1.0);
  let sFar = 1.0 / (1.0 + u.depthK);
  let r = i32(u.reach);
  var l = vec2f(0.0);
  for (var a = 0; a < rows; a++) {
    let t = f32(a) / last;
    let s = 1.0 / (1.0 + u.depthK * t);
    let k = (s - sFar) / max(1.0 - sFar, 0.0001);
    let yb = (0.63 + (mix(0.40, 0.86, k) - 0.63) * u.spread) * sz.y;
    let cx = 0.5 * sz.x + u.slide * (1.0 - k) * 0.3 * sz.x;
    let amp = 0.30 * sz.y * s;
    let span = 0.96 * sz.x * s;
    let fi = (q.x - cx) / span * (u.n - 1.0) + 0.5 * (u.n - 1.0);
    if (fi < -1.0 - f32(r) || fi > u.n + f32(r)) { continue; }
    let i0 = i32(floor(fi));
    var d = 1.0e9;
    for (var j = -r; j <= r; j++) {
      let i = i0 + j;
      if (i < 0 || i >= i32(u.n) - 1) { continue; }
      let ax = cx + (f32(i) / (u.n - 1.0) - 0.5) * span;
      let bx = cx + (f32(i + 1) / (u.n - 1.0) - 0.5) * span;
      d = min(d, segDist(q, vec2f(ax, yb - amp * hv(i, a)), vec2f(bx, yb - amp * hv(i + 1, a))));
    }
    let bright = 1.0 - 0.8 * t;
    l = max(l, lh(d, u.thick * mix(1.0, 0.6, t), 0.0) * bright);
    // below this ridge: it hides every older line behind it
    let ys = yb - amp * mix(hv(i0, a), hv(i0 + 1, a), fract(fi));
    if (q.y > ys && fi >= 0.0 && fi <= u.n - 1.0) { break; }
  }
  return compose(l);
}`;

/** Stereo XY traces, one per past frame, receding into depth and slowly turning. Drawn small, see ENLARGE. */
const TUNNEL = /* wgsl */ `
fn proj(i: i32, row: i32, z0: f32, c: vec2f, m: f32) -> vec2f {
  let t = textureLoad(hist, vec2i(i, row), 0);
  let xr = t.r * u.cs + z0 * u.sn;
  let zr = z0 * u.cs - t.r * u.sn;
  let s = 4.0 / (4.0 + zr);
  return c + vec2f(xr, -t.g) * s * m;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  g_uv = uv;
  let q = px;
  let c = u.size * 0.5;
  let m = 0.30 * min(u.size.x, u.size.y);
  let rows = i32(u.rows);
  let last = max(f32(rows - 1), 1.0);
  var l = vec2f(0.0);
  for (var a = 0; a < rows; a++) {
    let t = f32(a) / last;
    let z0 = (t - 0.25) * u.depthK;
    var d = 1.0e9;
    var p0 = proj(0, a, z0, c, m);
    for (var i = 0; i + 2 < i32(u.n); i += 2) {
      let p1 = proj(i + 2, a, z0, c, m);
      let lo = min(p0, p1) - u.marg;
      let hi = max(p0, p1) + u.marg;
      if (all(q >= lo) && all(q <= hi)) { d = min(d, segDist(q, p0, p1)); }
      p0 = p1;
    }
    l = max(l, lh(d, u.thick * mix(1.0, 0.5, t), 0.0) * (1.0 - 0.85 * t));
  }
  return lightOf(l);
}`;

/** Enlarges the tunnel's light and puts it over the background (in pixel blocks when Pixel size is above 0). */
const ENLARGE = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var q = px;
  if (u.cell >= 1.0) { q = (floor(px / u.cell) + 0.5) * u.cell; }
  var s = textureSampleLevel(scene, smp, q / u.size, 0.0);
  let bg = premul(background_at(uv));
  let rgb = min(bg.rgb * (1.0 - s.a) + s.rgb, vec3f(1.0));
  let a = clamp(s.a + bg.a * (1.0 - s.a), 0.0, 1.0);
  return vec4f(min(rgb, vec3f(a)), a);
}`;

/** The Hann window, bit-reversal and twiddle tables of the 2048-point FFT (shared with Audio to Points). */
export function makeFftTables(): { hann: Float32Array; rev: Uint16Array; cos: Float32Array; sin: Float32Array } {
  const hann = new Float32Array(FFT_N);
  for (let i = 0; i < FFT_N; i++) hann[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / FFT_N);
  const rev = new Uint16Array(FFT_N);
  for (let i = 0; i < FFT_N; i++) {
    let r = 0;
    for (let b = 0; b < FFT_LOG; b++) if (i & (1 << b)) r |= 1 << (FFT_LOG - 1 - b);
    rev[i] = r;
  }
  const cos = new Float32Array(FFT_N / 2);
  const sin = new Float32Array(FFT_N / 2);
  for (let i = 0; i < FFT_N / 2; i++) {
    cos[i] = Math.cos((2 * Math.PI * i) / FFT_N);
    sin[i] = -Math.sin((2 * Math.PI * i) / FFT_N);
  }
  return { hann, rev, cos, sin };
}

export interface SpecState {
  n: number;
  ring: Float32Array;
  hann: Float32Array;
  rev: Uint16Array;
  cos: Float32Array;
  sin: Float32Array;
  edges: Float32Array;
  re: Float32Array;
  im: Float32Array;
  mag: Float32Array;
  smooth: Float32Array;
}

/**
 * The loudness of 48 pitch bands of the last 2048 samples (0..1, 66 dB range), into `st.smooth`.
 * A radix-2 FFT with a Hann window. A bar rises quickly and falls slowly, so bars do not flicker.
 */
function spectrum(st: SpecState): void {
  fftMagnitudes(st);
  const { mag, edges, smooth } = st;
  for (let k = 0; k < SPECTRUM_BARS; k++) {
    const level = bandLevel(mag, edges[k], edges[k + 1]);
    const s = smooth[k];
    smooth[k] = level > s ? s + (level - s) * 0.7 : Math.max(level, s * 0.9);
  }
}

/** The loudness (0..1, 66 dB range) of the bins between `lo` and `hi` (in bins, fractions allowed): the strongest bin, or an interpolation when narrower than one bin. */
export function bandLevel(mag: Float32Array, lo: number, hi: number): number {
  let amp = 0;
  const b0 = Math.ceil(lo);
  const b1 = Math.min(FFT_N / 2, Math.floor(hi));
  if (b1 >= b0) {
    for (let b = b0; b <= b1; b++) if (mag[b] > amp) amp = mag[b];
  } else {
    // narrower than one bin (the lowest bands): read between the two bins around its middle
    const c = (lo + hi) * 0.5;
    const b = Math.min(FFT_N / 2 - 1, Math.floor(c));
    amp = mag[b] + (mag[b + 1] - mag[b]) * (c - b);
  }
  const level = (20 * Math.log10(Math.max(amp, 1e-6)) + 66) / 66;
  return level < 0 ? 0 : level > 1 ? 1 : level;
}

/** The Hann-windowed FFT of the last 2048 samples of `st.ring` (ending at `st.n`), as bin magnitudes into `st.mag` (a sine of height A gives A). */
export function fftMagnitudes(st: SpecState): void {
  const { re, im, rev, cos, sin, hann, mag } = st;
  const from = st.n - FFT_N;
  for (let i = 0; i < FFT_N; i++) {
    const j = from + i;
    re[rev[i]] = j < 0 ? 0 : st.ring[j & MASK] * hann[i];
    im[i] = 0;
  }
  for (let size = 2; size <= FFT_N; size <<= 1) {
    const half = size >> 1;
    const stride = FFT_N / size;
    for (let a = 0; a < FFT_N; a += size) {
      for (let k = 0; k < half; k++) {
        const wr = cos[k * stride];
        const wi = sin[k * stride];
        const i0 = a + k;
        const i1 = i0 + half;
        const tr = re[i1] * wr - im[i1] * wi;
        const ti = re[i1] * wi + im[i1] * wr;
        re[i1] = re[i0] - tr;
        im[i1] = im[i0] - ti;
        re[i0] += tr;
        im[i0] += ti;
      }
    }
  }
  const norm = 4 / FFT_N; // a sine of height A peaks at A * N / 4 with a Hann window
  for (let b = 0; b <= FFT_N / 2; b++) mag[b] = Math.sqrt(re[b] * re[b] + im[b] * im[b]) * norm;
}
