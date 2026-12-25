import { defineNode } from '../../define';
import { pageSignal } from '../../lib/fall/page-signal';
import { MARKS, MARK_DOWN, MARK_DRAG, TRAIL_SIZE, copyTrail, emptyTrail, fade, madeUpTrail, stamp, stroke, trace, trailBytes, type Trail } from '../../lib/fall/trail';
import { markWake } from '../../lib/fall/quiet';
import { VISITOR_HINT } from '../../lib/visitor';

interface State {
  trail: Trail;
  at: [number, number];
  seconds: number;
  press: number;
  /** The press was still coming on: the same press is not stamped twice. */
  rising: boolean;
  taps: number;
  /** How many places of the finger's path have been drawn. */
  marks: number;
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
      'Raise Size or Strength if the push is hard to see. On a web page wire Page Input Visitor in for taps.',
    ],
    seeAlso: ['page-input', 'cloud-tunnel', 'depth-flight'],
  },
  visitor: { tap: 'taps', tapX: 'tapX', tapY: 'tapY' },
  inputs: { visitor: { type: 'visitor', label: 'Visitor', hint: VISITOR_HINT } },
  outputs: { map: { type: 'image', label: 'Push map' } },
  keepsState: true,
  keepsStateAcrossLoop: true,
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    size: { type: 'number', default: 0.11, min: 0.03, max: 0.4, step: 0.005, label: 'Size', hint: 'Part of the picture height.' },
    strength: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: 'Strength' },
    tap: { advanced: true, type: 'number', default: 0, min: 0, max: 1000000, softMax: 10, step: 1, integer: true, label: 'Taps', hint: 'Wire Page Input Taps: each time it counts up, a burst goes out at Tap X and Tap Y.' },
    tapX: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tap X', hint: 'Wire Page Input Tap X.' },
    tapY: { advanced: true, type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Tap Y', hint: 'Wire Page Input Tap Y.' },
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
      const at: [number, number] = [read('fingerX') * 0.5 + 0.5, read('fingerY') * 0.5 + 0.5];
      trail = last ? copyTrail(last.trail) : emptyTrail();
      // (a page's clock may wrap with the loop: then one frame's time passes)
      const dt = last ? (ctx.time.seconds > last.seconds ? Math.min(0.1, ctx.time.seconds - last.seconds) : 1 / 60) : 1 / 60;
      const press = read('press');
      const marks = read('marks');
      let rising = false;
      let end = at;
      if (marks > 0) {
        // the whole way since the last picture, place by place
        fade(trail, dt, p.fade);
        let from = last?.at ?? null;
        for (let i = Math.max(last?.marks ?? marks - 1, marks - MARKS); i < marks; i++) {
          const k = (i % MARKS) * 3;
          const to: [number, number] = [read(`mark:${k}`) * 0.5 + 0.5, read(`mark:${k + 1}`) * 0.5 + 0.5];
          const kind = read(`mark:${k + 2}`);
          // a press that begins lays a mark where it lands, and draws no line from where the finger was before
          if (kind === MARK_DOWN) stamp(trail, to[0], to[1], 0, 0, p.size * (0.15 / 0.11), 0.7 * p.strength, o.aspect);
          else if (from) trace(trail, from, to, { ...o, press: kind === MARK_DRAG ? 1 : 0 });
          from = to;
        }
        end = from ?? at;
      } else {
        // a press that begins lays a mark where it lands, and draws no line from where the finger was before
        rising = !!last && press > last.press + 0.01;
        const down = press > 0 && (!last || (rising && !last.rising));
        stroke(trail, down ? at : (last?.at ?? at), at, dt, { ...o, press });
        if (down) stamp(trail, at[0], at[1], 0, 0, p.size * (0.15 / 0.11), 0.7 * p.strength, o.aspect);
      }
      const taps = Number.isFinite(p.tap) ? p.tap : 0;
      if (last && taps > last.taps) stamp(trail, p.tapX * 0.5 + 0.5, p.tapY * 0.5 + 0.5, 0, 0, p.size * (0.34 / 0.11), 1.1 * p.strength, o.aspect);
      state = { trail, at: end, seconds: ctx.time.seconds, press, rising, taps, marks };
    } else trail = madeUpTrail(ctx.time.phase, ctx.time.loopSeconds, o);
    const map = ctx.gpu.upload(trailBytes(trail), TRAIL_SIZE, TRAIL_SIZE, ctx.unitFor(TRAIL_SIZE, TRAIL_SIZE), false);
    markWake(map, trail.wake.reduce((a, v) => Math.max(a, v), 0));
    return state ? { map, state } : { map };
  },
});
