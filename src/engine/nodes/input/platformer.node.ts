import { defineNode } from '../../define';
import { aimCell, spawnState, stepPlayer, type PlayerState } from '../../lib/platformer';

/**
 * Platformer: a character that walks, falls and jumps on a Block World. Keeps its own place and speed between frames (`keepsState`).
 * Units are cells, x to the right, y up; Position is the middle of the feet.
 */
export default defineNode({
  id: 'platformer',
  title: 'Platformer',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'A character that walks, falls and jumps on your Block World. Wire the Blocks, then Walk and Jump from a Controller. Its Position tells the camera where it is and its Aim says which block a dig or build would hit.',
  guide: {
    does: 'Makes a character that runs along the blocks, jumps, and falls when the ground is gone (or dug away).',
    steps: [
      'Wire a Block World\'s Blocks into this node.',
      'Wire a Controller\'s Steer into Walk and its Button A into Jump. Wire its Gas into Look so pointing the stick down aims below you.',
      'Wire Position into a Draw Blocks. To dig and build, send Aim through a From last frame (Position) into the Block World.',
    ],
    needs: [{ input: 'blocks', hint: 'Wire a Block World\'s Blocks: the ground to stand on.' }],
    seeAlso: ['block-world', 'blocks-view', 'game-controller', 'last-frame'],
  },
  keywords: ['platformer', 'character', 'player', 'walk', 'jump', 'run', 'side', 'scroller', 'game', 'gravity', 'physics', 'dig'],
  inputs: {
    blocks: { type: 'blocks', label: 'Blocks', hint: 'From a Block World: the ground to walk on.' },
    move: { type: 'number', label: 'Walk', hint: 'Left is -1, right is 1. A Controller\'s Steer.' },
    jump: { type: 'number', label: 'Jump', hint: 'A jump while this is 1. A Controller\'s Button A.' },
    look: { type: 'number', label: 'Look', hint: 'Down is -1, up is 1: aims below or above you. A Controller\'s Gas.' },
  },
  outputs: {
    position: { type: 'vector', label: 'Position', hint: 'Where the character stands (column, row, 0), in blocks. Wire into a Draw Blocks.' },
    aim: { type: 'vector', label: 'Aim', hint: 'The block a dig or build would hit now. Send it through From last frame (Position) into a Block World\'s Dig at and Build at.' },
    facing: { type: 'number', label: 'Facing', hint: '1 when facing right, -1 when facing left.', visibleIf: (p) => p.advOut === true },
    onGround: { type: 'number', label: 'On ground', hint: '1 while standing on something.', visibleIf: (p) => p.advOut === true },
  },
  params: {
    speed: { type: 'number', default: 7, min: 1, max: 30, step: 0.5, label: 'Speed', hint: 'How fast it walks, in blocks per second.' },
    jumpHeight: { type: 'number', default: 2.6, min: 0.5, max: 8, step: 0.1, label: 'Jump height', hint: 'How many blocks high a jump goes. Over 2 climbs a two-block wall.' },
    gravity: { type: 'number', default: 40, min: 5, max: 120, step: 1, label: 'Gravity', hint: 'How hard it falls. Lower is floaty.' },
    startColumn: { type: 'number', default: 128, min: 1, max: 254, step: 1, integer: true, label: 'Start column', hint: 'Where it appears, counted from the left edge of the world. It lands on the ground there.' },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows Facing and On ground on the node.' },
  },
  summary: (p, wired) => {
    if (!wired?.has('blocks')) return 'nothing to stand on: wire a Block World\'s Blocks';
    const miss = ['move', 'jump'].filter((k) => !wired.has(k));
    return miss.length ? `not controlled yet: wire ${miss.map((k) => (k === 'move' ? 'Walk' : 'Jump')).join(' and ')} from a Controller` : `walks at ${p.speed}, jumps ${p.jumpHeight} blocks high`;
  },
  render(ctx) {
    const p = ctx.params;
    const g = ctx.in.blocks;
    if (!g) return { position: [p.startColumn + 0.5, 0, 0], aim: [p.startColumn, 0, 0], facing: 1, onGround: 0 };
    const last = ctx.lastState<PlayerState>();
    const input = { move: ctx.in.move ?? 0, jump: ctx.in.jump ?? 0, look: ctx.in.look ?? 0 };
    let c: PlayerState;
    if (!last || !Number.isFinite(last.state.x) || last.state.y < -4) c = spawnState(g, p.startColumn);
    else c = stepPlayer(last.state, input, p, g, (ctx.time.frame - last.frame) / ctx.time.fps);
    const aim = aimCell(c, input.look, input.move, g);
    return {
      position: [c.x, c.y, 0],
      aim: [aim[0], aim[1], 0],
      facing: c.facing,
      onGround: c.ground ? 1 : 0,
      state: c,
    };
  },
});
