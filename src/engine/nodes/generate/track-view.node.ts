import { defineNode } from '../../define';
import { drawTrack } from '../../lib/track-draw';

export default defineNode({
  id: 'track-view',
  title: 'Draw Track',
  category: 'game',
  madeFor: ['game'],
  description:
    'Draws a Race Track from a 3D Camera, on the floor, see-through where there is no road. Use it when the camera follows the car: the road cannot take that camera itself, because the car already waits for the road.',
  guide: {
    does: 'Shows a Race Track\'s road from your game camera.',
    steps: [
      'Wire a Race Track\'s Track into this node.',
      'Wire the same 3D Camera your car uses into this node.',
      'Merge its Image between your floor and your car.',
    ],
    seeAlso: ['race-track', 'camera'],
  },
  keywords: ['race', 'track', 'road', 'draw', 'circuit', 'kart', 'racing', 'game', 'camera'],
  inputs: {
    track: { type: 'track', label: 'Track', hint: 'From a Race Track.' },
    camera: { type: 'camera', label: 'Camera', hint: 'The camera to see the road from. Without one, the road is seen from above.' },
  },
  outputs: { image: { type: 'image', label: 'Image', hint: 'The road picture, see-through where there is no road.' } },
  params: {},
  summary: (_p, wired) => (wired?.has('track') ? (wired.has('camera') ? 'road seen from your camera' : 'road seen from above (no camera)') : 'nothing to draw: wire a Race Track\'s Track'),
  async render(ctx) {
    if (!ctx.in.track) return { image: null };
    return { image: await drawTrack(ctx, ctx.in.track, ctx.in.camera) };
  },
});
