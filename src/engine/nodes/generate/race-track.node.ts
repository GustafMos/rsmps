import { defineNode } from '../../define';
import { buildTrack } from '../../lib/track';
import { drawTrack } from '../../lib/track-draw';

export default defineNode({
  id: 'race-track',
  title: 'Race Track',
  category: 'game',
  madeFor: ['game'],
  description:
    'A closed racing road with colorful curbs and a checkered start line, drawn on the floor. On its own it shows the track from above. Wire its Track into Drive and Lap Counter so the car stays on the road and laps are counted, and into a Draw Track node to see it from your game camera.',
  guide: {
    does: 'Makes a racing road (oval, kidney, figure eight, twisty or random) and draws it on the floor. It also hands the road to Drive and Lap Counter.',
    steps: [
      'Pick a Shape. For a surprise, choose Random and change the Seed.',
      'Wire its Track into Drive (the car slows on the grass and stays near the road) and into a Lap Counter.',
      'To see the road from your game camera, wire its Track into a Draw Track node, give that the same 3D Camera as your car, and merge its Image between your floor and your car.',
    ],
    seeAlso: ['track-view', 'drive', 'lap-counter'],
  },
  optionalOutputs: ['image'],
  keywords: ['race', 'track', 'road', 'circuit', 'kart', 'racing', 'game', 'lap', 'curb', 'start line', 'oval', 'course'],
  inputs: { camera: { type: 'camera', label: 'Camera', hint: 'A fixed camera for the picture. A camera that follows the car cannot be wired here (it would wait for the car, which waits for the road): use a Draw Track node for that.' } },
  outputs: {
    image: { type: 'image', label: 'Image', hint: 'The road picture, see-through where there is no road. Merge it over your floor.' },
    track: { type: 'track', label: 'Track', hint: 'Where the road is. Wire into Drive (stay on the road) and Lap Counter (count laps).' },
  },
  params: {
    shape: {
      type: 'enum',
      default: 'oval',
      label: 'Shape',
      options: [
        { value: 'oval', label: 'Oval' },
        { value: 'kidney', label: 'Kidney' },
        { value: 'eight', label: 'Figure eight' },
        { value: 'twisty', label: 'Twisty' },
        { value: 'random', label: 'Random' },
      ],
    },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number, another road.', visibleIf: (p) => p.shape === 'random' || p.shape === 'twisty' },
    size: { type: 'number', default: 18, min: 4, max: 80, step: 0.5, label: 'Size', hint: 'About half the width of the whole track, in scene units.' },
    roadWidth: { type: 'number', default: 3.4, min: 0.6, max: 12, step: 0.1, label: 'Road width' },
    road: { type: 'color', default: [0.13, 0.05, 0.3, 1], label: 'Road' },
    curbA: { type: 'color', default: [1, 0.12, 0.6, 1], label: 'Edge stripe 1' },
    curbB: { type: 'color', default: [0.1, 1, 0.9, 1], label: 'Edge stripe 2' },
    startLine: { type: 'bool', default: true, label: 'Start line', hint: 'A checkered line across the road where the lap starts.' },
    lineColor: { type: 'color', default: [1, 0.95, 0.55, 1], label: 'Line color', group: 'Advanced', hint: 'The dashes down the middle and the light squares of the start line.' },
  },
  summary: (p, wired) => `${String(p.shape).replace('eight', 'figure eight')} road, ${p.roadWidth} wide${wired?.has('camera') ? '' : ' · no camera: seen from above'}`,
  async render(ctx) {
    const p = ctx.params;
    const look = { road: [...p.road], curbA: [...p.curbA], curbB: [...p.curbB], line: [...p.lineColor], startLine: p.startLine };
    const track = { ...buildTrack(p.shape, p.seed, p.size, p.roadWidth), look, key: JSON.stringify([p.shape, p.seed, p.size, p.roadWidth, look]) };
    // the road picture is only drawn when something uses it (a game wires just Track and lets Draw Track do the drawing)
    return { image: ctx.wants('image') ? await drawTrack(ctx, track, ctx.in.camera) : null, track };
  },
});
