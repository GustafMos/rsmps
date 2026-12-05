import { STILL_TIME } from '../../lib/environment/tree-gen';
import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { withPictureColor } from '../../lib/gen-material';
import { rgba } from '../../lib/gen-common';
import { renderModelParts } from '../../lib/model-render';
import { modelPart, modelValue, type ModelPartParams } from '../../lib/model-value';
import { effectiveHeight, flowerColors, flowerKindOf, getFlowers, type FlowerDetail, type FlowerShape } from '../../lib/environment/flowers-gen';
import { swayPositions, variantLook, windClock, withPositions } from '../../lib/environment/grass-gen';
import type { ModelPart } from '../../types';

/**
 * Flowers: a small clump of flowers (stems, leaves, petals, a centre) as a mesh (lib/environment/flowers-gen.ts). It draws itself as soon as it
 * is added and gives out a 3D Model: the clump stands on y = 0 at the origin, in metres, one clump per Variant (each part tagged `variant`),
 * for Scatter on Terrain. Two parts per variant: the plant (stems, leaves, centres) and the petals; a picture wired into "Petal color" is the
 * Material of the petals. Wind only moves vertices of the built meshes (whole cycles per loop).
 */
const KIND_LABEL: Record<string, string> = { daisy: 'Daisies', tulip: 'Tulips', poppy: 'Poppies', lavender: 'Lavender', mix: 'Wildflower mix' };
const SHOWN = 5;
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const windWords = (w: number): string => (w <= 0 ? 'still' : w <= 2 ? 'light breeze' : w <= 5 ? 'swaying' : w <= 8 ? 'strong wind' : 'gale');

const ambientLight = { ...LIGHT_PARAMS, ambient: { ...LIGHT_PARAMS.ambient, default: 0.55 } };

export default defineNode({
  id: 'flowers',
  title: 'Flowers',
  category: 'environment',
  description:
    'A small clump of flowers, made for you: daisies, tulips, poppies, lavender or a wildflower mix. It draws itself with a see-through background the moment you add it, so it can go straight into Pixel Art nodes for a sprite. Turn Wind up and the stems sway. Give the 3D Model output to a 3D Scene, or scatter many clumps over land with Scatter on Terrain.',
  keywords: ['flower', 'flowers', 'daisy', 'tulip', 'poppy', 'lavender', 'wildflower', 'meadow', 'blossom', 'petal', 'bloom', 'garden', 'plant', 'nature', 'environment', 'foliage', 'wind', 'sway', 'landscape', 'scenery', 'scatter', 'sprite', '3d'],
  guide: {
    does: 'Grows a clump of flowers and shows it as a picture. Pick a Kind, change the Seed for a different clump, and choose how many stems. The picture has a see-through background, so you can use it as a sprite, or hand the 3D Model to a 3D Scene.',
    steps: [
      'Add Flowers: a clump of daisies stands there straight away. Nothing to wire.',
      'Pick a Kind (Daisy, Tulip, Poppy, Lavender or Wildflower mix). Each Kind has its own colours. Change Seed for another clump.',
      'Height is in metres; leave it at 0 and each Kind uses its own height. Count is how many stems are in the clump.',
      'Pick Petal color and Centre color, or wire your own picture into Petal color: it is drawn on every petal.',
      'Turn Wind up and the stems sway. At 0 they stand still. Playing or exporting always moves them the same way.',
      'For a sprite: wire the Image into Pixel Art nodes (Pixelate, Palette and so on).',
      'To cover land: set Variants to 4 or more (each one is a different clump), then wire the 3D Model into Scatter on Terrain. It takes several wires, so trees, grass and flowers can all go into the same one.',
      'To put it in a 3D Scene, wire the 3D Model into the scene. Tick Advanced settings for petal size, petal count, leaf color and Low detail for phones.',
    ],
    seeAlso: ['scatter-terrain', 'grass', 'tree', 'scene-3d'],
  },
  inputs: {
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['image', 'model'],
  defaultPins: ['kind', 'wind'],
  params: {
    kind: {
      type: 'enum',
      default: 'daisy',
      label: 'Kind',
      hint: 'The sort of flower. It sets the shape and the colours; the other settings fine-tune it.',
      options: [
        { value: 'daisy', label: 'Daisy' },
        { value: 'tulip', label: 'Tulip' },
        { value: 'poppy', label: 'Poppy' },
        { value: 'lavender', label: 'Lavender' },
        { value: 'mix', label: 'Wildflower mix' },
      ],
    },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Change it to get a different clump of the same kind.' },
    height: { type: 'number', default: 0, min: 0, max: 3, step: 0.01, scrubSpan: 1, label: 'Height', hint: 'How tall the stems are, in metres. 0 = the kind\'s own (a Daisy 30 cm, a Poppy 50 cm).' },
    count: { type: 'number', default: 5, min: 1, max: 24, step: 1, integer: true, label: 'Count', hint: 'How many stems are in the clump.' },
    petalColor: {
      type: 'color',
      default: [0.96, 0.96, 0.92, 1],
      label: 'Petal color',
      perPixel: true,
      hint: 'Wire a picture to draw it on every petal. Without one the petals are this plain colour. Each Kind picks its own colours until you set one.',
    },
    centreColor: { type: 'color', default: [0.96, 0.76, 0.1, 1], label: 'Centre color', hint: 'The middle of a Daisy or Poppy. Each Kind picks its own until you set one.' },
    wind: { type: 'number', default: 0, min: 0, max: 10, step: 0.1, label: 'Wind', hint: '0 = the stems stand still. Higher: they sway and nod.' },
    variants: { type: 'number', default: 1, min: 1, max: 12, step: 1, integer: true, label: 'Variants', hint: 'How many different clumps to make (each from the next seed). The picture shows the first five; the 3D Model holds all of them, for Scatter on Terrain.' },

    petalSize: { type: 'number', default: 1, min: 0.3, max: 3, step: 0.01, label: 'Petal size', advanced: true, group: 'Shape', hint: '1 = the kind\'s own. Higher: bigger flower heads.' },
    petalCount: { type: 'number', default: 0, min: 0, max: 24, step: 1, integer: true, label: 'Petal count', advanced: true, group: 'Shape', hint: '0 = the kind\'s own. Otherwise the number of petals in each flower.' },
    leafColor: { type: 'color', default: [0.2, 0.46, 0.16, 1], label: 'Leaf color', advanced: true, group: 'Look', hint: 'The colour of the stems and leaves.' },
    variety: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Color variety', advanced: true, group: 'Look', hint: 'How much the colour differs from flower to flower and from clump to clump (Variants).' },
    detail: {
      type: 'enum',
      default: 'normal',
      label: 'Detail',
      advanced: true,
      group: 'Look',
      hint: 'Low is lightest for a phone (fewer leaves and florets). High is smoother.',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', advanced: true, group: 'Built-in camera', hint: 'Look at the flowers from another side (the picture only; a wired Camera decides for itself).' },
    ...ambientLight,
    ...LIGHT_FROM_CAMERA_PARAM,
    ...GROUND_PARAMS,
    cameraType: {
      type: 'enum',
      default: 'perspective',
      label: 'Built-in camera',
      advanced: true,
      group: 'Built-in camera',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'orthographic', label: 'Orthographic' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', advanced: true, group: 'Built-in camera', visibleIf: (p) => p.cameraType === 'perspective' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', advanced: true, group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', advanced: true, group: 'Built-in camera', hint: 'Position in the frame (built-in camera only).' },
    scale: { type: 'number', default: 1.2, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', advanced: true, group: 'Built-in camera', hint: 'Fraction of the frame\'s shorter side. Ignored when a Camera is wired in.' },
  },
  summary: (p, wired) => {
    const n = Math.max(1, Math.round(num(p.variants, 1)));
    return [`${KIND_LABEL[p.kind] ?? 'Flowers'}, ${Math.round(num(p.count, 5))} stems`, n > 1 ? `${n} clumps` : '', wired?.has('petalColor') ? 'your petal picture' : '', `wind: ${windWords(num(p.wind, 0))}`].filter(Boolean).join(' · ');
  },
  async render(ctx) {
    const lit = applyCameraLight(ctx.params, ctx.in.camera);
    const turn = ctx.in.camera ? 0 : num(ctx.params.turn, 0);
    const p = { ...lit, viewAzimuth: turn, viewElevation: ctx.in.camera ? 0 : 24, lightAzimuth: lit.lightAzimuth - turn };
    const size = ctx.in.size ?? ctx.canvas;
    const pic = ctx.colorMaps?.petalColor ?? null;
    const kind = flowerKindOf(p.kind);
    const n = Math.max(1, Math.min(12, Math.round(num(p.variants, 1))));
    const detail: FlowerDetail = p.detail === 'low' || p.detail === 'high' ? p.detail : 'normal';
    const kc = flowerColors(kind, p.petalColor, p.centreColor);
    const petalRgb = kc.petal ? rgba(kc.petal) : null;
    const centre = rgba(kc.centre);
    const leaf = rgba(p.leafColor);
    const place: ModelPartParams & { autoFit: false } = {
      autoFit: false, posX: 0, posY: 0, posZ: 0, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, shading: 'smooth', colorMode: 'model',
    };
    const wantModel = ctx.wants('model');
    const clock = windClock(p.wind > 0 ? { seconds: ctx.time.seconds, phase: ctx.time.phase, loop: ctx.time.loop, duration: ctx.time.duration } : STILL_TIME); // the clock is read only when there is wind, so a still plant stays cached
    const petalMat = withPictureColor(null, pic);
    const all: ModelPart[] = [];
    const shown: ModelPart[] = [];
    for (let i = 0; i < n; i++) {
      const forPicture = i < SHOWN;
      if (!forPicture && !wantModel) break;
      const shape: FlowerShape = { kind, seed: Math.round(p.seed) + i, height: p.height, count: p.count, petalSize: p.petalSize, petalCount: p.petalCount, detail };
      const pv = petalRgb ? variantLook([petalRgb[0], petalRgb[1], petalRgb[2]], [0, 0, 0], i, p.variety).root : null;
      const lv = variantLook([leaf[0], leaf[1], leaf[2]], [0, 0, 0], i, p.variety * 0.5).root;
      const built = getFlowers(shape, { petal: pv ? [...pv, 1] : [], centre: [centre[0], centre[1], centre[2], 1], leaf: [...lv, 1], picture: !!pic, variety: p.variety, variant: i });
      const H = effectiveHeight(shape);
      let plant = built.plant.mesh;
      let petals = built.petals.mesh;
      if (p.wind > 0) {
        plant = withPositions(plant, swayPositions(plant.positions, built.plant.frac, built.plant.phase, H, p.wind, clock), `${ctx.path}:${i}:plant`);
        petals = withPositions(petals, swayPositions(petals.positions, built.petals.frac, built.petals.phase, H, p.wind, clock), `${ctx.path}:${i}:petals`);
      }
      const parts: ModelPart[] = [{ ...modelPart(plant, place, ctx.time), material: null, variant: i }];
      if (petals.triangleCount > 0) parts.push({ ...modelPart(petals, place, ctx.time), material: petalMat, variant: i });
      all.push(...parts);
      if (forPicture) shown.push(...parts);
    }
    let picture = shown;
    const rows = Math.min(n, SHOWN);
    if (rows > 1) {
      const spacing = Math.max(0.25, Math.sqrt(Math.max(1, num(p.count, 5))) * 0.09 + 0.1);
      picture = shown.map((q) => {
        const m = [...q.matrix];
        m[12] += ((q.variant ?? 0) - (rows - 1) / 2) * spacing;
        return { ...q, matrix: m };
      });
    }
    const image = !ctx.wants('image') ? null : await renderModelParts(ctx, p, size, ctx.in.camera, picture);
    return { image, model: wantModel ? modelValue(all) : null };
  },
});
