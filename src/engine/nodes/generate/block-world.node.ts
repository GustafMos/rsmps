import { defineNode } from '../../define';
import { applyEdits, makeWorld, stepWorld, type WorldLook, type WorldState } from '../../lib/block-world';

/**
 * Voxel World: the blocks of a 2D dig-and-build world. The generated part is a pure function of the settings; what the player digs and
 * builds is kept between frames (`keepsState`, only the changes are stored). It acts at the cell wired into Dig at / Build at while Dig /
 * Build is 1; a Platformer's Aim says which cell that is, through a From last frame (the Platformer needs the blocks, so the loop is closed there).
 */
export default defineNode({
  id: 'block-world',
  title: 'Voxel World',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'A world of blocks to dig and build in: grass hills, dirt, stone, caves and shiny crystals, different for every Seed. Send it to a Platformer (to walk on it) and a Draw Blocks (to see it). It remembers every block you dig or place while the game plays.',
  guide: {
    does: 'Makes the world of blocks for a dig-and-build game, and changes it when you dig or build.',
    steps: [
      'Pick a Seed: every number is a different world. Wire Blocks into a Platformer and into a Draw Blocks.',
      'To dig and build, wire a Controller\'s Button B into Dig and Button C into Build.',
      'Wire the Platformer\'s Aim (through a From last frame set to Position) into both Dig at and Build at. Dig breaks that block, Build puts one there if it is empty.',
    ],
    needs: [{ input: 'digAt', hint: 'Wire the block to dig (a Platformer\'s Aim, through From last frame).' }],
    seeAlso: ['platformer', 'blocks-view', 'last-frame', 'game-controller'],
  },
  keywords: ['block', 'blocks', 'world', 'dig', 'build', 'mine', 'crystal', 'sandbox', 'voxel', 'side', 'scroller', 'platformer', 'game', 'terrain', 'cave', 'Block World'],
  inputs: {
    digAt: { type: 'vector', label: 'Dig at', hint: 'The block to dig: its column and row. Wire a Platformer\'s Aim through a From last frame.' },
    buildAt: { type: 'vector', label: 'Build at', hint: 'Where to put a block when Build is 1. Usually the same wire as Dig at.' },
    dig: { type: 'number', label: 'Dig', hint: '1 while the dig button is held (a Controller\'s Button B).' },
    build: { type: 'number', label: 'Build', hint: '1 while the build button is held (a Controller\'s Button C).' },
  },
  outputs: {
    blocks: { type: 'blocks', label: 'Blocks', hint: 'The world. Wire into a Platformer and a Draw Blocks.' },
    collected: { type: 'number', label: 'Crystals', hint: 'How many crystals you have dug up.' },
  },
  params: {
    seed: { type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', hint: 'Another number, another world.' },
    caves: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.05, label: 'Cave amount', hint: 'How many caves there are under the ground.' },
    crystals: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.05, label: 'Crystal amount', hint: 'How many shiny crystals are hidden in the stone.' },
    grass: { type: 'color', default: [0.5, 0.93, 0.32, 1], label: 'Grass', group: 'Colors' },
    dirt: { type: 'color', default: [0.8, 0.38, 0.26, 1], label: 'Dirt', group: 'Colors' },
    stone: { type: 'color', default: [0.36, 0.31, 0.55, 1], label: 'Stone', group: 'Colors' },
    crystal: { type: 'color', default: [0.2, 1, 0.88, 1], label: 'Crystal', group: 'Colors' },
    built: { type: 'color', default: [1, 0.74, 0.28, 1], label: 'Built blocks', group: 'Colors' },
    back: { type: 'color', default: [0.15, 0.09, 0.24, 1], label: 'Tunnel wall', group: 'Colors', hint: 'The dark wall seen behind caves and holes.' },
  },
  summary: (p, wired) => {
    const base = `world ${p.seed}`;
    if (!wired?.has('digAt') && !wired?.has('dig')) return `${base} · nothing wired in to dig yet: wire Dig and Dig at`;
    if (wired.has('digAt') !== wired.has('dig')) return `${base} · digging needs both Dig and Dig at`;
    return `${base} · ${wired.has('build') && wired.has('buildAt') ? 'dig and build' : 'dig only'}`;
  },
  render(ctx) {
    const p = ctx.params;
    const look: WorldLook = { grass: [...p.grass], dirt: [...p.dirt], stone: [...p.stone], crystal: [...p.crystal], built: [...p.built], bedrock: [0.1, 0.07, 0.18, 1], back: [...p.back] };
    const base = makeWorld(p.seed, { caves: p.caves, crystals: p.crystals });
    const last = ctx.lastState<WorldState>();
    const st = stepWorld(last ? last.state : null, base, {
      digAt: ctx.in.digAt,
      buildAt: ctx.in.buildAt,
      dig: ctx.in.dig ?? 0,
      build: ctx.in.build ?? 0,
      seconds: ctx.time.seconds,
    });
    const blocks = applyEdits(base, st.edits, st.version, `${p.seed}|${p.caves}|${p.crystals}`, look, st.sum);
    return { blocks, collected: st.collected, state: st };
  },
});
