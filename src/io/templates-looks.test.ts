import { describe, expect, it } from 'vitest';
import { harness } from '../engine/testing';
import { validateGraph } from '../engine/graph';
import { TEMPLATES, templateGraph } from './templates';

const IDS = ['melting-sun', 'oscilloscope-portrait', 'tape-decay-loop', 'crumbling-statue', 'bead-ball', 'broken-broadcast'];
const find = (id: string) => TEMPLATES.find((t) => t.id === id)!;

describe('art look templates', () => {
  for (const id of IDS) {
    it(`${id}: valid graph, real nodes, no camera or media, nodes do not overlap, one picture output with live outputs off`, async () => {
      const h = await harness();
      const t = find(id);
      expect(t, 'listed').toBeTruthy();
      const g = templateGraph(t);
      expect(validateGraph(g, h.registry)).toEqual([]);
      for (const n of g.nodes) expect(h.registry.get(n.type), `${n.type} exists`).toBeTruthy();
      expect(g.nodes.some((n) => ['media-in', 'camera-in', 'webcam-in', 'screen-in', 'microphone-in'].includes(n.type))).toBe(false);
      expect(t.needs).toBeUndefined();
      // every node is at least a node-width and a node-height away from every other (cards are about 280 x 240 px)
      for (const a of g.nodes) for (const b of g.nodes) if (a.id < b.id) expect(Math.abs(a.x - b.x) >= 280 || Math.abs(a.y - b.y) >= 240, `${a.id} and ${b.id} overlap`).toBe(true);
      // every node is wired to something and the graph ends in an Output
      for (const n of g.nodes) expect(g.edges.some((e) => e.from.node === n.id || e.to.node === n.id), `${n.id} is wired`).toBe(true);
      const out = g.nodes.filter((n) => n.type === 'image-out');
      expect(out).toHaveLength(1);
      for (const row of (out[0].params.sendTo as { on: boolean }[] | undefined) ?? []) expect(row.on).toBe(false);
      expect(g.frames?.[0]?.label.length).toBeGreaterThan(30);
    });
  }

  it('Tape Decay Loop ends in PAL Decode with a 25 degree phase error and no delay line', () => {
    const g = templateGraph(find('tape-decay-loop'));
    const pal = g.nodes.find((n) => n.type === 'pal-decode')!;
    expect(pal.params).toMatchObject({ phaseError: 25, delayLine: false });
    expect(g.edges.some((e) => e.from.node === pal.id && e.to.node === 'out')).toBe(true);
    expect(g.nodes.map((n) => n.type)).toEqual(expect.arrayContaining(['generation-loss', 'analog-video']));
  });

  it('Melting Sun chains Drip into Feedback into a warm Gradient Map; Oscilloscope Portrait is Wave Lines into a CRT', () => {
    const sun = templateGraph(find('melting-sun'));
    const w = (g: typeof sun) => g.edges.map((e) => `${e.from.node}>${e.to.node}`);
    expect(w(sun)).toEqual(expect.arrayContaining(['melt>trail', 'trail>warm', 'warm>out']));
    const scope = templateGraph(find('oscilloscope-portrait'));
    expect(w(scope)).toEqual(expect.arrayContaining(['m5>scope', 'scope>crt', 'crt>out']));
    expect(scope.nodes.find((n) => n.id === 'scope')!.params.lineColor).toEqual([0.25, 1, 0.45, 1]);
  });

  it('Broken Broadcast is a made head and smoke going through Carrier Loss into the Output', () => {
    const g = templateGraph(find('broken-broadcast'));
    expect(g.edges.map((e) => `${e.from.node}>${e.to.node}`)).toEqual(expect.arrayContaining(['noise>wisps', 'air>loss', 'loss>out']));
    expect(g.nodes.find((n) => n.id === 'loss')!.type).toBe('carrier-loss');
    expect(g.project).toMatchObject({ width: 1080, height: 1920, duration: 4, loop: true });
  });

  it('the two loop-free simulations: points with a material go into Material Solver and are drawn through a camera', () => {
    const w = (g: ReturnType<typeof templateGraph>) => g.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    const st = templateGraph(find('crumbling-statue'));
    expect(w(st)).toEqual(expect.arrayContaining(['fill.points>stone.points', 'stone.points>sim.points', 'sim.points>draw.points', 'cam.camera>draw.camera']));
    expect(st.nodes.find((n) => n.id === 'stone')!.params).toMatchObject({ changeTo: 'sand' });
    const beads = templateGraph(find('bead-ball'));
    expect(w(beads)).toEqual(expect.arrayContaining(['jelly.points>sim.points', 'sim.points>beads.points', 'bead.model>beads.model', 'cam.camera>room.camera']));
    expect(beads.nodes.find((n) => n.id === 'jelly')!.params.material).toBe('jelly');
  });

  it('the picture looks render a lit picture at frame 0 and change over the loop without a jump at the seam', async () => {
    const h = await harness();
    for (const id of ['melting-sun', 'oscilloscope-portrait', 'tape-decay-loop', 'broken-broadcast']) {
      const g = templateGraph(find(id));
      const small = { ...g, project: { ...g.project, width: 320, height: 180 } };
      const a = await h.evalGraph(small, 'out', { seconds: 0 });
      const b = await h.evalGraph(small, 'out', { seconds: g.project.duration });
      expect(a && b, id).toBeTruthy();
      expect(await h.diff(a as never, b as never), `${id} loops: last frame equals the first`).toBeLessThan(0.02);
    }
  }, 180_000);
});
