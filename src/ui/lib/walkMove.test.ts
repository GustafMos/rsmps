import { describe, expect, it } from 'vitest';
import { WALK_ZERO } from '../../engine/lib/walk';
import { axesFromKeys, DEFAULT_KEYS, keysOf, lookFromDrag, mergeAxes, RUN_FACTOR, stepWalk, stickAxes, wrapDeg } from './walkMove';

const opts = { mode: 'walk' as const, speed: 1, dt: 1, baseYaw: 0, basePitch: 0 };
const none = { x: 0, y: 0, z: 0, turn: 0, run: false };
const noLook = { dTurn: 0, dLook: 0 };

describe('keys to movement', () => {
  it('W A S D and the arrow keys', () => {
    expect(axesFromKeys(new Set(['w']), DEFAULT_KEYS)).toMatchObject({ z: 1, x: 0 });
    expect(axesFromKeys(new Set(['s', 'a']), DEFAULT_KEYS)).toMatchObject({ z: -1, x: -1 });
    expect(axesFromKeys(new Set(['arrowup']), DEFAULT_KEYS).z).toBe(1);
    expect(axesFromKeys(new Set(['arrowright']), DEFAULT_KEYS).turn).toBeGreaterThan(0);
    expect(axesFromKeys(new Set(['e']), DEFAULT_KEYS).y).toBe(1);
    expect(axesFromKeys(new Set(['q', 'e']), DEFAULT_KEYS).y).toBe(0);
    expect(axesFromKeys(new Set(['shift']), DEFAULT_KEYS).run).toBe(true);
  });
  it('uses the keys set in the node, with blanks falling back to the defaults', () => {
    const keys = keysOf({ kForward: 'I', kBack: ' ', kRun: 'Control' });
    expect(keys.forward).toBe('i');
    expect(keys.back).toBe('s');
    expect(axesFromKeys(new Set(['i', 'control']), keys)).toMatchObject({ z: 1, run: true });
  });
  it('merging keys with the joystick stays within -1..1', () => {
    expect(mergeAxes({ ...none, z: 1 }, { z: 0.8 }).z).toBe(1);
  });
});

describe('stepWalk', () => {
  it('forward goes along the facing direction (+z at heading 0) at the speed, and scales with time', () => {
    const s = stepWalk(WALK_ZERO, { ...none, z: 1 }, noLook, { ...opts, speed: 0.8, dt: 0.5 });
    expect(s.moveZ).toBeCloseTo(0.4, 6);
    expect(s.moveX).toBeCloseTo(0, 6);
  });
  it('turning first changes where forward points', () => {
    const s = stepWalk(WALK_ZERO, { ...none, z: 1 }, { dTurn: 90, dLook: 0 }, opts);
    expect(s.turn).toBe(90);
    expect(s.moveX).toBeCloseTo(1, 6);
    expect(s.moveZ).toBeCloseTo(0, 6);
  });
  it('the base heading of the input camera counts', () => {
    const s = stepWalk(WALK_ZERO, { ...none, z: 1 }, noLook, { ...opts, baseYaw: 90 });
    expect(s.moveX).toBeCloseTo(1, 6);
  });
  it('strafing is sideways, to the right for D', () => {
    const s = stepWalk(WALK_ZERO, { ...none, x: 1 }, noLook, opts);
    expect(s.moveX).toBeCloseTo(1, 6);
    expect(s.moveZ).toBeCloseTo(0, 6);
    const t = stepWalk({ ...WALK_ZERO, turn: 90 }, { ...none, x: 1 }, noLook, opts);
    expect(t.moveZ).toBeCloseTo(-1, 6);
  });
  it('diagonals are not faster', () => {
    const s = stepWalk(WALK_ZERO, { ...none, x: 1, z: 1 }, noLook, opts);
    expect(Math.hypot(s.moveX, s.moveZ)).toBeCloseTo(1, 3);
  });
  it('walk mode stays on the ground when looking up; fly follows the view', () => {
    const walk = stepWalk({ ...WALK_ZERO, lookUp: 45 }, { ...none, z: 1 }, noLook, opts);
    expect(walk.moveY).toBe(0);
    expect(walk.moveZ).toBeCloseTo(1, 3);
    const fly = stepWalk({ ...WALK_ZERO, lookUp: 45 }, { ...none, z: 1 }, noLook, { ...opts, mode: 'fly' });
    expect(fly.moveY).toBeCloseTo(Math.SQRT1_2, 3);
    expect(fly.moveZ).toBeCloseTo(Math.SQRT1_2, 3);
  });
  it('up and down keys change the height in both modes', () => {
    expect(stepWalk(WALK_ZERO, { ...none, y: 1 }, noLook, opts).moveY).toBeCloseTo(1, 6);
    expect(stepWalk(WALK_ZERO, { ...none, y: -1 }, noLook, { ...opts, mode: 'fly' }).moveY).toBeCloseTo(-1, 6);
  });
  it('run is faster', () => {
    expect(stepWalk(WALK_ZERO, { ...none, z: 1, run: true }, noLook, opts).moveZ).toBeCloseTo(RUN_FACTOR, 6);
  });
  it('looking up and down stops at 89 degrees', () => {
    expect(stepWalk(WALK_ZERO, none, { dTurn: 0, dLook: 500 }, opts).lookUp).toBe(89);
    expect(stepWalk(WALK_ZERO, none, { dTurn: 0, dLook: -500 }, opts).lookUp).toBe(-89);
  });
  it('turn wraps so the number stays small, and nothing changes when nothing is held', () => {
    expect(wrapDeg(190)).toBe(-170);
    expect(stepWalk({ ...WALK_ZERO, turn: 175 }, none, { dTurn: 10, dLook: 0 }, opts).turn).toBe(-175);
    expect(stepWalk(WALK_ZERO, none, noLook, opts)).toEqual(WALK_ZERO);
  });
  it('the arrow keys turn with time', () => {
    expect(stepWalk(WALK_ZERO, { ...none, turn: 90 }, noLook, { ...opts, dt: 0.5 }).turn).toBe(45);
  });
});

describe('drag and joystick', () => {
  it('dragging right turns right and dragging up looks up', () => {
    expect(lookFromDrag(10, 0, 0.3)).toEqual({ dTurn: 3, dLook: -0 });
    expect(lookFromDrag(0, -10, 0.3).dLook).toBeCloseTo(3, 9);
  });
  it('the stick: up is forward, full tilt is 1, inside the dead centre is nothing', () => {
    expect(stickAxes(0, -52, 52)).toMatchObject({ x: 0, z: 1, mag: 1 });
    expect(stickAxes(26, 0, 52)).toMatchObject({ x: 0.5, z: -0 });
    expect(stickAxes(300, 0, 52).mag).toBe(1);
    expect(stickAxes(0, 0, 52)).toEqual({ x: 0, z: 0, mag: 0 });
  });
});
