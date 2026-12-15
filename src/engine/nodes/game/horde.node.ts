import { defineNode } from '../../define';
import { enemiesOf, makeCrowd, stepHorde, type HordeState } from '../../lib/horde';

/**
 * Horde: the enemies. They come in from the edge of the view on every side, walk at the target and push each other apart.
 * More arrive every wave. What the weapon did last frame comes in as Hits (a crowd of damages by enemy id).
 */
export default defineNode({
  id: 'horde',
  title: 'Horde',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'A swarm of enemies that walks at your hero from every side, more every wave. They get hurt by the Hits you wire in, and when one falls it shows up in Fallen so a Gem Drops can leave a gem. Tougher kinds join in later waves.',
  guide: {
    does: 'Makes the swarm: it spawns just outside the screen, chases your hero, and grows wave after wave.',
    steps: [
      'Wire the Walker\'s Position into Chase this.',
      'Wire Enemies into an Auto Attack and a Draw Arena. Wire Touching into a Health\'s Damage.',
      'Wire the Auto Attack\'s Hits through a From last frame (Crowd) into Hits, so your weapon can hurt them.',
    ],
    needs: [{ input: 'target', hint: 'Wire the Walker\'s Position: who they chase.' }],
    seeAlso: ['arena-walker', 'auto-attack', 'health', 'gem-drops', 'arena-view', 'last-frame'],
  },
  keywords: ['horde', 'enemies', 'swarm', 'waves', 'zombies', 'monsters', 'survive', 'game', 'spawn', 'crowd', 'chase'],
  inputs: {
    target: { type: 'vector', label: 'Chase this', hint: 'The Walker\'s Position: where they walk to.' },
    hits: { type: 'crowd', label: 'Hits', hint: 'The damage your weapon did (an Auto Attack\'s Hits, through From last frame set to Crowd).' },
    pause: { type: 'number', label: 'Freeze', hint: 'Everything stops while this is above 0. Wire a Health\'s Dead through From last frame.' },
  },
  outputs: {
    enemies: { type: 'crowd', label: 'Enemies', hint: 'All the enemies and where they are. Wire into an Auto Attack and a Draw Arena.' },
    touching: { type: 'number', label: 'Touching', hint: 'How many enemies are touching the hero right now. Wire into a Health\'s Damage.' },
    fallen: { type: 'crowd', label: 'Fallen', hint: 'Enemies that fell this frame. Wire into a Gem Drops to leave gems.' },
    defeated: { type: 'number', label: 'Defeated', hint: 'How many enemies have fallen so far.' },
    wave: { type: 'number', label: 'Wave', hint: 'Which wave it is: 1, 2, 3 and so on.' },
  },
  params: {
    start: { type: 'number', default: 16, min: 1, max: 100, step: 1, integer: true, label: 'Start with', hint: 'How many enemies are there at the start.' },
    growth: { type: 'number', default: 8, min: 0, max: 50, step: 1, label: 'More each wave', hint: 'How many more enemies each new wave brings (a little more as waves go on).' },
    waveLength: { type: 'number', default: 14, min: 3, max: 120, step: 1, unit: 's', label: 'Seconds per wave', hint: 'How long a wave lasts.' },
    speed: { type: 'number', default: 2.6, min: 0.5, max: 8, step: 0.1, label: 'Enemy speed', hint: 'How fast the usual enemy walks, in steps per second. Your hero walks at 6.' },
    toughness: { type: 'number', default: 1, min: 0.2, max: 10, step: 0.1, label: 'Toughness', hint: 'How much it takes to bring one down. 2 means twice as much.' },
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number, another swarm.' },
    cap: { type: 'number', default: 300, min: 20, max: 300, step: 10, integer: true, label: 'Most at once', group: 'Advanced', hint: 'No more than this many enemies at one time (keeps the game fast).' },
    spawnDistance: { type: 'number', default: 17, min: 8, max: 40, step: 1, label: 'Come in from', group: 'Advanced', hint: 'How far from the hero they appear, in steps. Past the edge of the screen.' },
  },
  summary: (p, wired) => (wired?.has('target') ? `${p.start} to start, +${p.growth} each wave of ${p.waveLength} s${wired.has('hits') ? '' : ' · no weapon wired in yet'}` : 'nobody to chase: wire a Walker\'s Position'),
  render(ctx) {
    const p = ctx.params;
    const t = ctx.in.target ?? [0, 0, 0];
    const last = ctx.lastState<HordeState>();
    const dt = last ? (ctx.time.frame - last.frame) / ctx.time.fps : 0;
    const r = stepHorde(
      last && Array.isArray(last.state.x) ? last.state : null,
      t[0],
      t[1],
      ctx.in.hits ?? null,
      (ctx.in.pause ?? 0) > 0.5,
      { start: p.start, growth: p.growth, waveLength: p.waveLength, speed: p.speed, toughness: p.toughness, seed: p.seed, cap: p.cap, spawnDistance: p.spawnDistance },
      dt,
    );
    const f = r.fallen;
    return {
      enemies: enemiesOf(r.state),
      touching: r.touching,
      fallen: makeCrowd(f.x, f.y, f.x.map(() => 0), f.k, f.id, 'f'),
      defeated: r.state.defeated,
      wave: r.wave,
      state: r.state,
    };
  },
});
