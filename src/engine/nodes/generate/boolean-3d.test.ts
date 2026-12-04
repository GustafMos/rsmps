import { describe, expect, it } from 'vitest';
import { createGraph } from '../../graph';
import type { Img } from '../../lib/gen-3d-testutil';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue } from '../../types';

/**
 * 3D Boolean on the real GPU: 3D Objects give their Solid, the Boolean cuts / joins them and draws the result.
 * Orthographic front view at 128 x 128: 32 px per scene unit, scene origin at pixel (64, 64), y up.
 */
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const T = { timeout: 180_000 };
const proj = { width: 128, height: 128 };
const objView = { rotX: 0, rotY: 0, rotZ: 0, cameraType: 'orthographic', scale: 0.5, ambient: 1, specular: 0 };
const boolView = { cameraType: 'orthographic', scale: 0.5, ambient: 1, specular: 0 };

const doc = (nodes: [string, string, Record<string, unknown>][], edges: [string, string, string, string][]): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, ...proj },
    nodes: nodes.map(([id, type, params], i) => ({ id, type, x: i * 100, y: 0, params })),
    edges: edges.map(([a, ap, b, bp], i): Edge => ({ id: `e${i}`, from: { node: a, port: ap }, to: { node: b, port: bp } })),
  };
};
const alpha = (px: Img, x: number, y: number) => px.data[(y * px.width + x) * 4 + 3];
const opaque = (px: Img) => {
  let n = 0;
  for (let i = 3; i < px.data.length; i += 4) if (px.data[i] > 128) n++;
  return n;
};
const bbox = (px: Img) => {
  let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1;
  for (let y = 0; y < px.height; y++) for (let x = 0; x < px.width; x++) if (alpha(px, x, y) > 128) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); }
  return [x0, y0, x1, y1];
};
const draw = async (g: GraphDoc, node: string) => {
  const t = await H();
  return t.pixels((await t.evalGraph(g, node, { port: 'image' })) as ImageValue);
};
const cubeA = ['a', 'object-3d', { ...objView, shape: 'cube' }] as [string, string, Record<string, unknown>];
const ballB = (x: number) => ['b', 'object-3d', { ...objView, shape: 'sphere', posX: x }] as [string, string, Record<string, unknown>];
const bool = (op: string, wireB = true, extra: Record<string, unknown> = {}) =>
  doc([cubeA, ballB(0.55), ['bool', 'boolean-3d', { ...boolView, op, ...extra }]], [['a', 'solid', 'bool', 'a'], ...(wireB ? [['b', 'solid', 'bool', 'b'] as [string, string, string, string]] : [])]);

describe('3D Boolean', () => {
  it('cut out leaves a bite where the other shape was', T, async () => {
    const px = await draw(bool('cut'), 'bool');
    expect(alpha(px, 64 - 14, 64)).toBe(255); // cube, away from the ball
    expect(alpha(px, 64 + 10, 64)).toBe(0); // inside the ball and inside the cube: cut
    expect(alpha(px, 64 + 38, 64)).toBe(0); // the ball itself is not drawn
  });
  it('join covers both; keep overlap is smaller than both; no second shape = the object alone', T, async () => {
    const join = await draw(bool('join'), 'bool');
    const lap = await draw(bool('overlap'), 'bool');
    const alone = await draw(bool('cut', false), 'bool');
    const ball = await draw(doc([ballB(0.55), ['bool', 'boolean-3d', { ...boolView }]], [['b', 'solid', 'bool', 'a']]), 'bool');
    expect(alpha(join, 64 - 14, 64)).toBe(255);
    expect(alpha(join, 64 + 38, 64)).toBe(255);
    expect(opaque(join)).toBeGreaterThan(opaque(alone));
    expect(opaque(join)).toBeGreaterThan(opaque(ball));
    expect(alpha(lap, 64 + 10, 64)).toBe(255);
    expect(alpha(lap, 64 - 14, 64)).toBe(0);
    expect(alpha(lap, 64 + 38, 64)).toBe(0);
    expect(opaque(lap)).toBeLessThan(opaque(alone));
    expect(opaque(lap)).toBeLessThan(opaque(ball));
    const cut = await draw(bool('cut'), 'bool');
    expect(opaque(cut)).toBeLessThan(opaque(alone));
    // the cube drawn alone matches the plain cube: a full silhouette
    expect(alpha(alone, 64 + 10, 64)).toBe(255);
  });
  it('a smoother seam changes the result', T, async () => {
    const sharp = await draw(bool('join'), 'bool');
    const soft = await draw(bool('join', true, { smoothness: 0.5 }), 'bool');
    expect(opaque(soft)).toBeGreaterThan(opaque(sharp));
  });
  it('the solid of every shape has the silhouette of the 3D Object itself', T, async () => {
    for (const shape of ['cube', 'sphere', 'cylinder', 'cone', 'torus', 'pyramid', 'capsule', 'octahedron']) {
      for (const rot of [{}, { rotX: 20, rotY: 30 }]) {
        const o = { ...objView, shape, ...rot };
        const own = await draw(doc([['a', 'object-3d', o]], []), 'a');
        const viaBool = await draw(doc([['a', 'object-3d', o], ['bool', 'boolean-3d', { ...boolView }]], [['a', 'solid', 'bool', 'a']]), 'bool');
        const [a, b] = [bbox(own), bbox(viaBool)];
        for (let i = 0; i < 4; i++) expect(Math.abs(a[i] - b[i]), `${shape} ${JSON.stringify(rot)} box ${i}`).toBeLessThanOrEqual(2);
        expect(Math.abs(opaque(own) - opaque(viaBool)) / opaque(own), `${shape} ${JSON.stringify(rot)} area`).toBeLessThan(0.08);
      }
    }
  });
});
