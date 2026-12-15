import { defineNode } from '../../define';
import { PICKUP_SHAPES, pickupSpots, stepPickups, type PickupState } from '../../lib/pickups';
import { pickupsModel } from '../../lib/pickups-draw';
import { drawLiveMesh, overheadCamera } from '../../lib/track-draw';

export default defineNode({
  id: 'pickups',
  title: 'Pickups',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'Shiny things to collect along a Race Track. They float, spin and change color. Drive through one and it vanishes and your count goes up; after a few seconds it comes back. Wire the Track, the car\'s Motion and your game camera, then press Play on the Game page.',
  guide: {
    does: 'Puts things to collect on your road and counts the ones you pick up.',
    steps: [
      'Wire a Race Track\'s Track, the Motion from Drive, and the same 3D Camera your car uses.',
      'Merge the Image over your road, under your car.',
      'Open the Game page and press Play: drive through them. Wire Collected into a Score Text to show the count.',
    ],
    seeAlso: ['race-track', 'drive', 'score-text'],
  },
  keywords: ['collect', 'coins', 'stars', 'gems', 'pickup', 'pickups', 'race', 'game', 'score', 'items', 'rings'],
  inputs: {
    track: { type: 'track', label: 'Track', hint: 'From a Race Track.' },
    motion: { type: 'motion', label: 'Motion', hint: 'The car\'s Motion, from Drive. Without it nothing can be collected.' },
    camera: { type: 'camera', label: 'Camera', hint: 'The camera to see them from. Without one, they are seen from above.' },
  },
  outputs: {
    image: { type: 'image', label: 'Image', hint: 'The pickups, see-through everywhere else.' },
    collected: { type: 'number', label: 'Collected', hint: 'How many you have picked up this run.' },
    justCollected: { type: 'number', label: 'Just collected', hint: '1 on the moment one is picked up, otherwise 0. Good for sounds and flashes.', visibleIf: (p) => p.advOut === true },
  },
  params: {
    count: { type: 'number', default: 12, min: 1, max: 60, step: 1, integer: true, label: 'How many', hint: 'How many there are along the road.' },
    shape: { type: 'enum', default: 'gem', label: 'Shape', options: PICKUP_SHAPES },
    rainbow: { type: 'bool', default: true, label: 'Rainbow', hint: 'Every one has its own color, and the colors keep cycling.' },
    color: { type: 'color', default: [1, 0.85, 0.2, 1], label: 'Color', hint: 'Used when Rainbow is off.', visibleIf: (p) => p.rainbow === false },
    size: { type: 'number', default: 1.8, min: 0.3, max: 4, step: 0.1, label: 'Size', hint: 'Bigger ones are also easier to pick up.' },
    spread: { type: 'number', default: 0.7, min: 0, max: 1, step: 0.05, label: 'Spread', hint: '0 = all on the middle of the road, 1 = across the whole road.' },
    comesBack: { type: 'number', default: 5, min: 0, max: 120, step: 1, unit: 's', label: 'Comes back after', hint: 'Seconds until a picked-up one is there again. 0 = never.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Change it to put them in different places.' },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows Just collected on the node.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('track')) return 'nothing to place: wire a Race Track\'s Track';
    if (!wired.has('motion')) return `${p.count} to collect, but Drive's Motion is not wired, so nothing can be picked up`;
    return `${p.count} ${p.shape === 'gem' ? 'gems' : p.shape === 'star' ? 'stars' : p.shape === 'ring' ? 'rings' : 'orbs'} · picked up when you drive through`;
  },
  async render(ctx) {
    const p = ctx.params;
    const track = ctx.in.track;
    if (!track) return { image: null, collected: 0, justCollected: 0 };
    const motion = ctx.in.motion;
    const seconds = ctx.time.seconds;
    const spots = pickupSpots(track, p.count, p.spread, p.seed);
    const last = ctx.lastState<PickupState>();
    const st = stepPickups(last ? last.state : null, p.count, motion ? [motion.pos[0], motion.pos[2]] : null, spots, p.size * 0.5 + 1, seconds, p.comesBack);
    const live = pickupsModel({
      shape: p.shape,
      size: p.size,
      rainbow: p.rainbow,
      color: p.color,
      seconds,
      spots,
      takenAgo: st.takenAt.map((t) => (t < 0 ? -1 : Math.max(0, seconds - t))),
      comesBack: p.comesBack,
    });
    const size = ctx.canvas;
    const image = await drawLiveMesh(ctx, live, ctx.in.camera ?? overheadCamera(track, size.width, size.height));
    return { image, collected: st.collected, justCollected: st.just, state: st };
  },
});
