import { defineNode } from '../../define';
import { simpleCamera } from '../../lib/gen-camera';
import { applyCameraLight, cameraUniforms, FRAME_WGSL, LIGHT_FROM_CAMERA_PARAM, RAY_WGSL } from '../../lib/gen-3d';
import { WATER_PRESETS, WATER_WAVES_WGSL, waveUniforms, type WaterLook } from '../../lib/water';
import type { CameraValue, WaterValue } from '../../types';
import { modelValue } from '../../lib/model-value';
import { seaPart } from '../../lib/water-mesh';
import { wiredColors } from '../../lib/color-source';
import { isPerSecond } from '../../lib/rate-clock';

/**
 * Water Surface: a lake / ocean / pool in the 3D scene, seen through the same camera as 3D Object.
 *
 * HOW THE PRESETS WORK (there is no preset patch mechanism in the kernel, so this follows the CRT Display pattern): the preset
 * picks the whole look (wave size, sharpness, colors, foam, reflection, sky) when rendering. The look controls are shown only
 * when the preset is "Custom", which starts from the Ocean values. What always applies on top of any preset: Place (level, size,
 * depth), Wave height (a multiplier of the preset's height), Wind direction, Wave speed, Sky behind, and the Sun.
 *
 * The surface maths (wave table, `waveAt` / `waterHeight`) lives in lib/water.ts so Physics can float objects on the very same surface.
 */
const OCEAN = WATER_PRESETS.ocean;
const custom = (p: Record<string, unknown>) => p.preset === 'custom';
const rgb3 = (c: readonly number[]): [number, number, number] => [c[0], c[1], c[2]];

const PRESET_NAMES: Record<string, string> = { ocean: 'Ocean', lake: 'Calm lake', storm: 'Stormy sea', pool: 'Swimming pool', lagoon: 'Tropical lagoon', custom: 'Custom' };

export default defineNode({
  id: 'water-surface',
  title: 'Water Surface',
  category: 'elements',
  description:
    'An ocean, lake or swimming pool with moving waves, foam, sky reflections and sun glints, placed in the 3D scene (y = -1 is where a default 3D Object sits). Add it and you see an animated ocean to the horizon. Pick a look in Look, or choose Custom to set the colors yourself. To drop 3D objects into it, tick them under Things in the water: they splash in and float. Its 3D Model output is the same waves as a real surface inside a 3D Scene.',
  guide: {
    does: 'A moving water surface in your 3D scene: an endless ocean or a finite pool, with waves that loop exactly. It shows an ocean as soon as you add it, with nothing wired.',
    steps: [
      'Add it. You already see an animated ocean under a sky.',
      'Pick a Look: Ocean, Calm lake, Stormy sea, Swimming pool, Tropical lagoon or Custom. Wave height and Wave speed change the waves; the wind is in Advanced settings.',
      'Inside a 3D Scene: wire 3D Model into the scene, so it mirrors the Sky and the models; wire Water into a Group 3D to make a boat ride it.',
      'To drop things in: select a 3D Object and press Put in water in its Water section (or tick it under Things in the water here). It falls, splashes, sinks a little and floats, rocking with the waves. This wires Physics and a Stack for you.',
    ],
    seeAlso: ['object-3d', 'physics', 'camera'],
  },
  keywords: ['water', 'ocean', 'sea', 'lake', 'pool', 'waves', 'river', 'surface', 'liquid', 'swimming', 'lagoon', 'tropical', 'storm', 'foam', 'ripple', 'wave', 'reflection', 'sun glint', 'horizon', 'sky', '3d', 'plane', 'infinite', 'fake water', 'sea mesh', 'boat', 'float', 'reflective water'],
  inputs: {
    camera: { type: 'camera', label: 'Camera' },
    environment: { type: 'image', label: 'Sky picture (360°)' },
    under: { type: 'image', label: 'Seen through the water' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, water: { type: 'water', label: 'Water' }, depth: { type: 'image', label: 'Depth' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['depth', 'model'],
  skippableOutputs: ['image'],
  params: {
    preset: {
      type: 'enum',
      default: 'ocean',
      label: 'Look',
      hint: 'The whole look of the water in one pick. Choose Custom to set the colors and wave shape yourself (it starts from Ocean).',
      options: Object.entries(PRESET_NAMES).map(([value, label]) => ({ value, label })),
    },
    level: { type: 'number', default: -1, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Water level', group: 'Place', hint: 'Height of the calm water (up is positive). -1 is where a default 3D Object stands.' },
    endless: { advanced: true, type: 'bool', default: true, label: 'Endless', group: 'Place', hint: 'On: water all the way to the horizon. Off: a square pool.' },
    halfSize: { advanced: true, type: 'number', default: 6, min: 0.1, max: 200, step: 0.05, scrubSpan: 20, label: 'Pool half-size', group: 'Place', hint: 'Half the width of the square pool, in scene units (a default 3D Object is about 2 wide).', visibleIf: (p) => p.endless === false },
    moveX: { advanced: true, type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 10, label: 'Move X', group: 'Place', visibleIf: (p) => p.endless === false },
    moveZ: { advanced: true, type: 'number', default: 0, min: -50, max: 50, step: 0.01, scrubSpan: 10, label: 'Move Z', group: 'Place', hint: 'Away from the camera is positive.', visibleIf: (p) => p.endless === false },
    depth: { advanced: true, type: 'number', default: 2, min: 0.1, max: 30, step: 0.05, scrubSpan: 6, label: 'Water depth', group: 'Place', hint: 'How far down the bottom is. You see it when you wire a picture into “Seen through the water”, in a pool, and in the lagoon look.' },
    waveHeight: { type: 'number', default: 1, min: 0, max: 4, step: 0.01, scrubSpan: 2, label: 'Wave height', group: 'Waves', hint: 'How tall the waves are compared with the chosen look (1 = as the look is). 0 is flat water.' },
    ripples: {
      type: 'number',
      default: 0.35,
      absent: 0, // seas saved before this setting stay as smooth between their waves
      min: 0,
      max: 1,
      step: 0.01,
      label: 'Ripples',
      group: 'Waves',
      aka: ['chop', 'small waves', 'detail', 'calm', 'choppy', 'broken reflection'],
      hint: 'Fine ripples on top of the waves, for the 3D Model in a 3D Scene: they break up what the water mirrors and fade with distance. 0 = smooth between the waves. Things floating ride the waves only.',
    },
    windDeg: { advanced: true, type: 'number', default: 20, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Wind direction', group: 'Waves', hint: 'Which way the waves travel. 0 = rolling toward the camera, 90 = toward the right.' },
    speed: { type: 'number', default: 1, min: 0, max: 8, step: 1, integer: true, unit: 'cycles', label: 'Wave speed', group: 'Waves', hint: 'How many big waves pass by (smaller waves go faster). Counted per loop it is a whole number, so it loops exactly. 0 = frozen.' },
    waveSize: { type: 'number', default: OCEAN.size, min: 0.02, max: 40, step: 0.05, scrubSpan: 20, label: 'Wave size', group: 'Waves', hint: 'Distance from one big wave to the next, in scene units.', visibleIf: custom },
    choppy: { type: 'number', default: OCEAN.choppy, min: 0, max: 1, step: 0.01, label: 'Choppiness', group: 'Waves', hint: '0 = soft rolling waves, 1 = sharp, pointed crests.', visibleIf: custom },
    deep: { type: 'color', perPixel: 'new', default: [...OCEAN.deep, 1], label: 'Deep color', group: 'Water color', hint: 'The color of the water where you cannot see the bottom.', visibleIf: custom },
    shallow: { type: 'color', perPixel: 'new', default: [...OCEAN.shallow, 1], label: 'Shallow color', group: 'Water color', hint: 'The color of thin or well-lit water, such as wave tops.', visibleIf: custom },
    clarity: { advanced: true, type: 'number', default: OCEAN.clarity, min: 0, max: 1, step: 0.01, label: 'Clarity', group: 'Water color', hint: 'How far you can see into the water. 0 = murky, 1 = crystal clear.', visibleIf: custom },
    foam: { advanced: true, type: 'number', default: OCEAN.foam, min: 0, max: 1, step: 0.01, label: 'Foam', group: 'Water color', hint: 'White foam on the wave crests.', visibleIf: custom },
    reflection: { advanced: true, type: 'number', default: OCEAN.reflection, min: 0, max: 2, step: 0.01, label: 'Reflection', group: 'Water color', hint: 'How much the sky shows in the water. It is always strongest at a low viewing angle.', visibleIf: custom },
    glint: { advanced: true, type: 'number', default: OCEAN.glint, min: 0, max: 2, step: 0.01, label: 'Sun glint', group: 'Water color', hint: 'Sparkle where the sun reflects in the waves.', visibleIf: custom },
    skyBehind: { type: 'bool', default: true, label: 'Sky behind', group: 'Sky', hint: 'On: draws the sky above the horizon (and pale paving around a finite pool). Off: transparent around the water, so you can layer it over other pictures.' },
    skyTop: { advanced: true, type: 'color', perPixel: 'new', default: [...OCEAN.skyTop, 1], label: 'Sky top', group: 'Sky', hint: 'Also what the water reflects when no sky picture is wired.', visibleIf: custom },
    skyHorizon: { advanced: true, type: 'color', perPixel: 'new', default: [...OCEAN.skyHorizon, 1], label: 'Sky horizon', group: 'Sky', visibleIf: custom },
    lightAzimuth: { type: 'number', default: 165, min: -180, max: 180, step: 1, unit: 'deg', label: 'Sun direction', group: 'Sun', hint: 'Left to right around you. 180 is straight ahead, so the sun glitters on the water in front of you.' },
    lightElevation: { type: 'number', default: 18, min: -10, max: 90, step: 1, unit: 'deg', label: 'Sun height', group: 'Sun', hint: 'Low sun = a long sparkling path on the water.' },
    ...LIGHT_FROM_CAMERA_PARAM,
    seaSize: { advanced: true, type: 'number', default: 60, min: 2, max: 1000, softMax: 200, step: 1, scrubSpan: 100, label: 'Sea size', group: '3D Model', hint: 'For the 3D Model output: how wide the sea is, in scene units. Its triangles are smallest where the wired camera looks. A pool uses Pool half-size instead.', visibleIf: (p) => p.endless !== false },
  },
  summary: (p) => {
    const look = PRESET_NAMES[p.preset as string] ?? 'Custom';
    const base = (WATER_PRESETS[p.preset as string] ?? OCEAN).height * p.waveHeight;
    return `${look} · ${p.waveHeight <= 0 ? 'flat' : `waves ${base.toFixed(2)} high`}${p.endless === false ? ' · pool' : ''}`;
  },
  async render(ctx) {
    const p = applyCameraLight({ ...ctx.params, ambient: 0 }, ctx.in.camera);
    const size = ctx.canvas;
    const L: WaterLook = WATER_PRESETS[p.preset];
    const look: WaterLook = L ?? { ...OCEAN, size: p.waveSize, choppy: p.choppy, deep: rgb3(p.deep), shallow: rgb3(p.shallow), clarity: p.clarity, foam: p.foam, reflection: p.reflection, glint: p.glint, skyTop: rgb3(p.skyTop), skyHorizon: rgb3(p.skyHorizon), bottom: 0 };
    const cam: CameraValue = ctx.in.camera ?? simpleCamera({ ortho: false, fovDeg: 30, frameSize: 0.6, x: 0.5, y: 0.5, width: size.width, height: size.height });
    const az = (p.lightAzimuth * Math.PI) / 180;
    const el = (p.lightElevation * Math.PI) / 180;
    const env = ctx.in.environment;
    const under = ctx.in.under;
    const animated = p.speed > 0 && p.waveHeight > 0;
    // per second the waves run on the time in seconds instead of the loop phase
    const free = isPerSecond(p, 'speed');
    const phase = !animated ? 0 : free ? ctx.time.seconds : ctx.time.phase;
    const uniforms = {
      ...cameraUniforms(cam, size.width, size.height),
      ...waveUniforms({ height: look.height * p.waveHeight, size: look.size, choppy: look.choppy, windDeg: p.windDeg, speed: p.speed, free }),
      phase,
      lvl: p.level,
      finite: p.endless ? 0 : 1,
      half: p.halfSize,
      center: [p.moveX, p.moveZ],
      floorY: p.level - p.depth,
      bottomKind: look.bottom,
      deepC: rgb3(look.deep),
      shallowC: rgb3(look.shallow),
      clarity: look.clarity,
      foamAmt: look.foam,
      reflect: look.reflection,
      glintAmt: look.glint,
      skyT: rgb3(look.skyTop),
      skyH: rgb3(look.skyHorizon),
      sky: p.skyBehind ? 1 : 0,
      light: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
    };
    const textures: Record<string, typeof env> = {};
    if (env) textures.envTex = env;
    if (under) textures.underTex = under;
    // a picture wired into a colour is read pixel by pixel, where the Custom look uses the colours
    const cs = wiredColors(ctx, L ? [] : ['deep', 'shallow', 'skyTop', 'skyHorizon']);
    const painted = Object.keys(cs.textures).length > 0;
    const ink = (key: string, plain: string) => (cs.at(key, plain, 'gUv') === plain ? plain : `${cs.at(key, plain, 'gUv')}.rgb`);
    const wgsl = /* wgsl */ `${painted ? `\nvar<private> gUv: vec2f;${cs.wgsl}` : ''}
${RAY_WGSL}
${FRAME_WGSL}
${WATER_WAVES_WGSL}

fn frameUV(px: vec2f) -> vec4f {
  let short = min(u.size.x, u.size.y);
  let c = u.size * 0.5;
  let p = vec2f(px.x - c.x, -(px.y - c.y));
  return vec4f(p / (short * 0.5) - u.shift * 2.0, vec2f(p.x / c.x, p.y / c.y) - vec2f(u.shift.x * 2.0 * short / u.size.x, u.shift.y * 2.0 * short / u.size.y));
}

// ---- sky -------------------------------------------------------------------------------------------------------------
fn skyAt(d: vec3f) -> vec3f {
  ${
    env
      ? `let uv = vec2f(atan2(d.x, d.z) / TAU + 0.5, 0.5 - asin(clamp(d.y, -1.0, 1.0)) / PI);
  return srgbToLinear(unpremul(textureSampleLevel(envTex, smp, uv, 0.0)).rgb);`
      : `let top = srgbToLinear(${ink('skyTop', 'u.skyT')});
  let hor = srgbToLinear(${ink('skyHorizon', 'u.skyH')});
  var c = mix(hor, top, pow(clamp(d.y, 0.0, 1.0), 0.5));
  let L = normalize(u.light);
  let sd = max(dot(d, L), 0.0);
  let up = smoothstep(-0.05, 0.1, L.y);
  c += vec3f(1.0, 0.9, 0.7) * (pow(sd, 6.0) * 0.07 + pow(sd, 64.0) * 0.3 + smoothstep(0.9996, 0.9999, sd) * 6.0) * up;
  return c;`
  }
}

// ---- bottom seen through the water ---------------------------------------------------------------------------------------
fn bottomAt(xz: vec2f) -> vec3f {
  ${
    under
      ? `let uvb = select(fract(xz / 8.0), clamp((xz - u.center) / (2.0 * u.half) + vec2f(0.5), vec2f(0.0), vec2f(1.0)), u.finite > 0.5);
  return srgbToLinear(unpremul(textureSampleLevel(underTex, smp, uvb, 0.0)).rgb);`
      : `if (u.bottomKind > 1.5) {
    let rip = 0.5 + 0.5 * sin(xz.x * 3.0 + sin(xz.y * 2.1) * 2.0);
    let sp = hash21(floor(xz * 40.0));
    return vec3f(0.78, 0.66, 0.46) * (0.78 + 0.16 * rip + 0.08 * sp);
  }
  if (u.bottomKind > 0.5) {
    let g = fract(xz / 0.6);
    let line = min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y));
    let grout = smoothstep(0.0, 0.035, line);
    let tile = vec3f(0.45, 0.78, 0.9) * (0.92 + 0.08 * hash21(floor(xz / 0.6)));
    return mix(vec3f(0.9, 0.95, 0.95), tile, grout);
  }
  return vec3f(0.0);`
  }
}

// ---- ray against the wave height field ----------------------------------------------------------------------------------------
var<private> gFp: f32;
var<private> gT: f32;
var<private> gCov: f32;

// world size of a pixel on the water: how much wave detail the pixel can show
fn footAt(t: f32, rd: vec3f) -> f32 { return pixAt(t) / max(-rd.y, 0.03); }

fn trace(ro: vec3f, rd: vec3f) -> f32 {
  gCov = 1.0;
  if (rd.y >= -1e-5) { return -1.0; }
  let tp = (u.lvl - ro.y) / rd.y;
  let t0 = max(0.0, (u.lvl + u.wHeight - ro.y) / rd.y);
  var t = tp;
  if (t0 < 200.0 && u.wHeight > 1e-4) {
    t = t0;
    let kS = abs(rd.y) + 0.7 * u.wSlope * length(rd.xz);
    for (var i = 0; i < 32; i++) {
      let p = ro + rd * t;
      let d = p.y - u.lvl - waveAt(p.xz, footAt(t, rd)).x;
      if (d < 0.0008 * t) { break; }
      t += max(d / kS, 0.002 * t);
    }
    t = min(t, (u.lvl - u.wHeight - ro.y) / rd.y);
  }
  gFp = footAt(t, rd);
  if (u.finite > 0.5) {
    let q = abs(ro.xz + rd.xz * t - u.center);
    let dist = u.half - max(q.x, q.y);
    gCov = clamp(0.5 + dist / max(gFp, 1e-5), 0.0, 1.0);
    if (gCov <= 0.001) { return -1.0; }
  }
  return t;
}

fn waterColor(ro: vec3f, rd: vec3f, t: f32) -> vec3f {
  let P = ro + rd * t;
  let fp = gFp;
  let w = waveAt(P.xz, fp);
  let n = normalize(vec3f(-w.y, 1.0, -w.z));
  let L = normalize(u.light);
  let V = -rd;
  let cosV = clamp(dot(n, V), 0.0, 1.0);
  let fres = (0.03 + 0.97 * pow(1.0 - cosV, 4.0)) * u.reflect;

  // what the sky mirrors (a ray that would go into the water is turned up)
  var rr = reflect(rd, n);
  rr.y = max(abs(rr.y), 0.01);
  let refl = skyAt(normalize(rr));

  // body of the water
  let deep = srgbToLinear(${ink('deep', 'u.deepC')});
  let shallow = srgbToLinear(${ink('shallow', 'u.shallowC')});
  let hN = clamp(w.x / max(u.wHeight, 1e-4) * 0.6 + 0.5, 0.0, 1.0);
  let sun = clamp(dot(n, L) * 0.5 + 0.5, 0.0, 1.0);
  let clarLen = 0.3 + u.clarity * u.clarity * 14.0;
  let wantFloor = ${under ? 'true' : 'false'} || u.finite > 0.5 || u.bottomKind > 0.5;
  var body = mix(deep, shallow, u.clarity * (0.2 + 0.8 * hN) * (0.5 + 0.5 * sun) * 0.9);
  if (wantFloor) {
    let rf = refract(rd, n, 0.75);
    let path = max(0.0, (P.y - u.floorY) / max(-rf.y, 0.05));
    let tr = exp(-path / clarLen);
    let tr3 = exp(-path / clarLen * vec3f(2.4, 0.7, 0.4));
    let bp = P + rf * path;
    let lit = 0.45 + 0.55 * clamp(L.y * 1.5 + 0.2, 0.0, 1.0);
    let floorCol = bottomAt(bp.xz) * lit;
    let tint = mix(shallow, deep, 1.0 - tr);
    body = floorCol * tr3 * (1.0 - 0.25 * (1.0 - tr)) + tint * (1.0 - tr);
  }
  body *= 0.45 + 0.55 * clamp(L.y * 2.0 + 0.3, 0.0, 1.0);

  var col = body * (1.0 - fres) + refl * fres;

  // sun glint
  let H = normalize(L - rd);
  let ex = mix(900.0, 70.0, smoothstep(4.0, 150.0, t));
  // (a soft knee: close up, a wave face that mirrors the sun would otherwise burn into a large white blotch)
  let spec0 = pow(clamp(dot(n, H), 0.0, 1.0), ex) * (ex + 8.0) * 0.0035 * smoothstep(-0.02, 0.1, L.y);
  let spec = spec0 / (1.0 + 0.8 * spec0);
  col += vec3f(1.0, 0.93, 0.8) * spec * u.glintAmt * (1.0 - smoothstep(60.0, 400.0, t));

  // foam on the crests, broken up by a moving pattern that loops with the waves
  if (u.foamAmt > 0.001 && u.wHeight > 1e-4) {
    let ph = TAU * fract(u.phase * 2.0);
    let q = P.xz;
    let nz = 0.5 + 0.5 * (sin(q.x * 9.1 + sin(q.y * 6.3 + ph)) * sin(q.y * 8.7 + sin(q.x * 5.9 - ph)) * 0.55 + sin(dot(q, vec2f(17.1, 12.3)) + ph) * 0.45);
    let crest = w.x / (u.wHeight * 0.72);
    let thr = 1.2 - u.foamAmt * 0.65;
    let f = smoothstep(thr, thr + 0.3, crest + (nz - 0.5) * 0.7) * (1.0 - smoothstep(30.0, 200.0, t));
    let foamCol = vec3f(0.93, 0.96, 0.98) * (0.55 + 0.45 * clamp(L.y * 1.5 + 0.3, 0.0, 1.0));
    col = mix(col, foamCol, clamp(f * 0.8, 0.0, 1.0));
  }

  // haze toward the horizon: the same colour the sky has just above it
  let hz = skyAt(normalize(vec3f(rd.x, abs(rd.y) * 0.5 + 0.002, rd.z)));
  col = mix(col, hz, 1.0 - exp(-t * 0.004));
  return col;
}

// The ground around a finite pool (seen when Sky behind is on, so the picture has no see-through band between the pool and the horizon):
// pale paving with a lighter edge along the pool, fading into the haze toward the horizon.
fn deckAt(ro: vec3f, rd: vec3f) -> vec3f {
  let tg = (u.lvl - ro.y) / min(rd.y, -1e-4);
  let P = ro + rd * tg;
  let g = fract(P.xz / 1.2);
  let line = min(min(g.x, 1.0 - g.x), min(g.y, 1.0 - g.y));
  let fp = pixAt(tg) / max(-rd.y, 0.03);
  let grout = mix(smoothstep(0.0, 0.02, line), 1.0, smoothstep(0.02, 0.2, fp));
  let q = abs(P.xz - u.center);
  let out = max(q.x, q.y) - u.half;
  let coping = smoothstep(0.0, 0.03, out) * (1.0 - smoothstep(0.22, 0.26, out));
  let L = normalize(u.light);
  let lit = 0.55 + 0.45 * clamp(L.y * 1.5 + 0.2, 0.0, 1.0);
  var c = srgbToLinear(vec3f(0.82, 0.8, 0.76)) * (0.9 + 0.1 * hash21(floor(P.xz / 1.2))) * mix(0.8, 1.0, grout);
  c = mix(c, srgbToLinear(vec3f(0.93, 0.92, 0.9)), coping);
  c *= lit;
  let hz = skyAt(normalize(vec3f(rd.x, abs(rd.y) * 0.5 + 0.002, rd.z)));
  return mix(c, hz, 1.0 - exp(-tg * 0.025));
}

fn shade(px: vec2f) -> vec4f {
  let f = frameUV(px);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  gT = -1.0;
  if (!makeRay(f.xy, f.zw, &ro, &rd)) { return vec4f(0.0); }
  if (ro.y < u.lvl) {
    // the camera is under the water: a flat tinted view
    let deep = srgbToLinear(${ink('deep', 'u.deepC')});
    let c = deep * (0.35 + 0.65 * smoothstep(-0.5, 0.8, rd.y));
    return vec4f(linearToSrgb(c), 1.0);
  }
  let t = trace(ro, rd);
  if (t < 0.0) {
    if (rd.y >= -1e-5 && u.sky > 0.5) { return vec4f(linearToSrgb(skyAt(rd)), 1.0); }
    if (u.sky > 0.5 && u.finite > 0.5) { return vec4f(linearToSrgb(deckAt(ro, rd)), 1.0); }
    return vec4f(0.0);
  }
  gT = t;
  let col = linearToSrgb(clamp(waterColor(ro, rd, t), vec3f(0.0), vec3f(1.0)));
  // the horizon edge and a pool's edge are anti-aliased by coverage
  let a = clamp(-rd.y / (2.0 * u.pixK + 1e-6), 0.0, 1.0) * gCov;
  if (u.sky > 0.5 && u.finite < 0.5) {
    return vec4f(mix(linearToSrgb(skyAt(rd * vec3f(1.0, -1.0, 1.0))), col, a), 1.0);
  }
  if (u.sky > 0.5 && u.finite > 0.5) { return vec4f(mix(linearToSrgb(deckAt(ro, rd)), col, a), 1.0); }
  return vec4f(col * a, a);
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${painted ? 'gUv = uv;\n  ' : ''}return shade(px);
}`;
    const src = wgsl;
    const depthFx = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let f = frameUV(px);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!makeRay(f.xy, f.zw, &ro, &rd)) { return vec4f(0.0); }
  if (ro.y < u.lvl) { return vec4f(0.0); }
  let t = trace(ro, rd);
  if (t < 0.0) { return vec4f(0.0); }
  return vec4f(t, t, t, 1.0);
}`;
    const cut = src.indexOf('fn fx(uv: vec2f, px: vec2f)');
    // only the 3D Model or the Water wired (a 3D Scene draws it): the picture is not made
    const image = ctx.wants('image') ? ctx.gpu.pass({ label: 'water-surface', size, uniforms, textures: { ...textures, ...cs.textures }, wgsl: src }) : null;
    // depth: rgba16float, r = g = b = distance from the camera along the ray (scene units), a = 1 on water: same as 3D Object's depth output
    const depth = ctx.wants('depth') ? ctx.gpu.pass({ label: 'water-surface depth', size, uniforms, textures: { ...textures, ...cs.textures }, wgsl: src.slice(0, cut) + depthFx, format: 'rgba16float' }) : null;
    // The water as data (the Physics node floats things on it, the 3D nodes it drives draw themselves in it)
    const water: WaterValue = {
      kind: 'water',
      level: p.level,
      waves: { height: look.height * p.waveHeight, size: look.size, choppy: look.choppy, windDeg: p.windDeg, speed: p.speed, ...(free ? { free } : {}) },
      phase,
      depth: p.depth,
      endless: p.endless,
      half: p.halfSize,
      center: [p.moveX, p.moveZ],
      deep: rgb3(look.deep),
      shallow: rgb3(look.shallow),
      clarity: look.clarity,
      foam: look.foam,
      foamColor: [0.93, 0.96, 0.98],
    };
    let model = null;
    if (ctx.wants('model')) {
      // the finest triangles are where the camera looks (the middle without one)
      const at = ctx.in.camera?.target;
      const half = p.endless ? p.seaSize / 2 : p.halfSize;
      const center: [number, number] = p.endless ? [0, 0] : [p.moveX, p.moveZ];
      const focus: [number, number] = at ? [Math.max(center[0] - half * 0.8, Math.min(center[0] + half * 0.8, at[0])), Math.max(center[1] - half * 0.8, Math.min(center[1] + half * 0.8, at[2]))] : center;
      model = modelValue([seaPart({ ripples: p.ripples, speed: p.speed, free, level: p.level, waves: water.waves, phase, center, half, focus, ...(ctx.in.camera ? { eye: ctx.in.camera.position } : {}), deep: water.deep, shallow: water.shallow, sky: { top: rgb3(look.skyTop), horizon: rgb3(look.skyHorizon) }, clarity: water.clarity, foam: water.foam, liveKey: `water|${ctx.path}` })]);
    }
    return { image, water, depth, model };
  },
});
