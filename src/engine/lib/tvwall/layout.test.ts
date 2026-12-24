import { expect, it } from 'vitest';
import { autoSets, framing, MAX_SETS, parseSets, placeSets } from './layout';
import { glassGeometry, KINDS, propsGeometry, tvGeometry } from './models';
import { picturesOf, plan, signFlicker } from './play';

const play = { loopSeconds: 30, position: 0, cut: 6, letters: 0, assets: 12, counts: [3], items: 4 };

it('every model and the props are finite triangles', () => {
  for (const data of [...KINDS.flatMap((k) => [tvGeometry(k, 0), tvGeometry(k, 1)]), propsGeometry(4.3, 1), glassGeometry(1, 0.7)]) {
    expect(data.length).toBeGreaterThan(0);
    expect(data.every(Number.isFinite)).toBe(true);
  }
});

it('reads the Sets text: rows, towers, letters and words; nonsense does not break it', () => {
  const blocks = parseSets('trin 1 M\nwide 2 c1 dx=0.2 lean=-0.1 side roll\n\nnope x\n\nstack 5 -0.3 -0.5\ncube 3');
  expect(blocks.map((b) => b.sets.length)).toEqual([2, 1, 1]);
  expect(blocks[0].sets[0]).toMatchObject({ m: 'trin', item: 0, letter: 'M' });
  expect(blocks[0].sets[1]).toMatchObject({ m: 'wide', item: 1, col: 1, dx: 0.2, lean: -0.1, side: true, roll: true });
  expect(blocks[1].sets[0]).toMatchObject({ m: 'trin', item: 2 });
  expect(blocks[2].stack).toEqual([5, -0.3, -0.5]);
  expect(parseSets('trin 1\n'.repeat(90))[0].sets.length).toBe(MAX_SETS);
});

it('the automatic piles stand on the floor and on each other, the same every time', () => {
  for (const tall of [false, true]) {
    const slots = placeSets(autoSets(tall, 9));
    expect(slots).toEqual(placeSets(autoSets(tall, 9)));
    expect(slots.length).toBeGreaterThan(20);
    expect(slots.every((s) => [s.x, s.y, s.z, s.ry].every(Number.isFinite) && s.y >= 0 && s.y < 8)).toBe(true);
    const f = framing(slots, tall);
    for (const s of slots.filter((s) => !s.stacked)) {
      expect(Math.abs(s.x) + s.w / 2).toBeLessThan(f.ww / 2 + 0.05);
      expect(s.y + s.h).toBeLessThan(f.cy + f.wh / 2);
    }
    expect(framing(slots, tall, '9 6 2').ww).toBe(9);
  }
});

it('pictures belong to items, cuts come round with the loop and letters tune in', () => {
  expect(picturesOf(2, { assets: 9, counts: [2, 3] })).toEqual({ from: 5, count: 2 });
  const slots = placeSets(parseSets('trin 1 A\nwide 2 B\ntrin 1'));
  const a = plan(slots, { ...play, phase: 0 });
  const b = plan(slots, { ...play, phase: 1 });
  expect(b.sets.map((s) => s.index)).toEqual(a.sets.map((s) => s.index));
  expect(a.sets[0].index).toBe(0);
  expect(plan(slots, { ...play, phase: 0.99999 }).sets.map((s) => s.tear > 0.5)).toEqual(a.sets.map((s) => s.tear > 0.5));
  expect(plan(placeSets(parseSets('trin 1\nwide 1')), { ...play, phase: 0 }).sets[1].index).not.toBe(0); // a second set of a project shows another picture
  const lettered = plan(slots, { ...play, phase: 0, letters: 0.1 });
  expect(lettered.sets.filter((s) => s.letter).length).toBe(2);
  expect(lettered.signLit).toBe(0);
  const later = plan(slots, { ...play, phase: 0.5, letters: 0.1 });
  expect(later.sets.filter((s) => s.letter).length).toBe(0);
  expect(later.signLit).toBe(1);
  expect(signFlicker(-1)).toBe(0);
});
