import { describe, expect, it } from 'vitest';
import { meshAt, meshToPoints, pointsAspect, pointsToMesh, resampleMeshKeys, validMeshKeys, withMeshKey } from './mesh-keys';
import { PICTURE_WIDTH } from './points';
import { regularMesh, type Pt } from './warp';

const bent = (dx: number) => regularMesh(3, 3).map((row, r) => row.map((p, c) => (r === 1 && c === 1 ? ([p[0] + dx, p[1]] as Pt) : p)));

describe('mesh <-> points (the picture <-> points convention)', () => {
  it('maps like To Points: x = (u - 1/2) * width, y = (1/2 - v) * width * aspect, z = 0', () => {
    const p = meshToPoints(regularMesh(3, 2), 0.5);
    expect(p.count).toBe(6);
    expect(Array.from(p.P.slice(0, 3))).toEqual([-PICTURE_WIDTH / 2, PICTURE_WIDTH * 0.25, 0]); // top left
    expect(Array.from(p.P.slice(15, 18))).toEqual([PICTURE_WIDTH / 2, -PICTURE_WIDTH * 0.25, 0]); // bottom right (row 1, column 2)
    expect(pointsAspect(p)).toBeCloseTo(0.5);
  });
  it('round-trips, and refuses a wrong count', () => {
    const m = bent(0.1);
    const back = pointsToMesh(meshToPoints(m, 0.5625), 3, 3, 0.5625)!;
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) { expect(back[r][c][0]).toBeCloseTo(m[r][c][0], 5); expect(back[r][c][1]).toBeCloseTo(m[r][c][1], 5); }
    expect(pointsToMesh(meshToPoints(m, 1), 4, 3, 1)).toBeNull();
  });
});

describe('mesh keys', () => {
  const keys = validMeshKeys([{ t: 0.5, mesh: bent(0.2) }, { t: 0, mesh: bent(0) }, { t: 'x' }, null], 3, 3);
  it('sorts keys and drops broken ones', () => expect(keys.map((k) => k.t)).toEqual([0, 0.5]));
  it('flows from one key to the next, wraps across the loop end, holds when asked', () => {
    const c = (t: number, ease: 'smooth' | 'linear' | 'hold' = 'linear', wrap = true) => meshAt(keys, 3, 3, t, ease, wrap)[1][1][0];
    expect(c(0.25)).toBeCloseTo(0.6, 6);
    expect(c(0.75)).toBeCloseTo(0.6, 6); // half way back to the first key
    expect(c(1)).toBeCloseTo(c(0), 6);
    expect(c(0.75, 'linear', false)).toBeCloseTo(0.7, 6);
    expect(c(0.25, 'hold')).toBeCloseTo(0.5, 6);
    expect(c(0.1, 'smooth')).toBeLessThan(c(0.1, 'linear'));
  });
  it('replaces a key within the tolerance, else inserts one; resamples every key', () => {
    expect(withMeshKey(keys, 0.001, bent(0.3), 0.01).map((k) => k.t)).toEqual([0, 0.5]);
    expect(withMeshKey(keys, 0.25, bent(0.3), 0.01).map((k) => k.t)).toEqual([0, 0.25, 0.5]);
    expect(resampleMeshKeys(keys, 5, 4).every((k) => k.mesh.length === 4 && k.mesh[0].length === 5)).toBe(true);
  });
});
