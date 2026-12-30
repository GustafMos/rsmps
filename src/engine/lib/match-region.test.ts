/** Custom region's search, with a stand-in model: a patch's vector is its own pixels, shrunk to 4 x 4. */
import { describe, expect, it } from 'vitest';
import { buildTemplates, findRegion, inputSize, modelPixels, PATCH, vertex, windowSize, type FeatureModel, type Picture } from './match-region';

const model: FeatureModel = {
  async features(px, width, height) {
    const w = width / PATCH;
    const h = height / PATCH;
    const dim = 4 * 4 * 3;
    const data = new Float32Array(w * h * dim);
    for (let y = 0; y < height; y++)
      for (let x = 0; x < width; x++) {
        const cell = ((y / PATCH) | 0) * w + ((x / PATCH) | 0);
        const sub = (((y % PATCH) * 4) / PATCH | 0) * 4 + (((x % PATCH) * 4) / PATCH | 0);
        for (let c = 0; c < 3; c++) data[cell * dim + sub * 3 + c] += px[c * width * height + y * width + x] / 12;
      }
    return { data, w, h, dim };
  },
};

/** A yellow L with a dot (nothing like a circle), `size` pixels, centred at (cx, cy), on a plain ground. */
function picture(cx: number, cy: number, size: number, ground: number[]): Picture {
  const width = 518;
  const height = 350;
  const rgba = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++)
    for (let x = 0; x < width; x++) {
      const u = (x + 0.5 - cx) / size + 0.5;
      const v = (y + 0.5 - cy) / size + 0.5;
      const inside = u >= 0 && u < 1 && v >= 0 && v < 1 && (u < 0.3 || v > 0.7 || (u > 0.65 && v < 0.35));
      rgba.set(inside ? [240, 200, 40, 255] : [...ground, 255], (y * width + x) * 4);
    }
  return { rgba, width, height };
}

describe('match-region', () => {
  it('sizes the model input in whole patches and the window in patches', () => {
    expect(inputSize(960, 640)).toEqual([518, 350]);
    expect(inputSize(640, 960)).toEqual([350, 518]);
    expect(windowSize(2, 8)).toEqual([8, 4]);
    expect(windowSize(0.5, 8)).toEqual([4, 8]);
    expect(windowSize(10, 6)).toEqual([6, 2]);
  });

  it('turns clockwise on screen', () => {
    // a picture whose top half is white: turned a quarter clockwise, the right half is
    const rgba = new Uint8ClampedArray(16 * 16 * 4).map((_, i) => (i < 16 * 8 * 4 ? 255 : 0));
    const px = modelPixels({ rgba, width: 16, height: 16 }, { x: 0, y: 0, w: 16, h: 16 }, Math.PI / 2, 16, 16);
    expect(px[8 * 16 + 14]).toBeGreaterThan(1);
    expect(px[8 * 16 + 1]).toBeLessThan(-1);
  });

  it('peaks a parabola between neighbours', () => {
    expect(vertex(1, 2, 1)).toBeCloseTo(0);
    expect(vertex(1, 2, 2)).toBeCloseTo(0.5);
    expect(vertex(-2, 2, 1)).toBe(0);
  });

  it('finds the drawn shape at other places and sizes', async () => {
    const ref = picture(140, 160, 112, [30, 60, 100]);
    const templates = await buildTemplates(model, ref, { x: 84, y: 104, w: 112, h: 112 }, true);
    for (const [cx, cy, size] of [[360, 190, 112], [200, 140, 70], [300, 180, 168]]) {
      const pic = picture(cx, cy, size, [110, 40, 40]);
      const [w, h] = inputSize(pic.width, pic.height);
      const map = await model.features(modelPixels(pic, { x: 0, y: 0, w: pic.width, h: pic.height }, 0, w, h), w, h);
      const m = (await findRegion(templates, map, pic.width, pic.height))!;
      expect(Math.hypot(m.cx * pic.width - cx, m.cy * pic.height - cy), `place of ${size}`).toBeLessThan(size * 0.25);
      expect((m.size * pic.height) / size, `size of ${size}`).toBeGreaterThan(0.6);
      expect((m.size * pic.height) / size, `size of ${size}`).toBeLessThan(1.45);
    }
  });
});
