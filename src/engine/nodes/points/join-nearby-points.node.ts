import { defineNode } from '../../define';
import { applyCameraLight } from '../../lib/gen-3d';
import { rgba } from '../../lib/gen-common';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { pointsBounds } from '../../lib/points';
import { pointsOnCpu } from '../../lib/points-gpu';
import { autoLineRadius, joinPairs, linesMesh, MAX_LINES } from '../../lib/points-near-ops';
import { framedCamera, VIEW_PARAMS } from '../../lib/path-model-draw';
import type { ModelPart, PointsValue, Vec3 } from '../../types';

const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
interface Built { key: string; parts: ModelPart[]; lines: number }
const cache = new WeakMap<PointsValue, Built>();

/**
 * Connect Points: a thin line between each point and its nearest neighbours: the look of a constellation or a network. A Path holds
 * only ONE line, so the lines leave as a real 3D Model (thin bars with no shading, each end the colour of its point), drawn at once
 * with a built-in camera like Tube Along Path. The same model goes into a 3D Scene.
 */
export default defineNode({
  id: 'join-nearby-points',
  title: 'Connect Points',
  category: 'points',
  description: 'Draws a thin line from each point to its nearest neighbours: a constellation or network look. The lines are a real 3D Model, shown as a picture straight away; wire the Picture into Glow for shining threads.',
  keywords: ['join', 'connect', 'lines', 'links', 'network', 'constellation', 'plexus', 'web', 'graph', 'neighbours', 'neighbors', 'nearby', 'points', 'threads', 'mesh', 'wires', 'Join Nearby Points'],
  guide: {
    does: 'Connects every point to the few points nearest to it with thin lines, so a cloud of dots becomes a web.',
    steps: [
      'Wire Points in (for example from To Points). The lines show as a picture straight away.',
      'Links per point sets how many lines leave each point. Longest line stops very long lines (0 works it out for you).',
      'Pick the Line color, or choose Color of the points so each line fades from one point\'s color to the other.',
      'For glowing threads wire the Picture into Glow. To place them in a 3D scene, wire 3D Model into a 3D Scene. Up to 120,000 lines.',
    ],
    needs: [{ input: 'points', hint: 'Wire Points in (for example from To Points).' }],
    seeAlso: ['to-points', 'draw-points', 'glow', 'scene-3d'],
  },
  inputs: {
    points: { type: 'points', label: 'Points', required: true },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Picture' }, model: { type: 'model', label: '3D Model' } },
  optionalOutputs: ['model'],
  previewOutput: 'image',
  defaultPins: ['links', 'distance'],
  params: {
    links: { type: 'number', default: 3, min: 1, max: 12, step: 1, integer: true, label: 'Links per point', hint: 'How many nearest points each point reaches out to. Two points that pick each other share one line.' },
    distance: { type: 'number', default: 0, min: 0, max: 1000, softMax: 3, step: 0.01, scrubSpan: 2, label: 'Longest line', hint: 'No line is longer than this, in scene units. 0 = worked out from how the points are spread.' },
    colorFrom: {
      type: 'enum',
      default: 'fixed',
      label: 'Color',
      options: [{ value: 'fixed', label: 'One color' }, { value: 'points', label: 'Color of the points' }],
    },
    color: { type: 'color', default: [0.6, 0.85, 1, 1], label: 'Line color', visibleIf: (p) => p.colorFrom === 'fixed' },
    thickness: { type: 'number', default: 0, min: 0, max: 5, softMax: 0.2, step: 0.001, scrubSpan: 0.1, label: 'Thickness', hint: 'How thick the lines are, in scene units. 0 = a thin line worked out from the spacing of the points.' },
    ...VIEW_PARAMS,
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    return `Joins each point to its ${p.links} nearest · ${p.distance > 0 ? `lines up to ${p.distance} long` : 'longest line worked out for you'} · up to ${MAX_LINES.toLocaleString('en-US')} lines`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const raw = ctx.in.points as PointsValue;
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const key = JSON.stringify([ctx.params.links, ctx.params.distance, ctx.params.colorFrom, ctx.params.color, ctx.params.thickness]);
    let hit = cache.get(pv);
    if (!hit || hit.key !== key) {
      const pairs = joinPairs(pv, { links: ctx.params.links, distance: ctx.params.distance });
      const radius = ctx.params.thickness > 0 ? ctx.params.thickness / 2 : autoLineRadius(pv);
      const c = rgba(ctx.params.color);
      const { mesh, lines } = linesMesh(pv, pairs, radius, [c[0], c[1], c[2], c[3]], ctx.params.colorFrom === 'points');
      const part: ModelPart = { mesh, matrix: IDENTITY.slice(), shading: 'unlit', tint: { mode: 'model', color: [1, 1, 1, 1] } };
      hit = { key, parts: lines > 0 ? [part] : [], lines };
      cache.set(pv, hit);
    }
    const size = ctx.in.size ?? ctx.canvas;
    const box = pointsBounds(pv);
    const corners: Vec3[] = pv.count ? [box.min, box.max] : [];
    const camera = ctx.in.camera ?? framedCamera(p, corners, autoLineRadius(pv), size.width, size.height);
    const image = await renderModelParts(ctx, p, size, camera, hit.parts);
    return { image, model: ctx.wants('model') ? modelValue(hit.parts) : null };
  },
});
