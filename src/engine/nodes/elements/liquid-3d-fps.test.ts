import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';

// Liquid 3D must show up at any project frame rate (new projects default to 25), alone and inside a 3D Scene.
const T = { timeout: 240_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (fps: number, nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: { ...base.project, fps, width: 96, height: 72, loop: false }, nodes, edges });
const SEC = 3;

async function opaque(g: GraphDoc, id: string): Promise<number> {
  const t = await H();
  const img = await t.pixels((await t.evalGraph(g, id, { port: 'image', seconds: SEC })) as ImageValue);
  let n = 0;
  for (let i = 3; i < img.data.length; i += 4) if (img.data[i] > 200) n++;
  return n;
}

for (const fps of [24, 25, 30, 60]) {
  it(`Liquid 3D draws liquid at ${fps} fps, on its own and in a 3D Scene`, async () => {
    const alone = doc(fps, [node('l', 'liquid-3d')], []);
    const inScene = doc(fps, [node('l', 'liquid-3d'), node('s', 'scene-3d'), node('cam', 'camera', { elevation: 10, distance: 9 })], [wire(1, 'l', 'model', 's', 'models'), wire(9, 'cam', 'camera', 's', 'camera')]);
    expect(await opaque(alone, 'l')).toBeGreaterThan(20);
    expect(await opaque(inScene, 's')).toBeGreaterThan(20);
  }, T.timeout);
}
