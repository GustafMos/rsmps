import { defineNode } from '../../define';
import { drawPoints } from '../../lib/points-draw';
import { fillModelWithPoints } from '../../lib/points-fill';
import { brightPointsFromPicture } from '../../lib/points-bright';
import { liftByDepth, type DepthFill } from '../../lib/points-depth';
import { MAX_SHAPE_POINTS, pointsFromSdf } from '../../lib/points-shape';
import { pictureStep, pointsFromModel, pointsFromPath, pointsFromPicture, pointsFromTerrain, scatterOnModel, sphereOfPoints } from '../../lib/points';
import type { ImageValue, PointsValue } from '../../types';

/**
 * To Points: turns a 3D model, a path, a landscape or a picture into points (named values per point). Each source has its own socket,
 * so this node can offer the settings the plain wiring rule cannot (pixels between points, spread over the surface): a wire of a
 * model, path, landscape or picture straight into any Points socket works too (the wire chip), with the default settings.
 * With nothing wired it makes a ball of coloured points so there is something to see at once. Results are cached per input value.
 */
const cache = new WeakMap<object, Map<string, PointsValue | Promise<PointsValue>>>();
function memo<T extends PointsValue | Promise<PointsValue>>(src: object, key: string, make: () => T): T {
  let byKey = cache.get(src);
  if (!byKey) cache.set(src, (byKey = new Map()));
  let hit = byKey.get(key) as T | undefined;
  if (!hit) {
    if (byKey.size > 6) byKey.clear();
    byKey.set(key, (hit = make()));
  }
  return hit;
}

/** Points pushed into depth depend on two inputs: one memo slot for each pair. */
const pairs = new WeakMap<PointsValue, WeakMap<ImageValue, object>>();
function pair(points: PointsValue, depth: ImageValue): object {
  let byDepth = pairs.get(points);
  if (!byDepth) pairs.set(points, (byDepth = new WeakMap()));
  let key = byDepth.get(depth);
  if (!key) byDepth.set(depth, (key = {}));
  return key;
}

export default defineNode({
  id: 'to-points',
  title: 'To Points',
  category: 'points',
  description: 'Turns a 3D model, a solid shape, a path, a landscape or a picture into points: a cloud of dots that each carry a colour, a direction and a size. Wire the points into Draw Points to see them, or into the Points nodes to move, colour and delete them. With nothing wired it makes a ball of points to play with.',
  keywords: ['points', 'particles', 'dots', 'cloud', 'vertices', 'scatter', 'convert', 'point cloud', 'pixels to points', 'model to points'],
  guide: {
    does: 'Makes points from something you already have: a 3D model, a solid shape, a path, a landscape or a picture.',
    steps: [
      'Pick what to make points from (a picture, a 3D model, a solid shape, a path or a landscape) and wire it into the socket that appears. With nothing wired you get a ball of points.',
      'For a 3D Model or a solid shape pick Where: on its skin, or Fill the inside (then say how many points). A model can also give a point at every corner. Filling a model needs it closed, and makes the points a simulation of sand, snow or water starts from.',
      'For a Picture, wire AI Depth or Depth from Image into Depth to make it 3D (turn it with Orbit view or a Camera). Pixel spacing sets how many points you get.',
      'Wire the Points output into Draw Points to see the dots, or into From Points to turn them back into a model or a path.',
    ],
    seeAlso: ['draw-points', 'from-points'],
  },
  inputs: {
    model: { type: 'model', label: '3D Model', visibleIf: (p) => p.from === 'model' },
    shape: { type: 'sdf', label: 'Shape', visibleIf: (p) => p.from === 'shape' },
    path: { type: 'path', label: 'Path', visibleIf: (p) => p.from === 'path' },
    terrain: { type: 'terrain', label: 'Landscape', visibleIf: (p) => p.from === 'terrain' },
    picture: { type: 'image', label: 'Picture', visibleIf: (p) => p.from === 'picture' },
    depth: { type: 'image', label: 'Depth', visibleIf: (p) => p.from === 'picture' },
  },
  outputs: { points: { type: 'points', label: 'Points' }, image: { type: 'image', label: 'Picture' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  defaultPins: ['where', 'count', 'step'],
  params: {
    from: {
      type: 'enum',
      default: 'picture',
      label: 'Make points from',
      hint: 'Shows the socket for that kind of thing. Anything already wired keeps its socket, and a wire still wins over this choice.',
      options: [
        { value: 'picture', label: 'A picture' },
        { value: 'model', label: 'A 3D model' },
        { value: 'shape', label: 'A solid shape' },
        { value: 'path', label: 'A path' },
        { value: 'terrain', label: 'A landscape' },
      ],
    },
    where: {
      type: 'enum',
      default: 'surface',
      label: 'Where on model',
      hint: 'For a 3D Model: points spread evenly over its surface, a point at every corner, or points filling the whole inside like a solid block (the model must be closed, without holes). Fill the inside is what a simulation of sand, snow or water needs.',
      options: [
        { value: 'surface', label: 'Spread over the surface' },
        { value: 'corners', label: 'Corners' },
        { value: 'inside', label: 'Fill the inside' },
      ],
      visibleIf: (p) => p.from === 'model',
    },
    shapeWhere: {
      type: 'enum',
      default: 'surface',
      label: 'Where on shape',
      hint: 'For a solid shape: points spread evenly over its skin, or points filling the whole inside like a solid block.',
      options: [
        { value: 'surface', label: 'On the skin' },
        { value: 'inside', label: 'Fill the inside' },
      ],
      visibleIf: (p) => p.from === 'shape',
    },
    count: { type: 'number', default: 5000, min: 1, max: 1_000_000, softMax: 100_000, step: 1, integer: true, scrubSpan: 20_000, label: 'How many points', hint: 'Used when the points are spread over a surface or fill the inside. More points look finer but take longer.', visibleIf: (p) => (p.from === 'model' && p.where !== 'corners') || p.from === 'shape' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', advanced: true, hint: 'A different seed spreads the points differently.', visibleIf: (p) => (p.from === 'model' && p.where !== 'corners') || p.from === 'shape' },
    places: {
      type: 'enum',
      default: 'all',
      label: 'Where on picture',
      hint: 'Every pixel: points all over the picture. Edges: only along the border of its shape. Top edges: only along the parts of that border that face up, where rain would land. Brighter parts more: points all over the picture, thicker where it is bright and thin where it is dark (a good place to start a flow from). The shape is the picture\'s transparency, or its brightness when it has none. Edge points carry the direction pointing away from the shape.',
      options: [
        { value: 'all', label: 'Every pixel' },
        { value: 'edges', label: 'Edges' },
        { value: 'top', label: 'Top edges' },
        { value: 'bright', label: 'Brighter parts more' },
      ],
      visibleIf: (p) => p.from === 'picture',
    },
    step: { type: 'number', default: 0, min: 0, max: 64, step: 1, integer: true, label: 'Pixel spacing', hint: 'For a Picture: one point for every this many pixels (along the edge, with Edges or Top edges). 0 = automatic (at most about 250,000 points).', visibleIf: (p) => p.from === 'picture' },
    depthAmount: { type: 'number', default: 0.35, min: 0, max: 2, softMax: 1, step: 0.01, label: 'Depth amount', hint: 'With a Depth picture wired: how far the nearest points stand out from the farthest, compared with the width of the picture.', visibleIf: (p) => p.from === 'picture' },
    fill: {
      type: 'enum',
      default: 'both',
      label: 'Fill gaps',
      hint: 'With a Depth picture wired, turning the points shows gaps. Sides puts points between things that are far apart in depth. Behind carries the background on under the things in front of it. Only with Where on picture: Every pixel.',
      options: [
        { value: 'both', label: 'Sides and behind' },
        { value: 'sides', label: 'Sides' },
        { value: 'behind', label: 'Behind' },
        { value: 'off', label: 'Off' },
      ],
      visibleIf: (p) => p.from === 'picture',
    },
    depthRead: {
      type: 'enum',
      default: 'white',
      label: 'Depth picture is',
      advanced: true,
      hint: 'Which end of the Depth picture is close. AI Depth and Depth from Image make close things white.',
      options: [
        { value: 'white', label: 'White = near' },
        { value: 'black', label: 'Black = near' },
      ],
      visibleIf: (p) => p.from === 'picture',
    },
    landDetail: { type: 'number', default: 160, min: 8, max: 400, step: 1, integer: true, label: 'Landscape detail', advanced: true, hint: 'For a Landscape: points along each side (160 means 160 x 160 points).', visibleIf: (p) => p.from === 'terrain' },
  },
  summary: (p, wired) => {
    if (wired?.has('model') && p.where === 'inside') return `${Number(p.count).toLocaleString('en-US')} points filling the inside of the model`;
    if (wired?.has('model')) return p.where === 'surface' ? `${Number(p.count).toLocaleString('en-US')} points spread over the model` : 'a point at every corner of the model';
    if (wired?.has('shape')) return p.shapeWhere === 'inside' ? `${Number(p.count).toLocaleString('en-US')} points filling the inside of the shape` : `${Number(p.count).toLocaleString('en-US')} points on the skin of the shape`;
    if (p.from === 'shape') return 'wire a solid shape in (SDF Shape) to get points on it';
    if (wired?.has('path')) return 'a point for every step along the path';
    if (wired?.has('terrain')) return `a grid of points over the landscape (${p.landDetail} x ${p.landDetail})`;
    if (wired?.has('picture') && wired.has('depth')) return 'the picture as points in 3D: turn it with Orbit view or a Camera';
    if (wired?.has('picture') && p.places === 'edges') return 'points along the edge of the picture\'s shape';
    if (wired?.has('picture') && p.places === 'bright') return 'points all over the picture, more of them where it is bright';
    if (wired?.has('picture') && p.places === 'top') return 'points along the top edges of the picture\'s shape (the parts that face up)';
    if (wired?.has('picture')) return Number(p.step) >= 1 ? `a point every ${p.step} pixels of the picture` : 'a point for every few pixels of the picture';
    return 'a ball to try: wire a picture in';
  },
  async render(ctx) {
    const p = ctx.params;
    let points: PointsValue;
    if (ctx.in.model) {
      const m = ctx.in.model;
      points = p.where === 'inside' ? memo(m, `f${p.count}/${p.seed}`, () => fillModelWithPoints(m, p.count, p.seed)) : p.where === 'surface' ? memo(m, `s${p.count}/${p.seed}`, () => scatterOnModel(m, p.count, p.seed)) : memo(m, 'c', () => pointsFromModel(m));
    } else if (ctx.in.shape) {
      const v = ctx.in.shape;
      const n = Math.min(MAX_SHAPE_POINTS, p.count);
      points = memo(v, `h${p.shapeWhere}/${n}/${p.seed}`, () => pointsFromSdf(v, { where: p.shapeWhere === 'inside' ? 'inside' : 'surface', count: n, seed: p.seed }));
    } else if (ctx.in.path) {
      const v = ctx.in.path;
      points = memo(v, 'p', () => pointsFromPath(v));
    } else if (ctx.in.terrain) {
      const v = ctx.in.terrain;
      points = await memo(v, `t${p.landDetail}`, () => pointsFromTerrain(ctx.gpu as never, v, p.landDetail));
    } else if (ctx.in.picture) {
      const v = ctx.in.picture;
      // Pixel spacing counts pixels of the full-size picture, so a smaller preview picture makes the same points
      const full = p.step >= 1 ? p.step : pictureStep(v.width / ctx.proxy, v.height / ctx.proxy);
      const step = Math.max(1, full * ctx.proxy);
      const places = p.places === 'edges' || p.places === 'top' ? p.places : 'all';
      points = p.places === 'bright' ? await memo(v, `i${step}/bright`, () => brightPointsFromPicture(ctx.gpu, v, step)) : await memo(v, `i${step}/${places}`, () => pointsFromPicture(ctx.gpu, v, step, places));
      if (ctx.in.depth) {
        const depth: ImageValue = ctx.in.depth;
        const flat = points;
        const o = { amount: p.depthAmount, invert: p.depthRead === 'black', fill: p.fill as DepthFill };
        points = await memo(pair(flat, depth), `d${o.amount}/${o.invert}/${o.fill}`, async () => liftByDepth(flat, { data: await ctx.gpu.read(depth, true), width: depth.width, height: depth.height }, o, p.places === 'all'));
      }
    } else {
      points = memo(cache as object, 'ball', () => sphereOfPoints(2000, 1));
    }
    const image = ctx.wants('image')
      ? await drawPoints(ctx.gpu, points, { look: 'round', sizeScale: 1, glow: 0, fade: 0, camera: null, width: ctx.canvas.width, height: ctx.canvas.height, unit: ctx.canvas.unit })
      : null;
    return { points, image };
  },
});
