import { defineNode } from '../../define';
import { drawPoints } from '../../lib/points-draw';
import { pointsOnCpu } from '../../lib/points-gpu';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import { stickToSurface, surfaceOfModel, type StickHow } from '../../lib/points-stick';
import type { ModelValue, PointsValue } from '../../types';

const HOW_TEXT: Record<string, string> = { closest: 'to the closest spot', down: 'straight down onto it', facing: 'along the way each point faces' };

/**
 * Snap to Surface: points land on a 3D model. The wired model is the surface (nothing hidden): each point moves to the closest spot on
 * it, or straight down onto it, or along the direction it faces; it can take the surface direction, colour and texture spot there.
 */
export default defineNode({
  id: 'stick-to-surface',
  title: 'Snap to Surface',
  category: 'points',
  description: 'Makes points land on a 3D model: each one moves to the closest spot on its surface (or straight down onto it) and turns to face away from it. A cloud of dots wraps itself around a sphere, drapes over a rock or sits on a landscape.',
  keywords: ['stick', 'snap', 'surface', 'project', 'wrap', 'drape', 'land', 'ground', 'shrinkwrap', 'conform', 'closest', 'points', 'model', 'raycast', 'drop', 'Stick to Surface'],
  guide: {
    does: 'Moves every point onto the surface of a 3D model, so a loose cloud of dots takes the shape of the model.',
    steps: [
      'Wire Points into Points (for example from To Points) and a 3D Model into 3D Model (for example a 3D Object). The dots snap onto the model at once.',
      'Move to chooses how: the Closest spot, Straight down (like rain landing on it) or Along its facing. Amount blends from where they were (0) to fully on the surface (1): animate it to make the points fly in.',
      'Each point turns to face away from the surface. Tick Take its color to paint the points with the colors of the model. Lift off keeps them a little above it.',
      'Wire the Points output into Draw Points or Copy to Points. Tick Only selected to move only points picked with Group Points.',
    ],
    needs: [
      { input: 'points', hint: 'Wire Points in (for example from To Points).' },
      { input: 'model', hint: 'Wire the 3D Model the points should land on (for example a 3D Object).' },
    ],
    seeAlso: ['to-points', 'select-points', 'copies-on-points', 'draw-points'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    model: { type: 'model', label: '3D Model', required: true },
  },
  outputs: { points: { type: 'points', label: 'Points' }, image: { type: 'image', label: 'Picture' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['how', 'amount', 'lift'],
  params: {
    how: {
      type: 'enum',
      default: 'closest',
      label: 'Move to',
      options: [
        { value: 'closest', label: 'Closest spot' },
        { value: 'down', label: 'Straight down' },
        { value: 'facing', label: 'Along its facing' },
      ],
      hint: 'Closest spot: the nearest place on the model. Straight down: drops onto the model from above (points with nothing under them stay put). Along its facing: moves the way the point faces (points that face nowhere go down).',
    },
    amount: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Amount', hint: '0 = the points stay where they are. 1 = all the way onto the surface. In between they are part way.' },
    lift: { type: 'number', default: 0, min: -10, max: 10, softMax: 0.5, step: 0.001, scrubSpan: 0.2, label: 'Lift off', hint: 'How far above the surface the points sit, in scene units. Negative sinks them in.' },
    normal: { type: 'bool', default: true, label: 'Face away', hint: 'On: each point turns to face away from the surface (its direction value). Off: it keeps the way it faced.' },
    color: { type: 'bool', default: false, label: 'Take its color', hint: 'On: each point takes the color of the model where it lands.' },
    uv: { type: 'bool', default: false, label: 'Take texture spot', advanced: true, hint: 'On: each point takes the spot of the model\'s picture (texture) where it lands, so later nodes can read it.' },
    reach: { type: 'number', default: 0, min: 0, max: 1000, softMax: 5, step: 0.01, scrubSpan: 2, label: 'Longest reach', advanced: true, hint: 'Points farther from the model than this stay where they are. 0 = no limit.' },
    ...onlySelectedParams,
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    if (!wired.has('model')) return 'Wire a 3D Model into 3D Model: the points land on it';
    if (p.amount <= 0) return 'Nothing moves yet: raise Amount';
    return `Moves the points ${HOW_TEXT[p.how] ?? p.how}${p.amount < 1 ? ` · ${Math.round(p.amount * 100)}% of the way` : ''}${p.lift ? ` · ${p.lift} above it` : ''}${p.color ? ' · takes its color' : ''}${onlySelectedNote(p)}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const p = ctx.params;
    const model = ctx.in.model as ModelValue | null;
    const pv = await pointsOnCpu(ctx.gpu, raw);
    let points = pv;
    if (model) {
      const r = stickToSurface(pv, surfaceOfModel(model), { how: p.how as StickHow, amount: p.amount, lift: p.lift, reach: p.reach, normal: p.normal, color: p.color, uv: p.uv });
      points = p.onlySelected ? limitToPicked(pv, r.points, p.selectName.trim()) : r.points;
    }
    const image = ctx.wants('image')
      ? await drawPoints(ctx.gpu, points, { look: 'round', sizeScale: 1, glow: 0, fade: 0, camera: null, width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit })
      : null;
    return { points, image };
  },
});
