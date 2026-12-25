import { describe, expect, it } from 'vitest';
import { Registry } from '../../engine/define';
import { addNode, connect } from '../../engine/graph';
import { addLight } from '../../engine/lib/light-setup';
import { RELIGHT_CAMERA } from '../../engine/lib/relight';
import { registerBuiltins } from '../../engine/nodes';
import { DEFAULT_PROJECT, type GraphDoc } from '../../engine/types';
import { depthFactorForDrag, dragDepth, dragMove, lensOf, projectPoint, rayAt, type V3 } from './gizmoMath';
import { gizmoTarget } from './gizmoTarget';
import { answersTooSlow, anythingMoves, behind, coneEnds, depthWords, lampMoves, lampsFeeding, lightHost, partPlace, placeDot, whatMoves } from './lightHandles';

const reg = new Registry();
registerBuiltins(reg);
const empty = (): GraphDoc => ({ schema: 'rsmps/graph', version: 2, name: 't', project: { ...DEFAULT_PROJECT }, nodes: [], edges: [] });
const add = (g: GraphDoc, type: string) => addNode(g, reg, type, { x: 0, y: 0 });
const wire = (g: GraphDoc, from: string, port: string, to: string, into: string) => connect(g, reg, { node: from, port }, { node: to, port: into });

const lens = lensOf(RELIGHT_CAMERA, 1280, 720);
const frame = { l: 0, t: 0, w: 640, h: 360 };

describe('lamp handle maths', () => {
  const lamp: V3 = [-1.6, 1.0, -2.2];

  it('projects a lamp into the picture and back again', () => {
    const p = projectPoint(lens, lamp);
    const ray = rayAt(lens, p.x, p.y)!;
    const t = Math.hypot(lamp[0] - ray.ro[0], lamp[1] - ray.ro[1], lamp[2] - ray.ro[2]);
    ray.rd.forEach((d, i) => expect(ray.ro[i] + d * t).toBeCloseTo(lamp[i], 6));
  });

  it('a plane drag puts the lamp under the finger at the same distance into the picture', () => {
    const p = projectPoint(lens, lamp);
    const moved = dragMove(lens, lamp, p, { x: p.x + 0.2, y: p.y + 0.1 })!;
    const q = projectPoint(lens, moved);
    expect(q.x).toBeCloseTo(p.x + 0.2, 6);
    expect(q.y).toBeCloseTo(p.y + 0.1, 6);
    expect(moved[2]).toBeCloseTo(lamp[2], 6);
  });

  it('the depth handle takes a lamp behind the subject without moving its dot, and the words say so', () => {
    const far = dragDepth(lens, lamp, depthFactorForDrag(-250));
    expect(far[2]).toBeGreaterThan(0.5);
    const [a, b] = [projectPoint(lens, lamp), projectPoint(lens, far)];
    expect(b.x).toBeCloseTo(a.x, 6);
    expect(b.y).toBeCloseTo(a.y, 6);
    expect(behind(lens, lamp, [0, 0, 0])).toBeLessThan(0);
    expect(depthWords(lens, lamp, [0, 0, 0])).toBe('in front · Z -2.20');
    expect(depthWords(lens, far, [0, 0, 0])).toMatch(/^behind · Z /);
  });

  it('an aim drag moves the aim point only in the plane facing the camera', () => {
    const aim: V3 = [0, 0, 0];
    const p = projectPoint(lens, aim);
    const moved = dragMove(lens, aim, p, { x: p.x - 0.1, y: p.y })!;
    expect(moved[0]).toBeLessThan(-0.1);
    expect(moved[2]).toBeCloseTo(0, 6);
  });

  it('a lamp off the picture waits at the edge, pointing its way', () => {
    const on = placeDot(lens, [0, 0, 0], frame, 640, 360);
    expect(on).toMatchObject({ off: false });
    expect(on.x).toBeCloseTo(320, 6);
    expect(on.y).toBeCloseTo(180, 6);
    const right = placeDot(lens, [20, 0, 0], frame, 640, 360);
    expect(right).toMatchObject({ off: true, x: 624 });
    expect(right.angle).toBeCloseTo(0, 6);
    // behind the camera
    const back = placeDot(lens, [-2, 0, -9], frame, 640, 360);
    expect(back.off).toBe(true);
    expect(back.x).toBe(16);
  });

  it('the two cone lines end on either side of the aim point, as wide as the cone', () => {
    const [a, b] = coneEnds(lens, [0, 2, 0], [0, 0, 0], 60)!;
    expect(Math.abs(a[0] - b[0])).toBeCloseTo(4 * Math.tan(Math.PI / 6), 6);
    expect(coneEnds(lens, [0, 0, 0], [0, 0, 0], 60)).toBeNull();
  });

  it('finds where a carried lamp really is from its part', () => {
    const at = partPlace([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 3, 0, 0, 1], { pos: [1, 1, 1], dir: [0, -1, 0] });
    expect(at.pos).toEqual([4, 1, 1]);
    expect(at.dir).toEqual([0, -1, 0]);
  });
});

describe('which lamps get handles', () => {
  const scene = () => {
    const s = add(empty(), 'scene-3d');
    const lit = addLight(s.graph, reg, s.node.id);
    return { g: lit.graph, scene: s.node.id, lamp: lit.lightId };
  };

  it('those of the viewed 3D Scene, also seen through an effect and an Output', () => {
    const a = scene();
    const blur = add(a.g, 'blur');
    const out = add(blur.graph, 'image-out');
    let g = wire(out.graph, a.scene, 'image', blur.node.id, 'image');
    g = wire(g, blur.node.id, 'image', out.node.id, 'image');
    for (const viewed of [a.scene, blur.node.id, out.node.id]) {
      expect(lightHost(g, reg, viewed, null)).toMatchObject({ id: a.scene, kind: 'scene', lamps: [{ id: a.lamp, via: null, motion: false }] });
    }
    // not for an unrelated picture, nor for the Light's own
    expect(lightHost(g, reg, a.lamp, a.lamp)).toBeNull();
    expect(lightHost(g, reg, null, null)).toBeNull();
  });

  it('through a model node in between, marked as carried by it', () => {
    const a = scene();
    const second = add(a.g, 'light-3d');
    const arr = add(second.graph, 'copies-on-points');
    let g = wire(arr.graph, second.node.id, 'model', arr.node.id, 'model');
    g = wire(g, arr.node.id, 'model', a.scene, 'models');
    expect(lampsFeeding(g, a.scene, reg).map((l) => [l.id, l.via])).toEqual([[a.lamp, null], [second.node.id, arr.node.id]]);
  });

  it('a Motion on the lamp is noted', () => {
    const a = scene();
    const m = add(a.g, 'physics');
    const g = wire(m.graph, m.node.id, 'motion1', a.lamp, 'motion');
    expect(lampsFeeding(g, a.scene, reg)[0].motion).toBe(true);
  });

  it('the lamps of a Relight, and a selected lamp of a scene behind it takes over', () => {
    const a = scene();
    const r = add(a.g, 'relight');
    let g = wire(r.graph, a.scene, 'image', r.node.id, 'image');
    expect(lightHost(g, reg, r.node.id, null)?.id).toBe(a.scene);
    const lit = addLight(g, reg, r.node.id);
    g = lit.graph;
    expect(lightHost(g, reg, r.node.id, null)).toMatchObject({ id: r.node.id, kind: 'relight', lamps: [{ id: lit.lightId }] });
    expect(lightHost(g, reg, r.node.id, a.lamp)?.id).toBe(a.scene);
  });

  it('a selected Light hides the handles of the only 3D object', () => {
    const a = scene();
    const obj = add(a.g, 'object-3d');
    const g = wire(obj.graph, obj.node.id, 'model', a.scene, 'models');
    expect(gizmoTarget(g, [], a.scene, [], reg)).toBe(obj.node.id);
    expect(gizmoTarget(g, [a.lamp], a.scene, [], reg)).toBeNull();
  });
});

describe('the handles while playing', () => {
  const lamp = (id: string, o: Partial<{ keyed: boolean; valueVaries: boolean; carriedVaries: boolean }> = {}) => ({ id, keyed: false, valueVaries: false, carriedVaries: false, ...o });
  const still = { wiredCamera: true, cameraVaries: false, hostKeyed: false, lamps: [lamp('a'), lamp('b')] };

  it('nothing moves under a still camera and still lamps', () => {
    const m = whatMoves(still);
    expect(anythingMoves(m)).toBe(false);
    expect(lampMoves(m, 'a')).toBe(false);
  });

  it('a moving camera moves every handle; a moving lamp only its own', () => {
    const cam = whatMoves({ ...still, cameraVaries: true });
    expect(lampMoves(cam, 'a') && lampMoves(cam, 'b')).toBe(true);
    for (const how of ['keyed', 'valueVaries', 'carriedVaries'] as const) {
      const m = whatMoves({ ...still, lamps: [lamp('a', { [how]: true }), lamp('b')] });
      expect(anythingMoves(m)).toBe(true);
      expect([lampMoves(m, 'a'), lampMoves(m, 'b')]).toEqual([true, false]);
    }
  });

  it('keyed settings of the host move the camera only when none is wired', () => {
    expect(whatMoves({ ...still, hostKeyed: true }).camera).toBe(false);
    expect(whatMoves({ ...still, wiredCamera: false, hostKeyed: true }).camera).toBe(true);
    expect(whatMoves({ ...still, wiredCamera: false }).camera).toBe(false);
  });

  it('hides only when the answers are slow on average, not for one slow first one', () => {
    expect(answersTooSlow([400])).toBe(false);
    expect(answersTooSlow([20, 30, 25])).toBe(false);
    expect(answersTooSlow([200, 220])).toBe(true);
    expect(answersTooSlow([20, 20, 20, 300])).toBe(false);
    // only the last four count
    expect(answersTooSlow([900, 900, 20, 20, 20, 20])).toBe(false);
  });
});

describe('lamps of the depth smoke nodes', () => {
  it('are found for the drag handles', () => {
    for (const type of ['smoke-from-depth', 'depth-fire-smoke']) {
      const host = add(empty(), type);
      const lit = addLight(host.graph, reg, host.node.id);
      expect(lightHost(lit.graph, reg, host.node.id, null)).toMatchObject({ id: host.node.id, kind: 'smoke', lamps: [{ id: lit.lightId }] });
    }
  });
});
