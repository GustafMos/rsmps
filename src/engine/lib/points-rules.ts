/**
 * Wiring rulebook rows for the Points wire (pure data, merged into CONVERSIONS in conversions.ts).
 * The code that runs each way is in lib/points-convert.ts, keyed by the same way id. Sorted by `from`.
 */
import type { Conversion } from '../conversions';

export const POINTS_CONVERSIONS: Conversion[] = [
  {
    from: 'animal',
    to: 'points',
    ways: [{ id: 'animal-to-points', chip: 'animal → points', describe: "One point for each of the animal's 17 body spots, where it is in the picture. Move the points and the pose moves." }],
  },
  {
    from: 'body',
    to: 'points',
    ways: [{ id: 'body-to-points', chip: 'body → points', describe: 'One point for each joint of each person, in 3D (metres, centred on the hips). Move the points and the joints move.' }],
  },
  {
    from: 'face',
    to: 'points',
    ways: [{ id: 'face-to-points', chip: 'face → points', describe: 'One point for each of the 478 spots on the face, where it is in the picture. Expressions and head turn stay with the points.' }],
  },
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
    ways: [{ id: 'model-to-points', chip: 'model → points', describe: 'Every corner of the 3D model becomes a point with its colour and direction. The points remember the faces, so they turn back into the same model. Smoke, fire and fog in the model give a point wherever the cloud is thick enough (how thick is in the point\'s colour alpha).', insertNode: 'to-points' }],
  },
  {
    from: 'palette',
    to: 'points',
    ways: [{ id: 'palette-to-points', chip: 'colours → points', describe: 'One point for each colour, in a row from left to right, painted in that colour.' }],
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
    ways: [{ id: 'points-to-model', chip: 'points → model', describe: 'Points that came from a 3D model rebuild that model with the moved points. Points with faces (from Surface from Points) become that surface. Any other points become a small shape each (up to 20,000).', insertNode: 'from-points' }],
  },
  {
    from: 'points',
    to: 'path',
    ways: [{ id: 'points-to-path', chip: 'join in order', describe: 'Joins the points in order into one path, from the first point to the last.', insertNode: 'from-points' }],
  },  {
    from: 'points',
    to: 'animal',
    ways: [{ id: 'points-to-animal', chip: 'points → animal', describe: 'Points that came from an animal pose give it back with the moved spots. Any other points: every 17 points in order make one animal.' }],
  },
  {
    from: 'points',
    to: 'body',
    ways: [{ id: 'points-to-body', chip: 'points → body', describe: 'Points that came from a body pose give it back with the moved joints. Any other points: every 33 points in order make one person.' }],
  },
  {
    from: 'points',
    to: 'face',
    ways: [{ id: 'points-to-face', chip: 'points → face', describe: 'Points that came from a face give it back with the moved spots. Any other points: every 478 points in order make one face.' }],
  },
  {
    from: 'points',
    to: 'palette',
    ways: [{ id: 'points-to-palette', chip: 'points → colours', describe: 'The colour of each point, in point order (up to 256, spread evenly). Points that came from a colour list give it back exactly.' }],
  },
  {
    from: 'points',
    to: 'regions',
    ways: [{ id: 'points-to-regions', chip: 'points → boxes', describe: 'Points that came from boxes give them back, moved and resized by their w and h values. Any other points become a small box each.' }],
  },

  {
    from: 'points',
    to: 'sdf',
    ways: [{ id: 'points-to-sdf', chip: 'points → blobs', describe: 'Every point becomes a soft ball the size of the point, and the balls melt into one blobby shape (up to 20,000 points; the rest are thinned out).', insertNode: 'blobs-from-points' }],
  },
  {
    from: 'regions',
    to: 'points',
    ways: [{ id: 'regions-to-points', chip: 'boxes → points', describe: 'One point at the centre of each box, with its width and height as values (w and h).' }],
  },
  {
    from: 'sdf',
    to: 'points',
    ways: [{ id: 'sdf-to-points', chip: 'shape → points', describe: 'About 5,000 points spread evenly over the surface of the shape, standing out from it, in the shape\'s colour.', insertNode: 'to-points' }],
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
  projects: 'A list of projects is words and pictures, not spots in space.',
  part: 'A part is a few settings of one node, not spots in space.',
  visitor: 'The visitor of a web page is a set of single numbers, not spots in space.',
  number: 'A single number is one value, not a list of spots.',
  curve: 'A curve is the shape of a setting (how much goes to how much), not spots in space.',
  color: 'A single colour is one value, not a list of spots.',
  vector: 'A single position or direction is one value, not a list of spots.',
  motion: 'Motion is a push over time (a wind, a spin), not spots in space.',
  camera: 'A camera is a point of view, not something that has points.',
  material: 'A material is a look (shiny, rough), not a shape.',
  water: 'Water is a set of waves and levels, not separate points.',
  blast: 'A blast is one explosion (where, when, how hard), not spots.',
  sky: 'The sky is a backdrop, not points.',
  page: 'A web page is a document of text and pictures, not spots.',
  room: 'A room is a list of settings for a set, not spots.',
  surface: 'A surface mask is a rule about a model\u2019s shape, not a list of spots.',
  plane: 'A plane is the position of one flat surface in a frame, not spots.',
  blocks: 'Blocks are a building kit with their own nodes.',
  track: 'A track follows something through a video, one frame at a time.',
  crowd: 'A crowd is run by its own nodes.',
  letters: 'Letter effects are a recipe (how the letters of a Text move, write on or change colour), not the letters themselves: the wire has no letters or places to turn into points. Use Text, then its picture or outlines, to get points.',
  ragdoll: 'A ragdoll is a jointed body run by the Physics nodes.',
  audio: 'Live stream; use Audio to Points / Points to Audio / MIDI to Points.',
  midi: 'Live stream; use Audio to Points / Points to Audio / MIDI to Points.',
};

/**
 * Wire kinds another change is adding a points form for in parallel. REMOVE each entry here when its rule lands in POINTS_CONVERSIONS
 * (the coverage test fails on an entry that already has a rule, so none is forgotten).
 */
export const POINTS_FORM_PENDING: Record<string, string> = {
};
