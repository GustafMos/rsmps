import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { boxParts } from './scene-build';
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
