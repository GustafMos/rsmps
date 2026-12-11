import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { Registry } from '../../define';
import { registerBuiltins } from '..';
import type { BodyValue } from '../../types';

const body = async (params: Record<string, unknown>, seconds: number) => {
  const t = await harness([]);
  return (await t.run('animation', params, {}, { seconds, project: { fps: 24 } })).body as BodyValue;
};

describe('animation node', () => {
  it('is a bare node that outputs a Body pose with one person', async () => {
    const r = new Registry();
    registerBuiltins(r);
    const d = r.get('animation')!;
    expect(Object.keys(d.inputs ?? {})).toEqual([]);
    expect(d.outputs.body).toMatchObject({ type: 'body', label: 'Body pose' });
    expect(d.params.move).toMatchObject({ default: 'walk' });
    expect(d.params.speed).toMatchObject({ default: 1 });
    expect(d.params.startAt).toMatchObject({ default: 0 });
    const b = await body({}, 0.3);
    expect(b.kind).toBe('body');
    expect(b.people).toHaveLength(1);
    expect(b.people[0].world).toHaveLength(33);
  });

  it('a looping move repeats and speed plays it faster', async () => {
    const a = await body({ move: 'walk' }, 1);
    const half = await body({ move: 'walk', speed: 2 }, 0.5);
    expect(half.people[0].world[27][2]).toBeCloseTo(a.people[0].world[27][2], 3);
    const later = await body({ move: 'walk' }, 1 + 4 * (40 / 30)); // four cycles later (the walk is 40 frames long; frame times snap to the project frame rate)
    expect(Math.abs(later.people[0].world[27][2] - a.people[0].world[27][2])).toBeLessThan(0.08);
  });

  it('a one-shot move holds its last pose, and Start at waits', async () => {
    const late = await body({ move: 'jump' }, 8);
    const later = await body({ move: 'jump' }, 20);
    expect(later.people[0].world).toEqual(late.people[0].world);
    const waiting = await body({ move: 'jump', startAt: 5 }, 2);
    const first = await body({ move: 'jump' }, 0);
    expect(waiting.people[0].world).toEqual(first.people[0].world);
    const moving = await body({ move: 'jump', startAt: 5 }, 5.4);
    expect(moving.people[0].world).not.toEqual(first.people[0].world);
  });

  it('says what it is doing', () => {
    const r = new Registry();
    registerBuiltins(r);
    const d = r.get('animation')!;
    expect(d.summary!({ move: 'walk', speed: 1, startAt: 0 } as never, undefined as never)).toBe('Walk · repeats');
    expect(d.summary!({ move: 'jump', speed: 2, startAt: 0 } as never, undefined as never)).toContain('plays once');
  });
});
