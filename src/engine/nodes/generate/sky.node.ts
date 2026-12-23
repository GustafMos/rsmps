import { defineNode } from '../../define';
import { buildSkyData, loadBuiltInSky, panoramaFromSrgb8, skyData, SKY_CHOICES, skyPreviewBytes, skyValue } from '../../lib/sky';

const OWN = 'own';
const OWN_W = 1024;
const OWN_H = 512;

/**
 * Sky: a 360 degree picture of light. It does nothing alone but give a Sky wire to the 3D Scene, which then lights its models
 * from all around (soft light, reflections, a tone map) and can show it as the background. Built-in skies are CC0 Poly Haven
 * HDRIs (public/skies) and a studio made in code; "Your own picture" turns any panorama picture into one.
 * The expensive work (reading the file, the mip chain, the harmonics, the GPU upload) happens once per picture (lib/sky.ts).
 */
export default defineNode({
  id: 'sky',
  title: 'Sky',
  category: 'generate',
  description: 'A 360° picture of light for 3D scenes: pick a built-in sky (a studio with soft light panels, sunset, sunrise, night, a quarry, a city bridge) or use your own 360° picture, and wire its Sky light output into a 3D Scene. Its Sky picture (360°) output is the same sky as a flat picture, for nodes that ask for a 360° picture. The models are then lit from all around and shiny ones reflect it. Built-in skies: Poly Haven, CC0.',
  keywords: ['hdri', 'environment', 'sky', 'lighting', 'studio', 'reflections', 'world', 'background', '360', 'panorama', 'light', 'ibl', 'sunset', 'sunrise', 'night', 'equirectangular'],
  guide: {
    does: 'Gives a 3D Scene a sky to be lit by: soft light from all around, reflections on shiny things, and optionally the sky itself as the background.',
    steps: [
      'Add this node and pick a sky. Studio is a dark room with big soft light panels: a good start for any object. The picture you see here is the whole sky, laid out flat.',
      'Wire the Sky light output into the Sky light socket of a 3D Scene. The models in that scene are now lit by it.',
      'Brightness makes the light stronger or weaker. Turn moves the sky around, so the bright part lands where you want it.',
      'Need the sky as a picture? Sky picture (360°) is the same sky laid out flat, for anything that asks for a 360° picture (Material, Water Surface, Liquid 3D). For your own sky, pick Your own picture and wire any 360° picture in.',
    ],
    seeAlso: ['scene-3d', 'material', 'object-3d'],
  },
  inputs: { picture: { type: 'image', label: '360° picture' } },
  outputs: { sky: { type: 'sky', label: 'Sky light' }, image: { type: 'image', label: 'Sky picture (360°)' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  params: {
    sky: {
      type: 'enum',
      default: 'studio',
      label: 'Sky',
      options: [...SKY_CHOICES.map((c) => ({ value: c.id, label: c.label })), { value: OWN, label: 'Your own picture' }],
    },
    brightness: { type: 'number', default: 1, min: 0, max: 8, softMax: 3, step: 0.01, label: 'Brightness', hint: 'How strong the light is. Above 1 is brighter than the picture.' },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, unit: 'deg', label: 'Turn', hint: 'Turns the sky around the scene.' },
  },
  summary: (p, wired) => {
    if (p.sky === OWN) return wired?.has('picture') ? 'Your own 360° picture, as light' : 'Wire a 360° picture in (showing the Studio until then)';
    return `${SKY_CHOICES.find((c) => c.id === p.sky)?.label ?? 'Studio'} · brightness ${Number(p.brightness).toFixed(2)}`;
  },
  async render(ctx) {
    const p = ctx.params;
    const device = ctx.gpu.device;
    let data;
    if (p.sky === OWN && ctx.in.picture) {
      const pic = ctx.in.picture;
      // by what arrived, not by the wiring: a moving picture is a new sky every frame, a still one is built once
      const key = `own:${ctx.inputKey?.('picture') || ctx.inputSignature('picture')}`;
      data = await skyData(key, async () => {
        // shrink on the GPU first (a 360 picture can be huge), then read the small copy
        const small = ctx.gpu.pass({
          label: 'sky own picture',
          size: { width: OWN_W, height: OWN_H },
          textures: { src: pic },
          wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }',
        });
        const bytes = await ctx.gpu.read(small, true);
        ctx.gpu.recycle(small);
        return buildSkyData(key, panoramaFromSrgb8(bytes, OWN_W, OWN_H), OWN_W, OWN_H);
      });
    } else {
      const choice = SKY_CHOICES.find((c) => c.id === p.sky) ?? SKY_CHOICES[0];
      const app = ctx.host.appFile?.bind(ctx.host);
      const read = app && (async (file: string) => {
        const bytes = await app(`skies/${file}`);
        if (!bytes) throw new Error(`The sky "${choice.label}" could not be loaded (file not found).`);
        return bytes;
      });
      data = await skyData(choice.id, () => loadBuiltInSky(choice, read));
    }
    const sky = skyValue(ctx.gpu, data, p.brightness, p.turn);
    let image = null;
    if (ctx.wants('image')) {
      const pv = skyPreviewBytes(data, p.brightness, sky.turn);
      image = ctx.gpu.upload(pv.bytes, pv.width, pv.height, 1, true);
    }
    return { sky, image };
  },
});
