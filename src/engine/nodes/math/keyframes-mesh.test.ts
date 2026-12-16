import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import { pointsToMesh } from '../../lib/mesh-keys';
import { regularMesh, type Pt } from '../../lib/warp';
import type { PointsValue } from '../../types';

const project = { fps: 10, duration: 2, loop: true };
const bent = (dx: number) => regularMesh(3, 3).map((row, r) => row.map((p, c) => (r === 1 && c === 1 ? ([p[0] + dx, p[1]] as Pt) : p)));
const keys = [{ t: 0, mesh: bent(0) }, { t: 0.5, mesh: bent(0.2) }];

describe('keyframes-mesh', () => {
  const at = async (params: Record<string, unknown>, seconds: number, loop = true) => {
    const t = await harness();
    const out = (await t.run('keyframes-mesh', { cols: 3, rows: 3, aspect: 1, ...params }, {}, { seconds, project: { ...project, loop } })).points as PointsValue;
    return pointsToMesh(out, 3, 3, 1)!;
  };
  const centre = (m: Pt[][]) => m[1][1][0];

  it('no keys: a regular grid', async () => {
    expect(centre(await at({}, 0.7))).toBeCloseTo(0.5, 5);
  });
  it('one key is still', async () => {
    const one = [{ t: 0.3, mesh: bent(0.1) }];
    expect(centre(await at({ keys: one }, 0))).toBeCloseTo(0.6, 5);
    expect(centre(await at({ keys: one }, 1.4))).toBeCloseTo(0.6, 5);
  });
  it('two keys: halfway between them at the middle (smooth and linear)', async () => {
    expect(centre(await at({ keys, loop: 'never' }, 0.5))).toBeCloseTo(0.6, 5); // t = 0.25 of 2 s
    expect(centre(await at({ keys, loop: 'never', ease: 'linear' }, 0.5))).toBeCloseTo(0.6, 5);
    expect(centre(await at({ keys, loop: 'never', ease: 'linear' }, 0.2))).toBeCloseTo(0.54, 5);
    expect(centre(await at({ keys, loop: 'never', ease: 'smooth' }, 0.2))).toBeLessThan(0.54);
  });
  it('loop wrap: the last key flows back to the first across the loop end, and the loop is seamless', async () => {
    expect(centre(await at({ keys, loop: 'project' }, 1.5))).toBeCloseTo(0.6, 5); // t = 0.75, half way from key 2 back to key 1 -> 0.6
    expect(centre(await at({ keys, loop: 'project' }, 2))).toBeCloseTo(await at({ keys, loop: 'project' }, 0).then(centre), 6);
    expect(centre(await at({ keys, loop: 'never' }, 1.8))).toBeCloseTo(0.7, 5); // held on the last key
    expect(centre(await at({ keys, loop: 'project' }, 1.8, false))).toBeCloseTo(0.7, 5); // project not looping: held
  });
  it('hold stays on the earlier key until the next', async () => {
    expect(centre(await at({ keys, ease: 'hold', loop: 'never' }, 0.8))).toBeCloseTo(0.5, 5);
    expect(centre(await at({ keys, ease: 'hold', loop: 'never' }, 1.2))).toBeCloseTo(0.7, 5);
  });
  it('carries the picture shape and says what it is in the summary', async () => {
    const t = await harness();
    const out = (await t.run('keyframes-mesh', { cols: 3, rows: 3, aspect: 0.5, keys }, {}, { seconds: 0, project })).points as PointsValue;
    expect(out.count).toBe(9);
    expect(out.from).toMatchObject({ kind: 'picture' });
    const def = t.registry.get('keyframes-mesh')!;
    expect(def.summary?.({ keys } as never)).toBe('2 keys');
    expect(def.summary?.({ keys: [] } as never)).toBe('No keys yet');
  });
});
