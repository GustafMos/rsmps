import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { addNode, connect, createGraph } from '../../engine/graph';
import { makeEllipse, makeLine, makeRect, sampleItems, type Item, type Matrix } from '../../engine/lib/drawing/model';
import { registerBuiltins } from '../../engine/nodes';
import { boxOf, sizePatch, turnPatch } from './box2d';
import { around, compose, constrain, draws, duplicate, hitItem, readDrawing, reorder, restyle, transformPicked, drawMatrix, drawTarget, gestureItem, invert, layerFrame, storedItem, type Brush } from './drawLogic';

const registry = new Registry();
registerBuiltins(registry);

function build() {
  let g = createGraph('t');
  const add = (type: string) => {
    const a = addNode(g, registry, type, { x: 0, y: 0 });
    g = a.graph;
    return a.node.id;
  };
  const d = add('draw');
  const s = add('stack');
  const o = add('image-out');
  const wire = (from: string, to: string, port: string) => (g = connect(g, registry, { node: from, port: 'image' }, { node: to, port }));
  return { d, s, o, wire, graph: () => g };
}

const at = (m: Matrix, x: number, y: number) => [m[0] * x + m[2] * y + m[4], m[1] * x + m[3] * y + m[5]];
const brush: Brush = { tool: 'pen', color: [1, 0, 0, 1], width: 20, fill: false, smooth: true };

describe('drawing on the picture', () => {
  it('is on when the selected Draw node is what the viewer shows', () => {
    const t = build();
    const on = (viewed: string | null, sel = [t.d]) => drawTarget(t.graph(), registry, [], sel, viewed)?.on;
    expect(on(t.d)).toBe(true);
    expect(on(t.s)).toBe(false);
    expect(on(null)).toBe(false);
    expect(on(t.d, [t.s])).toBeUndefined();
    t.wire(t.d, t.s, 'images');
    expect(drawTarget(t.graph(), registry, [], [t.d], t.s)).toMatchObject({ on: true, stack: t.s });
    expect(on(t.o)).toBe(false);
    t.wire(t.s, t.o, 'image');
    expect(on(t.o)).toBe(true);
    // inside a group the viewer knows nodes by their path
    expect(drawTarget(t.graph(), registry, ['g'], [t.d], `g/${t.d}`)?.on).toBe(true);
    expect(on(`g/${t.d}`)).toBe(false);
  });

  it('goes to drawing units and back through Position, Size and Rotation', () => {
    const m = drawMatrix({ x: 0.3, y: 0.6, scale: 2, rotation: 30 }, 1920, 1080);
    const back = invert(m)!;
    const [x, y] = at(back, ...(at(m, 0.2, -0.1) as [number, number]));
    expect(x).toBeCloseTo(0.2);
    expect(y).toBeCloseTo(-0.1);
    expect(invert(drawMatrix({ scale: 0 }, 1920, 1080))).toBeNull();
  });

  it('stores a stroke where it was drawn, its width divided by the Size', () => {
    const m = drawMatrix({ scale: 2, rotation: 90 }, 1920, 1080);
    const points = [{ x: 100, y: 100 }, { x: 200, y: 100 }, { x: 300, y: 100 }];
    const item = storedItem(gestureItem(points, brush, 'a')!, brush, invert(m)!, 1);
    expect(item.subs[0].p).toHaveLength(4); // the straight middle point went
    expect(item.width).toBeCloseTo(20 / 2160, 3);
    expect(at(m, item.subs[0].p[0], item.subs[0].p[1]).map(Math.round)).toEqual([100, 100]);
    expect(item.smooth).toBe(true);
  });

  it('makes dots, pressure, fills, erasers and shapes', () => {
    const one = [{ x: 5, y: 5 }];
    expect(gestureItem(one, brush, 'a')!.subs[0].p).toEqual([5, 5]);
    expect(gestureItem([{ x: 0, y: 0, w: 0.3 }], brush, 'a')!.subs[0].w).toEqual([0.3]);
    expect(gestureItem(one, { ...brush, tool: 'eraser' }, 'a')).toMatchObject({ erase: true, width: 20 });
    const three = [{ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 10, y: 10 }];
    expect(gestureItem(three, { ...brush, fill: true }, 'a')).toMatchObject({ fill: brush.color, stroke: brush.color, subs: [{ closed: true }] });
    expect(gestureItem(one, { ...brush, tool: 'rect' }, 'a')).toBeNull();
    const rect = gestureItem(three, { ...brush, tool: 'rect', fill: true }, 'a')!;
    expect(rect.fill).toBeDefined();
    expect(rect.stroke).toBeUndefined();
  });

  it('constrains with Shift', () => {
    const line = constrain('line', { x: 0, y: 0 }, { x: 10, y: 9 });
    expect(line.x).toBeCloseTo(line.y);
    expect(constrain('rect', { x: 0, y: 0 }, { x: -10, y: 4 })).toEqual({ x: -10, y: 10 });
  });

  it('lets a finger draw only until a pen has been seen', () => {
    expect(draws('touch', false)).toBe(true);
    expect(draws('touch', true)).toBe(false);
    expect(draws('pen', true)).toBe(true);
    expect(draws('mouse', true)).toBe(true);
  });

  it('places a layer of another shape as Stack Layers does', () => {
    expect(layerFrame('contain', 1000, 1000, 1920, 1080)).toEqual({ x: 0.21875, y: 0, w: 0.5625, h: 1 });
    expect(layerFrame('cover', 1000, 1000, 1920, 1080).h).toBeCloseTo(16 / 9);
    expect(layerFrame('stretch', 1000, 1000, 1920, 1080)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
  });

  it('turns and sizes the whole drawing about the middle of its box', () => {
    const dims = { w: 1000, h: 1000 };
    const start = { items: [{ id: 'a', subs: [{ p: [0.1, 0.1, 0.3, 0.3] }] }], x: 0.5, y: 0.5, scale: 1, rotation: 0 };
    const box = boxOf('draw', start, dims);
    expect(box.centre).toEqual({ x: 700, y: 700 });
    expect(boxOf('draw', { ...start, ...turnPatch('draw', start, 90, {}, box, dims) }, dims).centre.x).toBeCloseTo(700);
    const bigger = sizePatch('draw', start, box, 2, { x: 900, y: 900 }, true, dims);
    expect(bigger.scale).toBe(2);
    expect(boxOf('draw', { ...start, ...bigger }, dims).centre.y).toBeCloseTo(700);
  });
});

describe('picking single strokes', () => {
  const red: [number, number, number, number] = [1, 0, 0, 1];
  const blue: [number, number, number, number] = [0, 0, 1, 1];
  const line = makeLine({ x0: -0.4, y0: 0, x1: 0.4, y1: 0 }, { id: 'line', stroke: red, width: 0.02 });
  const box = makeRect({ x0: -0.1, y0: -0.1, x1: 0.1, y1: 0.1 }, { id: 'box', fill: blue });
  const rim = makeRect({ x0: 0.2, y0: 0.2, x1: 0.4, y1: 0.4 }, { id: 'rim', stroke: red, width: 0.01 });
  const rubber: Item = { id: 'rubber', erase: true, width: 0.5, subs: [{ p: [0, 0] }] };
  const items = [line, box, rim, rubber];
  const ids = (...x: string[]) => new Set(x);

  it('takes the topmost, a line within its width or the reach, a filled shape inside, never an eraser', () => {
    expect(hitItem(items, 0, 0, 0.001)).toBe('box');
    expect(hitItem(items, 0.3, 0.009, 0.001)).toBe('line');
    expect(hitItem(items, 0.3, 0.02, 0.001)).toBeNull();
    expect(hitItem(items, 0.3, 0.02, 0.025)).toBe('line');
    expect(hitItem(items, 0.3, 0.3, 0.005)).toBeNull(); // the middle of an outline
    expect(hitItem(items, 0.2, 0.3, 0.005)).toBe('rim');
  });

  it('follows the fill rule and the curve of a smooth shape', () => {
    const two = [box.subs[0], makeRect({ x0: -0.05, y0: -0.05, x1: 0.05, y1: 0.05 }, { id: 'x' }).subs[0]];
    expect(hitItem([{ ...box, subs: two }], 0, 0, 0)).toBe('box');
    expect(hitItem([{ ...box, subs: two, rule: 'evenodd' }], 0, 0, 0)).toBeNull();
    const round = makeEllipse({ x0: -0.2, y0: -0.2, x1: 0.2, y1: 0.2 }, { id: 'o', fill: red });
    expect(hitItem([round], 0.13, 0.13, 0)).toBe('o');
    expect(hitItem([round], 0.18, 0.18, 0)).toBeNull();
  });

  it('is quick with a full drawing', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ ...line, id: `n${i}`, subs: [{ p: [i, 5, i + 0.5, 5] }] }));
    hitItem(many, 0, 5, 0.01);
    const t = performance.now();
    for (let i = 0; i < 100; i++) hitItem(many, -3, -3, 0.01);
    expect(performance.now() - t).toBeLessThan(500);
  });

  it('changes only the picked ones, and widths follow an even size', () => {
    const out = transformPicked(items, ids('line'), around(0, 0, 2, 90));
    expect(out[0].width).toBeCloseTo(0.04);
    expect(out[0].subs[0].p.map((v) => Math.round(v * 10) / 10)).toEqual([0, -0.8, 0, 0.8]);
    expect(out[1]).toBe(box);
    const moved = transformPicked(items, ids('box'), compose(around(0, 0, 1, 0, 0.1, 0), around(0, 0, 1, 0, 0.1, 0)));
    expect(moved[1].subs[0].p[0]).toBeCloseTo(0.1);
  });

  it('colour, width and Fill act on the picked ones; a two-colour shape keeps its inside', () => {
    const pen = { color: blue, width: 0.03 };
    const both = { ...rim, id: 'both', fill: blue };
    const [a, b, c] = restyle([line, box, both], ids('line', 'box', 'both'), { color: [0, 1, 0, 1], width: 0.05 }, pen);
    expect([a.stroke, a.width]).toEqual([[0, 1, 0, 1], 0.05]);
    expect([b.fill, b.stroke, b.width]).toEqual([[0, 1, 0, 1], undefined, undefined]);
    expect([c.stroke, c.fill]).toEqual([[0, 1, 0, 1], blue]);
    expect(restyle([rim], ids('rim'), { fill: true }, pen)[0].fill).toEqual(red);
    const outline = restyle([box], ids('box'), { fill: false }, pen)[0];
    expect([outline.fill, outline.stroke, outline.width]).toEqual([undefined, blue, 0.03]);
  });

  it('reorders and duplicates', () => {
    expect(reorder(items, ids('line'), 'front').map((i) => i.id)).toEqual(['box', 'rim', 'rubber', 'line']);
    expect(reorder(items, ids('rim'), 'back').map((i) => i.id)).toEqual(['rim', 'line', 'box', 'rubber']);
    const d = duplicate(items, ids('box'), 0.05, () => 'copy')!;
    expect(d.ids).toEqual(['copy']);
    expect(d.items.at(-1)!.subs[0].p[0]).toBeCloseTo(-0.05);
    expect(d.items.slice(0, 4)).toEqual(items);
  });

  it('reads the sample as items with the same ids every time', () => {
    expect(readDrawing(null)).toBe(readDrawing(undefined));
    expect(readDrawing(null).map((i) => i.id)).toEqual(sampleItems().map((i) => i.id));
  });
});
