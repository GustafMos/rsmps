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
