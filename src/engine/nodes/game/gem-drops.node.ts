import { defineNode } from '../../define';
import { gemsOf, stepGems, type GemState } from '../../lib/horde';

/** Gem Drops: every enemy that falls leaves a gem. Walk near and they fly to you. */
export default defineNode({
  id: 'gem-drops',
  title: 'Gem Drops',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'Leaves a glowing gem where each enemy falls. Walk close and the gems fly to you. Gems counts how many you have collected: show it on screen or wire it into an Auto Attack\'s Power-up to get stronger.',
  guide: {
    does: 'Drops gems from fallen enemies and lets your hero pick them up by walking near.',
    steps: [
      'Wire the Horde\'s Fallen into Fallen and the Walker\'s Position into Hero.',
      'Wire Gems into a Draw Arena so you can see them.',
      'Wire Collected into a Score Text, or into an Auto Attack\'s Power-up to get stronger.',
    ],
    needs: [
      { input: 'fallen', hint: 'Wire the Horde\'s Fallen.' },
      { input: 'hero', hint: 'Wire the Walker\'s Position: who picks them up.' },
    ],
    seeAlso: ['horde', 'arena-walker', 'auto-attack', 'arena-view'],
  },
  keywords: ['gems', 'drops', 'loot', 'collect', 'pickup', 'xp', 'experience', 'game', 'survivor'],
  inputs: {
    fallen: { type: 'crowd', label: 'Fallen', hint: 'The Horde\'s Fallen.' },
    hero: { type: 'vector', label: 'Hero', hint: 'The Walker\'s Position.' },
  },
  outputs: {
    gems: { type: 'crowd', label: 'Gems', hint: 'The gems lying around. Wire into a Draw Arena.' },
    collected: { type: 'number', label: 'Collected', hint: 'How many gems you have picked up (bigger enemies leave more).' },
  },
  params: {
    pull: { type: 'number', default: 4.5, min: 0.5, max: 20, step: 0.5, label: 'Pull in from', hint: 'How close you need to be for gems to fly to you, in steps.' },
    max: { type: 'number', default: 150, min: 10, max: 300, step: 10, integer: true, label: 'Most on the ground', group: 'Advanced', hint: 'More than this and the oldest fade away.' },
  },
  summary: (p, wired) => (wired?.has('fallen') && wired.has('hero') ? `a gem from each fallen enemy · pulled in from ${p.pull} steps` : 'nothing to drop yet: wire the Horde\'s Fallen and the Walker\'s Position'),
  render(ctx) {
    const p = ctx.params;
    const hero = ctx.in.hero ?? [0, 0, 0];
    const last = ctx.lastState<GemState>();
    const dt = last ? (ctx.time.frame - last.frame) / ctx.time.fps : 0;
    const g = stepGems(last && Array.isArray(last.state.x) ? last.state : null, hero[0], hero[1], ctx.in.fallen ?? null, { pull: p.pull, max: p.max }, dt);
    return { gems: gemsOf(g), collected: g.total, state: g };
  },
});
