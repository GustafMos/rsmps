import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { rotationZYX } from '../engine/lib/gen-common';
import { buildPath } from '../engine/lib/path';
import { poseOnPath } from '../engine/lib/path-follow';
import { buildRecipe } from '../engine/lib/recipe';
import { RIDE_DEFAULTS, ridePoseAt } from '../engine/lib/ride';
import { applyPoint } from '../engine/lib/place-parts';
import { placeCopies, parseList, type ArrayParams } from '../engine/lib/array-layout';
import { steppedPhase } from '../engine/nodes/mesh3d/group-3d.node';
import type { Vec3 } from '../engine/types';
import { lookParams } from './looks';
import { posesText } from './scene-build';
import { makeScene } from './scene-tool';
import type { SceneInput } from './scene-request';
import type { ToolCtx } from './tools';

const ctx: ToolCtx = { registry: createRegistry(), appUrl: 'https://example.test/app/' };
const made = async (input: SceneInput) => {
  const r = await makeScene(ctx, input);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  return r;
};

/** A quarter pipe of radius 10 (centre 0,10), then flat along +z. */
const ramp = buildPath([...Array.from({ length: 40 }, (_, i) => {
  const a = (Math.PI / 2) * (1 - i / 40);
  return [0, 10 - 10 * Math.cos(a), -10 * Math.sin(a)] as Vec3;
}), [0, 0, 0], [0, 0, 10], [0, 0, 20]], false, 'sharp');

describe('wheels on a curve', () => {
  it('both axles stand one radius out from the surface, the wheelbase apart', () => {
    const r = 1, wheelbase = 6;
    for (const t of [0.2, 0.35, 0.45, 0.8]) {
      const pose = poseOnPath(ramp, t, true, 0, 1, 'path', wheelbase, r);
      const R = rotationZYX(pose.rot[0], pose.rot[1], pose.rot[2]);
      const axles = [-wheelbase / 2, wheelbase / 2].map((z) => pose.pos.map((v, i) => v + R[i * 3 + 1] * r + R[i * 3 + 2] * z));
      for (const a of axles) {
        // distance from the surface: from the arc's centre on the ramp, from height 0 on the flat
        const gap = a[2] < 0 ? 10 - Math.hypot(a[1] - 10, a[2]) : a[1];
        expect(gap).toBeGreaterThan(r - 0.05);
        expect(gap).toBeLessThan(r + 0.05);
      }
    }
  });
  it('without a radius the pose is as it was', () => {
    expect(poseOnPath(ramp, 0.4, true, 0, 1, 'path', 6, 0)).toEqual(poseOnPath(ramp, 0.4, true, 0, 1, 'path', 6));
  });
  it('make_scene gives Follow Path the radius of the wheels, and says when a bend is tighter than they are', async () => {
    const car = (bend: number): SceneInput => ({ parts: { car: { parts: { wheel: { recipe: 'cyl 2 1 24 | rot 0 0 90', roll: 2, copies: { list: [[3, 2, 4], [-3, 2, 4], [3, 2, -4], [-3, 2, -4]] } } }, path: { points: Array.from({ length: 12 }, (_, i) => [0, bend - bend * Math.cos((i / 11) * 1.4), bend * Math.sin((i / 11) * 1.4)]), wheelbase: 8, up: 'path' } } } });
    const wide = await made(car(40));
    expect(wide.build.graph.nodes.find((n) => n.id === 'car_ride')!.params.wheelRadius).toBe(2);
    expect(wide.text).not.toMatch(/bends up more tightly/);
    expect((await made(car(1.2))).text).toMatch(/bends up more tightly/);
  });
});

describe('extra moves', () => {
  it('positive pitch is nose up', () => {
    const level = buildPath([[0, 0, 0], [0, 0, 10]], false, 'sharp');
    const time = { phase: 0.5, seconds: 2, loopSeconds: 4, loop: false, loopFrames: 96 };
    const pose = ridePoseAt(level, { ...RIDE_DEFAULTS, mode: 'once', poses: '0 20 0 0 0' }, time);
    const R = rotationZYX(pose.rot[0], pose.rot[1], pose.rot[2]);
    expect(R[5]).toBeGreaterThan(0.3);
  });
  it('come back to zero after the last pose unless held, whole turns counting as zero', () => {
    const d = { points: [], poses: [['1s', { lift: 3, yaw: 360 }]] as [string, { lift: number; yaw: number }][] };
    expect(posesText(d, 4)).toBe('1s 0 0 360 3\n1.3s 0 0 360 0');
    expect(posesText({ ...d, hold: true }, 4)).toBe('1s 0 0 360 3');
  });
});

describe('spin in steps', () => {
  it('jumps once a step, lands on whole steps and may swing past', () => {
    const p = { spinX: 0, spinY: 1, spinZ: 0, spinSteps: 4, spinOvershoot: 0 };
    const at = (x: number, o = 0) => (steppedPhase({ ...p, spinOvershoot: o }, x) as readonly number[])[1];
    expect(at(0.1)).toBe(0);
    expect(at(0.25)).toBe(0.25);
    expect(at(1)).toBe(1);
    expect(at(0.245)).toBeGreaterThan(0.2);
    expect(Math.max(...Array.from({ length: 40 }, (_, i) => at(0.19 + (0.06 * i) / 40, 0.6)))).toBeGreaterThan(0.251);
  });
  it('a part turn per clip is written per second on the Group', async () => {
    const r = await made({ seconds: 4, parts: { hand: { recipe: 'box 1 1 9', spin: { turns: 4 / 60, axis: 'y', steps: 60, overshoot: 0.3 } } } });
    const g = r.build.graph.nodes.find((n) => n.id === 'hand_place')!;
    expect(g.params).toMatchObject({ spinYRate: 'second', spinSteps: 60, spinOvershoot: 0.3 });
    expect(g.params.spinY).toBeCloseTo(1 / 60, 6);
  });
});

describe('small things', () => {
  it('a listed copy may be tipped about all three axes', async () => {
    expect(parseList('[[0,0,0,[90,0,0],2]]')).toEqual([{ pos: [0, 0, 0], turn: 0, size: 2, tip: [90, 0] }]);
    const p = { layout: 'list', list: '[[0,0,0,[90,0,0]]]', seed: 1, turnVariety: 0, sizeVariety: 0, colorVariety: 0, order: 'turn', lean: 0, steepest: 90, lowest: -1e7, highest: 1e7, sink: 0 } as ArrayParams;
    const [copy] = placeCopies(p, [{ min: [-1, 0, -1], max: [1, 1, 1] }], null);
    // +y is tipped to +z
    expect(applyPoint(copy.matrix, [0, 1, 0])[2]).toBeCloseTo(1);
    await made({ parts: { a: { recipe: 'box 1 1 1', copies: { list: [[0, 0, 0, [45, 0, 0]], [3, 0, 0, 30, 2]] } } } });
  });
  it('camera.to beside follow is an offset from the part', async () => {
    const input = (to?: number[]): SceneInput => ({ parts: { car: { recipe: 'box 2 2 2', path: { points: [[0, 0, 0], [0, 0, 20]] } } }, camera: { from: [30, 10, 0], follow: 'car', ...(to ? { to } : {}) } });
    const aim = async (to?: number[]) => (await made(input(to))).build.graph.nodes.find((n) => n.id === 'cam')!.params.targetY as number;
    expect(await aim([0, 5, 0])).toBeGreaterThan(await aim());
  });
  it('says how far out of the picture a part is, and to which side', async () => {
    const r = await made({ parts: { a: { recipe: 'box 10 10 10' }, b: { recipe: 'box 2 2 2', at: [200, 0, 0] } }, camera: { from: [0, 0, -40], to: 'a' } });
    expect(r.text).toMatch(/b: outside the camera's view, [\d.]+ to the right of the picture/);
  });
  it('hints: the largest bevel, by place or by name, glow', async () => {
    await expect(buildRecipe('box 1 1 1 | bevel sharp 2')).rejects.toThrow(/largest that works here is about 0\.(4|5)/);
    await expect(buildRecipe('sphere r=2')).rejects.toThrow(/by its place/);
    await expect(buildRecipe('rrect 4 4 1 8 | at 0 0 0')).rejects.toThrow(/written by name, like steps=/);
    await expect(buildRecipe('box 1 1 1 | rot x=90')).rejects.toThrow(/write the numbers in order/);
    expect((lookParams({ base: 'matte', glow: 2 }) as { error: string }).error).toMatch(/emissionStrength/);
    expect((lookParams('glow') as { error: string }).error).toMatch(/glowing <colour>/);
  });
});

describe('the overlap check', () => {
  const car = (hold: boolean): SceneInput => ({
    parts: {
      floor: { recipe: 'box 80 2 80 | at 0 -1 0' },
      car: { parts: { wheel: { recipe: 'cyl 2 1 24 | rot 0 0 90', roll: 2, copies: { list: [[3, 2, 4], [-3, 2, 4], [3, 2, -4], [-3, 2, -4]] } } }, path: { points: [[0, 0, -20], [0, 0, 20]], wheelbase: 8, hold, poses: [['1s', {}], ['2s', { lift: 3 }]] } },
    },
  });
  it('says wheels that stay in the air to the end, and nothing when the move comes back', async () => {
    expect((await made(car(true))).text).toMatch(/! car: wheels 3 above floor from [\d.]+ s to the end/);
    expect((await made(car(false))).text).not.toMatch(/above floor/);
  });
  it('goes through 200 overlapping copies and the parts that move among them', async () => {
    const list = (odd: number) => Array.from({ length: 98 }, (_, i) => [((i * 2 + odd) % 14) * 1.05, 0.5, Math.floor((i * 2 + odd) / 14) * 1.05]);
    const r = await made({
      parts: {
        balls: { recipe: 'sphere 0.62 32', copies: { list: list(1) } },
        boxes: { recipe: 'box 1.1 1 1 | bevel sharp 0.1 3', copies: { list: list(0) } },
        ball: { recipe: 'sphere 1 48', path: { points: [[0, 1.4, 0], [14, 1.4, 14]] } },
      },
    });
    expect(r.text).toMatch(/cuts/);
    expect(r.text).not.toMatch(/ran out of time/);
  }, 30000);
});
