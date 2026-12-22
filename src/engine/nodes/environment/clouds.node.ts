import { defineNode } from '../../define';
import { cloudLookOf, cloudMotion, coverOf, CLOUDS_WGSL, cloudsWgsl, LOOKS } from '../../lib/environment/clouds';
import type { PassOptions } from '../../types';
import { wiredColors } from '../../lib/color-source';
import { cloudSkyWgsl, skyDrift } from '../../lib/environment/cloud-sky';
import { cameraUniforms, lightVector } from '../../lib/gen-3d';

/**
 * Clouds: a sky picture with clouds (GPU shader, lib/environment/clouds.ts). Blue sky with soft puffy clouds the moment it is added.
 * The Look sets the sort of sky; Cover and Softness then nudge it (their middle position, 0.5, is the look's own value).
 * Wind slides the clouds and slowly changes their shape; with Loop on, the last frame flows into the first.
 * The optional Mask output is how much of each pixel is cloud (white = cloud), e.g. to cast cloud shadows.
 */
const WIND_WORDS = (w: number): string => (w <= 0 ? 'Still sky' : w <= 1.5 ? 'Light drift' : w <= 4 ? 'Drifting' : 'Blown fast');
const LOOK_NAMES: Record<string, string> = { puffy: 'Puffy clouds', wispy: 'Wispy streaks', overcast: 'Overcast sky', storm: 'Storm clouds', sunset: 'Sunset clouds' };
const BG_WORDS: Record<string, string> = { sky: 'on a sky', clear: 'on see-through', plain: 'on a plain colour' };

export default defineNode({
  id: 'clouds',
  title: 'Clouds',
  category: 'environment',
  description:
    'A sky with clouds, made for you: puffy, wispy, overcast, stormy or sunset. It looks right the moment you add it. The clouds drift and slowly change shape, and loop cleanly. Use it as a backdrop, or take the Mask for cloud shadows.',
  keywords: ['clouds', 'sky', 'cloud', 'weather', 'storm', 'sunset', 'overcast', 'wind', 'backdrop', 'background', 'environment', 'nature', 'fog', 'pixel art', 'sky box'],
  guide: {
    does: 'Draws a sky full of clouds, as a picture. The clouds drift in the wind and slowly change shape.',
    steps: [
      'Add Clouds: a blue sky with puffy clouds shows straight away. There is nothing to wire. Pick a Look (Puffy, Wispy streaks, Overcast, Storm, Sunset): it sets the colours and how thick the clouds are.',
      'Cover = how much of the sky is cloud. Softness = hard-edged or fluffy. Change the Seed for a different sky.',
      'Wind moves the clouds (0 = a still picture) and Wind direction sets which way. With Loop on the drift repeats cleanly.',
      'Background: Sky gradient, See-through (clouds only, to put over another picture) or Plain colour. For pixel art, turn on Advanced settings and set Bands to 3 or 4 to make flat steps of light.',
      'Behind a 3D Scene: wire the Camera into Camera and the sky is the one that camera sees. Wire Sky picture 360 into a Sky (Your own picture) so that sky lights the scene too.',
    ],
    seeAlso: ['noise', 'rock'],
  },
  inputs: { size: { type: 'image', label: 'Size from' }, camera: { type: 'camera', label: 'Camera' } },
  outputs: { image: { type: 'image', label: 'Image' }, mask: { type: 'mask', label: 'Cloud mask' }, panorama: { type: 'image', label: 'Sky picture 360' } },
  optionalOutputs: ['mask', 'panorama'],
  defaultPins: ['look', 'cover', 'wind'],
  params: {
    look: {
      type: 'enum',
      default: 'puffy',
      label: 'Look',
      hint: 'The sort of sky. It sets the colours and how thick and soft the clouds are; the other settings fine-tune it.',
      options: [
        { value: 'puffy', label: 'Puffy' },
        { value: 'wispy', label: 'Wispy streaks' },
        { value: 'overcast', label: 'Overcast' },
        { value: 'storm', label: 'Storm' },
        { value: 'sunset', label: 'Sunset' },
      ],
    },
    cover: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Cover', hint: 'How much of the sky is cloud. The middle (0.5) is the look\'s own amount; 0 = clear sky, 1 = solid cloud.' },
    softness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Softness', hint: 'Low = clouds with crisp edges. High = fluffy, faded edges. The middle is the look\'s own.' },
    wind: { type: 'number', default: 2, min: 0, max: 10, step: 0.1, label: 'Wind', hint: '0 = a still picture. Higher = the clouds drift faster and change shape. With Loop on it repeats exactly every loop (at least one full drift).' },
    windDir: { type: 'number', default: 0, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Wind direction', hint: '0 = clouds drift to the left. 90 = down, -90 = up, 180 = right.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number gives another sky.' },
    background: {
      type: 'enum',
      default: 'sky',
      label: 'Background',
      options: [
        { value: 'sky', label: 'Sky gradient' },
        { value: 'clear', label: 'See-through' },
        { value: 'plain', label: 'Plain colour' },
      ],
    },
    ownColors: { advanced: true, type: 'bool', default: false, label: 'Use my own colors', group: 'Colors', hint: 'Off: the Look picks the colours. On: use the colours below.' },
    cloudColor: { advanced: true, type: 'color', perPixel: 'new', default: [1, 1, 1, 1], label: 'Cloud color', group: 'Colors', visibleIf: (p) => p.ownColors === true },
    shadowColor: { advanced: true, type: 'color', perPixel: 'new', default: [0.6, 0.69, 0.84, 1], label: 'Shadow color', group: 'Colors', hint: 'The dark underside of the clouds.', visibleIf: (p) => p.ownColors === true },
    skyTop: { advanced: true, type: 'color', perPixel: 'new', default: [0.2, 0.45, 0.86, 1], label: 'Sky top color', group: 'Colors', visibleIf: (p) => p.ownColors === true },
    skyHorizon: { advanced: true, type: 'color', perPixel: 'new', default: [0.64, 0.82, 0.97, 1], label: 'Sky low color', group: 'Colors', hint: 'The sky near the bottom of the picture.', visibleIf: (p) => p.ownColors === true },
    plainColor: { advanced: true, type: 'color', perPixel: 'new', default: [0.2, 0.45, 0.86, 1], label: 'Plain color', group: 'Colors', visibleIf: (p) => p.background === 'plain' },
    cloudSize: { advanced: true, type: 'number', default: 1, min: 0.25, max: 4, step: 0.05, label: 'Cloud size', group: 'Shape', hint: '1 = the look\'s own. Higher = bigger clouds, fewer of them on screen.' },
    bands: { advanced: true, type: 'number', default: 0, min: 0, max: 8, step: 1, integer: true, label: 'Bands', group: 'Shape', hint: '0 = smooth shading. 3 or 4 = the light on the clouds (and the sky) is cut into that many flat steps, for pixel art.' },
    sunAzimuth: { advanced: true, type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Sun direction', group: 'Seen by a camera', hint: 'With a Camera wired, and in the 360 picture: where the sun stands, like Light azimuth of a 3D Scene.' },
    sunHeight: { advanced: true, type: 'number', default: 30, min: -10, max: 90, step: 1, unit: 'deg', label: 'Sun height', group: 'Seen by a camera', hint: 'With a Camera wired, and in the 360 picture: low = the sun near the horizon.' },
    turn: { advanced: true, type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Turn', group: 'Seen by a camera', hint: 'With a Camera wired, and in the 360 picture: turns the clouds around you.' },
    brightness: { advanced: true, type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Brightness', group: 'Seen by a camera', hint: 'With a Camera wired, and in the 360 picture.' },
    perspective: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Perspective', group: 'Shape', hint: '0 = looking straight at a flat layer of clouds. 1 = looking up at a sky: the clouds get smaller and fade toward the horizon at the bottom.' },
  },
  summary: (p, wired) => `${LOOK_NAMES[p.look] ?? 'Clouds'} · ${WIND_WORDS(p.wind)} · ${BG_WORDS[p.background] ?? 'on a sky'}${wired?.has('camera') ? ' · seen by the camera' : ''}`,
  render(ctx) {
    const p = ctx.params;
    const size = ctx.in.size ?? ctx.canvas;
    const look = LOOKS[cloudLookOf(p.look)];
    const own = p.ownColors === true;
    const col = (mine: number[], theirs: number[]) => [...(own ? mine : theirs).slice(0, 3), 1];
    const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
    // the clock is only read while the wind blows, so a still sky stays cached
    const motion = cloudMotion(p.wind, p.wind > 0 ? { seconds: ctx.time.seconds, phase: ctx.time.phase, loop: ctx.time.loop, duration: ctx.time.loopSeconds } : null);
    const uniforms = {
      cover: coverOf(look.cover, p.cover),
      soft: clamp01(look.soft + (p.softness - 0.5)),
      scale: look.scale / Math.max(0.05, p.cloudSize),
      stretch: look.stretch,
      contrast: look.contrast,
      dir: (p.windDir * Math.PI) / 180,
      travel: motion.travel,
      morph: motion.morph,
      seed: p.seed,
      bands: Math.round(p.bands),
      persp: clamp01(p.perspective),
      bg: p.background === 'clear' ? 1 : p.background === 'plain' ? 2 : 0,
      cloudC: col(p.cloudColor, look.cloud),
      shadowC: col(p.shadowColor, look.shadow),
      skyTop: col(p.skyTop, look.skyTop),
      skyHor: col(p.skyHorizon, look.skyHorizon),
      plain: [...(p.plainColor as number[]).slice(0, 3), 1],
    };
    const pass = (mode: number, label: string): PassOptions => ({ label, size, uniforms: { ...uniforms, mode }, wgsl: CLOUDS_WGSL });
    // a picture wired into a colour that is in use is read pixel by pixel (only the picture; the mask needs no colours)
    const cs = wiredColors(ctx, [...(own ? ['cloudColor', 'shadowColor', 'skyTop', 'skyHorizon'] : []), ...(p.background === 'plain' ? ['plainColor'] : [])]);
    const picture = Object.keys(cs.textures).length
      ? {
          ...pass(0, 'clouds'),
          textures: cs.textures,
          wgsl:
            cs.wgsl +
            cloudsWgsl({
              cloud: cs.at('cloudColor', 'u.cloudC', 'uv') + '.rgb',
              shadow: cs.at('shadowColor', 'u.shadowC', 'uv') + '.rgb',
              skyTop: cs.at('skyTop', 'u.skyTop', 'uv') + '.rgb',
              skyHor: cs.at('skyHorizon', 'u.skyHor', 'uv') + '.rgb',
              plain: cs.at('plainColor', 'u.plain', 'uv') + '.rgb',
            }),
        }
      : pass(0, 'clouds');
    // the sky as a camera sees it, and the same sky all round
    const camera = ctx.in.camera ?? null;
    const sky = (mode: number, label: string, panorama: boolean, at: { width: number; height: number; unit?: number }) => {
      const drift = skyDrift(p.wind, p.wind > 0 ? { seconds: ctx.time.seconds, phase: ctx.time.phase, loop: ctx.time.loop, duration: ctx.time.loopSeconds } : null);
      const cam = panorama || !camera ? {} : cameraUniforms(camera, at.width, at.height);
      return {
        label,
        size: at,
        uniforms: {
          ...uniforms,
          ...cam,
          mode,
          driftA: drift.a,
          driftB: drift.b,
          driftMix: drift.mix,
          change: drift.change,
          sun: lightVector({ lightAzimuth: p.sunAzimuth, lightElevation: p.sunHeight }),
          turn: (p.turn * Math.PI) / 180,
          brightness: p.brightness,
          glow: ({ puffy: 0.7, wispy: 0.8, overcast: 0.05, storm: 0, sunset: 1 } as Record<string, number>)[cloudLookOf(p.look)],
        },
        wgsl: cloudSkyWgsl(panorama),
      };
    };
    const frame = { width: size.width, height: size.height, unit: (size as { unit?: number }).unit };
    const out: Record<string, unknown> = { image: ctx.gpu.pass(camera ? sky(0, 'clouds-camera', false, frame) : picture) };
    if (ctx.wants('mask')) out.mask = ctx.gpu.passMask(camera ? sky(1, 'clouds-camera-mask', false, frame) : pass(1, 'clouds-mask'));
    if (ctx.wants('panorama')) out.panorama = ctx.gpu.pass(sky(0, 'clouds-360', true, { width: 1024, height: 512, unit: 1 }));
    return out;
  },
});
