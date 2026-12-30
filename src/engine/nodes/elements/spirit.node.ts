import { defineNode } from '../../define';
import { mannequin } from '../../lib/character-mannequin';
import { simpleCamera } from '../../lib/gen-camera';
import { modelValue } from '../../lib/model-value';
import { drawSpirit, shapeOf, spiritSprites, type Shape, type SpiritSettings } from '../../lib/spirit';
import type { ModelValue } from '../../types';

/**
 * Spirit: a figure made of small twinkling stars that rises out of a body, turning upright on the way, with fainter earlier copies of
 * itself below (lib/spirit.ts). Drawn over the picture with its own camera and hidden behind what the Depth says is in front.
 */

const shapes = new WeakMap<ModelValue, Map<string, Shape>>();
function shaped(model: ModelValue, count: number, seed: number): Shape {
  let own = shapes.get(model);
  if (!own) shapes.set(model, (own = new Map()));
  const key = `${count}:${seed}`;
  let s = own.get(key);
  if (!s) own.set(key, (s = shapeOf(model, count, seed)));
  return s;
}
let standIn: ModelValue | null = null;
/** With nothing wired into Shape: the plain mannequin, standing on the middle of the floor. */
const figure = (): ModelValue => (standIn ??= modelValue([{ mesh: mannequin().model, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] }]));

export default defineNode({
  id: 'spirit',
  title: 'Spirit',
  category: 'elements',
  description:
    'A glowing figure of little stars that rises out of a body: it starts inside it, turns upright while it floats up, leaves fainter copies and falling stars below, and can dissolve at the end. Wire a 3D Character into Shape, the body it leaves into Leaves, and your scene\'s picture, camera and depth.',
  keywords: ['spirit', 'soul', 'ghost', 'rising', 'ascend', 'death', 'afterlife', 'stars', 'sparkle', 'twinkle', 'glow', 'magic', 'aura', 'dissolve', 'astral', 'particles'],
  guide: {
    does: 'A figure made of stars that lifts out of a body and floats up.',
    steps: [
      'Add it: a figure of stars already rises over black.',
      'Wire the 3D Model of a second 3D Character (same clothes, standing, for example the Float move of Action Sequence) into Shape, and the 3D Model of the fallen one into Leaves: it starts inside that body and turns upright as it goes.',
      'For a scene, wire the 3D Scene\'s picture into Picture, its Camera into Camera and its Depth into Depth. Start, Rise and Seconds set when and how far; Ghosts the fainter copies; Dissolve how long it takes to scatter at the end.',
    ],
    seeAlso: ['character-3d', 'action-sequence', 'scene-3d'],
  },
  inputs: {
    picture: { type: 'image', label: 'Picture' },
    depth: { type: 'image', label: 'Depth', hint: 'The Depth output of a 3D Scene: stars behind things are hidden.' },
    camera: { type: 'camera', label: 'Camera' },
    shape: { type: 'model', label: 'Shape', hint: 'What the stars form, standing upright. Empty = a plain figure.' },
    from: { type: 'model', label: 'Leaves', hint: 'The body it rises out of. It starts there, turned as that body lies.' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['start', 'rise'],
  params: {
    start: { type: 'number', moment: true, default: 0.5, min: 0, max: 36000, softMax: 60, step: 0.1, unit: 's', label: 'Start', hint: 'When it begins to rise.' },
    rise: { type: 'number', default: 0.8, min: -50, max: 50, softMin: 0, softMax: 5, step: 0.05, label: 'Rise', hint: 'How far up it goes, in scene units.' },
    seconds: { type: 'number', default: 4, min: 0.1, max: 600, softMax: 20, step: 0.1, unit: 's', label: 'Seconds', hint: 'How long the way up takes.' },
    color: { type: 'color', default: [0.62, 0.76, 1, 1], label: 'Color' },
    stars: { type: 'number', default: 520, min: 10, max: 20000, softMax: 3000, step: 10, integer: true, label: 'Stars' },
    size: { type: 'number', default: 0.04, min: 0.002, max: 2, softMax: 0.2, step: 0.001, label: 'Star size', hint: 'Width of a star in scene units. Some are bigger.' },
    twinkle: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Twinkle' },
    drift: { type: 'number', default: 0.4, min: 0, max: 3, step: 0.01, label: 'Drift', hint: 'How much the stars wander from their places.' },
    ghosts: { type: 'number', default: 4, min: 0, max: 8, step: 1, integer: true, label: 'Ghosts', hint: 'Fainter earlier copies, a little lower.' },
    fade: { type: 'number', default: 0, min: 0, max: 60, softMax: 8, step: 0.1, unit: 's', label: 'Dissolve', hint: 'Seconds to scatter upward once it has arrived. 0 = it stays.' },
    glow: { type: 'number', default: 0.45, min: 0, max: 2, step: 0.01, label: 'Glow', advanced: true, hint: 'The faint see-through light of the body between the stars.' },
    through: { type: 'number', default: 0.2, min: 0, max: 50, softMax: 2, step: 0.01, label: 'Shows through', advanced: true, hint: 'How far behind a surface a star may be and still show, so it can leave a body it starts inside.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', advanced: true },
  },
  summary: (_p, wired) => (wired?.has('shape') ? `Rises${wired.has('from') ? ' out of the wired body' : ''}` : 'A plain figure: wire a 3D Character into Shape'),
  async render(ctx) {
    const { gpu } = ctx;
    const p = ctx.params;
    const settings = p as unknown as SpiritSettings;
    const pic = ctx.in.picture;
    const out = pic ?? ctx.canvas;
    const size = { width: out.width, height: out.height, unit: out.unit };
    const camera = ctx.in.camera ?? simpleCamera({ ortho: false, fovDeg: 30, frameSize: 0.45, x: 0.5, y: 0.6, width: size.width, height: size.height });
    const shape = shaped(ctx.in.shape ?? figure(), p.stars, p.seed);
    const from = ctx.in.from ? shaped(ctx.in.from, 200, p.seed) : null;
    const sprites = spiritSprites(shape, from, { ...settings, color: p.color as number[] }, ctx.time.seconds);
    const light = drawSpirit(gpu, size, camera, ctx.in.depth ?? null, sprites, p.through);
    const image = gpu.pass({
      label: 'spirit-over',
      size,
      textures: { light, ...(pic ? { pic } : {}) },
      // light is screened on: it brightens what is under it and never passes white
      wgsl: /* wgsl */ `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let l = textureSampleLevel(light, smpNearest, uv, 0.0);
  let under = ${pic ? 'textureSampleLevel(pic, smpNearest, uv, 0.0)' : 'vec4f(0.0, 0.0, 0.0, 1.0)'};
  // over a bright sky the stars tint it as well, or they would not be seen there
  let cover = (1.0 - exp(-l.a * 1.4));
  let hue = l.rgb / max(l.a, 1e-5);
  let glow = vec3f(1.0) - exp(-l.rgb * 1.5);
  let bright = smoothstep(0.45, 0.85, dot(under.rgb, vec3f(0.2126, 0.7152, 0.0722)));
  let screened = under.rgb + (vec3f(1.0) - under.rgb) * glow;
  let tinted = mix(screened, min(hue * 1.12, vec3f(1.0)), cover * bright * 0.6);
  return vec4f(tinted, min(1.0, under.a + cover));
}`,
    });
    gpu.recycle(light);
    return { image };
  },
});
