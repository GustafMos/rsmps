import { describe, expect, it } from 'vitest';
import { MOTION_PORT, paramBundles, paramMotion, Registry } from '../../engine/define';
import { defaultParams } from '../../engine/engine';
import { registerBuiltins } from '../../engine/nodes';
import { cameraNodes, canShowInAr, hasCameraInput, setCameraFor } from '../../engine/lib/ar-setup';
import { addNode, connect, createGraph } from '../../engine/graph';
import { canBePhysical, colliderFor } from '../../engine/lib/physics/objects';
import { driveWires, drivableNodes } from '../../engine/lib/physics/wiring';
import { PIVOT_KEYS } from '../../engine/lib/gen-3d';
import type { NodeInstance } from '../../engine/types';
import { nodeDisplayName } from './nodeTitle';
import { drivenParams, resetPatch, transformOf } from './xform3d';
import { gizmoTarget } from '../viewer/gizmoTarget';
import { modelBottomY } from './pivotBounds';

const reg = new Registry();
registerBuiltins(reg);
const SPLATS = ['splat-3d', 'splat-train', 'image-to-splats'];
const node = (type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id: type, type, x: 0, y: 0, params }) as unknown as NodeInstance;

describe('splats are 3D objects', () => {
  it('every splat node has the object-3d transform names, and the one-wire bundles for them', () => {
    for (const type of [...SPLATS, 'object-3d']) {
      const def = reg.get(type)!;
      const ports = paramBundles(def).map((b) => b.port);
      expect(ports, type).toEqual(expect.arrayContaining(['pos@xyz', 'rot@xyz', 'pivot@xyz']));
      expect(paramMotion(def)?.port, type).toBe(MOTION_PORT);
      expect(paramMotion(def)?.scale, type).toBe('objectScale');
      expect(transformOf(def)?.kind, type).toBe('object');
      expect(transformOf(def)?.pivot, type).toEqual({ pivotX: 0, pivotY: 0, pivotZ: 0 });
    }
  });

  it('a project saved before (no pivot keys, no new params) loads with the same values and a pivot in the middle', () => {
    // the keys of an old Gaussian Splat node: nothing about the pivot, nothing about an object transform on Picture to Splats
    const old = { file: ['a1'], autoFit: true, orientation: 'ydown', posX: 0.5, rotY: 40, objectScale: 1.3, splatSize: 1.2, shape: 'sharp' };
    const def = reg.get('splat-3d')!;
    const filled: Record<string, unknown> = { ...defaultParams(def), ...old };
    expect(filled).toMatchObject(old);
    for (const k of PIVOT_KEYS) expect(filled[k]).toBe(0);
    // Picture to Splats had no transform at all: its old params are unchanged and the new ones start neutral
    const pic = defaultParams(reg.get('image-to-splats')!);
    expect(pic).toMatchObject({ posX: 0, posY: 0, posZ: 0, objectScale: 1, rotX: 0, rotY: 0, rotZ: 0, pivotX: 0 });
    expect(pic.density).toBe(640);
  });

  it('a pivot is never a wire target name clash and every param name is unique to its node', () => {
    for (const type of SPLATS) {
      const def = reg.get(type)!;
      for (const k of Object.keys(def.params)) expect(k in def.inputs, `${type}.${k}`).toBe(false);
    }
  });

  it('they have a Camera section, can be shown in AR, can fall, and a camera list can take them', () => {
    for (const type of SPLATS) {
      expect(hasCameraInput(node(type), reg), type).toBe(true);
      expect(canShowInAr(node(type), reg), type).toBe(true);
      expect(canBePhysical(node(type), reg), type).toBe(true);
    }
    let g = createGraph('t');
    const cam = addNode(g, reg, 'camera', { x: 0, y: 0 });
    g = cam.graph;
    const sp = addNode(g, reg, 'splat-3d', { x: 0, y: 100 });
    g = sp.graph;
    expect(cameraNodes(g, reg).map((n) => n.id)).toContain(cam.node.id);
    g = setCameraFor(g, reg, [sp.node.id], cam.node.id);
    expect(g.edges.some((e) => e.to.node === sp.node.id && e.to.port === 'camera' && e.from.node === cam.node.id)).toBe(true);
  });

  it('Physics can drive a splat with one Motion wire, and the collider is a ball around the fitted scan', () => {
    let g = createGraph('t');
    const ph = addNode(g, reg, 'physics', { x: 0, y: 0 });
    g = ph.graph;
    const sp = addNode(g, reg, 'splat-3d', { x: 300, y: 0 });
    g = sp.graph;
    expect(drivableNodes(g, reg).map((d) => d.node.id)).toContain(sp.node.id);
    g = driveWires(g, reg, ph.node.id, 0, sp.node.id);
    expect(g.edges.some((e) => e.to.node === sp.node.id && e.to.port === 'pos@xyz')).toBe(true);
    const c = colliderFor({ ...node('splat-3d'), params: { autoFit: true, objectScale: 2 } });
    expect(c.spec.shape).toBe('sphere');
    expect(c.spec.size[0]).toBeCloseTo(1.9, 6);
    expect(colliderFor({ ...node('splat-3d'), params: { autoFit: false } }).spec.shape).toBe('box');
  });

  it('the viewer handles go to a splat, and a wire on Move leaves Move out of a reset', () => {
    let g = createGraph('t');
    const sp = addNode(g, reg, 'image-to-splats', { x: 0, y: 0 });
    g = sp.graph;
    expect(gizmoTarget(g, [sp.node.id], sp.node.id, [], reg)).toBe(sp.node.id);
    const t = transformOf(reg.get('image-to-splats')!)!;
    const wired = drivenParams(reg.get('image-to-splats')!, ['pos@xyz']);
    const patch = resetPatch(t, 'all', wired);
    expect(patch).toHaveProperty('rotX');
    expect(patch).not.toHaveProperty('posX');
    const src = addNode(g, reg, 'gradient', { x: 0, y: 200 });
    expect(connect(src.graph, reg, { node: src.node.id, port: 'image' }, { node: sp.node.id, port: 'image' }).edges).toHaveLength(1);
  });

  it('the Gaussian Splat title carries the file name like an imported model', () => {
    const names: Record<string, string> = { s1: 'living_room_scan.ply' };
    expect(nodeDisplayName({ type: 'splat-3d', params: { file: ['s1'] } }, reg.get('splat-3d'), (id) => names[id])).toBe('Gaussian Splat Living_');
    expect(nodeDisplayName({ type: 'splat-3d', params: { file: [] } }, reg.get('splat-3d'), (id) => names[id])).toBe('Gaussian Splat');
  });

  it('every splat node explains itself with a guide that names the viewer and Show in AR', () => {
    for (const type of SPLATS) {
      const guide = reg.get(type)!.guide!;
      expect(guide, type).toBeTruthy();
      const text = `${guide.does} ${guide.steps.join(' ')}`;
      expect(text, type).toMatch(/viewer/i);
      expect(text, type).toMatch(/Show in AR/);
    }
  });
});

describe('Bottom of the pivot', () => {
  it('a model: the lowest point after Fit to view, from its bounds', () => {
    // a 1 x 2 x 1 box: radius = half the diagonal; fitted so that radius becomes 0.95
    const y = modelBottomY({ min: [-0.5, 0, -0.5], max: [0.5, 2, 0.5] }, true);
    const radius = 0.5 * Math.hypot(1, 2, 1);
    expect(y).toBeCloseTo((-1 * 0.95) / radius, 9);
    expect(modelBottomY({ min: [-0.5, 3, -0.5], max: [0.5, 5, 0.5] }, false)).toBe(3);
  });
});
