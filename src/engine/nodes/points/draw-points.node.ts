import { defineNode } from '../../define';
import { publishView } from '../../lib/live-view';
import { pointsBounds } from '../../lib/points';
import { drawPoints, type DotLook } from '../../lib/points-draw';
import type { CameraValue } from '../../types';

/**
 * Draw Points: points to a picture. One instanced quad per point in a single GPU pass (lib/points-draw.ts); the point data is uploaded
 * once per value and kept in a small cache that frees what it drops. Without a Camera the points are framed from the front, so a picture
 * made into points looks like the picture. The picture is the project's frame size and clear where nothing is drawn.
 */
export default defineNode({
  id: 'draw-points',
  title: 'Draw Points',
  category: 'points',
  description: 'Draws points as a picture: round dots, squares, cubes or a little picture for each point, in the colour of the point, with an optional glow and fading with distance. Wire a Camera to look from another side.',
  keywords: ['points', 'dots', 'draw', 'render', 'particles', 'cloud', 'sprites', 'glow', 'point cloud'],
  guide: {
    does: 'Shows points as a picture. Each dot gets the colour and size of its point.',
    steps: [
      'Wire Points into it (from To Points, or from any node that makes or moves points).',
      'Pick a Look: round dots, squares, solid cubes, or a Picture on every point (then wire a picture into Dot picture).',
      'Raise Size to make the dots bigger, Glow for a soft halo, Fade with distance to make far dots dimmer.',
      'Optional: wire a Camera into it to look from another side or fly through. Without one, the points are shown from the front.',
    ],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
    seeAlso: ['to-points', 'from-points'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    camera: { type: 'camera', label: 'Camera' },
    sprite: { type: 'image', label: 'Dot picture', visibleIf: (p) => p.look !== 'cube' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  previewOutput: 'image',
  defaultPins: ['look', 'size', 'glow'],
  params: {
    look: {
      type: 'enum',
      default: 'round',
      label: 'Look',
      options: [
        { value: 'round', label: 'Round dots' },
        { value: 'square', label: 'Squares' },
        { value: 'sprite', label: 'Picture' },
        { value: 'cube', label: 'Solid cubes' },
      ],
      hint: 'Cubes draws a little solid box for each point, near ones hiding far ones. Picture puts the picture wired into Dot picture on every point.',
    },
    size: { type: 'number', default: 1, min: 0, max: 20, softMax: 4, step: 0.01, scrubSpan: 4, label: 'Size', hint: 'Multiplies every point\'s own size. 1 = about as big as the gap between points.' },
    glow: { type: 'number', default: 0, min: 0, max: 5, softMax: 2, step: 0.01, label: 'Glow', hint: 'A soft light around each dot. 0 = none.', visibleIf: (p) => p.look !== 'cube' },
    glowBlend: {
      type: 'enum',
      default: 'soft',
      absent: 'add', // projects saved before this setting keep their old, light-adding glow
      label: 'Glow mixing',
      options: [
        { value: 'soft', label: 'Soft' },
        { value: 'add', label: 'Add light' },
      ],
      hint: 'How glows of crowded dots mix. Soft keeps each dot\'s color; Add light piles the light up and can turn crowded edges white.',
      visibleIf: (p) => (p.glow as number) > 0 && p.look !== 'cube',
    },
    fade: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Fade with distance', hint: 'How much farther dots fade away. 0 = no fade.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire Points in';
    const look = p.look === 'square' ? 'squares' : p.look === 'cube' ? 'cubes' : p.look === 'sprite' ? (wired.has('sprite') ? 'pictures' : 'dots (wire a picture into Dot picture)') : 'round dots';
    return `${look}${wired.has('camera') ? ' seen by your camera' : ' seen from the front'}${p.glow > 0 && p.look !== 'cube' ? ', glowing' : ''}`;
  },
  async render(ctx) {
    const p = ctx.params;
    let drawnThrough: CameraValue | null = null;
    const image = await drawPoints(ctx.gpu, ctx.in.points, {
      look: p.look as DotLook,
      sizeScale: p.size,
      glow: p.glow,
      fade: p.fade,
      glowBlend: p.glowBlend === 'add' ? 'add' : 'soft',
      camera: ctx.in.camera ?? null,
      sprite: ctx.in.sprite ?? null,
      width: ctx.canvas.width,
      height: ctx.canvas.height,
      unit: ctx.canvas.unit,
      onView: (cam) => { drawnThrough = cam; },
    });
    // for Orbit view only (lib/live-view.ts)
    const points = ctx.in.points;
    const wired = ctx.in.camera ?? null;
    const measured = points.count > 0 && points.P.length >= points.count * 3;
    if (measured || !wired) {
      const own = wired ? null : (drawnThrough as CameraValue | null);
      publishView(ctx.path, own, measured ? pointsBounds(points).center : own!.target);
    }
    return { image };
  },
});
