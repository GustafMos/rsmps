import { describe, expect, it, vi } from 'vitest';

// the store modules read localStorage at construction
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { createGraph } = await import('../../engine/graph');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);
function setup() {
  const io = { registry, library: { list: () => [] }, player: { getState: () => ({ seconds: 0 }) } } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph(createGraph('t'));
  return ed;
}
type Ed = InstanceType<typeof Editor>;
const add = (ed: Ed, type: string, y: number, params?: Record<string, unknown>) => {
  ed.select([]);
  const n = ed.addNodeAt(type, { x: 300, y })!;
  if (params) for (const [k, v] of Object.entries(params)) ed.setParam(n, k, v);
  return n;
};
const wires = (ed: Ed) => ed.level.edges.map((e) => `${e.from.node}:${e.from.port}>${e.to.node}:${e.to.port}`).sort();
const params = (ed: Ed, id: string) => ed.level.nodes.find((n) => n.id === id)!.params;

describe('Same pixel size as... (the inspector dropdown)', () => {
  it('makes the wire in ONE undo step, switches the grid mode on, and Own value cuts it and keeps the number', () => {
    const ed = setup();
    const pix = add(ed, 'pixelate', 0, { mode: 'block-size', blockSize: 12 });
    const ht = add(ed, 'halftone', 200, { dotSize: 5 });
    ed.setPixelSizeSource(ht, 'dotSize', pix);
    expect(wires(ed)).toEqual([`${pix}:pixelSize>${ht}:dotSize`]);
    expect(params(ed, ht)).toMatchObject({ align: true, dotSize: 12 });
    ed.undo();
    expect(wires(ed)).toEqual([]);
    expect(params(ed, ht)).toMatchObject({ align: false, dotSize: 5 });
    ed.redo();
    ed.setPixelSizeSource(ht, 'dotSize', null);
    expect(wires(ed)).toEqual([]);
    expect(params(ed, ht).dotSize).toBe(12);
    ed.undo();
    expect(wires(ed)).toEqual([`${pix}:pixelSize>${ht}:dotSize`]);
  });

  it('picking another node moves the wire (still one wire on the setting)', () => {
    const ed = setup();
    const pix = add(ed, 'pixelate', 0, { mode: 'block-size', blockSize: 12 });
    const mos = add(ed, 'mosaic', 150, { block: 20 });
    const ds = add(ed, 'dot-screen', 300);
    ed.setPixelSizeSource(ds, 'spacing', pix);
    ed.setPixelSizeSource(ds, 'spacing', mos);
    expect(wires(ed)).toEqual([`${mos}:pixelSize>${ds}:spacing`]);
  });

  it('refuses a loop and changes nothing', () => {
    const ed = setup();
    const pix = add(ed, 'pixelate', 0);
    const mos = add(ed, 'mosaic', 150);
    ed.connect({ node: pix, port: 'image' }, { node: mos, port: 'image' });
    ed.setPixelSizeSource(pix, 'blockSize', mos);
    expect(wires(ed)).toEqual([`${pix}:image>${mos}:image`]);
  });
});

describe('Use one pixel size (right-click on a selection)', () => {
  it('wires every selected effect to the first selected Pixelate / Mosaic, in one undo step', () => {
    const ed = setup();
    const a = add(ed, 'halftone', 0, { dotSize: 6 });
    const pix = add(ed, 'pixelate', 150, { mode: 'block-size', blockSize: 10 });
    const b = add(ed, 'mosaic', 300, { block: 7 });
    const c = add(ed, 'blur', 450);
    ed.select([a, pix, b, c]);
    expect(ed.useOnePixelSize()).toBe(pix);
    expect(wires(ed)).toEqual([`${pix}:pixelSize>${a}:dotSize`, `${pix}:pixelSize>${b}:block`].sort());
    expect(params(ed, b)).toMatchObject({ align: true, block: 10 });
    ed.undo();
    expect(wires(ed)).toEqual([]);
    expect(params(ed, b)).toMatchObject({ align: false, block: 7 });
  });

  it("with no Pixelate or Mosaic selected: a Number named Pixel size holds the first effect's size and feeds them all", () => {
    const ed = setup();
    const a = add(ed, 'halftone', 0, { dotSize: 6 });
    const b = add(ed, 'dot-screen', 200, { spacing: 9 });
    ed.select([a, b]);
    const num = ed.useOnePixelSize()!;
    const n = ed.level.nodes.find((x) => x.id === num)!;
    expect([n.type, n.label, n.params.value]).toEqual(['value', 'Pixel size', 6]);
    expect(wires(ed)).toEqual([`${num}:value>${a}:dotSize`, `${num}:value>${b}:spacing`].sort());
    ed.undo();
    expect(ed.level.nodes.some((x) => x.id === num)).toBe(false);
    expect(wires(ed)).toEqual([]);
  });

  it('does nothing when fewer than two pixel effects are selected', () => {
    const ed = setup();
    const a = add(ed, 'halftone', 0);
    ed.select([a]);
    expect(ed.useOnePixelSize()).toBe(null);
    expect(wires(ed)).toEqual([]);
  });
});
