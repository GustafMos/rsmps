import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { renderLiquid, LIQUID_LOOKS, type LiquidLook, type Rgb } from '../../lib/liquid/render';
import { framePointsCamera } from '../../lib/points-draw';
import { gpuPointsBounds, pointsToGpu } from '../../lib/points-gpu';
import type { CameraValue } from '../../types';

/**
 * Liquid Surface: points drawn as one smooth shiny liquid (the same look as Liquid 3D), straight from the points on the graphics card.
 * Wire in the "Liquid only" output of Simulate Materials. Points of size 0 are skipped. Nothing is read back except the 24 bytes of the
 * box around the points (cached per value), which frames the picture when no Camera is wired.
 */

type Look = 'water' | 'honey' | 'slime' | 'lava' | 'milk' | 'custom';
const LOOK_NAMES: Record<Look, string> = { water: 'Water', honey: 'Honey', slime: 'Slime', lava: 'Lava', milk: 'Milk', custom: 'Custom' };
const isCustom = (p: Record<string, unknown>) => p.look === 'custom';
const rgb3 = (c: unknown): Rgb => [(c as number[])[0], (c as number[])[1], (c as number[])[2]];
/** Simulate Materials sizes a point 1.2 x the gap between points; a liquid droplet is drawn about one gap wide. */
const SIZE_PER_SPACING = 1.2;

export default defineNode({
  id: 'liquid-surface',
  title: 'Liquid Surface',
  category: 'points',
  description:
    'Draws points as one smooth, shiny liquid surface (water, honey, slime, lava or milk) instead of separate dots. Wire in the Liquid only output of Simulate Materials and the liquid looks like liquid. Wire a Camera to look from another side.',
  keywords: ['liquid', 'water', 'surface', 'fluid', 'metaball', 'flip', 'points', 'blob', 'goo', 'splash'],
  guide: {
    does: 'Turns liquid points into a smooth glossy liquid surface, so water looks like water and not like a cloud of dots.',
    steps: [
      'In Simulate Materials tick Split liquid from the rest (under Show more), then wire its Liquid only output into Points here.',
      'Pick a Look: Water, Honey, Slime, Lava or Milk. Choose Custom for your own Color.',
      'Raise Smoothness for one calm body of liquid, lower it for more splashy droplets.',
      'Optional: wire the same Camera you gave Draw Points, and layer the two with Merge so sand and water share one view.',
    ],
    needs: [{ input: 'points', hint: 'Wire in points, e.g. the Liquid only output of Simulate Materials.' }],
    seeAlso: ['simulate-materials', 'liquid-3d', 'draw-points', 'camera'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    camera: { type: 'camera', label: 'Camera' },
  },
  outputs: { image: { type: 'image', label: 'Picture' }, depth: { type: 'image', label: 'Depth' } },
  optionalOutputs: ['depth'],
  previewOutput: 'image',
  defaultPins: ['look', 'smoothness'],
  params: {
    look: {
      type: 'enum',
      default: 'water',
      label: 'Look',
      hint: 'What the liquid is made of. Water is clear and glossy, Honey and Slime are thick, Lava glows, Milk is white and creamy. Custom lets you choose the color.',
      options: (Object.keys(LOOK_NAMES) as Look[]).map((value) => ({ value, label: LOOK_NAMES[value] })),
    },
    color: { type: 'color', default: [0.3, 0.7, 0.92, 1], label: 'Color', hint: 'The color of the liquid.', visibleIf: isCustom },
    smoothness: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.01, label: 'Smoothness', hint: 'How much the droplets melt into one body. 0 is bumpy and splashy, 1 is glassy smooth.' },
    glossiness: { advanced: true, type: 'number', default: 0.8, min: 0, max: 1, step: 0.01, label: 'Glossiness', group: 'Custom look', hint: 'How shiny it is: the sky reflection and the little sun glints.', visibleIf: isCustom },
    clarity: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Clarity', group: 'Custom look', hint: '1 is clear like water, 0 is solid color like paint.', visibleIf: isCustom },
    blobSize: { advanced: true, type: 'number', default: 1, min: 0.3, max: 3, softMax: 2, step: 0.01, label: 'Droplet size', group: 'Shape', hint: 'How big each droplet is drawn. 1 fits the gap between points. Bigger makes a thicker, more solid liquid.' },
    lightAzimuth: { advanced: true, type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light azimuth', group: 'Lighting', hint: 'Left to right.' },
    lightElevation: { advanced: true, type: 'number', default: 40, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', group: 'Lighting' },
    lightFromCamera: { advanced: true, type: 'bool', default: true, label: 'Light from camera', group: 'Lighting', hint: 'When the wired camera knows the light of the room (the World AR Camera), use it instead of the light above.' },
    ambient: { advanced: true, type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', group: 'Lighting', visibleIf: () => false },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire in points, e.g. the Liquid only output of Simulate Materials';
    const smooth = p.smoothness >= 0.9 ? 'very smooth' : p.smoothness <= 0.3 ? 'splashy' : 'smooth';
    return `${LOOK_NAMES[p.look as Look] ?? 'Water'} surface · ${smooth}${wired.has('camera') ? ' · seen by your camera' : ' · seen from the front'}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params as typeof ctx.params & { ambient: number }, ctx.in.camera ?? null);
    const W = Math.max(1, Math.round(ctx.canvas.width));
    const H = Math.max(1, Math.round(ctx.canvas.height));
    const empty = { image: ctx.gpu.alloc(W, H, ctx.canvas.unit), depth: ctx.wants('depth') ? ctx.gpu.alloc(W, H, ctx.canvas.unit) : null };
    const input = ctx.in.points;
    if (!input || input.count <= 0) return empty;
    // points from the CPU are put on the card (a small upload); points from a simulation are already there
    const points = pointsToGpu(ctx.gpu, input);
    const g = points.gpu;
    if (!g) return empty;
    const bb = await gpuPointsBounds(ctx.gpu, points); // size 0 points are skipped: only the liquid frames the picture
    if (bb.maxSize <= 0) return empty;
    const cam: CameraValue = ctx.in.camera ?? framePointsCamera(points, W, H, bb);

    let look: LiquidLook;
    if (p.look === 'custom') {
      const c = rgb3(p.color);
      const clarity = p.clarity as number;
      look = {
        color: c,
        deep: c.map((v) => v * 0.35) as Rgb,
        density: 1.2 + (1 - clarity) * 5,
        minOpacity: 1 - clarity * 0.5,
        reflect: 0.3 + (p.glossiness as number) * 0.9,
        glint: 0.3 + (p.glossiness as number) * 0.9,
        gloss: 20 + (p.glossiness as number) * 260,
        glow: 0,
      };
    } else {
      look = LIQUID_LOOKS[p.look as string] ?? LIQUID_LOOKS.water;
    }
    const az = ((p.lightAzimuth as number) * Math.PI) / 180;
    const el = ((p.lightElevation as number) * Math.PI) / 180;
    const spacing = Math.max(1e-4, (bb.maxSize / SIZE_PER_SPACING) * (p.blobSize as number));
    const { image, depth } = renderLiquid(ctx.gpu, {
      positions: new Float32Array(0),
      points: { pos: g.pos, width: g.width, count: points.count },
      spacing,
      center: bb.center,
      camera: cam,
      size: { width: W, height: H, unit: ctx.canvas.unit },
      look,
      light: [Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el)],
      env: null,
      skyTop: [0.16, 0.4, 0.88],
      skyHorizon: [0.92, 0.96, 1],
      wantDepth: ctx.wants('depth'),
      smooth: 0.4 + 1.2 * (p.smoothness as number),
    });
    return { image, depth };
  },
});
