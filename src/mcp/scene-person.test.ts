import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { RIDE_DEFAULTS, ridePoseAt, type RideParams } from '../engine/lib/ride';
import { pointsPath } from '../engine/lib/path-shapes';
import type { Vec3 } from '../engine/types';
import { boxParts, clockAt } from './scene-build';
import { groundOf, readyBody, stopsAt } from './scene-person';
import { makeScene } from './scene-tool';
import type { SceneInput } from './scene-request';
import type { ToolCtx } from './tools';

const ctx: ToolCtx = { registry: createRegistry(), appUrl: 'https://example.test/app/' };

const WALKER: SceneInput = {
  name: 'Hurt walk',
  unit: 'cm',
  seconds: 12,
  parts: {
    floor: { recipe: 'box 2000 10 2000 | at 0 -5 0', look: 'matte white' },
    man: {
      person: { height: 180, hurt: 0.6, hand: 'belly', clothes: { coat: '#3d4a3a', scarf: '#6e2a22' }, actions: [[0, 'walk'], [6, 'idle'], [7, 'kneel-down'], [8.2, 'kneel', { blend: 0.3 }], [9.5, 'fall-side'], [11.2, 'lie-side']] },
      on: 'floor',
      path: { points: [[-400, 0], [-100, 0], [0, 0]] },
    },
  },
  lights: { lamp: { at: [0, 40, 40], in: 'man', brightness: 0.5 } },
  camera: { from: [0, 200, -600], to: 'man', follow: 'man' },
};

describe('make_scene person', () => {
  it('builds a person that walks a path on land and acts, in the caller’s unit', async () => {
    const r = await makeScene(ctx, WALKER);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const nodes = r.build.graph.nodes;
    const of = (type: string) => nodes.filter((n) => n.type === type);
    expect(of('action-sequence')).toHaveLength(1);
    expect(of('character-3d')).toHaveLength(1);
    // each body part keeps its bone's name (parts of one look are not joined)
    expect(of('modeler-3d').map((n) => n.params.partName).filter(Boolean)).toEqual(expect.arrayContaining(['head', 'hair@head', 'upperArmLeft', 'footRight', 'scarf@chest']));
    const wires = r.build.graph.edges.map((e) => `${e.from.port}>${e.to.port}`);
    expect(wires).toEqual(expect.arrayContaining(['body>pose', 'motion>motion', 'model>parts', 'bone>motion']));
    // the person stops where it is done walking
    expect(of('follow-path').find((n) => n.params.stopAt === 6)).toBeDefined();
    expect(r.text).toContain('man:');
    // 1.8 m tall (180 cm), standing on the floor at the start
    const line = r.text.split('\n').find((l) => l.startsWith('- man:'))!;
    expect(line).toMatch(/- man: [\d.]+ x 1(7|8)\d(\.\d+)? x/);
  });

  it('a follow camera keeps its distance to a person to the end of a long walk', async () => {
    const man = WALKER.parts.man;
    const r = await makeScene(ctx, {
      ...WALKER,
      unit: 'm',
      seconds: 20,
      parts: { floor: { recipe: 'box 40 0.1 40 | at 0 -0.05 0', look: 'matte white' }, man: { person: { actions: [[0, 'walk'], [19.6, 'idle']] }, on: 'floor', path: { points: [[-10, 0], [0, 0], [10, 0]] } } },
      lights: {},
      camera: { from: [-10, 2, -6], to: 'man', follow: 'man' },
    });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { nodes, edges } = r.build.graph;
    const fed = (id: string, port: string) => nodes.find((n) => n.id === edges.find((e) => e.to.node === id && e.to.port === port)!.from.node)!;
    const placeAt = (follow: (typeof nodes)[number], seconds: number) => {
      const path = fed(follow.id, 'path').params;
      const points = String(path.points).split('\n').map((l) => l.split(',').map(Number) as Vec3);
      const params = { ...RIDE_DEFAULTS, ...follow.params } as RideParams;
      return ridePoseAt(pointsPath(points, false, path.smooth as number), params, clockAt(seconds / 20, 20)).pos;
    };
    const cam = nodes.find((n) => n.type === 'camera')!;
    const world = nodes.find((n) => n.id === 'world')!.params as Record<string, number>;
    const person = nodes.find((n) => n.id === 'man_ride')!;
    const watched = fed(cam.id, 'lookAt');
    const distance = (s: number) => {
      const who = placeAt(person, s).map((v, i) => v * world.objectScale + [world.moveX, world.moveY, world.moveZ][i]);
      const rides = placeAt(watched, s);
      return Math.hypot(...[cam.params.posX, cam.params.posY, cam.params.posZ].map((v, i) => (v as number) + rides[i] - who[i]));
    };
    for (const s of [15, 19]) expect(Math.abs(distance(s) / distance(5) - 1)).toBeLessThan(0.02);
  });

  it('wires drips from the belly and footprints from the feet, on the ground, and keeps the lamp on the chest', async () => {
    const man = WALKER.parts.man;
    const r = await makeScene(ctx, { ...WALKER, parts: { ...WALKER.parts, man: { ...man, person: { ...man.person, drips: { color: '#800000', every: 0.4 }, footprints: true } } } });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { nodes, edges } = r.build.graph;
    const one = (type: string) => nodes.find((n) => n.type === type)!;
    const into = (id: string) => edges.filter((e) => e.to.node === id).map((e) => `${e.from.port}>${e.to.port}`);
    expect(into(one('drips').id).sort()).toEqual(['bone>motion', 'model>surface']);
    expect(into(one('footprints').id).sort()).toEqual(['leftFoot>leftFoot', 'model>surface', 'rightFoot>rightFoot']);
    // the lamp keeps the chest, so the drips follow a second copy of the body at the belly
    expect(nodes.filter((n) => n.type === 'character-3d').map((n) => n.params.bone).sort()).toEqual(['chest', 'spine']);
    const bad = await makeScene(ctx, { parts: { man: { person: { drips: { from: 'ear' } as never } } } });
    expect((bad as { errors: string[] }).errors.join()).toContain('drips.from');
  });

  it('a spirit is a second copy of the person and the fallen body, wired into a Spirit over the picture', async () => {
    const r = await makeScene(ctx, { ...WALKER, parts: { ...WALKER.parts, soul: { spirit: { of: 'man', start: 11, ghosts: 3 } } }, style: 'psx' });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { nodes, edges } = r.build.graph;
    const spirit = nodes.find((n) => n.type === 'spirit')!;
    expect(spirit.params).toMatchObject({ start: 11, ghosts: 3 });
    expect(edges.filter((e) => e.to.node === spirit.id).map((e) => e.to.port).sort()).toEqual(['camera', 'depth', 'from', 'picture', 'shape']);
    expect(nodes.filter((n) => n.type === 'action-sequence').map((n) => n.params.actions)).toContain('0 float');
    expect(edges.some((e) => e.from.node === spirit.id && nodes.find((n) => n.id === e.to.node)!.type === 'dither')).toBe(true);
    const bad = await makeScene(ctx, { parts: { soul: { spirit: { of: 'nobody', pose: 'hover' } } } });
    const said = (bad as { errors: string[] }).errors.join('\n');
    expect(said).toContain('spirit.of');
    expect(said).toContain('spirit.pose');
  });

  it('says what is wrong in a person', async () => {
    const bad = await makeScene(ctx, { parts: { man: { person: { hurt: 3, actions: [[0, 'swagger']] }, copies: { row: 2, step: [1, 0, 0] } } } });
    expect(bad.ok).toBe(false);
    const said = (bad as { errors: string[] }).errors.join('\n');
    expect(said).toContain('hurt');
    expect(said).toContain('swagger');
    expect(said).toContain('copies');
  });

  it('has a ready body of parts under 400 triangles', async () => {
    const body = readyBody({ hat: '#222222', scarf: '#aa0000' });
    expect(Object.keys(body).length).toBeGreaterThanOrEqual(19);
    const { buildRecipe } = await import('../engine/lib/recipe');
    let triangles = 0;
    for (const p of Object.values(body)) triangles += (await buildRecipe(p.recipe!)).mesh.f.reduce((n, f) => n + f.length - 2, 0);
    expect(triangles).toBeLessThan(400);
  });

  it('finds the ground under a spot, and when the walking is over', async () => {
    const ground = groundOf(await boxParts(10, 2, 10));
    expect(ground(1, 1)).toBeCloseTo(2);
    expect(ground(40, 0)).toBeNull();
    expect(stopsAt([{ at: 0, move: 'walk', blend: 0.4, speed: 1 }, { at: 5, move: 'idle', blend: 0.4, speed: 1 }])).toEqual({ from: 0, to: 5 });
  });
});
