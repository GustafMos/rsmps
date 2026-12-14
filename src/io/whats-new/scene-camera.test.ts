import { describe, expect, it } from 'vitest';
import { ALL_TRIES } from './index';

/**
 * Without a Camera a 3D Scene frames all its models, so moving one cube re-frames the view and every cube seems to move
 * (reported by the owner in beta 4 as every cube moving when one was moved). A try that asks the user to move something in a 3D Scene wires a Camera.
 */
describe('tries with a 3D Scene', () => {
  it('beta 4 tries that move a model in a scene have a Camera wired into it', () => {
    const tries = ALL_TRIES.filter((t) => t.version === '0.90.0-beta.4' && t.nodes.some((n) => n.type === 'scene-3d'));
    expect(tries.length).toBeGreaterThanOrEqual(3);
    for (const t of tries) {
      const scene = t.nodes.find((n) => n.type === 'scene-3d')!;
      expect(t.wires.some((w) => w.endsWith(`>${scene.id}.camera`) && w.startsWith(`${t.nodes.find((n) => n.type === 'camera')?.id}.camera`)), t.id).toBe(true);
    }
  });
});
