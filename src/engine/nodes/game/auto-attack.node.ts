import { defineNode } from '../../define';
import { emptyCrowd, startAttack, stepAttack, type AttackState, type AttackStyle } from '../../lib/horde';

/**
 * Auto Attack: the weapon. It needs no button: it fires by itself at the enemies around the hero.
 * Hits (damage by enemy id) goes to the Horde through a From last frame (Crowd), which is what closes the loop; Shots is what Draw Arena draws.
 */
export default defineNode({
  id: 'auto-attack',
  title: 'Auto Attack',
  category: 'game',
  keepsState: true,
  description:
    'Your weapon. It attacks by itself, nothing to press. Pick blades that spin around you, shots at the nearest enemies, or a ring that pulses outward. Collecting gems makes it stronger when you wire Gems into Power-up.',
  guide: {
    does: 'Hurts the enemies near your hero, all the time, with no button.',
    steps: [
      'Wire the Walker\'s Position into From and the Horde\'s Enemies into Enemies.',
      'Wire Hits through a From last frame (set to Crowd) into the Horde\'s Hits. Wire Shots into a Draw Arena\'s Weapon.',
      'Pick a Weapon style. Wire a Gem Drops\' Gems into Power-up to get stronger as you collect.',
    ],
    needs: [
      { input: 'from', hint: 'Wire the Walker\'s Position: where it attacks from.' },
      { input: 'enemies', hint: 'Wire the Horde\'s Enemies: who it attacks.' },
    ],
    seeAlso: ['horde', 'arena-walker', 'arena-view', 'gem-drops', 'last-frame'],
  },
  keywords: ['weapon', 'attack', 'auto', 'blades', 'shots', 'pulse', 'damage', 'game', 'survivor', 'fire'],
  inputs: {
    from: { type: 'vector', label: 'From', hint: 'The Walker\'s Position.' },
    enemies: { type: 'crowd', label: 'Enemies', hint: 'The Horde\'s Enemies.' },
    power: { type: 'number', label: 'Power-up', hint: 'Makes the weapon stronger the higher it is (16 gems make it twice as strong). Wire a Gem Drops\' Gems.' },
  },
  outputs: {
    hits: { type: 'crowd', label: 'Hits', hint: 'The damage done this frame. Send it through From last frame (Crowd) into the Horde\'s Hits.' },
    shots: { type: 'crowd', label: 'Shots', hint: 'What to draw. Wire into a Draw Arena\'s Weapon.' },
  },
  params: {
    style: {
      type: 'enum',
      default: 'blades',
      label: 'Weapon style',
      options: [
        { value: 'blades', label: 'Spinning blades around you' },
        { value: 'shots', label: 'Shots at the nearest enemies' },
        { value: 'pulse', label: 'Pulse ring' },
      ],
    },
    damage: { type: 'number', default: 7, min: 1, max: 100, step: 1, label: 'Damage', hint: 'How hard each hit is. A usual enemy has 10.' },
    rate: { type: 'number', default: 2.5, min: 0.2, max: 12, step: 0.1, label: 'Speed', hint: 'Hits per second (blades), shots per second, or pulses per second.' },
    range: { type: 'number', default: 6, min: 2, max: 20, step: 0.5, label: 'Reach', hint: 'How far it reaches, in steps. Blades stay close, shots go further.' },
    count: { type: 'number', default: 3, min: 1, max: 8, step: 1, integer: true, label: 'How many', hint: 'Blades around you, or enemies hit by each volley. Not used by the pulse ring.', visibleIf: (p) => p.style !== 'pulse' },
  },
  summary: (p, wired) => {
    if (!wired?.has('from') || !wired.has('enemies')) return 'nothing to attack: wire the Walker\'s Position and the Horde\'s Enemies';
    const what = p.style === 'blades' ? `${p.count} spinning blades` : p.style === 'shots' ? `${p.rate} volleys a second` : `a ring ${p.rate} times a second`;
    return `${what} · ${p.damage} damage`;
  },
  render(ctx) {
    const p = ctx.params;
    const from = ctx.in.from ?? [0, 0, 0];
    const last = ctx.lastState<AttackState>();
    const dt = last ? (ctx.time.frame - last.frame) / ctx.time.fps : 0;
    const prev = last && Array.isArray(last.state.tracers) ? last.state : startAttack();
    const r = stepAttack(prev, from[0], from[1], ctx.in.enemies ?? null, { style: p.style as AttackStyle, damage: p.damage, rate: p.rate, range: p.range, count: p.count, power: ctx.in.power ?? 0 }, dt);
    return { hits: ctx.in.enemies ? r.hits : emptyCrowd(), shots: r.shots, state: r.state };
  },
});
