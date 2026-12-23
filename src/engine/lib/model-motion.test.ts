/** lib/model-motion.ts on made-up parts: the times, who is who over time, the loop's last key and what is said. */
import { describe, expect, it } from 'vitest';
import type { ModelPart } from '../types';
import { modelMotion, motionTimes } from './model-motion';
import { primitiveMesh } from './primitive-mesh';

const cube = primitiveMesh('cube')!;
const at = (x: number) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1];
const part = (name: string, x: number, more: Partial<ModelPart> = {}): ModelPart => ({ name, from: 'n', mesh: cube, matrix: at(x), ...more });
const project = { fps: 4, duration: 2, loop: true };
const run = (partsAt: (t: number) => ModelPart[], p: Parameters<typeof modelMotion>[2] = project) => modelMotion(async (t) => partsAt(t), partsAt(0), p);

describe('times', () => {
  it('one sample per frame, at most 30 a second, over the loop or the whole length', () => {
    expect(motionTimes(project).times).toEqual([0, 0.25, 0.5, 0.75, 1, 1.25, 1.5, 1.75]);
    expect(motionTimes(project)).toMatchObject({ closes: true, end: 2 });
    expect(motionTimes({ ...project, loopLength: 1 }).times).toHaveLength(4);
    expect(motionTimes({ ...project, loop: false, loopLength: 1 }).times).toHaveLength(9);
    expect(motionTimes({ fps: 60, duration: 1, loop: true }).times).toHaveLength(30);
    // times sit on project frames
    for (const t of motionTimes({ fps: 50, duration: 1, loop: true }).times) expect(t * 50).toBeCloseTo(Math.round(t * 50), 9);
    const long = motionTimes({ fps: 30, duration: 200, loop: false });
    expect(long.times).toHaveLength(3000);
    expect(long.times.at(-1)).toBeCloseTo(200, 6);
    expect(long.notes[0]).toMatch(/steps a second/);
    expect(motionTimes({ fps: 30, duration: 1 / 30, loop: true }).times).toEqual([0]);
  });
});

it('nothing moves: no motion', async () => {
  const r = await run(() => [part('a', 1)]);
  expect(r.motion).toBeNull();
  expect(r.notes).toEqual([]);
});

it('the loop ends where it starts; a jump back holds the last frame instead', async () => {
  const round = await run((t) => [part('a', Math.sin(t * Math.PI))]);
  expect(round.motion!.times.at(-1)).toBe(2);
  expect(round.motion!.parts[0].matrices!.at(-1)![12]).toBe(0);
  const straight = await run((t) => [part('a', t * 3)]);
  expect(straight.motion!.parts[0].matrices!.at(-1)![12]).toBeCloseTo(1.75 * 3);
  // loop off: no extra key, the last sample is the end
  const off = await run((t) => [part('a', t)], { ...project, loop: false });
  expect(off.motion!.times).toHaveLength(9);
});

it('knows parts by maker, name and order; hidden where absent, added when new', async () => {
  const r = await run((t) => {
    const two = [part('wheel', 1), part('wheel', 2 + t)];
    if (t === 0) return [...two, part('gone', 5)];
    // another order in the list: the two wheels still keep theirs
    return t < 1 ? [part('gone', 5), ...two] : [...two, part('late', 7)];
  });
  expect(r.parts.map((q) => q.name)).toEqual(['wheel', 'wheel', 'gone', 'late']);
  const [first, second, gone, late] = r.motion!.parts;
  expect(first).toEqual({ matrices: null, poses: null, shown: null });
  expect(second.matrices![4][12]).toBe(3);
  expect(gone.shown!.slice(0, 5)).toEqual([true, true, true, true, false]);
  expect(late.shown!.slice(0, 5)).toEqual([false, false, false, false, true]);
  expect(late.matrices).toBeNull();
});

it('says in plain words what does not move; an equal new mesh is no change', async () => {
  const bend = (t: number) => ({ ...cube, positions: cube.positions.map((v) => v * (1 + t)) });
  const r = await run((t) => [part('Cape', 0, { mesh: bend(t) }), part('Box', 0, { mesh: bend(0) })]);
  expect(r.motion).toBeNull();
  expect(r.notes).toEqual(['Cape changes its shape over time; it is saved as it is at the start.']);
  const many = await run((t) => [...'abcde'].map((n) => part(n, 0, { mesh: bend(t), tint: { mode: 'tint', color: [t, 0, 0, 1] } })));
  expect(many.notes).toEqual(['a, b, c and 2 more change their shape over time; they are saved as they are at the start.', 'Colours or Material settings change over time; the file has them as they are at the start.']);
});

it('gives up when asked to', async () => {
  const stop = () => {
    throw new Error('stop');
  };
  await expect(modelMotion(async () => [], [part('a', 0)], project, { check: stop })).rejects.toThrow('stop');
});
