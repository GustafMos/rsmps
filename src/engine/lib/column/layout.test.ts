import { describe, expect, it } from 'vitest';
import { askSide, columnCards, columnGroups, nearest, placeBox, type ColumnInput } from './layout';

const base: ColumnInput = { W: 1440, H: 900, counts: [3, 3, 3], position: 0, open: 0, spacing: 1.25, drift: 0.35, size: 1, tallShape: '4:5', mirror: true, loop: true, pointerX: 0, pointerY: 0, margin: 40 };
const cards = (over: Partial<ColumnInput> = {}) => columnCards({ ...base, ...over });

describe('Picture Column layout', () => {
  it('at a whole position only that group stands in the picture, inside it', () => {
    for (const [W, H] of [[1440, 900], [390, 844]]) {
      for (const position of [0, 1, 2]) {
        const list = cards({ W, H, position, margin: 0 });
        expect(list.map((c) => c.group)).toEqual([position, position, position]);
        for (const c of list) expect(c.x >= -1e-6 && c.x + c.w <= W + 1e-6 && c.y >= 0 && c.y + c.h <= H).toBe(true);
      }
    }
  });

  it('a tall screen: the big one edge to edge in the chosen shape, its top 8 % down, no fourth', () => {
    const big = placeBox(390, 844, 0, 1, '4:5', false)!;
    expect([big.x, big.w, big.w / big.h, big.y]).toEqual([0, 390, 0.8, 0.08 * 844]);
    expect(placeBox(390, 844, 0, 1, '1:1', false)!.h).toBe(390);
    expect(placeBox(390, 844, 3, 1, '4:5', false)).toBeNull();
    expect(cards({ W: 390, H: 844, counts: [4] , loop: false }).length).toBe(3);
    expect(cards({ counts: [4], loop: false }).length).toBe(4);
  });

  it('mirrors every other group, and fewer pictures make fewer places', () => {
    const a = placeBox(1440, 900, 1, 1, '4:5', false)!;
    const b = placeBox(1440, 900, 1, 1, '4:5', true)!;
    expect(a.x + a.w / 2 + b.x + b.w / 2).toBeCloseTo(1440);
    expect(cards({ counts: [1, 3], position: 0, loop: false })).toHaveLength(1);
  });

  it('wraps without a seam; without Loop it ends', () => {
    expect(cards({ position: 3 })).toEqual(cards({ position: 0 }).map((c) => ({ ...c, turn: 1, group: c.group })).map((c) => ({ ...c, group: 0 })));
    expect(cards({ position: -1 })[0].group).toBe(2);
    expect(cards({ position: -1, loop: false })).toEqual([]);
    expect(nearest(3.2, 3, true)).toEqual({ group: 0, turn: 1 });
    expect(nearest(7, 3, false)).toEqual({ group: 2, turn: 0 });
  });

  it('small pictures drift while scrolling and not at rest; open fades and lifts', () => {
    expect(cards({ drift: 0 })).toEqual(cards({ drift: 1 }));
    const at = (drift: number, slot: number) => cards({ position: 0.3, drift }).find((c) => c.group === 0 && c.slot === slot)!.y;
    expect(at(0.35, 0)).toBe(at(0, 0));
    expect(at(0.35, 2)).toBeLessThan(at(0, 2));
    const half = cards({ open: 0.5 });
    expect(half[0].alpha).toBe(0.5);
    expect(cards()[0].y - half[0].y).toBeCloseTo(0.06 * 900);
    expect(cards({ open: 1 })).toEqual([]);
  });

  it('an upright big picture stands upright on a wide screen, and changes nothing on a phone', () => {
    const wide = placeBox(1440, 900, 0, 1, '4:5', false, 0.75)!;
    expect(wide.w / wide.h).toBeCloseTo(0.75);
    expect(wide.y >= 0 && wide.y + wide.h <= 900).toBe(true);
    expect(placeBox(1440, 900, 0, 1, '4:5', false, 1.5)).toEqual(placeBox(1440, 900, 0, 1, '4:5', false));
    expect(placeBox(390, 844, 0, 1, '4:5', false, 0.75)).toEqual(placeBox(390, 844, 0, 1, '4:5', false));
  });

  it('groups a project with its stills, never a picture twice', () => {
    const g = columnGroups(['a', 'b', 'c'], ['a1', 'a2', 'a3', 'c1'], '3 0 1', 3);
    expect(g.map((x) => x.ids)).toEqual([['a', 'a1', 'a2'], ['b'], ['c', 'c1']]);
    expect(g.map((x) => x.points)).toEqual([[0, 3, 4], [1], [2, 6]]);
    expect(columnGroups(['a'], ['a1'], '1', 1)[0].ids).toEqual(['a']);
  });

  it('asks for files as large as they are drawn, cropped', () => {
    expect(askSide(892, 502, 16 / 9)).toBe(1024);
    // a wide picture in a 4:5 place needs far more than the place is wide
    expect(askSide(780, 975, 1.6)).toBe(1600);
    expect(askSide(100, 125, 0.8)).toBe(256);
  });
});
