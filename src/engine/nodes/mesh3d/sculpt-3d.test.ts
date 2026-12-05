import { describe, expect, it } from 'vitest';
import { primitiveMesh } from '../../lib/primitive-mesh';
import { modelValue } from '../../lib/model-value';
import { worldBox } from '../../lib/sculpt';
import { DEFAULT_WORK_CAMERA } from '../../../ui/viewer/orbitView';
import sculpt, { sculptCamera, sculptKey, sculptLive } from './sculpt-3d.node';

const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mesh = primitiveMesh('sphere')!;
const model = modelValue([{ mesh, matrix: IDENT } as never]);
const params = Object.fromEntries(Object.entries(sculpt.params).map(([k, p]) => [k, (p as { default: unknown }).default]));

const run = (path: string, cam: unknown) => {
  const ctx = { params, path, in: { model, camera: cam }, canvas: { width: 640, height: 400 }, wants: () => false } as never;
  return (sculpt.render as (c: never) => unknown)(ctx);
};

describe('Sculpt 3D camera input', () => {
  it('is an optional camera socket that is not shown until it is wired', () => {
    const c = (sculpt.inputs as Record<string, { type: string; required?: boolean; visibleIf?: () => boolean }>).camera;
    expect(c.type).toBe('camera');
    expect(c.required).toBeFalsy();
    expect(c.visibleIf?.()).toBe(false);
  });
  it('without a wired camera it draws with the built-in View turn / View tilt camera (unchanged)', async () => {
    await run('s1', null);
    const box = worldBox([{ bounds: mesh.bounds, matrix: IDENT }]);
    expect(sculptLive.get('s1')!.camera).toEqual(sculptCamera(box, 0, 15, 640, 400));
  });
  it('a wired camera is the one drawn with and the one published for brush picking', async () => {
    await run('s2', DEFAULT_WORK_CAMERA);
    expect(sculptLive.get(sculptKey([], 's2'))!.camera).toBe(DEFAULT_WORK_CAMERA);
  });
});
