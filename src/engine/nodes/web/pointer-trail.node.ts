import { defineNode } from '../../define';
import { pageSignal } from '../../lib/fall/page-signal';
import { TRAIL_SIZE, copyTrail, emptyTrail, madeUpTrail, stroke, trailBytes, type Trail } from '../../lib/fall/trail';

interface State {
  trail: Trail;
  at: [number, number];
  seconds: number;
}

export default defineNode({
  id: 'pointer-trail',
  title: 'Pointer Trail',
  category: 'web',
  description:
    'The pointer of a web page as a small map: where it has been, fading, and which way it moved. Wire it into a Push map to push smoke and particles. In the editor a gentle made-up stroke draws it.',
  keywords: ['mouse', 'pointer', 'touch', 'wake', 'push', 'force', 'interactive', 'trail', 'velocity', 'web', 'page'],
  guide: {
    does: 'Draws where the pointer has been as a push map for smoke and particles.',
    steps: [
      'Add it. A gentle made-up stroke moves by itself in the editor.',
      'Wire Push map into the Push map of Cloud Tunnel or Depth Flight.',
      'Raise Size or Strength if the push is hard to see.',
    ],
    seeAlso: ['page-input', 'cloud-tunnel', 'depth-flight'],
  },
  inputs: {},
  outputs: { map: { type: 'image', label: 'Push map' } },
  keepsState: true,
  keepsStateAcrossLoop: true,
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    size: { type: 'number', default: 0.11, min: 0.03, max: 0.4, step: 0.005, label: 'Size', hint: 'Part of the picture height.' },
    strength: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Strength' },
    fade: { type: 'number', default: 0.3, min: 0.05, max: 4, step: 0.05, label: 'Fade speed', hint: 'How fast the mark goes away.' },
  },
  summary: (p) => `size ${p.size}`,
  render(ctx) {
    const p = ctx.params;
    const read = pageSignal(ctx.host, ctx.time.seconds);
    const o = { radius: p.size, strength: p.strength, speed: p.fade, aspect: read('aspect') > 0 ? read('aspect') : ctx.canvas.width / ctx.canvas.height };
    let trail: Trail;
    let state: State | null = null;
    if (read('present') > 0.5) {
      const last = ctx.lastState<State>()?.state ?? null;
      const at: [number, number] = [read('pointerX') * 0.5 + 0.5, read('pointerY') * 0.5 + 0.5];
      trail = last ? copyTrail(last.trail) : emptyTrail();
      // (a page's clock may wrap with the loop: then one frame's time passes)
      const dt = last ? (ctx.time.seconds > last.seconds ? Math.min(0.1, ctx.time.seconds - last.seconds) : 1 / 60) : 1 / 60;
      stroke(trail, last?.at ?? at, at, dt, { ...o, press: read('press') });
      state = { trail, at, seconds: ctx.time.seconds };
    } else trail = madeUpTrail(ctx.time.phase, ctx.time.loopSeconds, o);
    const map = ctx.gpu.upload(trailBytes(trail), TRAIL_SIZE, TRAIL_SIZE, ctx.unitFor(TRAIL_SIZE, TRAIL_SIZE), false);
    return state ? { map, state } : { map };
  },
});
