/** Footprints: a print where a foot came down and stood, a drag where it slid, and both feet of a 3D Character walking. */
import { describe, expect, it } from 'vitest';
import { footMarks, STEP } from '../../lib/footprints';
import { addNode, connect, createGraph, setParam } from '../../graph';
import { harness } from '../../testing';
import type { ModelValue, Vec3 } from '../../types';

/** A foot that stands 0.6 s and swings 0.4 s, 0.7 m a step, 0.12 high. */
const walking = (seconds: number, lift = 0.12): Vec3[] =>
  Array.from({ length: Math.round(seconds / STEP) + 1 }, (_, i) => {
    const t = i * STEP, n = Math.floor(t), u = Math.min(1, Math.max(0, (t - n - 0.6) / 0.4));
    return [0, 0.08 + lift * Math.sin(Math.PI * u), (n + u) * 0.7] as Vec3;
  });

describe('footprints', () => {
  it('leaves one print for each place the foot stood, along the way walked, and no more as time goes', () => {
    const marks = footMarks(walking(3.5), (p) => p[1], { size: 1, drag: true });
    expect(marks.filter((m) => m.kind === 'print')).toHaveLength(4);
    expect(marks.filter((m) => m.kind === 'drag')).toHaveLength(0);
    marks.forEach((m, i) => expect(m.at[2]).toBeCloseTo(i * 0.7, 1));
    expect(Math.abs(marks[2].yaw)).toBeLessThan(0.01);
    expect(footMarks(walking(6), (p) => p[1], { size: 1, drag: true }).slice(0, 4)).toEqual(marks);
  });

  it('draws a drag where a foot slides instead of lifting', () => {
    const marks = footMarks(walking(3.5, 0.005), (p) => p[1], { size: 1, drag: true });
    expect(marks.some((m) => m.kind === 'drag' && m.long > 0.05)).toBe(true);
    expect(footMarks(walking(3.5, 0.005), (p) => p[1], { size: 1, drag: false }).every((m) => m.kind === 'print')).toBe(true);
  });

  it('prints behind a 3D Character that walks, from its two feet', { timeout: 200_000 }, async () => {
    const t = await harness();
    let g = createGraph('t');
    g.project = { ...g.project, fps: 24, duration: 6, loop: false };
    const add = (type: string, params: Record<string, unknown> = {}) => {
      const n = addNode(g, t.registry, type, { x: 0, y: 0 }, params);
      g = n.graph;
      return n.node.id;
    };
    const wire = (from: string, out: string, to: string, port: string) => (g = connect(g, t.registry, { node: from, port: out }, { node: to, port }));
    const path = add('path-3d', { shape: 'points', points: '0, 0, 0\n0, 0, 5' });
    const ride = add('follow-path', { mode: 'once', ease: 'linear' });
    const acting = add('action-sequence', { actions: '0 walk' });
    const body = add('character-3d');
    const prints = add('footprints');
    wire(path, 'path', ride, 'path');
    wire(ride, 'motion', acting, 'motion');
    wire(acting, 'body', body, 'pose');
    wire(ride, 'motion', body, 'motion');
    wire(body, 'leftFoot', prints, 'leftFoot');
    wire(body, 'rightFoot', prints, 'rightFoot');
    g = setParam(g, ride, 'mode', 'once');
    const parts = ((await t.evalGraph(g, prints, { port: 'model', seconds: 5 })) as ModelValue).parts;
    const boots = parts.filter((p) => p.name === 'Print');
    expect(boots.length).toBeGreaterThan(4);
    const xs = boots.map((p) => p.matrix[12]);
    expect(Math.min(...xs)).toBeLessThan(0);
    expect(Math.max(...xs)).toBeGreaterThan(0);
    for (const p of boots) expect(Math.abs(p.matrix[13])).toBeLessThan(0.03);
    console.log(boots.length, parts.length - boots.length, boots.map((p) => p.matrix[14].toFixed(2)).join(' '));
  });
});
