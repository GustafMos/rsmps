import { describe, expect, it } from 'vitest';
import { SR, getDef, off, on, runKernel } from '../../audio/testing';
import { harness } from '../../testing';
import { createGraph } from '../../graph';
import type { GraphDoc, Host, ImageValue, PointsValue } from '../../types';
import def, { HELD_MAX, notesToPoints } from './notes-to-points.node';

/** Play events, then build the points from the numbers published after `frames`. */
const at = (events: ReturnType<typeof on>[], frames: number, params: Record<string, unknown> = {}) => {
  const r = runKernel(def, { params, midi: { midi: events }, frames });
  const p = { minNote: 36, maxNote: 84, size: 2, ...params };
  return notesToPoints(p.minNote as number, p.maxNote as number, p.size as number, (name) => r.signals[name] ?? 0);
};

describe('notes-to-points', () => {
  it('is a points node with a notes input', () => {
    const d = getDef('notes-to-points');
    expect(d.category).toBe('points');
    expect(d.inputs.midi.type).toBe('midi');
    expect(d.outputs.points.type).toBe('points');
    expect(d.summary!({ minNote: 36, maxNote: 84 } as never, new Set())).toBe('Wire notes in');
  });

  it('has no points until a key is down', () => {
    expect(at([], 4800).count).toBe(0);
  });

  it('a pressed key is a point: across by pitch, up by how hard it was hit; letting go removes it', () => {
    const down = at([on(60, 0, 0.5)], SR / 2);
    expect(down.count).toBe(1);
    expect(down.P[0]).toBeCloseTo((0.5 - 0.5) * 4 + (60 - 60) , 5); // 60 is the middle of 36..84
    expect(down.P[1]).toBeCloseTo(0, 5); // velocity 0.5 is the middle height
    expect(down.attrs.pitch.data[0]).toBe(60);
    expect(down.attrs.velocity.data[0]).toBeCloseTo(0.5, 5);
    expect(down.attrs.held.data[0]).toBeCloseTo(0.5, 1); // held for half a second
    expect(down.attrs.id.data[0]).toBe(60);
    const gone = at([on(60, 0, 0.5), off(60, SR / 4)], SR / 2);
    expect(gone.count).toBe(0);
  });

  it('a chord is one point per held note, in the order they were pressed; pitch moves them across, velocity up', () => {
    const chord = at([on(48, 0, 0.2), on(60, 10, 0.9), on(72, 20, 0.6)], SR / 2);
    expect(chord.count).toBe(3);
    expect(Array.from(chord.attrs.pitch.data)).toEqual([48, 60, 72]);
    expect(chord.P[0]).toBeLessThan(chord.P[3]);
    expect(chord.P[3]).toBeLessThan(chord.P[6]);
    expect(chord.P[1]).toBeLessThan(chord.P[4]); // 0.2 is lower than 0.9
    expect(chord.attrs.size.data[1]).toBeGreaterThan(chord.attrs.size.data[0]); // a harder hit is bigger
    // releasing the middle one leaves the other two
    const two = at([on(48, 0, 0.2), on(60, 10, 0.9), on(72, 20, 0.6), off(60, 3000)], SR / 2);
    expect(Array.from(two.attrs.pitch.data)).toEqual([48, 72]);
  });

  it('lowest and highest note are the edges, and notes outside them stay on the edge', () => {
    const p = at([on(36, 0), on(84, 1), on(10, 2), on(120, 3)], 1000, { minNote: 36, maxNote: 84, size: 3 });
    expect(p.P[0]).toBeCloseTo(-3, 5);
    expect(p.P[3]).toBeCloseTo(3, 5);
    expect(p.P[6]).toBeCloseTo(-3, 5);
    expect(p.P[9]).toBeCloseTo(3, 5);
  });

  it('never makes more points than it can carry', () => {
    const events = Array.from({ length: 60 }, (_, i) => on(30 + i, i));
    expect(at(events, 2000).count).toBe(HELD_MAX);
  });
});

describe('notes-to-points, picture side', () => {
  it('turns the published notes into points and a preview picture with lit dots', { timeout: 120_000 }, async (ctx) => {
    const sig: Record<string, number> = { count: 2, n0: 48, v0: 0.3, t0: 1, n1: 72, v1: 1, t1: 0.2 };
    const host = { signal: (_id: string, name: string) => sig[name] ?? 0 } as unknown as Host;
    const t = await harness([], host).catch(() => null);
    if (!t) return ctx.skip();
    const out = (await t.run('notes-to-points', {}, {})) as { points: PointsValue };
    expect(out.points.count).toBe(2);
    expect(Array.from(out.points.attrs.pitch.data)).toEqual([48, 72]);
    const g = createGraph('t');
    const doc: GraphDoc = { ...g, project: { ...g.project, width: 64, height: 64 }, nodes: [{ id: 'n', type: 'notes-to-points', x: 0, y: 0, params: {} }], edges: [] };
    const px = await t.pixels((await t.evalGraph(doc, 'n', { port: 'image' })) as ImageValue);
    let lit = 0;
    for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 128) lit++;
    expect(lit).toBeGreaterThan(20); // two dots
    expect(lit).toBeLessThan(600);
  });
});
