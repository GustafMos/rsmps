import { defineNode } from '../../define';
import { simpleCamera } from '../../lib/gen-camera';
import { applyCameraLight, cameraUniforms, FRAME_WGSL, LIGHT_FROM_CAMERA_PARAM, RAY_WGSL } from '../../lib/gen-3d';
import { FOG_CUSTOM_BASE, FOG_LOOKS, FOG_STEPS, FOG_WGSL, lightVector, type FogLook, type FogQuality, type Rgb } from '../../lib/fog';
import type { CameraValue } from '../../types';

/**
 * Fog: soft drifting mist and fog in a 3D scene, drawn in real time. No simulation: the picture is a pure function of the time.
 *
 * The fog is a density field (thicker near the floor, broken into soft drifting patches) that is ray-marched along every pixel's
 * ray through the same camera as 3D Object, up to the Depth of that pixel when a Depth is wired. Looks are a table (lib/fog.ts);
 * Density, Height and Distance multiply the look's own numbers. The patches drift with the wind; with Loop on, two copies of the
 * pattern (this loop's start and end) are blended so the drift repeats exactly.
 */
const LOOK_NAMES: Record<string, string> = { ...Object.fromEntries(Object.entries(FOG_LOOKS).map(([k, l]) => [k, l.name])), custom: 'Custom' };
const QUALITY_NAMES: Record<FogQuality, string> = { phone: 'Phone-friendly', normal: 'Normal', high: 'High' };
const isCustom = (p: Record<string, unknown>) => p.look === 'custom';
const rgb3 = (c: unknown): Rgb => [(c as number[])[0], (c as number[])[1], (c as number[])[2]];

export default defineNode({
  id: 'fog-3d',
  title: 'Fog',
  category: 'elements',
  description:
    'Soft fog and drifting mist for a 3D scene, in real time. Add it alone and mist drifts over the floor, on a clear background you can Stack over anything. Wire a 3D Object\'s picture and Depth into it and far things fade into the fog. Pick a Look: Morning mist, Thick fog, Ground mist, Haze or Spooky. Light shafts glow where you look toward the light.',
  guide: {
    does: 'Fog and mist in your 3D scene. Alone it shows soft mist drifting over the floor; with a picture and its Depth wired in, it fogs that picture by distance so far things fade away.',
    steps: [
      'Add it. Mist already drifts over the floor (y = -1, where a default 3D Object stands) on a clear background. Put it in a Stack above other layers to see through it.',
      'To fog a 3D scene: wire a 3D Object\'s (or Water Surface\'s) Image into Picture, and its Depth output into Depth. Far things now fade into the fog, and mist drifts in front of the near ones. Wire the same Camera into all of them.',
      'Pick a Look: Morning mist, Thick fog, Ground mist, Haze, Spooky, or Custom to choose the color yourself.',
      'Density is how thick it is. Height is how high it reaches up from the floor. Distance is how far until things are lost in it. Wind moves the patches along; set it to 0 for still fog.',
      'Advanced: Light shafts make a glow where you look toward the light (set the light direction, or wire a Camera that knows the light). Quality sets how finely the fog is drawn: Phone-friendly is light enough for real time.',
      'With a Picture but no Depth, the whole picture is fogged evenly, as if it were far away, and mist drifts in front.',
    ],
    seeAlso: ['object-3d', 'water-surface', 'liquid-3d', 'camera'],
  },
  keywords: ['fog', 'mist', 'haze', 'smog', 'atmosphere', 'atmospheric', 'volumetric', 'god rays', 'light shafts', 'sun rays', 'cloud', 'steam', 'spooky', 'foggy', 'misty', 'depth fade', 'distance fade', 'depth cue', 'smoke', '3d'],
  inputs: {
    picture: { type: 'image', label: 'Picture' },
    depth: { type: 'image', label: 'Depth' },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['look', 'density'],
  params: {
    look: {
      type: 'enum',
      default: 'morning',
      label: 'Look',
      hint: 'What kind of fog. Morning mist is soft and low, Thick fog swallows the distance, Ground mist hugs the floor, Haze is thin and everywhere, Spooky is dark and greenish. Custom lets you choose the color and patchiness.',
      options: Object.keys(LOOK_NAMES).map((value) => ({ value, label: LOOK_NAMES[value] })),
    },
    density: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Density', hint: 'How thick the fog is. 1 is the look as it comes, 0 is no fog at all.' },
    height: { type: 'number', default: 1, min: 0.1, max: 6, step: 0.01, label: 'Height', hint: 'How high the fog reaches up from the floor. 1 is the look as it comes; lower hugs the ground, higher fills the air.' },
    distance: { type: 'number', default: 1, min: 0.2, max: 4, step: 0.01, label: 'Distance', hint: 'How far away things get lost in the fog. Lower makes things vanish sooner. 1 is the look as it comes.' },
    color: { type: 'color', default: [0.86, 0.89, 0.94, 1], label: 'Color', group: 'Custom look', hint: 'The color of the fog.', visibleIf: isCustom },
    windStrength: { type: 'number', default: 0.4, min: 0, max: 5, softMax: 2, step: 0.01, label: 'Wind', group: 'Wind', hint: 'How fast the patches drift along. 0 keeps the fog still.' },
    windDirection: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Wind direction', group: 'Wind', hint: '0 drifts to the right, 90 drifts away from the camera, 180 to the left, -90 toward the camera.' },
    patchiness: { advanced: true, type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: 'Patchiness', group: 'Custom look', hint: '0 is even fog, 1 is clumps of fog with gaps between.', visibleIf: isCustom },
    detail: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Detail', group: 'Custom look', hint: 'How much fine wispy texture the patches have.', visibleIf: isCustom },
    shafts: { advanced: true, type: 'number', default: 0.6, min: 0, max: 2, step: 0.01, label: 'Light shafts', group: 'Custom look', hint: 'The glow and light rays you see when you look toward the light. 0 is none.', visibleIf: isCustom },
    shaftsExtra: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Light shafts strength', group: 'Light', hint: 'Makes the light glow stronger or weaker than the look has it. 0 turns it off.', visibleIf: (p) => p.look !== 'custom' },
    lightAzimuth: { advanced: true, type: 'number', default: 160, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light direction', group: 'Light', hint: 'Which way the light shines from, left to right around you. 0 is from behind the camera, 180 is from far behind the scene (so you look into it).' },
    lightElevation: { advanced: true, type: 'number', default: 22, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', group: 'Light', hint: 'How high the light is. Low is like a sunrise.' },
    ...LIGHT_FROM_CAMERA_PARAM,
    ambient: { advanced: true, type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', visibleIf: () => false },
    floorHeight: { advanced: true, type: 'number', default: -1, min: -50, max: 50, step: 0.01, scrubSpan: 8, label: 'Floor height', group: 'Place', hint: 'Where the fog lies. Up is positive. The default -1 is the bottom of a default 3D Object.' },
    startDistance: { advanced: true, type: 'number', default: 0, min: 0, max: 50, softMax: 10, step: 0.01, label: 'Start distance', group: 'Place', hint: 'Nothing closer to the camera than this is fogged.' },
    quality: {
      advanced: true,
      type: 'enum',
      default: 'phone',
      label: 'Quality',
      group: 'Quality',
      hint: 'How finely the fog is drawn. Phone-friendly plays in real time on a phone. Normal and High look smoother and slower.',
      options: (Object.keys(QUALITY_NAMES) as FogQuality[]).map((value) => ({ value, label: QUALITY_NAMES[value] })),
    },
  },
  heavy: {
    best: () => ({ quality: 'high' }),
    liveWarning: (p) => (p.quality === 'high' ? 'High quality fog may stutter live. Pick Phone-friendly or Normal.' : null),
  },
  summary: (p, wired) => {
    const look = LOOK_NAMES[p.look as string] ?? 'Morning mist';
    if ((p.density as number) <= 0) return `${look} · density 0: no fog`;
    if (wired?.has('picture') && !wired.has('depth')) return `${look} · fogging the whole picture evenly (wire its Depth for fog by distance)`;
    if (wired?.has('picture')) return `${look} · fogging the picture by distance`;
    return `${look} · mist drifting over the floor`;
  },
  async render(ctx) {
    const p = applyCameraLight({ ...ctx.params, ambient: 0 } as typeof ctx.params & { ambient: number }, ctx.in.camera);
    const pic = ctx.in.picture;
    const depth = pic ? ctx.in.depth : null;
    const size = pic ?? ctx.canvas;
    const base: FogLook = p.look === 'custom' ? { ...FOG_CUSTOM_BASE, color: rgb3(p.color), patchiness: p.patchiness as number, detail: p.detail as number, shafts: p.shafts as number } : (FOG_LOOKS[p.look as string] ?? FOG_CUSTOM_BASE);
    const dens = base.density * (p.density as number);
    // nothing to do: no fog
    if (dens <= 0) return { image: pic ?? ctx.gpu.pass({ label: 'fog off', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' }) };

    const dist = Math.max(0.1, base.distance * (p.distance as number));
    const cam: CameraValue = ctx.in.camera ?? simpleCamera({ ortho: false, fovDeg: 30, frameSize: 0.6, x: 0.5, y: 0.5, width: size.width, height: size.height });
    const shafts = base.shafts * (p.look === 'custom' ? 1 : (p.shaftsExtra as number));

    // drift: with Loop on the pattern moves exactly one loop's worth of wind per loop, seen twice and blended so the seam is invisible
    const wd = ((p.windDirection as number) * Math.PI) / 180;
    const wind = [Math.cos(wd) * (p.windStrength as number), 0, Math.sin(wd) * (p.windStrength as number)];
    const loop = ctx.time.loop && (p.windStrength as number) > 0;
    const travel = loop ? ctx.time.duration * ctx.time.phase : ctx.time.seconds;
    const offA = wind.map((w) => w * travel);
    const offB = loop ? wind.map((w) => w * (travel - ctx.time.duration)) : offA;
    const steps = FOG_STEPS[p.quality as FogQuality] ?? FOG_STEPS.phone;

    const uniforms = {
      ...cameraUniforms(cam, size.width, size.height),
      sig: (3 * dens) / dist,
      hgt: Math.max(0.05, base.height * (p.height as number)),
      pat: base.patchiness,
      detail: base.detail,
      shafts,
      fogCol: base.color,
      light: lightVector(p.lightAzimuth as number, p.lightElevation as number),
      floorY: p.floorHeight as number,
      t0: p.startDistance as number,
      cap: dist * 1.5,
      bg: 1 - Math.exp(-0.5 * dens),
      steps,
      offA,
      offB,
      blend: loop ? ctx.time.phase : 0,
      jit: 0.0,
    };
    const textures: Record<string, NonNullable<typeof pic>> = {};
    if (pic) textures.picTex = pic;
    if (depth) textures.depthTex = depth;

    const wgsl = /* wgsl */ `
${RAY_WGSL}
${FRAME_WGSL}
${FOG_WGSL}

fn frameUV(px: vec2f) -> vec4f {
  let short = min(u.size.x, u.size.y);
  let c = u.size * 0.5;
  let p = vec2f(px.x - c.x, -(px.y - c.y));
  return vec4f(p / (short * 0.5) - u.shift * 2.0, vec2f(p.x / c.x, p.y / c.y) - vec2f(u.shift.x * 2.0 * short / u.size.x, u.shift.y * 2.0 * short / u.size.y));
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${pic ? 'let pc = textureSampleLevel(picTex, smp, uv, 0.0);' : 'let pc = vec4f(0.0);'}
  let f = frameUV(px);
  var ro = vec3f(0.0);
  var rd = vec3f(0.0, 0.0, 1.0);
  if (!makeRay(f.xy, f.zw, &ro, &rd)) { return pc; }
  // how far the fog is drawn along this pixel's ray
  var t1 = u.cap;
  var onScene = false;
  ${
    depth
      ? `
  var dp = textureSampleLevel(depthTex, smpNearest, uv, 0.0);
  if (dp.a < 0.5 && pc.a > 0.02) {
    // a soft silhouette pixel: borrow the depth of a solid neighbour
    let e = 1.0 / u.size;
    let d1 = textureSampleLevel(depthTex, smpNearest, uv + vec2f(e.x, 0.0), 0.0);
    let d2 = textureSampleLevel(depthTex, smpNearest, uv - vec2f(e.x, 0.0), 0.0);
    let d3 = textureSampleLevel(depthTex, smpNearest, uv + vec2f(0.0, e.y), 0.0);
    let d4 = textureSampleLevel(depthTex, smpNearest, uv - vec2f(0.0, e.y), 0.0);
    if (d1.a > 0.5) { dp = d1; } else if (d2.a > 0.5) { dp = d2; } else if (d3.a > 0.5) { dp = d3; } else if (d4.a > 0.5) { dp = d4; }
  }
  if (dp.a > 0.5) { t1 = min(dp.r, u.cap); onScene = true; }`
      : ''
  }
  // where nothing solid is: the fog lies on the floor, so a ray that reaches the floor stops there
  if (!onScene && rd.y < -1e-4 && ro.y > u.floorY) { t1 = min(t1, (u.floorY - 0.8 - ro.y) / rd.y); }
  var fg = marchFog(ro, rd, u.t0, t1, px);
  ${
    pic && !depth
      ? `
  // no Depth: the picture counts as far away and is fogged evenly
  let evenT = 1.0 - u.bg;
  let fc = srgbToLinear(u.fogCol);
  let L = normalize(u.light);
  let evenS = (fc + (vec3f(1.0) - fc) * clamp(vec3f(1.0, 0.93, 0.78) * u.shafts * 0.3 * hgPhase(dot(rd, L)), vec3f(0.0), vec3f(1.0))) * u.bg;
  fg = Fogged(fg.T * evenT, fg.S + evenS * fg.T);`
      : ''
  }
  let pu = unpremul(pc);
  let outA = clamp(pc.a * fg.T + (1.0 - fg.T), 0.0, 1.0);
  let lin = srgbToLinear(pu.rgb) * (pc.a * fg.T) + fg.S;
  let col = linearToSrgb(clamp(lin / max(outA, 1e-4), vec3f(0.0), vec3f(1.0)));
  return vec4f(col * outA, outA);
}`;
    const image = ctx.gpu.pass({ label: 'fog-3d', size, uniforms, textures, wgsl });
    return { image };
  },
});
