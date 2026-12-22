import { describe, expect, it } from 'vitest';
import { createRegistry } from '../cli/nodes';
import { makeScene } from './scene-tool';
import type { SceneInput } from './scene-request';
import type { ToolCtx } from './tools';

const ctx: ToolCtx = { registry: createRegistry(), appUrl: 'https://example.test/app/' };

const DAWN = {
  unit: 'm',
  seconds: 6,
  parts: {
    ground: { recipe: 'box 20 0.2 20 | at 0 -0.1 0', look: 'matte white' },
    post: { recipe: 'box 0.3 2 0.3 | at 0 1 0', look: 'clay' },
  },
  lights: { lamp: { at: [1, 2, 1], brightness: { keys: [[0, 2], [6, 0]] }, color: { keys: [[0, '#4060ff'], [6, '#ffa040']] } } },
  sun: { from: { keys: [[0, [0, -6]], [6, [20, 14]]] }, strength: { keys: [[0, 0], [6, 1]] } },
  ambient: { keys: [[0, 0.05], [6, 0.4]] },
  sky: { sky: 'backdrop', brightness: { keys: [[0, 0.2], [6, 1]] } },
  backdrop: { keys: [[0, ['#05070f', '#101830']], [3, ['#20305a', '#c06050']], [6, ['#4a70b0', '#ffd090']]] },
  haze: { amount: { keys: [[0, 0.5], [6, 0.2]] }, color: { keys: [[0, '#101830'], [6, '#d0b090']] } },
  finish: { exposure: { keys: [[0, -1], [6, 0]] } },
} as unknown as SceneInput; // (keys are not in the plain types)

describe('make_scene light over time', () => {
  it('writes each as keyframes wired into the setting, and draws the sun in a backdrop sky', async () => {
    const r = await makeScene(ctx, DAWN);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const { nodes, edges } = r.build.graph;
    const into = (type: string) => edges.filter((e) => nodes.find((n) => n.id === e.to.node)!.type === type).map((e) => `${nodes.find((n) => n.id === e.from.node)!.type}.${e.from.port}>${e.to.port}`);
    expect(into('scene-3d')).toEqual(expect.arrayContaining(['keyframes.value>lightAzimuth', 'keyframes.value2>lightElevation', 'keyframes.value>sun', 'keyframes.value>ambient']));
    expect(nodes.find((n) => n.type === 'scene-3d')!.params).toMatchObject({ sunDisc: 3, lightElevation: -6, sun: 0, ambient: 0.05 });
    expect(into('light-3d').sort()).toEqual(['keyframes-color.color>color', 'keyframes.value>brightness']);
    expect(into('sky')).toEqual(expect.arrayContaining(['keyframes.value>brightness', 'merge.image>picture']));
    expect(into('fog-3d')).toEqual(expect.arrayContaining(['keyframes.value>density', 'keyframes-color.color>color']));
    expect(into('exposure')).toContain('keyframes.value>stops');
    expect(nodes.filter((n) => n.type === 'gradient')).toHaveLength(3);
    expect(into('merge').filter((w) => w === 'keyframes.value>opacity')).toHaveLength(2);
    expect(r.times!.length).toBeGreaterThan(1);
    // the request keeps the keys, so a "change" keeps them too
    expect(r.request!.sun).toEqual(DAWN.sun);
  });

  it('says what is wrong in keys', async () => {
    const r = await makeScene(ctx, { ...DAWN, ambient: { keys: [[0, 'dark']] } as never });
    expect((r as { errors: string[] }).errors.join('\n')).toContain('ambient: {"keys"');
  });
});
