import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { registerBuiltins } from '../../engine/nodes';
import { addableHere, fold, scoreNode, showSdfSearchHint } from './addMenuSearch';

const def = (id: string, title: string, description = 'does a thing', keywords: string[] = []) => ({ id, title, description, keywords });
const rank = (defs: ReturnType<typeof def>[], q: string) => {
  const tokens = fold(q).split(/\s+/).filter(Boolean);
  return defs
    .map((d) => ({ d, s: scoreNode(d, tokens) }))
    .filter((r) => r.s > 0)
    .sort((a, b) => b.s - a.s || a.d.title.localeCompare(b.d.title))
    .map((r) => r.d.title);
};

describe('add menu search ranking', () => {
  const defs = [
    def('color-cycle', 'Color Cycle'),
    def('film-stock', 'Film Stock'),
    def('tint', 'Tint', 'Changes the color of the picture'),
    def('color', 'Color'),
    def('recolor', 'Recolor Mask'),
  ];
  it('puts the exact title first', () => {
    expect(rank(defs, 'color')[0]).toBe('Color');
    expect(rank(defs, 'Colour')[0]).toBe('Color');
  });
  it('title prefix beats title contains', () => {
    expect(rank(defs, 'color').indexOf('Color Cycle')).toBeLessThan(rank(defs, 'color').indexOf('Recolor Mask'));
  });
  it('whole-query prefix beats words that are merely contained', () => {
    const list = [def('a', 'Cycle Color'), def('b', 'Color Cycle')];
    expect(rank(list, 'color cycle')[0]).toBe('Color Cycle');
  });
  it('a word start beats a mid-word match', () => {
    const list = [def('a', 'Unstocked'), def('b', 'Film Stock')];
    expect(rank(list, 'stock')[0]).toBe('Film Stock');
  });
  it('title beats description', () => {
    expect(rank(defs, 'color').indexOf('Recolor Mask')).toBeLessThan(rank(defs, 'color').indexOf('Tint'));
  });
});

describe('SDF search hint', () => {
  it('shows only when nothing else matched but an SDF node did', () => {
    expect(showSdfSearchHint(0, 0, true)).toBe(true);
    expect(showSdfSearchHint(3, 0, true)).toBe(false);
    expect(showSdfSearchHint(0, 1, true)).toBe(false);
    expect(showSdfSearchHint(0, 0, false)).toBe(false);
  });
});

describe('game nodes in the Add menu', () => {
  const pickups = { category: 'game' as const };
  const blur = { category: 'filter' as const };
  it('hides game nodes on a normal tab', () => {
    expect(addableHere(pickups, false, { showGameNodes: false })).toBe(false);
    expect(addableHere(pickups, false, {})).toBe(false);
    expect(addableHere(blur, false, {})).toBe(true);
  });
  it('shows them on a game tab', () => expect(addableHere(pickups, true, {})).toBe(true));
  it('shows them when the project setting is on', () => expect(addableHere(pickups, false, { showGameNodes: true })).toBe(true));
});

describe('plain words find pro-named nodes', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const all = registry.list();
  const find = (q: string) => {
    const tokens = fold(q).split(/\s+/).filter(Boolean);
    return all
      .map((d) => ({ d, s: scoreNode(d, tokens) }))
      .filter((r) => r.s > 0)
      .sort((a, b) => b.s - a.s || a.d.title.localeCompare(b.d.title))
      .map((r) => r.d.title);
  };
  it.each([
    ['pick a color range', 'HSL Qualifier'],
    ['look file', 'LUT'],
    ['color crush', 'Bit Crush'],
    ['picture math', 'Image Math'],
    ['compare pictures', 'Image Compare'],
    ['match colors', 'Color Match'],
    ['fit to the loop', 'Loop Sync'],
    ['audio echo', 'Delay'],
    ['tone generator', 'Oscillator'],
    ['sound to numbers', 'Envelope Follower'],
    ['film stock', 'Film Emulation'],
    ['terrain to 3d model', 'Terrain to Mesh'],
    ['noise displace', 'Turbulent Displace'],
    ['displace by map', 'Displace'],
    ['specks dropouts', 'Dust & Scratches'],
    ['picture to splats', 'Image to Splats'],
    ['picture on surface', 'Decal'],
    ['sprite sheet in', 'Sprite Sheet'],
    ['similar color', 'Color Range'],
    ['key luma', 'Luma Key'],
    ['random number', 'Random'],
    ['make seamless', 'Make Tileable'],
    ['copy from nearby', 'Attribute Transfer'],
    ['scene output', 'SDF Render'],
    ['picture formula', 'Image Expression'],
    ['chiptune', 'Chip Synth'],
    ['smooth terrain', 'Terrain Smooth'],
    ['frame echo', 'Echo'],
    ['retime', 'Time Remap'],
    ['droste spiral', 'Droste'],
    ['keyboard', 'MIDI Keyboard'],
    ['grow shrink mask', 'Dilate / Erode'],
  ])('"%s" finds %s in the first three', (q, title) => {
    expect(find(q).slice(0, 3)).toContain(title);
  });
});
