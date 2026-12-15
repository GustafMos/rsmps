import { defineNode } from '../../define';
import { stepHealth, type HealthState } from '../../lib/horde';

/** Health: a bar that drains while something hurts you and ends the game at zero. */
export default defineNode({
  id: 'health',
  title: 'Health',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'Your hero\'s health. It drains while enemies touch you and the game is over when it is empty. Wire the Horde\'s Touching into Damage. Dead turns to 1 at the end: send it through a From last frame to freeze the hero and the swarm.',
  guide: {
    does: 'Keeps your hero\'s health and says when the game is over.',
    steps: [
      'Wire the Horde\'s Touching into Damage.',
      'Wire Left (0..1) into a Draw Arena\'s Health to show a bar under the hero.',
      'Wire Dead through a From last frame into the Walker\'s Slow down and the Horde\'s Freeze, and show a "Game over" text with it.',
    ],
    needs: [{ input: 'damage', hint: 'Wire the Horde\'s Touching: the more enemies touch, the faster it drains.' }],
    seeAlso: ['horde', 'arena-walker', 'game-timer', 'last-frame'],
  },
  keywords: ['health', 'hp', 'life', 'lives', 'damage', 'dead', 'game over', 'game', 'bar'],
  inputs: {
    damage: { type: 'number', label: 'Damage', hint: 'How hurt you are right now: each 1 drains a few health every second. The Horde\'s Touching.' },
    heal: { type: 'number', label: 'Heal', hint: 'Health given back each second while this is above 0.' },
  },
  outputs: {
    health: { type: 'number', label: 'Health', hint: 'What is left, from 0 up to the most.' },
    left: { type: 'number', label: 'Left (0..1)', hint: 'How full the bar is: 1 is full, 0 is empty. Wire into a Draw Arena\'s Health.' },
    dead: { type: 'number', label: 'Dead', hint: '0 while alive, 1 once health ran out. Stays 1 until you stop the game.' },
  },
  params: {
    max: { type: 'number', default: 100, min: 1, max: 1000, step: 1, label: 'Most health', hint: 'How much health you start with.' },
    perSecond: { type: 'number', default: 6, min: 0.1, max: 200, step: 0.5, label: 'Hurt per second', hint: 'Health lost every second for each enemy touching you.' },
  },
  summary: (p, wired) => (wired?.has('damage') ? `${p.max} health, loses ${p.perSecond} a second for each touching` : 'nothing hurts you yet: wire the Horde\'s Touching into Damage'),
  render(ctx) {
    const p = ctx.params;
    const last = ctx.lastState<HealthState>();
    const dt = last ? (ctx.time.frame - last.frame) / ctx.time.fps : 0;
    const h = stepHealth(last && typeof last.state.hp === 'number' ? last.state : null, ctx.in.damage ?? 0, ctx.in.heal ?? 0, { max: p.max, perSecond: p.perSecond }, dt);
    return { health: h.hp, left: h.hp / Math.max(1, p.max), dead: h.dead ? 1 : 0, state: h };
  },
});
