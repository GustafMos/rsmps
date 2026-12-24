import { describe, expect, it } from 'vitest';
import { depthSource, emptiestPlace } from './caption-place';
import { longestStep } from './pace';

/** A grey picture, `fill` says how bright each pixel is (0..255). */
const picture = (w: number, h: number, fill: (x: number, y: number) => number) => {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) out.fill(fill(x / w, y / h), (y * w + x) * 4, (y * w + x) * 4 + 4);
  return out;
};

describe('where a caption finds room', () => {
  it('keeps off what is near', () => {
    const left = picture(100, 100, (x) => (x < 0.5 ? 230 : 10));
    expect(emptiestPlace(left, 100, 100, true, false)).toBe('r');
    const low = picture(100, 100, (_, y) => (y > 0.6 ? 230 : 10));
    expect(emptiestPlace(low, 100, 100, true, false)).toBe('t');
    expect(emptiestPlace(low, 100, 100, true, true)).toBe('t');
  });

  it('keeps the usual place when all are alike', () => {
    const flat = picture(100, 100, () => 90);
    expect(emptiestPlace(flat, 100, 100, true, false)).toBe('l');
    expect(emptiestPlace(flat, 100, 100, true, true)).toBe('b');
    expect(emptiestPlace(flat, 100, 100, false, false)).toBe('l');
  });

  it('keeps off the detail of a picture without depth', () => {
    let n = 0;
    const busy = picture(100, 100, (x, y) => (x < 0.5 && y > 0.5 ? (n++ % 3) * 120 : 100));
    expect(emptiestPlace(busy, 100, 100, false, false)).toBe('r');
  });

  it('takes the depth of the node nearest the screen', () => {
    const node = (id: string, type: string) => ({ id, type, x: 0, y: 0, params: {} });
    const wire = (from: string, to: string, port: string) => ({ id: `${from}${to}${port}`, from: { node: from, port: 'image' }, to: { node: to, port } });
    const graph = { nodes: [node('map', 'media'), node('behind', 'relief'), node('front', 'relief'), node('after', 'blur')], edges: [wire('map', 'behind', 'depth'), wire('map', 'front', 'depth'), wire('behind', 'front', 'behind'), wire('front', 'after', 'image')] };
    const registry = { get: (type: string) => ({ outputs: type === 'relief' ? { image: {}, depth: {} } : { image: {} } }) };
    expect(depthSource(graph as never, registry as never)).toBe('front');
    expect(depthSource({ ...graph, edges: [] } as never, registry as never)).toBeNull();
  });
});

describe('a slow frame', () => {
  it('moves a fall by less than other pages', () => {
    expect(longestStep('fall')).toBe(0.05);
    expect(longestStep('step')).toBe(0.1);
  });
});
