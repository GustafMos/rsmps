import { defineNode } from '../../define';
import { modelCopyBudget } from '../../lib/array-3d-mesh';
import { MAX_ARRAY_COPIES, parseList, placeCopies, type ShapeBox } from '../../lib/array-layout';
import { bareName, paintPart, parsePalette, picks } from '../../lib/array-palette';
import { applyCameraLight } from '../../lib/gen-3d';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { VIEW_PARAMS } from '../../lib/path-model-draw';
import { movePart, partsBox } from '../../lib/place-parts';
import { floatMatrix, hullOf } from '../../lib/water-float';
import { defaultCubeMesh, MAX_COPY_PARTS } from '../../lib/points-copies';
import { surfaceHeight } from '../../lib/surface-height';
import type { ModelPart, ModelValue } from '../../types';

/** The shapes the wired models offer: one per model, or one per variant number when a model carries variants (Trees). */
function shapesOf(models: readonly (ModelValue | null)[]): ModelPart[][] {
  const out: ModelPart[][] = [];
  for (const m of models) {
    if (!m || m.kind !== 'model') continue;
    const solid = m.parts.filter((q) => !q.volume);
    const numbers = [...new Set(solid.map((q) => q.variant).filter((v): v is number => typeof v === 'number'))].sort((a, b) => a - b);
    for (const k of numbers.length ? numbers : [null]) {
      const parts = k === null ? solid : solid.filter((q) => q.variant === undefined || q.variant === k);
      if (parts.length) out.push(parts.map(({ variant: _, ...q }) => q));
    }
  }
  return out;
}

const boxOf = (parts: readonly ModelPart[]): ShapeBox => partsBox(parts) ?? { min: [0, 0, 0], max: [0, 0, 0] };

const layoutIs = (...l: string[]) => (p: Record<string, unknown>) => l.includes(p.layout as string);
const count = (label: string) => ({ type: 'number' as const, default: 4, min: 1, max: 200, step: 1, integer: true, label, group: 'Layout', visibleIf: layoutIs('grid') });
const spacing = (label: string, hint: string, show: string[]) => ({ type: 'number' as const, default: 1.6, min: -1e6, max: 1e6, softMin: 0, softMax: 10, step: 0.01, scrubSpan: 4, label, group: 'Layout', hint, visibleIf: layoutIs(...show) });
const variety = (label: string, hint: string) => ({ type: 'number' as const, default: 0, min: 0, max: 1, step: 0.01, label, group: 'Variety', hint });

/** Model Array: many instanced copies of the wired 3D Models in a layout, standing on a surface when one is wired. The same mesh objects, own matrix each. */
export default defineNode({
  id: 'model-array',
  title: 'Model Array',
  category: 'generate',
  description: 'Makes many copies of 3D Models: in a row, a grid, a ring, scattered or at places you list. Wire a surface and they stand on it. Copies share the mesh, so thousands stay fast.',
  keywords: ['3d', 'array', 'copies', 'clone', 'duplicate', 'instances', 'grid', 'row', 'ring', 'circle', 'scatter', 'village', 'forest', 'crowd', 'on hill', 'snap to ground', 'variety', 'repeat', 'different heights', 'colors', 'street', 'houses', 'fleet', 'boats', 'float', 'buoys', 'water'],
  guide: {
    does: 'Puts many copies of a 3D model in a row, grid, ring, scatter or list. With a surface wired, each copy stands on it.',
    steps: [
      'Wire a 3D Model into Model. Cubes show until you do. Wire several and each copy takes one of them.',
      'Pick a Layout and set how many and how far apart.',
      'Wire a ground model (a terrain or a shape) into Surface to stand the copies on it. Use the Variety settings (turn, size, height, color) so they do not look alike.',
      'Wire the 3D Model output into a 3D Scene. Add the surface there too. For boats, wire a Water Surface\'s Water into Water: each copy rides the waves on its own.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D Model into Model (cubes show until you do).' }],
    seeAlso: ['group-3d', 'scene-3d', 'copies-path', 'scatter-surface'],
  },
  inputs: {
    model: { type: 'model', label: 'Model', multi: true, addLabel: '+ add model' },
    surface: { type: 'model', label: 'Surface' },
    camera: { type: 'camera', label: 'Camera' },
    water: { type: 'water', label: 'Water' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  skippableOutputs: ['image'],
  params: {
    layout: {
      type: 'enum',
      default: 'row',
      label: 'Layout',
      group: 'Layout',
      options: [
        { value: 'row', label: 'Row' },
        { value: 'grid', label: 'Grid' },
        { value: 'ring', label: 'Ring' },
        { value: 'scatter', label: 'Scatter' },
        { value: 'list', label: 'List' },
      ],
    },
    count: { type: 'number', default: 5, min: 1, max: MAX_ARRAY_COPIES, softMax: 200, step: 1, integer: true, label: 'Count', group: 'Layout', hint: 'How many copies.', visibleIf: layoutIs('row', 'ring', 'scatter') },
    gridX: count('Count X'),
    gridY: { ...count('Count Y'), default: 1 },
    gridZ: count('Count Z'),
    spacingX: spacing('Spacing X', 'Distance between neighbours, scene units.', ['row', 'grid']),
    spacingY: spacing('Spacing Y', 'Height between layers.', ['grid']),
    spacingZ: spacing('Spacing Z', 'Distance between rows, away from the camera.', ['grid']),
    radius: { type: 'number', default: 3, min: 0, max: 1000, softMax: 20, step: 0.01, scrubSpan: 4, label: 'Ring radius', group: 'Layout', visibleIf: layoutIs('ring') },
    startAngle: { type: 'number', default: 0, min: -360, max: 360, step: 1, unit: 'deg', label: 'Start angle', group: 'Layout', hint: '0 is the far side of the ring.', visibleIf: layoutIs('ring') },
    endAngle: { type: 'number', default: 360, min: -360, max: 720, step: 1, unit: 'deg', label: 'End angle', group: 'Layout', visibleIf: layoutIs('ring') },
    faceOutward: { type: 'bool', default: true, label: 'Face outward', group: 'Layout', visibleIf: layoutIs('ring') },
    areaWidth: { type: 'number', default: 10, min: 0, max: 1000, softMax: 40, step: 0.1, label: 'Area width', group: 'Layout', hint: 'Scattered around the scene\'s middle.', visibleIf: layoutIs('scatter') },
    areaDepth: { type: 'number', default: 10, min: 0, max: 1000, softMax: 40, step: 0.1, label: 'Area depth', group: 'Layout', visibleIf: layoutIs('scatter') },
    minDistance: { type: 'number', default: 0.5, min: 0, max: 100, softMax: 5, step: 0.01, label: 'Min distance', group: 'Layout', hint: 'No two copies closer than this. When the area is full, fewer are placed.', visibleIf: layoutIs('scatter') },
    list: {
      type: 'string',
      kind: 'code',
      default: '[[-2, 0, 0], [0, 0, 1, 30, 1.4], [2, 0, 0, 60, 0.7]]',
      label: 'Places',
      group: 'Layout',
      editorTitle: 'Places',
      hint: 'One row per copy: [x, y, z, turn in degrees, size]. Turn and size may be left out.',
      problem: (text) => (parseList(text) ? null : 'Write a list like [[0, 0, 0], [2, 0, 1, 90, 1.5]].'),
      visibleIf: layoutIs('list'),
    },
    order: {
      type: 'enum',
      default: 'turn',
      label: 'Order',
      group: 'Variety',
      options: [
        { value: 'turn', label: 'In turn' },
        { value: 'random', label: 'Random' },
      ],
      hint: 'With several models wired: which one each copy takes.',
    },
    turnVariety: variety('Turn variety', 'Each copy turns by a random amount; 1 = any direction.'),
    sizeVariety: variety('Size variety', 'Some copies bigger, some smaller.'),
    colorVariety: variety('Color variety', 'Each copy a slightly different shade, also with a Material.'),
    heightVariety: variety('Height variety', 'Some copies taller, some lower; they stay on their foot. Windows and doors stretch too, so about 0.2 suits houses.'),
    palette: {
      type: 'string',
      kind: 'code',
      default: '',
      label: 'Color choices',
      group: 'Variety',
      advanced: true,
      editorTitle: 'Color choices',
      hint: 'One line per part: walls: #c0392b, #f3d9b1. Each copy takes one. "*:" means every part; a color such as #f1e6d0: means the parts of that color.',
      problem: (text) => {
        const got = parsePalette(text);
        return typeof got === 'string' ? got : null;
      },
    },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Variety', hint: 'Another number gives another arrangement.' },
    lean: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Lean with it', group: 'Surface', hint: '0 = upright, 1 = tilted like the ground under it.' },
    steepest: { type: 'number', default: 90, min: 0, max: 90, step: 1, unit: 'deg', label: 'Steepest', group: 'Surface', hint: 'Copies on ground steeper than this are left out.' },
    lowest: { type: 'number', default: -1000, min: -1e7, max: 1e7, softMin: -10, softMax: 10, step: 0.01, label: 'Lowest', group: 'Surface', advanced: true, hint: 'No copies on ground below this height. -1000 = off.' },
    keep: { type: 'number', default: 0, min: 0, max: MAX_ARRAY_COPIES, softMax: 200, step: 1, integer: true, label: 'Keep at most', group: 'Surface', advanced: true, hint: 'Stops after this many copies have found ground. Ask for more in Count than you keep, so the ones left out are replaced. 0 = off.' },
    highest: { type: 'number', default: 1000, min: -1e7, max: 1e7, softMin: -10, softMax: 10, step: 0.01, label: 'Highest', group: 'Surface', advanced: true, hint: 'No copies on ground above this height. 1000 = off.' },
    sink: { type: 'number', default: 0, min: -1e6, max: 1e6, softMin: -1, softMax: 1, step: 0.01, label: 'Sink', group: 'Surface', hint: 'Pushes copies into the ground.' },
    rocking: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: 'Rocking', group: 'Water', advanced: true, hint: 'With Water wired: how much each copy tips with the slope of the waves. 0 = only goes up and down.' },
    ...VIEW_PARAMS,
  },
  summary: (p, wired) => {
    const what = wired?.has('model') ? 'copies' : 'cubes · wire a 3D Model';
    if (p.layout === 'list') {
      const rows = parseList(p.list);
      return rows ? `${rows.length} listed ${what}${wired?.has('water') ? ' · floating' : ''}` : 'The list of places is not readable';
    }
    const n = p.layout === 'grid' ? Math.round(p.gridX) * Math.round(p.gridY) * Math.round(p.gridZ) : Math.round(p.count);
    return `${p.layout} of ${n} ${what}${wired?.has('surface') ? ' · on the surface' : ''}${wired?.has('water') ? ' · floating' : ''}`;
  },
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const wired = ctx.in.model ?? [];
    let shapes = shapesOf(wired);
    if (!wired.length) shapes = [[{ name: 'Cube', mesh: defaultCubeMesh(), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], shading: 'flat' }]];
    const surface = ctx.in.surface?.parts ?? [];
    const perCopy = Math.max(1, ...shapes.map((s) => s.length));
    const triangles = Math.max(0, ...shapes.map((s) => s.reduce((n, q) => n + q.mesh.triangleCount, 0)));
    const budget = modelCopyBudget(triangles, MAX_ARRAY_COPIES);
    const max = Math.max(1, Math.min(budget.copies, Math.floor(MAX_COPY_PARTS / perCopy)));
    const copies = placeCopies(p, shapes.map(boxOf), ctx.in.surface ? surfaceHeight(surface) : null, max);
    const asked = p.layout === 'grid' ? p.gridX * p.gridY * p.gridZ : p.layout === 'list' ? (parseList(p.list)?.length ?? 0) : p.count;
    if (asked > max) ctx.note(`heavy model: only the first ${max.toLocaleString('en-US')} copies are made`);
    const parts: ModelPart[] = [];
    const lines = parsePalette(p.palette);
    if (typeof lines === 'string') ctx.note(`Color choices: ${lines}`);
    const choices = typeof lines === 'string' ? [] : lines;
    const picked = choices.map((l) => picks(p.seed, l.key, l.colors.length, copies.length ? copies[copies.length - 1].spot + 1 : 0));
    const used = new Set<number>();
    const water = ctx.in.water && ctx.in.water.kind === 'water' ? ctx.in.water : null;
    const boxes = shapes.map(boxOf);
    copies.forEach((c, k) => {
      // each copy rides the water under its own hull
      const ride = water ? floatMatrix(water, hullOf(boxes[c.shape], c.matrix), p.rocking) : null;
      const chosen = choices.map((l, i) => l.colors[picked[i][c.spot]]);
      for (const own of shapes[c.shape]) {
        const q = choices.length ? paintPart(own, choices, chosen, used) : own;
        const placed = movePart(q, c.matrix);
        const moved = ride ? movePart(placed, ride) : placed;
        const v = c.vary;
        parts.push({
          ...moved,
          name: `${q.name?.trim() || 'Copy'} ${k + 1}`,
          ...(v ? { vary: q.vary ? ([v[0] * q.vary[0], v[1] * q.vary[1], v[2] * q.vary[2]] as [number, number, number]) : v } : {}),
        });
      }
    });
    const unused = choices.filter((_, i) => !used.has(i)).map((l) => l.key);
    if (copies.length && unused.length) {
      const names = [...new Set(shapes.flat().filter((q) => !q.light).map((q) => bareName(q.name) || 'copy'))];
      ctx.note(`no part is called ${unused.join(', ')}. Parts here: ${names.join(', ')}`);
    }
    // gases and fogs are already placed in the scene: passed on once, not copied
    for (const m of wired) parts.push(...(m?.parts.filter((q) => q.volume) ?? []));
    const image = ctx.wants('image') ? await renderModelParts(ctx, p, ctx.in.size ?? ctx.canvas, ctx.in.camera, [...surface, ...parts]) : null;
    return { image, model: modelValue(parts) };
  },
});
