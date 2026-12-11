import { describe, expect, it } from 'vitest';
import { H } from '../../lib/material2d-testutil';
import type { ImageValue } from '../../types';

const T = { timeout: 180_000 };
const SIZE = 96;
const bump = (x: number, y: number): [number, number, number, number] => {
  const r = Math.hypot(x - 47.5, y - 47.5);
  const v = Math.round(255 * Math.max(0, 1 - r / 38));
  return [v, v, v, 255];
};

/** A radial bump (white = near) turned into a normal map by the Normal Map node's depth option. */
async function bumpNormals(extra: Record<string, unknown> = {}) {
  const t = await H();
  const depth = t.fromFn(SIZE, SIZE, bump);
  return { t, nm: (await t.run('normal-map', { source: 'depth', strength: 6, ...extra }, { image: depth })).image as ImageValue };
}
const maskPx = async (t: Awaited<ReturnType<typeof H>>, nm: ImageValue, params: Record<string, unknown>) => t.pixels((await t.run('facing-mask', params, { normals: nm })).mask as never);

describe('facing-mask', () => {
  it('Down picks the lower rim of a bump, Up the upper rim; flat centre and background stay out', T, async () => {
    const { t, nm } = await bumpNormals();
    const down = await maskPx(t, nm, { facing: 'down' });
    const up = await maskPx(t, nm, { facing: 'up' });
    // the bump is highest in the middle, so its lower rim faces down in the picture
    expect(down.at(48, 48 + 24)[0]).toBeGreaterThan(120);
    expect(down.at(48, 48 - 24)[0]).toBeLessThan(20);
    expect(up.at(48, 48 - 24)[0]).toBeGreaterThan(120);
    expect(up.at(48, 48 + 24)[0]).toBeLessThan(20);
    for (const m of [down, up]) {
      expect(m.at(3, 3)[0]).toBe(0);
      expect(m.at(92, 92)[0]).toBe(0);
    }
    const left = await maskPx(t, nm, { facing: 'left' });
    const right = await maskPx(t, nm, { facing: 'right' });
    expect(left.at(48 - 24, 48)[0]).toBeGreaterThan(120);
    expect(right.at(48 + 24, 48)[0]).toBeGreaterThan(120);
    const toward = await maskPx(t, nm, { facing: 'toward' });
    expect(toward.at(3, 3)[0]).toBe(255);
  });

  it('DirectX green flips up and down; Custom matches the named directions; softness widens', T, async () => {
    const { t, nm } = await bumpNormals();
    const dx = await maskPx(t, nm, { facing: 'down', convention: 'directx' });
    expect(dx.at(48, 48 - 24)[0]).toBeGreaterThan(120);
    expect(dx.at(48, 48 + 24)[0]).toBeLessThan(20);
    const named = await maskPx(t, nm, { facing: 'right' });
    const custom = await maskPx(t, nm, { facing: 'custom', angle: 90, tilt: 0 });
    for (const [x, y] of [[72, 48], [48, 72], [30, 40]]) expect(Math.abs(named.at(x, y)[0] - custom.at(x, y)[0])).toBeLessThanOrEqual(2);
    const hard = await maskPx(t, nm, { facing: 'down', softness: 0 });
    const soft = await maskPx(t, nm, { facing: 'down', softness: 80 });
    const sum = (m: typeof hard) => {
      let s = 0;
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) s += m.at(x, y)[0];
      return s;
    };
    const partial = (m: typeof hard) => {
      let n = 0;
      for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) if (m.at(x, y)[0] > 10 && m.at(x, y)[0] < 245) n++;
      return n;
    };
    expect(partial(soft)).toBeGreaterThan(partial(hard));
    expect(sum(soft)).toBeGreaterThan(0);
  });
});
