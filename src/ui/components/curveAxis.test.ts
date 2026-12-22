import { describe, expect, it } from 'vitest';
import curves from '../../engine/nodes/color/curves.node';
import { axisTicks, curveLoops, snapInput } from './curveAxis';

describe('curve axis', () => {
  it('wraps: time follows the project, hue always, value never', () => {
    expect(curveLoops('time', true)).toBe(true);
    expect(curveLoops('time', false)).toBe(false);
    expect(curveLoops('hue', false)).toBe(true);
    expect(curveLoops('value', true)).toBe(false);
  });
  it('labels the horizontal axis', () => {
    expect(axisTicks('value').map((k) => k.label)).toEqual(['0', '0.25', '0.5', '0.75', '1']);
    expect(axisTicks('hue').map((k) => k.label)).toEqual(['Red', 'Yellow', 'Green', 'Cyan', 'Blue', 'Magenta', 'Red']);
    expect(axisTicks('hue')[3].t).toBeCloseTo(0.5);
  });
  it('snaps to 0.05 only while Shift is held', () => {
    expect(snapInput(0.262, true)).toBeCloseTo(0.25);
    expect(snapInput(0.262, false)).toBe(0.262);
  });
  it('the Curves node says which of its curves are tone curves and which go round the colour wheel', () => {
    const axis = (k: string) => (curves.params as Record<string, { axis?: string }>)[k].axis;
    for (const k of ['master', 'red', 'green', 'blue', 'lumVsSat', 'satVsSat']) expect(axis(k)).toBe('value');
    for (const k of ['hueVsHue', 'hueVsSat', 'hueVsLum']) expect(axis(k)).toBe('hue');
  });
});
