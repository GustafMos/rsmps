import { describe, expect, it } from 'vitest';
import { Registry } from '../engine/define';
import { registerBuiltins } from '../engine/nodes';
import { validateGraph } from '../engine/graph';
import { starterGameGraph } from './templates';
import { combineControls, controlsFromKeys, controlsFromPad, controlsFromStick, readGameControl, setGameControls, clearGameControls } from './game-input';

describe('starter game graph', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const g = starterGameGraph();
  it('uses real nodes, valid wires, 60 fps and no loop', () => {
    for (const n of g.nodes) expect(registry.get(n.type), n.type).toBeTruthy();
    expect(validateGraph(g, registry)).toEqual([]);
    expect(g.project.fps).toBe(60);
    expect(g.project.loop).toBe(false);
    expect(g.edges.some((e) => e.from.node === 'drive' && e.to.node === 'car' && e.to.port === 'xform@motion')).toBe(true);
  });
});

describe('game input', () => {
  it('maps keys', () => {
    expect(controlsFromKeys(new Set(['arrowup', 'arrowright']))).toMatchObject({ steer: 1, gas: 1 });
    expect(controlsFromKeys(new Set(['a', 's', 'space', 'shift']))).toMatchObject({ steer: -1, gas: -1, a: 1, b: 1 });
    expect(controlsFromKeys(new Set(['a', 'd'])).steer).toBe(0);
  });
  it('maps a pad with a dead zone, triggers and buttons', () => {
    const btn = (n: number, on: Record<number, number>) => Array.from({ length: n }, (_, i) => ({ pressed: (on[i] ?? 0) > 0.5, value: on[i] ?? 0 }));
    const p = controlsFromPad({ axes: [0.05, 0, 0, 0], buttons: btn(16, { 7: 1, 1: 1 }) });
    expect(p).toMatchObject({ steer: 0, gas: 1, b: 1, a: 0 });
    expect(controlsFromPad({ axes: [-1, 0], buttons: btn(16, { 6: 0.5 }) })).toMatchObject({ steer: -1, gas: -0.5 });
    expect(controlsFromPad(null).gas).toBe(0);
  });
  it('the on-screen stick is clamped and up is positive', () => {
    expect(controlsFromStick(100, -100, 50)).toMatchObject({ steer: expect.closeTo(0.707, 2), gas: expect.closeTo(0.707, 2) });
    expect(controlsFromStick(0, 25, 50).gas).toBe(-0.5);
  });
  it('combining: largest magnitude wins, any button counts', () => {
    expect(combineControls([{ steer: 0.3, gas: -1 }, { steer: -0.8, gas: 0.5 }, { a: 1 }])).toMatchObject({ steer: -0.8, gas: -1, a: 1, b: 0 });
  });
  it('reads 0 for every name when not playing', () => {
    setGameControls({ steer: 1, gas: 1, stickX: 0, stickY: 0, a: 1, b: 0 });
    expect(readGameControl('steer')).toBe(1);
    clearGameControls();
    expect(readGameControl('steer')).toBe(0);
    expect(readGameControl('nope')).toBe(0);
  });
});
