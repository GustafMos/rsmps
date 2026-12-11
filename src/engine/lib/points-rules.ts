/**
 * Wiring rulebook rows for the Points wire (pure data, merged into CONVERSIONS in conversions.ts).
 * The code that runs each way is in lib/points-convert.ts, keyed by the same way id. Sorted by `from`.
 */
import type { Conversion } from '../conversions';

export const POINTS_CONVERSIONS: Conversion[] = [
  {
    from: 'image',
    to: 'points',
    ways: [{ id: 'image-to-points', chip: 'picture → points', describe: 'One point for every few pixels of the picture, standing upright with the picture\'s colours. Clear pixels make no point.', insertNode: 'to-points' }],
  },
  {
    from: 'mask',
    to: 'points',
    ways: [{ id: 'mask-to-points', chip: 'mask → points', describe: 'One point for every few pixels of the mask, standing upright, grey by how strong the mask is. Black pixels make no point.', insertNode: 'to-points' }],
  },
  {
    from: 'model',
    to: 'points',
    ways: [{ id: 'model-to-points', chip: 'model → points', describe: 'Every corner of the 3D model becomes a point with its colour and direction. The points remember the faces, so they turn back into the same model.', insertNode: 'to-points' }],
  },
  {
    from: 'path',
    to: 'points',
    ways: [{ id: 'path-to-points', chip: 'path → points', describe: 'Every sample along the path becomes a point, in order.', insertNode: 'to-points' }],
  },
  {
    from: 'points',
    to: 'image',
    ways: [{ id: 'points-to-picture', chip: 'points → picture', describe: 'Points that came from a picture rebuild that picture, each point painting its own spot (so moved points move their colour). Any other points are drawn as round dots seen from the front.', insertNode: 'draw-points' }],
  },
  {
    from: 'points',
    to: 'mask',
    ways: [{ id: 'points-to-mask', chip: 'points → mask', describe: 'Points that came from a mask rebuild that mask with the moved points. Any other points are drawn as dots, and how bright they are becomes the mask.' }],
  },
  {
    from: 'points',
    to: 'terrain',
    ways: [{ id: 'points-to-landscape', chip: 'points → landscape', describe: 'Points that came from a landscape rebuild it with their moved heights. Any other points are dropped onto a grid (the highest point in each spot wins) and the gaps are filled smoothly.' }],
  },
  {
    from: 'points',
    to: 'model',
    ways: [{ id: 'points-to-model', chip: 'points → model', describe: 'Points that came from a 3D model rebuild that model with the moved points. Any other points become a small shape each (up to 20,000).', insertNode: 'from-points' }],
  },
  {
    from: 'points',
    to: 'path',
    ways: [{ id: 'points-to-path', chip: 'join in order', describe: 'Joins the points in order into one path, from the first point to the last.', insertNode: 'from-points' }],
  },
  {
    from: 'terrain',
    to: 'points',
    ways: [{ id: 'terrain-to-points', chip: 'landscape → points', describe: 'A grid of points over the land (up to 200 by 200), with the faces between them kept.', insertNode: 'to-points' }],
  },
];

/**
 * Wire kinds that have NO points form, each with the reason in plain words. The coverage test (points-rules.test.ts) lists every wire kind
 * and fails unless it has a points rule (one way or both) or is named here or in POINTS_FORM_PENDING, so a new wire kind cannot be added
 * without someone deciding what it means as points.
 */
export const NO_POINTS_FORM: Record<string, string> = {
  number: 'A single number is one value, not a list of spots.',
  color: 'A single colour is one value, not a list of spots.',
  vector: 'A single position or direction is one value, not a list of spots.',
  motion: 'Motion is a push over time (a wind, a spin), not spots in space.',
  camera: 'A camera is a point of view, not something that has points.',
  material: 'A material is a look (shiny, rough), not a shape.',
  water: 'Water is a set of waves and levels, not separate points.',
  sky: 'The sky is a backdrop, not points.',
  blocks: 'Blocks are a building kit with their own nodes.',
  sdf: 'A solid shape described by a formula, not a list of spots.',
  track: 'A track follows something through a video, one frame at a time.',
  crowd: 'A crowd is run by its own nodes.',
  ragdoll: 'A ragdoll is a jointed body run by the Physics nodes.',
};

/**
 * Wire kinds another change is adding a points form for in parallel. REMOVE each entry here when its rule lands in POINTS_CONVERSIONS
 * (the coverage test fails on an entry that already has a rule, so none is forgotten).
 */
export const POINTS_FORM_PENDING: Record<string, string> = {
  audio: 'TODO: being added',
  midi: 'TODO: being added',
  palette: 'TODO: being added',
  regions: 'TODO: being added',
  body: 'TODO: being added',
  face: 'TODO: being added',
  animal: 'TODO: being added',
  letters: 'TODO: being added',
};
