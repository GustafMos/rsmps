import { STILL_TIME } from '../../lib/environment/tree-gen';
import { defineNode } from '../../define';
import { applyCameraLight, GROUND_PARAMS, LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from '../../lib/gen-3d';
import { withPictureColor } from '../../lib/gen-material';
import { rgba } from '../../lib/gen-common';
import { renderModelParts } from '../../lib/model-render';
import { modelPart, modelValue, type ModelPartParams } from '../../lib/model-value';
import { effectiveHeight, getGrass, grassColors, grassKindOf, swayPositions, variantLook, windClock, withPositions, type GrassDetail, type GrassShape } from '../../lib/environment/grass-gen';
import type { ModelPart } from '../../types';

/**
 * Grass: a clump of curved, tapered blades (or fern fronds) as a mesh (lib/environment/grass-gen.ts). It draws itself as soon as it is added
 * and gives out a 3D Model: the clump stands on y = 0 at the origin, in metres, one whole clump per Variant (each part tagged `variant`),
 * for Scatter on Terrain. A picture wired into "Grass color" colours the blades from root (bottom of the picture) to tip (top).
 * Wind only moves vertices of the already built mesh (a pure function of the project time, whole cycles per loop).
 */
const KIND_LABEL: Record<string, string> = { lawn: 'Lawn', meadow: 'Meadow grass', dry: 'Dry grass', reeds: 'Reeds', fern: 'Fern' };
const SHOWN = 5;
const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const windWords = (w: number): string => (w <= 0 ? 'still' : w <= 2 ? 'light breeze' : w <= 5 ? 'swaying' : w <= 8 ? 'strong wind' : 'gale');

const ambientLight = { ...LIGHT_PARAMS, ambient: { ...LIGHT_PARAMS.ambient, default: 0.55 } };

export default defineNode({
  id: 'grass',
  title: 'Grass',
  category: 'environment',
  description:
    'A clump of grass blades, made for you: lawn, meadow grass, dry grass, reeds or a fern. It draws itself with a see-through background the moment you add it, so it can go straight into Pixel Art nodes for a sprite. Turn Wind up and the blades sway. Give the 3D Model output to a 3D Scene, or scatter hundreds of clumps over land with Scatter on Terrain.',
  keywords: ['grass', 'lawn', 'meadow', 'turf', 'reeds', 'reed', 'fern', 'hay', 'straw', 'blades', 'tuft', 'plant', 'nature', 'environment', 'foliage', 'wind', 'sway', 'landscape', 'scenery', 'scatter', 'sprite', '3d'],
  guide: {
    does: 'Grows a clump of grass and shows it as a picture. Pick a Kind, change the Seed for a different clump, and make it taller or thicker. The picture has a see-through background, so you can use it as a sprite, or hand the 3D Model to a 3D Scene.',
    steps: [
      'Add Grass: a clump of meadow grass stands there straight away. Nothing to wire.',
      'Pick a Kind (Lawn, Meadow grass, Dry grass, Reeds or Fern). Change Seed for another clump of the same kind.',
      'Height is in metres; leave it at 0 and each Kind uses its own height. Thickness is how many blades there are. Patch size is how wide the clump is.',
      'Pick Grass color (the roots) and Tip color, or wire your own picture into Grass color: the bottom of the picture colours the roots and the top colours the tips.',
      'Turn Wind up and the blades sway. At 0 they stand still. Playing or exporting always moves them the same way.',
      'For a sprite: wire the Image into Pixel Art nodes (Pixelate, Palette and so on).',
      'To cover land: set Variants to 4 or more (each one is a different clump), then wire the 3D Model into Scatter on Terrain. It takes several wires, so trees, grass and flowers can all go into the same one.',
      'To put it in a 3D Scene, wire the 3D Model into the scene. Tick Advanced settings for blade width, lean, colour variety and Low detail for phones.',
    ],
    seeAlso: ['scatter-terrain', 'tree', 'flowers', 'scene-3d'],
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
      default: 'meadow',
      label: 'Kind',
      hint: 'The sort of grass. It sets height, thickness and colours; the other settings fine-tune it.',
      options: [
        { value: 'lawn', label: 'Lawn' },
        { value: 'meadow', label: 'Meadow grass' },
        { value: 'dry', label: 'Dry grass' },
        { value: 'reeds', label: 'Reeds' },
        { value: 'fern', label: 'Fern' },
      ],
    },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Change it to get a different clump of the same kind.' },
    height: { type: 'number', default: 0, min: 0, max: 5, step: 0.01, scrubSpan: 2, label: 'Height', hint: 'How tall the blades are, in metres. 0 = the kind\'s own (Lawn 9 cm, Meadow 60 cm, Reeds 1.8 m).' },
    patch: { type: 'number', default: 0.5, min: 0.05, max: 5, step: 0.01, scrubSpan: 2, label: 'Patch size', hint: 'How wide the clump is, in metres.' },
    thickness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Thickness', hint: '0 = a few thin blades, 1 = a dense clump. More blades means more triangles.' },
    grassColor: {
      type: 'color',
      default: [0.2, 0.45, 0.12, 1],
      label: 'Grass color',
      perPixel: true,
      hint: 'The colour at the roots. Wire a picture to colour the blades with it: the bottom of the picture is the roots, the top is the tips. Each Kind picks its own colours until you set one.',
    },
    tipColor: { type: 'color', default: [0.58, 0.78, 0.28, 1], label: 'Tip color', hint: 'The colour at the tips of the blades. Ignored when a picture is wired into Grass color.' },
    wind: { type: 'number', default: 0, min: 0, max: 10, step: 0.1, label: 'Wind', hint: '0 = the blades stand still. Higher: they sway in waves.' },
    variants: { type: 'number', default: 1, min: 1, max: 12, step: 1, integer: true, label: 'Variants', hint: 'How many different clumps to make (each from the next seed). The picture shows the first five; the 3D Model holds all of them, for Scatter on Terrain.' },

    bladeWidth: { type: 'number', default: 1, min: 0.2, max: 4, step: 0.01, label: 'Blade width', advanced: true, group: 'Shape', hint: '1 = the kind\'s own. Higher: broader blades.' },
    bend: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Lean', advanced: true, group: 'Shape', hint: '0 = straight up. 1 = the kind\'s own. 2 = flopping over.' },
    variety: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: 'Color variety', advanced: true, group: 'Look', hint: 'How much the colour differs from blade to blade and from clump to clump (Variants).' },
    detail: {
      type: 'enum',
      default: 'normal',
      label: 'Detail',
      advanced: true,
      group: 'Look',
      hint: 'Low is lightest for a phone (fewer, simpler blades). High is smoother and denser.',
      options: [
        { value: 'low', label: 'Low' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 1, scrubSpan: 360, unit: 'deg', label: 'Turn', advanced: true, group: 'Built-in camera', hint: 'Look at the grass from another side (the picture only; a wired Camera decides for itself).' },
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
    const h = effectiveHeight({ kind: grassKindOf(p.kind), height: num(p.height, 0) });
    return [`${KIND_LABEL[p.kind] ?? 'Grass'}, ${h < 0.3 ? `${Math.round(h * 100)} cm` : `${Math.round(h * 10) / 10} m`}`, n > 1 ? `${n} clumps` : '', wired?.has('grassColor') ? 'your picture' : '', `wind: ${windWords(num(p.wind, 0))}`].filter(Boolean).join(' · ');
  },
  async render(ctx) {
    const lit = applyCameraLight(ctx.params, ctx.in.camera);
    const turn = ctx.in.camera ? 0 : num(ctx.params.turn, 0);
    const p = { ...lit, viewAzimuth: turn, viewElevation: ctx.in.camera ? 0 : 22, lightAzimuth: lit.lightAzimuth - turn };
    const size = ctx.in.size ?? ctx.canvas;
    const pic = ctx.colorMaps?.grassColor ?? null;
    const kind = grassKindOf(p.kind);
    const n = Math.max(1, Math.min(12, Math.round(num(p.variants, 1))));
    const detail: GrassDetail = p.detail === 'low' || p.detail === 'high' ? p.detail : 'normal';
    const kc = grassColors(kind, p.grassColor, p.tipColor);
    const root = rgba(kc.root), tip = rgba(kc.tip);
    const place: ModelPartParams & { autoFit: false } = {
      autoFit: false, posX: 0, posY: 0, posZ: 0, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, shading: 'smooth', colorMode: 'model',
    };
    const wantModel = ctx.wants('model');
    const clock = windClock(p.wind > 0 ? { seconds: ctx.time.seconds, phase: ctx.time.phase, loop: ctx.time.loop, duration: ctx.time.duration } : STILL_TIME); // the clock is read only when there is wind, so a still plant stays cached
    const mat = withPictureColor(null, pic);
    const all: ModelPart[] = [];
    const shown: ModelPart[] = [];
    for (let i = 0; i < n; i++) {
      const forPicture = i < SHOWN;
      if (!forPicture && !wantModel) break;
      const shape: GrassShape = { kind, seed: Math.round(p.seed) + i, height: p.height, patch: p.patch, thickness: p.thickness, width: p.bladeWidth, bend: p.bend, detail };
      const vl = variantLook([root[0], root[1], root[2]], [tip[0], tip[1], tip[2]], i, p.variety);
      const built = getGrass(shape, { root: [...vl.root, 1], tip: [...vl.tip, 1], picture: !!pic, variety: p.variety, variant: i });
      let mesh = built.mesh;
      if (p.wind > 0) mesh = withPositions(mesh, swayPositions(mesh.positions, built.frac, built.phase, effectiveHeight(shape), p.wind, clock), `${ctx.path}:${i}`);
      const part: ModelPart = { ...modelPart(mesh, place, ctx.time), material: mat, variant: i };
      all.push(part);
      if (forPicture) shown.push(part);
    }
    let picture = shown;
    const rows = Math.min(n, SHOWN);
    if (rows > 1) {
      const spacing = Math.max(0.05, p.patch) * 1.1;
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
