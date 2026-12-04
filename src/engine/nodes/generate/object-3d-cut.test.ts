import { expect, it } from 'vitest';
import { harness } from '../../testing';

let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const proj = { width: 64, height: 64 };
// straight-on orthographic cube, 17.6 texels wide; second solid is a ball on the top-right corner, big enough to cut clean through it
const base = { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, spinX: 0, spinY: 0, spinZ: 0, cameraType: 'orthographic', scale: 0.5, baseColor: [1, 1, 1, 1], cutX: 0.55, cutY: 0.55, cutZ: 0, cutSize: 0.8 };

async function draw(params: Record<string, unknown>) {
  const t = await H();
  return t.pixels((await t.run('object-3d', { ...base, ...params }, {}, { project: proj })).image as never);
}
const count = (px: { data: Uint8ClampedArray }) => {
  let n = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 250) n++;
  return n;
};
const alphaAt = (px: { data: Uint8ClampedArray; width: number }, x: number, y: number) => px.data[(y * px.width + x) * 4 + 3];

it('Off is the plain cube, whatever the second solid says', async () => {
  const a = await draw({ combine: 'off' });
  const b = await draw({ combine: 'off', shape2: 'cube', cutX: 1, cutSize: 2 });
  expect(Array.from(b.data)).toEqual(Array.from(a.data));
});

it('Cut out bites the corner away; the rest of the cube stays', async () => {
  const off = await draw({ combine: 'off' });
  const cut = await draw({ combine: 'cut' });
  expect(alphaAt(off, 32 + 8, 32 - 8)).toBe(255);
  expect(alphaAt(cut, 32 + 8, 32 - 8)).toBe(0);
  expect(alphaAt(cut, 32 - 6, 32 + 6)).toBe(255);
  expect(alphaAt(cut, 32, 32)).toBe(255);
  expect(count(cut)).toBeLessThan(count(off));
});

it('Join draws the second solid outside the cube', async () => {
  const off = await draw({ combine: 'off' });
  const join = await draw({ combine: 'join' });
  // just outside the cube corner (cube reaches 8.8 texels) but inside the ball (radius 0.95*0.8*16 = 12.2 around (8.8, -8.8))
  expect(alphaAt(off, 32 + 12, 32 - 12)).toBe(0);
  expect(alphaAt(join, 32 + 12, 32 - 12)).toBe(255);
  expect(count(join)).toBeGreaterThan(count(off));
});

it('Keep overlap is smaller than both solids', async () => {
  const off = await draw({ combine: 'off' });
  const lap = await draw({ combine: 'overlap' });
  expect(count(lap)).toBeGreaterThan(5);
  expect(count(lap)).toBeLessThan(count(off));
  expect(count(lap)).toBeLessThan(Math.PI * 12.2 * 12.2 - 30); // the ball alone is about 467 pixels
  expect(alphaAt(lap, 32 - 6, 32 + 6)).toBe(0);
});

it('a smooth seam changes the picture without removing the cut', async () => {
  const sharp = await draw({ combine: 'cut' });
  const soft = await draw({ combine: 'cut', smooth: 0.6 });
  expect(Array.from(soft.data)).not.toEqual(Array.from(sharp.data));
  expect(alphaAt(soft, 32 + 8, 32 - 8)).toBe(0);
});
