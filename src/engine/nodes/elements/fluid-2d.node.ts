import { defineNode } from '../../define';
import { flameRamp } from '../../lib/gas/render';
import { mod } from '../../lib/util-time';
import type { ImageValue } from '../../types';
import { wiredColors } from '../../lib/color-source';

/**
 * Fluid 2D: a real grid fluid on the GPU (smoke, ink in water, flames, swirling paint).
 *
 * THE SIMULATION (one step = one frame of time, 5 + J passes on a small grid, independent of the output size):
 *   1. advect the velocity along itself (semi-Lagrangian), add lift (hot or dense fluid rises), drag, wind and the source's push
 *   2. vorticity confinement: re-inject the little curls that the advection smooths away (that is what makes smoke curl)
 *   3. divergence, then J Jacobi iterations of the pressure (warm-started from last step's pressure), then subtract its gradient
 *   4. advect the dye (and heat) along the clean velocity, fade it, add what the source or the Paint picture pours in
 * State lives in two rgba16float textures: V = (vx, vy, pressure, heat) and D = (colour x mass, mass), mass = dye amount. Velocity is in
 * grid cells per second, so a look is the same on every grid size. Edges are open: fluid leaves the picture.
 *
 * MEMORY OF FRAMES (see ENGINE.md, `usesPrevious`): a sim has no closed form, so every frame is a FOLD: S(t) = step(S(t - 1), t) from the
 * empty state, with t counting sim steps. Playing forward the node continues from last frame's state, kept in the hidden `carry`
 * picture (an atlas of four tiles: V and D of window A, V and D of window B). Scrubbing rebuilds the same state from scratch. Both are
 * the same arithmetic, bit for bit (tested), so the cache is purely an optimisation.
 *
 * SEAMLESS LOOP (loop on): a sim never repeats, so frame f of a loop of L frames shows S(W + f), a sim that has already run W steps
 * (the warm-up, so the picture is full from the first frame), and the last X frames crossfade into S(W + f - L), the same sim L frames
 * younger. S(W + f - L) at f = L is S(W), which is what frame 0 shows: the seam is a continuous picture. W <= L means the younger
 * window B can simply start from the EMPTY state at f = L - W (S(0) is empty): window A continues from B at the wrap
 * (A(0) = step(B(L - 1)) = S(W)), and B starts over, so playing forward costs one step per frame (two in the last W frames) and nothing ever restarts.
 * Both windows are driven by the Paint picture at the same loop frame, which is why their blend looks like one fluid.
 */

/** Most frames a skipped-frame catch-up may step from the newest kept frame (beyond that a rebuild is no worse). */
const MAX_BRIDGE = 8;

type Quality = 'phone' | 'normal' | 'high';
const GRID: Record<Quality, { base: number; iters: number }> = {
  // The pressure is warm-started from the last step, so few Jacobi iterations are enough. Every iteration is one more GPU pass
  // (and one more uniform buffer + bind group on the CPU) per step, and a rebuild from scratch runs 90 steps, so this count
  // is what a slow machine feels most.
  phone: { base: 128, iters: 8 },
  normal: { base: 192, iters: 12 },
  high: { base: 288, iters: 18 },
};

/** Fluid 2D's own natural flame (kept as it always was); the other choices use the shared ramps. */
const FLUID_NATURAL: [number, number, number][] = [[0.75, 0.08, 0.02], [1, 0.5, 0.06], [1, 0.86, 0.32], [1, 0.97, 0.88]];
const showsFlame = (p: Record<string, unknown>) => p.look === 'fire' || (p.look === 'custom' && p.flame === true);
/** A fluid (smoke, ink, paint, custom without flame) that is dyed with a color ramp instead of its single Color. */
const showsDyeRamp = (p: Record<string, unknown>) => !showsFlame(p) && p.dyeRamp !== undefined && p.dyeRamp !== 'off';

/** A setting with a wire on it stays reachable even when it would be hidden. */
const isWired = (p: Record<string, unknown>, key: string) => Array.isArray(p.__wired) && (p.__wired as string[]).includes(key);

type Look = 'smoke' | 'ink' | 'fire' | 'paint' | 'custom';
interface LookDef {
  /** Lift in screen heights per second squared (before the Rise control). */
  rise: number;
  /** Vorticity confinement strength. */
  swirl: number;
  /** Dye fades at this rate per second. */
  fade: number;
  /** Heat fades at this rate per second. */
  cool: number;
  /** Velocity drag per second (thick liquid = high). */
  drag: number;
  /** Speed of the push out of the source, screen heights per second. */
  jet: number;
  /** Random kicks at the source. */
  turb: number;
  /** How quickly dye turns opaque. */
  thick: number;
  /** Light and shade on the dye, 0 = flat. */
  shade: number;
  /** 0 = Color setting, 1 = ink colors, 2 = rainbow. */
  auto: 0 | 1 | 2;
  flame: boolean;
  /** Source size multiplier (a flame needs a wider foot than a wisp of smoke). */
  src: number;
}
const LOOKS: Record<Exclude<Look, 'custom'>, LookDef> = {
  smoke: { rise: 3.4, swirl: 1.3, fade: 0.35, cool: 0.3, drag: 0.3, jet: 0.15, turb: 0.5, thick: 3, shade: 1, auto: 0, flame: false, src: 1 },
  ink: { rise: -0.08, swirl: 0.7, fade: 0.1, cool: 3, drag: 0.9, jet: 0.4, turb: 0.8, thick: 4, shade: 0.35, auto: 1, flame: false, src: 1.6 },
  fire: { rise: 2.2, swirl: 1.3, fade: 1, cool: 2.2, drag: 0.15, jet: 0.25, turb: 1, thick: 2, shade: 0, auto: 0, flame: true, src: 1.5 },
  paint: { rise: 0.7, swirl: 3, fade: 0.3, cool: 2, drag: 0.2, jet: 0.45, turb: 1.4, thick: 3.5, shade: 0.5, auto: 2, flame: false, src: 1.1 },
};
const LOOK_NAMES: Record<Look, string> = { smoke: 'Smoke', ink: 'Ink in water', fire: 'Fire', paint: 'Paint swirl', custom: 'Custom' };

const isCustom = (p: Record<string, unknown>) => p.look === 'custom';

/** Smooth upscaling of a small grid (cubic B-spline through four bilinear taps), plus the sim's shared helpers. */
const COMMON = /* wgsl */ `
fn Ld(t: texture_2d<f32>, p: vec2f) -> vec4f { return textureSampleLevel(t, smpNearest, p / u.size, 0.0); }
fn emitW(uv: vec2f) -> f32 {
  let asp = u.size.x / u.size.y;
  let d = (uv - u.emit) * vec2f(asp, 1.0);
  let s = max(u.emitR, 0.002);
  return exp(-dot(d, d) / (2.0 * s * s));
}
fn kick(uv: vec2f) -> vec2f {
  let q = vec3f(uv * vec2f(u.size.x / u.size.y, 1.0) * 9.0, u.tau * 0.025);
  return vec2f(vnoise3(q) - 0.5, vnoise3(q + vec3f(31.4, 17.9, 5.3)) - 0.5) * 2.0;
}
`;

const GRID_PASS = {
  zero: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }`,
  // paint picture averaged onto the grid (a cell covers many picture pixels: sixteen taps keep thin letters from vanishing)
  paint: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var s = vec4f(0.0);
  let cell = 1.0 / u.size;
  for (var j = 0; j < 4; j++) {
    for (var i = 0; i < 4; i++) {
      s += textureSampleLevel(pic, smp, uv + cell * (vec2f(f32(i), f32(j)) - 1.5) * 0.25, 0.0);
    }
  }
  return s / 16.0;
}`,
  walls: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var s = 0.0;
  let cell = 1.0 / u.size;
  for (var j = 0; j < 3; j++) {
    for (var i = 0; i < 3; i++) {
      s += textureSampleLevel(pic, smp, uv + cell * (vec2f(f32(i), f32(j)) - 1.0) * 0.5, 0.0).r;
    }
  }
  return vec4f(select(0.0, 1.0, s / 9.0 > 0.5), 0.0, 0.0, 1.0);
}`,
  unpack: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  return textureLoad(atlas, vec2i(i32(px.x) + i32(u.tile) * i32(u.size.x), i32(px.y)), 0);
}`,
};

export default defineNode({
  id: 'fluid-2d',
  title: 'Fluid 2D',
  category: 'elements',
  description:
    'A real fluid simulation: smoke that rises and curls, ink spreading in water, flames, swirling paint. Add it and soft smoke rises from the bottom middle on a transparent background. Wire any picture (text, a shape, a video, a 3D object) into Paint with and the fluid pours off its shapes in its colors. Loops seamlessly.',
  guide: {
    does: 'Animated smoke, ink, fire or paint that flows and curls like the real thing, on a transparent background. It shows smoke as soon as you add it, with nothing wired.',
    steps: [
      'Add it. Smoke already rises from the bottom middle.',
      'Pick a Look: Smoke, Ink in water, Fire or Paint swirl. Use Amount, Rise or sink, Swirl and Fade to taste. For Fire, tick Advanced settings to give the fire your own colors.',
      'To pour it off your own shapes, wire any picture (text, a shape, a video, a 3D object layer) into Paint with. The fluid comes off its shapes, in its colors.',
      'Put it over a picture with Stack, or set a Background color. Wind blows it sideways.',
    ],
    seeAlso: ['particles', 'reaction-diffusion', 'feedback'],
  },
  keywords: ['fluid', 'smoke', 'ink', 'fire', 'flame', 'liquid', 'swirl', 'simulation', 'sim', 'vapor', 'steam', 'cloud', 'fog', 'mist', 'paint', 'watercolor', 'flow', 'curl', 'plume', 'incense', 'gas', 'navier stokes', 'turbulence', 'campfire', 'explosion'],
  inputs: {
    paint: { type: 'image', label: 'Paint with' },
    obstacles: { type: 'mask', label: 'Walls', visibleIf: (p) => p.walls === true },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  usesPrevious: true,
  params: {
    look: {
      type: 'enum',
      default: 'smoke',
      label: 'Look',
      hint: 'What kind of fluid it is. Smoke rises and billows, Ink spreads and sinks slowly, Fire is hot and bright and flickers up, Paint swirl is colorful with strong curls. Custom lets you tune the details.',
      options: (Object.keys(LOOK_NAMES) as Look[]).map((value) => ({ value, label: LOOK_NAMES[value] })),
    },
    amount: { type: 'number', default: 1, min: 0, max: 4, softMax: 3, step: 0.01, label: 'Amount', hint: 'How much fluid is poured in. 1 is the look as designed, 0 stops pouring.' },
    rise: { type: 'number', default: 0, min: -3, max: 3, step: 0.01, label: 'Rise or sink', hint: 'Added to what the look does. Positive: the fluid floats up (like hot smoke). Negative: it sinks (like heavy ink). 0 keeps the look as it is.' },
    swirl: { type: 'number', default: 1, min: 0, max: 4, softMax: 3, step: 0.01, label: 'Swirl', hint: 'How many little curls and eddies. 0 is smooth and calm, higher is more curly and wild.' },
    fade: { type: 'number', default: 1, min: 0, max: 4, softMax: 3, step: 0.01, label: 'Fade', hint: 'How fast it disappears. 0 never fades (it fills up), higher thins out sooner.' },
    speed: { type: 'number', default: 1, min: 0.1, max: 3, step: 0.01, label: 'Speed', hint: 'How fast time runs. 1 is natural, below 1 is slow motion.' },
    windDeg: { type: 'number', default: 90, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Wind direction', group: 'Wind', hint: '0 = blowing up, 90 = blowing right, 180 = blowing down, -90 = blowing left.' },
    wind: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Wind strength', group: 'Wind', hint: '0 = no wind.' },
    color: { type: 'color', default: [1, 1, 1, 1], label: 'Color', group: 'Color', hint: 'The color of smoke and ink. Leave it white and Ink and Paint swirl use their own colors. Fire is colored by Flame color instead. A picture in Paint with brings its own colors.', visibleIf: (p) => isWired(p, 'color') || (!showsFlame(p) && !showsDyeRamp(p)) },
    background: { type: 'color', perPixel: 'new', default: [0, 0, 0, 0], label: 'Background', group: 'Color', hint: 'Transparent by default, so it lays over whatever is behind it. Pick a color to fill the picture.' },
    emitX: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Source X', group: 'Source', hint: 'Where the fluid comes from when no picture is wired into Paint with. 0 = left edge, 1 = right edge.' },
    emitY: { type: 'number', default: 0.92, min: 0, max: 1, step: 0.005, unit: 'norm', label: 'Source Y', group: 'Source', hint: '0 = top edge, 1 = bottom edge.' },
    emitSize: { advanced: true, type: 'number', default: 0.025, min: 0.005, max: 0.4, softMax: 0.2, step: 0.005, unit: 'norm', label: 'Source size', group: 'Source', hint: 'How wide the soft source is, as a share of the picture height.' },
    quality: {
      type: 'enum',
      default: 'phone',
      label: 'Quality',
      advanced: true, group: 'Quality',
      hint: 'How fine the simulation is. Phone-friendly is light enough to play in real time on a phone and still looks soft and smooth. High shows more tiny curls and costs more.',
      options: [
        { value: 'phone', label: 'Phone-friendly' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    seamless: { type: 'bool', default: true, label: 'Seamless loop', advanced: true, group: 'Quality', hint: 'On: the picture is already full on the first frame and the end of the loop melts into the start, so a looping project shows no jump. Off: it starts empty and fills up.' },
    walls: { advanced: true, type: 'bool', default: false, label: 'Flow around shapes', group: 'Walls', hint: 'Shows a Walls input: wire a mask (white = solid) and the fluid flows around it instead of through it.' },
    turbulence: { advanced: true, type: 'number', default: 0.5, min: 0, max: 3, step: 0.01, label: 'Turbulence', group: 'Custom look', hint: 'Random kicks where the fluid enters.', visibleIf: isCustom },
    thickness: { advanced: true, type: 'number', default: 2.4, min: 0.2, max: 10, step: 0.05, label: 'Thickness', group: 'Custom look', hint: 'How quickly the fluid turns solid-looking. High is opaque ink, low is thin vapor.', visibleIf: isCustom },
    viscosity: { advanced: true, type: 'number', default: 0.25, min: 0, max: 3, step: 0.01, label: 'Stickiness', group: 'Custom look', hint: 'Thick syrupy fluid stops moving quickly. 0 is slippery gas.', visibleIf: isCustom },
    cooling: { advanced: true, type: 'number', default: 0.55, min: 0, max: 6, step: 0.01, label: 'Cool-down', group: 'Custom look', hint: 'How fast the heat (the thing that makes it rise) is lost. High: it rises only a short way.', visibleIf: isCustom },
    shading: { advanced: true, type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Light and shade', group: 'Custom look', hint: 'Soft shading that makes smoke look puffy. 0 is flat.', visibleIf: isCustom },
    flame: { advanced: true, type: 'bool', default: false, label: 'Flame colors', group: 'Custom look', hint: 'Show the heat as a flame (white, yellow, orange, red) instead of colored smoke.', visibleIf: isCustom },
    flameColor: {
      advanced: true,
      type: 'enum',
      default: 'natural',
      label: 'Flame color',
      group: 'Color',
      hint: 'The color of the flame: natural orange, blue, green, purple, or pick Your own colors to choose a Core color and an Edge color.',
      visibleIf: showsFlame,
      options: [
        { value: 'natural', label: 'Natural' },
        { value: 'blue', label: 'Blue' },
        { value: 'green', label: 'Green' },
        { value: 'purple', label: 'Purple' },
        { value: 'custom', label: 'Your own colors' },
      ],
    },
    dyeRamp: {
      advanced: true,
      type: 'enum',
      default: 'off',
      label: 'Color ramp',
      group: 'Color',
      hint: 'Dye the fluid in a range of colors, thin wisps in the edge color and thick fluid in the core color, and it still swirls like smoke or ink. While on, it replaces the Color setting. Fire has its own Flame color. A picture in Paint with brings its own colors.',
      visibleIf: (p) => !showsFlame(p),
      options: [
        { value: 'off', label: 'Off' },
        { value: 'orange', label: 'Orange' },
        { value: 'blue', label: 'Blue' },
        { value: 'green', label: 'Green' },
        { value: 'purple', label: 'Purple' },
        { value: 'custom', label: 'Your own colors' },
      ],
    },
    flameInner: { advanced: true, type: 'color', perPixel: 'new', default: [1, 0.8, 0.25, 1], label: 'Core color', group: 'Color', hint: 'The color in the hottest middle of the flame, or of the thickest fluid in a Color ramp.', visibleIf: (p) => (showsFlame(p) && p.flameColor === 'custom') || (showsDyeRamp(p) && p.dyeRamp === 'custom') },
    flameOuter: { advanced: true, type: 'color', perPixel: 'new', default: [1, 0.3, 0.04, 1], label: 'Edge color', group: 'Color', hint: 'The color at the tips and edges of the flame, or of the thinnest wisps in a Color ramp.', visibleIf: (p) => (showsFlame(p) && p.flameColor === 'custom') || (showsDyeRamp(p) && p.dyeRamp === 'custom') },
  },
  heavy: {
    best: () => ({ quality: 'high' }),
    liveWarning: (p) =>
      p.quality === 'high'
        ? 'High quality fluid is a lot of work every frame and may stutter live. Pick Phone-friendly.'
        : p.quality === 'normal'
          ? 'Normal quality fluid may stutter on a slower graphics card. Pick Phone-friendly if it does.'
          : null,
  },
  summary: (p) => `${LOOK_NAMES[p.look as Look] ?? 'Smoke'} · ${p.quality === 'phone' ? 'phone-friendly' : p.quality}`,
  async render(ctx) {
    const p = ctx.params;
    const gpu = ctx.gpu;
    const paintIn = ctx.in.paint ?? null;
    const out = ctx.in.size ?? paintIn ?? ctx.canvas;
    const q = GRID[(p.quality as Quality) in GRID ? (p.quality as Quality) : 'normal'];
    const lookKey = p.look as Look;
    const look: LookDef =
      lookKey === 'custom'
        ? { ...LOOKS.smoke, turb: p.turbulence, thick: p.thickness, drag: p.viscosity, cool: p.cooling, shade: p.shading, flame: p.flame }
        : (LOOKS[lookKey] ?? LOOKS.smoke);

    // grid: square cells, the longer side has `base` of them
    const asp = out.width / out.height;
    const gx = Math.max(16, asp >= 1 ? q.base : Math.round(q.base * asp));
    const gy = Math.max(16, asp >= 1 ? Math.round(q.base / asp) : q.base);
    const gridSize = { width: gx, height: gy, unit: (out.unit * out.width) / gx };
    const atlasSize = { width: gx * 4, height: gy, unit: gridSize.unit };
    const F = 'rgba16float' as const;

    const t = ctx.time;
    const fps = t.fps;
    const total = Math.max(1, Math.round(t.loopSeconds * t.fps));
    const loop = t.loop;
    const f = loop ? mod(t.frame, total) : Math.max(0, t.frame);
    const W = p.seamless ? (loop ? Math.min(total, Math.round(3 * fps)) : Math.round(3 * fps)) : 0;
    const blend = p.seamless && loop && W > 1 && total > 3;
    const X = blend ? Math.max(1, Math.min(W, Math.round(total * 0.4))) : 0;
    const tauA = W + f;
    const tauB = blend ? f - (total - W) : -1; // window B is the same sim, L frames younger; <= 0 = still empty

    // colors
    const c = p.color as number[];
    const white = c[0] > 0.97 && c[1] > 0.97 && c[2] > 0.97;
    const auto = look.auto !== 0 && white ? look.auto : 0;
    const windA = (p.windDeg * Math.PI) / 180;
    const wind = p.wind * 0.35 * gy;
    const emitAmount = p.amount;
    const uniforms = {
      dt: (p.speed / fps) * 1,
      tau: 0,
      emit: [p.emitX, p.emitY],
      emitR: p.emitSize * look.src,
      amount: emitAmount,
      lift: (look.rise + p.rise) * 0.1 * gy,
      conf: look.swirl * p.swirl * 3,
      fade: look.fade * p.fade,
      cool: look.cool,
      drag: look.drag,
      jet: look.jet * gy,
      turb: look.turb * gy,
      wind: [Math.sin(windA) * wind, -Math.cos(windA) * wind],
      col: [c[0], c[1], c[2]],
      autoCol: auto,
      hasPaint: paintIn ? 1 : 0,
      first: 0,
      tile: 0,
    };

    // ---- grid-sized inputs ------------------------------------------------------------------------------------------------
    const gridPaint = (pic: ImageValue): ImageValue => gpu.pass({ label: 'fluid-paint', size: gridSize, format: F, textures: { pic }, uniforms: { ...uniforms }, wgsl: GRID_PASS.paint });
    let wallsG: ImageValue | null = null;
    if (p.walls && ctx.in.obstacles) {
      wallsG = gpu.pass({ label: 'fluid-walls', size: gridSize, format: F, textures: { pic: ctx.in.obstacles }, uniforms: { ...uniforms }, wgsl: GRID_PASS.walls });
    }
    const hasWalls = !!wallsG;
    const zero = gpu.pass({ label: 'fluid-zero', size: gridSize, format: F, uniforms: { ...uniforms }, wgsl: GRID_PASS.zero });
    interface State { v: ImageValue; d: ImageValue }
    const zeroState: State = { v: zero, d: zero };
    const release = (s: State) => {
      if (s.v !== zero) gpu.recycle(s.v);
      if (s.d !== zero && s.d !== s.v) gpu.recycle(s.d);
    };

    // ---- one step ---------------------------------------------------------------------------------------------------------
    const step = (s: State, tau: number, paintG: ImageValue | null): State => {
      const U = { ...uniforms, tau };
      const tex = (extra: Record<string, ImageValue | null>) => ({ ...(paintG ? { paintG } : {}), ...(wallsG ? { wallsG } : {}), ...extra });
      const solid = (uvExpr: string) => (hasWalls ? `Ld(wallsG, ${uvExpr}).r` : '0.0');
      const pnt = paintG
        ? `
fn paintAt(px: vec2f) -> vec4f {
  let pp = Ld(paintG, px);
  let cc = unpremul(pp);
  return vec4f(cc.rgb, pp.a * (0.3 + 0.7 * max(cc.r, max(cc.g, cc.b))));
}`
        : `fn paintAt(px: vec2f) -> vec4f { return vec4f(0.0); }`;
      // 1. advect velocity and heat, lift, drag, wind, push
      const v1 = gpu.pass({
        label: 'fluid-advect-v',
        size: gridSize,
        format: F,
        textures: tex({ Vt: s.v, Dt: s.d }),
        uniforms: U,
        wgsl: /* wgsl */ `${COMMON}${pnt}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let old = Ld(Vt, px);
  let back = uv - u.dt * (old.xy + u.wind) / u.size;
  let a = textureSampleLevel(Vt, smp, back, 0.0);
  var v = a.xy;
  var T = a.w;
  let d = max(Ld(Dt, px).a, 0.0);
  let H = u.size.y;
  v.y -= u.lift * (T * 0.9 + min(d, 2.0) * 0.3) * u.dt;
  v *= exp(-u.drag * u.dt);
  T *= exp(-u.cool * u.dt);
  var src = 0.0;
  if (u.hasPaint > 0.5) { src = clamp(paintAt(px).a * 2.0, 0.0, 1.0); } else { src = emitW(uv); }
  src *= min(u.amount, 1.0);
  let kk = kick(uv) * u.turb * src * select(1.0, 0.3, u.hasPaint > 0.5);
  let jet = vec2f(0.0, -u.jet);
  v += (jet * select(1.0, 0.0, u.hasPaint > 0.5) - v * select(1.0, 0.0, u.hasPaint > 0.5)) * min(src * u.dt * 8.0, 1.0);
  v += kk * u.dt * 3.0;
  T = mix(T, 1.0, min(src * u.dt * 10.0, 1.0));
  let sol = ${solid('px')};
  v *= 1.0 - sol;
  return vec4f(v, old.z, T);
}`,
      });
      // 2. vorticity confinement
      const v2 = gpu.pass({
        label: 'fluid-confine',
        size: gridSize,
        format: F,
        textures: { Vt: v1 },
        uniforms: U,
        wgsl: /* wgsl */ `${COMMON}
fn curlAt(p: vec2f) -> f32 {
  let l = Ld(Vt, p - vec2f(1.0, 0.0)).y;
  let r = Ld(Vt, p + vec2f(1.0, 0.0)).y;
  let t = Ld(Vt, p - vec2f(0.0, 1.0)).x;
  let b = Ld(Vt, p + vec2f(0.0, 1.0)).x;
  return 0.5 * ((r - l) - (b - t));
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = Ld(Vt, px);
  let w = curlAt(px);
  let eta = vec2f(abs(curlAt(px + vec2f(1.0, 0.0))) - abs(curlAt(px - vec2f(1.0, 0.0))), abs(curlAt(px + vec2f(0.0, 1.0))) - abs(curlAt(px - vec2f(0.0, 1.0)))) * 0.5;
  let n = eta / (length(eta) + 0.0001);
  let f = u.conf * w * vec2f(n.y, -n.x);
  return vec4f(s.xy + f * u.dt, s.z, s.w);
}`,
      });
      // 3. pressure projection
      const div = gpu.pass({
        label: 'fluid-div',
        size: gridSize,
        format: F,
        textures: { Vt: v2 },
        uniforms: U,
        wgsl: /* wgsl */ `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let l = Ld(Vt, px - vec2f(1.0, 0.0)).x;
  let r = Ld(Vt, px + vec2f(1.0, 0.0)).x;
  let t = Ld(Vt, px - vec2f(0.0, 1.0)).y;
  let b = Ld(Vt, px + vec2f(0.0, 1.0)).y;
  return vec4f(0.5 * ((r - l) + (b - t)), 0.0, 0.0, 1.0);
}`,
      });
      let P: ImageValue = v2;
      for (let i = 0; i < q.iters; i++) {
        const next: ImageValue = gpu.pass({
          label: 'fluid-jacobi',
          size: gridSize,
          format: F,
          textures: tex({ Pt: P, Ct: div }),
          uniforms: { ...U, first: i === 0 ? 1 : 0 },
          wgsl: /* wgsl */ `${COMMON}
fn pAt(p: vec2f, c: f32) -> f32 {
  let s = Ld(Pt, p);
  let v = select(s.x, s.z, u.first > 0.5);
  ${hasWalls ? 'return select(v, c, Ld(wallsG, p).r > 0.5);' : 'return v;'}
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = Ld(Pt, px);
  let c = select(s.x, s.z, u.first > 0.5);
  let sum = pAt(px - vec2f(1.0, 0.0), c) + pAt(px + vec2f(1.0, 0.0), c) + pAt(px - vec2f(0.0, 1.0), c) + pAt(px + vec2f(0.0, 1.0), c);
  return vec4f((sum - Ld(Ct, px).x) * 0.25, 0.0, 0.0, 1.0);
}`,
        });
        if (P !== v2) gpu.recycle(P);
        P = next;
      }
      const v3 = gpu.pass({
        label: 'fluid-project',
        size: gridSize,
        format: F,
        textures: tex({ Vt: v2, Pt: P }),
        uniforms: U,
        wgsl: /* wgsl */ `${COMMON}
fn pAt(p: vec2f, c: f32) -> f32 {
  ${hasWalls ? 'if (Ld(wallsG, p).r > 0.5) { return c; }' : ''}
  return Ld(Pt, p).x;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = Ld(Vt, px);
  let c = Ld(Pt, px).x;
  let g = 0.5 * vec2f(pAt(px + vec2f(1.0, 0.0), c) - pAt(px - vec2f(1.0, 0.0), c), pAt(px + vec2f(0.0, 1.0), c) - pAt(px - vec2f(0.0, 1.0), c));
  let sol = ${solid('px')};
  return vec4f((s.xy - g) * (1.0 - sol), c, s.w);
}`,
      });
      gpu.recycle(v1);
      gpu.recycle(v2);
      gpu.recycle(div);
      gpu.recycle(P);
      // 4. advect the dye (MacCormack: forward, back, correct, so thin wisps survive), fade, pour
      const hat = gpu.pass({
        label: 'fluid-dye-fwd',
        size: gridSize,
        format: F,
        textures: { Vt: v3, Dt: s.d },
        uniforms: U,
        wgsl: /* wgsl */ `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let vel = Ld(Vt, px).xy + u.wind;
  return textureSampleLevel(Dt, smp, uv - u.dt * vel / u.size, 0.0);
}`,
      });
      const back = gpu.pass({
        label: 'fluid-dye-back',
        size: gridSize,
        format: F,
        textures: { Vt: v3, Ht: hat },
        uniforms: U,
        wgsl: /* wgsl */ `${COMMON}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let vel = Ld(Vt, px).xy + u.wind;
  return textureSampleLevel(Ht, smp, uv + u.dt * vel / u.size, 0.0);
}`,
      });
      const d1 = gpu.pass({
        label: 'fluid-dye-fix',
        size: gridSize,
        format: F,
        textures: tex({ Vt: v3, Dt: s.d, Ht: hat, Bt: back }),
        uniforms: U,
        wgsl: /* wgsl */ `${COMMON}${pnt}
fn inkColor(uv: vec2f) -> vec3f {
  if (u.autoCol > 1.5) { return hsvToRgb(vec3f(fract(u.tau * 0.006 + uv.x * 0.12), 0.9, 1.0)); }
  let m = 0.5 + 0.5 * sin(u.tau * 0.04 + uv.x * 3.0);
  return mix(vec3f(0.05, 0.4, 1.0), vec3f(1.0, 0.15, 0.55), m);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let vel = Ld(Vt, px).xy + u.wind;
  let q = uv - u.dt * vel / u.size;
  // the four old cells around the traced-back point bound what the corrected value may be
  let c = q * u.size - 0.5;
  let i = floor(c) + 0.5;
  let a00 = Ld(Dt, i);
  let a10 = Ld(Dt, i + vec2f(1.0, 0.0));
  let a01 = Ld(Dt, i + vec2f(0.0, 1.0));
  let a11 = Ld(Dt, i + vec2f(1.0, 1.0));
  let lo = min(min(a00, a10), min(a01, a11));
  let hi = max(max(a00, a10), max(a01, a11));
  var a = clamp(Ld(Ht, px) + 0.5 * (Ld(Dt, px) - Ld(Bt, px)), lo, hi);
  a *= exp(-u.fade * u.dt);
  var m = 0.0;
  var col = u.col;
  if (u.hasPaint > 0.5) {
    let pa = paintAt(px);
    m = pa.a;
    col = pa.rgb;
  } else {
    m = emitW(uv);
    if (u.autoCol > 0.5) { col = inkColor(uv); }
  }
  m *= u.amount * select(1.6, 2.6, u.hasPaint > 0.5) * u.dt;
  a += vec4f(col * m, m);
  if (a.a > 2.5) { a *= 2.5 / a.a; }
  let sol = ${solid('px')};
  return a * (1.0 - sol);
}`,
      });
      gpu.recycle(hat);
      gpu.recycle(back);
      return { v: v3, d: d1 };
    };

    // ---- pack / unpack / show ---------------------------------------------------------------------------------------------
    const pack = (a: State, b: State): ImageValue =>
      gpu.pass({
        label: 'fluid-pack',
        size: atlasSize,
        format: F,
        textures: { vA: a.v, dA: a.d, vB: b.v, dB: b.d },
        uniforms: { ...uniforms },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let gx = u.size.x / 4.0;
  let tile = i32(floor(px.x / gx));
  let c = vec2i(i32(px.x - f32(tile) * gx), i32(px.y));
  if (tile == 0) { return textureLoad(vA, c, 0); }
  if (tile == 1) { return textureLoad(dA, c, 0); }
  if (tile == 2) { return textureLoad(vB, c, 0); }
  return textureLoad(dB, c, 0);
}`,
      });
    const tile = (atlas: ImageValue, n: number): ImageValue => gpu.pass({ label: 'fluid-unpack', size: gridSize, format: F, textures: { atlas }, uniforms: { ...uniforms, tile: n }, wgsl: GRID_PASS.unpack });
    const unpack = (atlas: ImageValue, at: 'A' | 'B'): State => ({ v: tile(atlas, at === 'A' ? 0 : 2), d: tile(atlas, at === 'A' ? 1 : 3) });

    const bg = p.background as number[];
    const bgPremul = [bg[0] * bg[3], bg[1] * bg[3], bg[2] * bg[3], bg[3]];
    const wB = blend ? Math.min(1, Math.max(0, (f + 1 - (total - X)) / X)) : 0;
    const wS = wB * wB * (3 - 2 * wB);
    const rampOn = !look.flame && !paintIn && p.dyeRamp !== undefined && p.dyeRamp !== 'off';
    const flameStops = rampOn
      ? p.dyeRamp === 'orange'
        ? FLUID_NATURAL
        : flameRamp(p.dyeRamp as string, p.flameInner, p.flameOuter)
      : p.flameColor === 'natural' || p.flameColor === undefined
        ? FLUID_NATURAL
        : flameRamp(p.flameColor as string, p.flameInner, p.flameOuter);
    // pictures wired into Background and the two flame colors are read pixel by pixel when drawing
    const customStops = (rampOn ? p.dyeRamp : p.flameColor) === 'custom' && (look.flame || rampOn);
    const cs = wiredColors(ctx, ['background', ...(customStops ? ['flameInner', 'flameOuter'] : [])]);
    const inner = cs.at('flameInner', 'u.fc2');
    const outer = cs.at('flameOuter', 'u.fc1');
    const stopsPainted = inner !== 'u.fc2' || outer !== 'u.fc1';
    // (the same four stops as `flameRamp`'s custom ramp, worked out at this pixel)
    const fc = stopsPainted ? ['gF0', 'gF1', 'gF2', 'gF3'] : ['u.fc0', 'u.fc1', 'u.fc2', 'u.fc3'];
    const setStops = stopsPainted
      ? `let ci = ${inner === 'u.fc2' ? 'u.fc2' : `${inner}.rgb`};
  let co = ${outer === 'u.fc1' ? 'u.fc1' : `${outer}.rgb`};
  gF0 = co * 0.7; gF1 = co; gF2 = ci; gF3 = ci + (vec3f(1.0) - ci) * 0.65;
  `
      : '';
    const bgAt = cs.at('background', 'u.bg');
    const show = (a: State, b: State | null): ImageValue =>
      gpu.pass({
        label: 'fluid-show',
        size: out,
        textures: { vA: a.v, dA: a.d, vB: b ? b.v : null, dB: b ? b.d : null, ...cs.textures },
        uniforms: { mixB: b ? wS : 0, fc0: flameStops[0], fc1: flameStops[1], fc2: flameStops[2], fc3: flameStops[3], thick: look.thick * (look.flame ? 1 : 1), shade: look.shade, flame: look.flame ? 1 : 0, ramp: rampOn ? 1 : 0, bg: bgPremul, col: [c[0], c[1], c[2]], dir: [-0.6, -0.8] },
        wgsl:
          cs.wgsl +
          (stopsPainted ? '\nvar<private> gF0: vec3f;\nvar<private> gF1: vec3f;\nvar<private> gF2: vec3f;\nvar<private> gF3: vec3f;' : '') +
          /* wgsl */ `
fn bs(t: texture_2d<f32>, uv: vec2f) -> vec4f {
  let sz = vec2f(textureDimensions(t));
  let c = uv * sz - 0.5;
  let i = floor(c);
  let f = c - i;
  let w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0;
  let w1 = (3.0 * f * f * f - 6.0 * f * f + 4.0) / 6.0;
  let w2 = (-3.0 * f * f * f + 3.0 * f * f + 3.0 * f + 1.0) / 6.0;
  let w3 = f * f * f / 6.0;
  let g0 = w0 + w1;
  let g1 = w2 + w3;
  let h0 = (i + 0.5 + w1 / g0 - 1.0) / sz;
  let h1 = (i + 0.5 + w3 / g1 + 1.0) / sz;
  return textureSampleLevel(t, smp, vec2f(h0.x, h0.y), 0.0) * g0.x * g0.y
       + textureSampleLevel(t, smp, vec2f(h1.x, h0.y), 0.0) * g1.x * g0.y
       + textureSampleLevel(t, smp, vec2f(h0.x, h1.y), 0.0) * g0.x * g1.y
       + textureSampleLevel(t, smp, vec2f(h1.x, h1.y), 0.0) * g1.x * g1.y;
}
fn flameColor(h: f32) -> vec4f {
  var c = mix(${fc[0]}, ${fc[1]}, smoothstep(0.12, 0.42, h));
  c = mix(c, ${fc[2]}, smoothstep(0.4, 0.75, h));
  c = mix(c, ${fc[3]}, smoothstep(0.75, 1.15, h));
  let a = smoothstep(0.03, 0.32, h);
  return vec4f(c * a, a);
}
fn dyeColor(vt: texture_2d<f32>, dt: texture_2d<f32>, uv: vec2f) -> vec4f {
  if (u.flame > 0.5) { return flameColor(max(bs(vt, uv).w, 0.0) * 1.1); }
  let dd = bs(dt, uv);
  let d = max(dd.a, 0.0);
  let alpha = 1.0 - exp(-d * u.thick);
  var col = dd.rgb / max(d, 0.0005);
  if (u.shade > 0.0) {
    let e = 2.2 / vec2f(textureDimensions(dt));
    let s = (bs(dt, uv - u.dir * e).a - bs(dt, uv + u.dir * e).a) * u.thick;
    col = col * clamp(0.72 + 0.28 * u.shade + s * 0.5 * u.shade, 0.6, 1.0);
  }
  if (u.ramp > 0.5) {
    // thin wisps take the edge color, thick fluid the core color: only the color changes, the dye behaves as before
    let h = min(d * 2.2, 1.15);
    var rc = mix(${fc[0]}, ${fc[1]}, smoothstep(0.12, 0.42, h));
    rc = mix(rc, ${fc[2]}, smoothstep(0.4, 0.75, h));
    col = mix(rc, ${fc[3]}, smoothstep(0.75, 1.15, h));
  }
  col = clamp(col, vec3f(0.0), vec3f(1.0));
  return vec4f(col * alpha, alpha);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${setStops}var r = dyeColor(vA, dA, uv);
  ${b ? 'if (u.mixB > 0.0) { r = mix(r, dyeColor(vB, dB, uv), u.mixB); }' : ''}
  ${bgAt === 'u.bg' ? 'return r + u.bg * (1.0 - r.a);' : `let bc = ${bgAt};
  return r + vec4f(bc.rgb * bc.a, bc.a) * (1.0 - r.a);`}
}`,
      });

    // ---- paint at a given loop frame ---------------------------------------------------------------------------------------
    const paintVaries = !!paintIn && ctx.inputVaries('paint');
    const wallsVary = !!ctx.in.obstacles && ctx.inputVaries('obstacles');
    const paintNow = paintIn ? gridPaint(paintIn) : null;
    const paintCache = new Map<number, ImageValue | null>();
    const paintAtFrame = async (fr: number): Promise<ImageValue | null> => {
      if (!paintIn) return null;
      if (!paintVaries) return paintNow;
      if (fr === f) return paintNow;
      let g = paintCache.get(fr);
      if (g === undefined) {
        const v = (await ctx.pull('paint', { seconds: fr / fps })) as ImageValue | null;
        g = v ? gridPaint(v) : paintNow;
        paintCache.set(fr, g);
        if (paintCache.size > 8) {
          const first = paintCache.keys().next().value as number;
          const old = paintCache.get(first);
          paintCache.delete(first);
          if (old && old !== paintNow) gpu.recycle(old);
        }
      }
      return g;
    };
    const frameOf = (tau: number) => (loop ? mod(tau - W, total) : Math.max(0, tau - W));

    // A wired number that moves with time changes the recursion itself: a cached previous frame would be stale.
    const paramsMove = Object.keys(p).some((k) => !ctx.colorMaps[k] && ctx.inputVaries(k as never)) || wallsVary; // (a per-pixel colour is only read when drawing)
    const fits = (v: ImageValue | null): v is ImageValue => !!v && v.width === atlasSize.width && v.height === atlasSize.height;

    let A: State;
    let B: State;
    let done = false;
    A = zeroState;
    B = zeroState;
    if (!paramsMove && (loop ? total > 1 : f > 0) && (tauA === 0 || f > 0 || blend)) {
      const prev = ctx.previous({ wrap: true, carry: true });
      if (fits(prev)) {
        // continue forward from last frame's state (at the wrap, window A continues from window B)
        if (tauA > 0) {
          const from = unpack(prev, f === 0 ? 'B' : 'A');
          A = step(from, tauA, await paintAtFrame(f));
          release(from);
        }
        if (tauB >= 1) {
          if (tauB === 1) B = step(zeroState, tauB, await paintAtFrame(f));
          else {
            const from = unpack(prev, 'B');
            B = step(from, tauB, await paintAtFrame(f));
            release(from);
          }
        }
        done = true;
      }
    }
    if (!done && !paramsMove && f >= 2) {
      // A frame was skipped (playback could not keep up) or dropped from the cache: continue from the newest kept frame a few
      // steps back instead of replaying the whole warm-up, which would make a slow machine even slower. Same steps, same pixels.
      for (let back = 2; back <= MAX_BRIDGE && f - back >= 0 && !done; back++) {
        const prev = ctx.previous({ carry: true, back });
        if (!fits(prev)) continue;
        const g = f - back;
        const run = async (s: State, fromTau: number, toTau: number): Promise<State> => {
          for (let tau = fromTau + 1; tau <= toTau; tau++) {
            const next = step(s, tau, await paintAtFrame(frameOf(tau)));
            release(s);
            s = next;
          }
          return s;
        };
        const tauAg = W + g;
        A = await run(tauAg > 0 ? unpack(prev, 'A') : zeroState, Math.max(0, tauAg), tauA);
        if (tauB >= 1) {
          const tauBg = blend ? g - (total - W) : -1;
          B = await run(tauBg >= 1 ? unpack(prev, 'B') : zeroState, Math.max(0, tauBg), tauB);
        }
        done = true;
      }
    }
    if (!done) {
      // From scratch: the same fold, one window with a snapshot of the younger one on the way.
      let s: State = zeroState;
      for (let tau = 1; tau <= tauA; tau++) {
        const next = step(s, tau, await paintAtFrame(frameOf(tau)));
        if (s !== B) release(s); // the snapshot of window B stays
        s = next;
        if (tau === tauB) B = s;
      }
      A = s;
    }

    const image = show(A, wB > 0 ? B : null);
    const carry = pack(A, B);
    return { image, carry } as never;
  },
});
