import { defineNode } from '../../define';
import { startWalker, stepWalker, type WalkerState } from '../../lib/horde';

/**
 * Walker: the hero of a top-down game. Walks where the stick points, eases in and out, and stays inside a round arena.
 * Position is (x, y, arena size): the third number tells Draw Arena where the edge is, so the edge is drawn without a second wire.
 */
export default defineNode({
  id: 'arena-walker',
  title: 'Arena Walker',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'A hero that walks around a big open field, seen from above. Wire a Controller into it and it moves where the stick points. It stops at the edge of the field. Its Position tells Horde where to chase and Draw Arena where to look.',
  guide: {
    does: 'Moves your hero around a top-down field with the stick or arrow keys.',
    steps: [
      'Wire a Controller\'s Steer into Left / right and its Gas into Up / down.',
      'Wire Position into a Horde (Chase this), an Auto Attack (From) and a Draw Arena (Hero).',
      'To make the hero stop when the game is over, wire a Health\'s Dead through a From last frame into Slow down.',
    ],
    needs: [
      { input: 'x', hint: 'Wire a Controller\'s Steer: left and right.' },
      { input: 'y', hint: 'Wire a Controller\'s Gas: up and down.' },
    ],
    seeAlso: ['game-controller', 'horde', 'arena-view', 'health'],
  },
  keywords: ['walker', 'hero', 'player', 'walk', 'top', 'down', 'survivor', 'move', 'game', 'character', 'arena'],
  inputs: {
    x: { type: 'number', label: 'Left / right', hint: 'Left is -1, right is 1. A Controller\'s Steer.' },
    y: { type: 'number', label: 'Up / down', hint: 'Down is -1, up is 1. A Controller\'s Gas.' },
    slow: { type: 'number', label: 'Slow down', hint: '0 is full speed, 1 stops the hero. Wire a Health\'s Dead (through From last frame) to freeze the hero at game over.' },
  },
  outputs: {
    position: { type: 'vector', label: 'Position', hint: 'Where the hero is (x, y, and the field size as the third number), in steps.' },
    facing: { type: 'number', label: 'Facing', hint: 'The way the hero looks, in degrees (0 is right, 90 is up).', visibleIf: (p) => p.advOut === true },
  },
  params: {
    speed: { type: 'number', default: 6, min: 1, max: 20, step: 0.5, label: 'Speed', hint: 'How fast the hero walks, in steps per second.' },
    arena: { type: 'number', default: 60, min: 10, max: 300, step: 5, label: 'Field size', hint: 'How far from the middle the hero can walk, in steps.' },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows Facing on the node.' },
  },
  summary: (p, wired) => {
    const miss = ['x', 'y'].filter((k) => !wired?.has(k));
    return miss.length ? 'not controlled yet: wire a Controller\'s Steer and Gas' : `walks at ${p.speed} steps a second`;
  },
  render(ctx) {
    const p = ctx.params;
    const last = ctx.lastState<WalkerState>();
    const dt = last ? (ctx.time.frame - last.frame) / ctx.time.fps : 0;
    const prev = last && Number.isFinite(last.state.x) ? last.state : startWalker();
    const w = stepWalker(prev, ctx.in.x ?? 0, ctx.in.y ?? 0, ctx.in.slow ?? 0, { speed: p.speed, arena: p.arena }, dt);
    return { position: [w.x, w.y, p.arena], facing: w.face, state: w };
  },
});
