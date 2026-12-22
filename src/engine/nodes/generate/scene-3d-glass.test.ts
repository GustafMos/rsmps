import { createHash } from 'node:crypto';
import { expect, it } from 'vitest';
import { createGraph } from '../../graph';
import { harness } from '../../testing';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';

const T = { timeout: 180_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const proj = { ...base.project, width: 96, height: 72, loop: false };
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const doc = (nodes: NodeInstance[], edges: Edge[]): GraphDoc => ({ ...base, project: proj, nodes, edges });

async function px(g: GraphDoc) {
  const t = await H();
  return t.pixels((await t.evalGraph(g, 's', { port: 'image' })) as ImageValue);
}

const cube = node('c', 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, posZ: 1, objectScale: 0.9, baseColor: [0.9, 0.05, 0.05, 1] });
const plate = (id: string, z: number, side = 2) => node(id, 'modeler-3d', { startShape: 'recipe', recipe: `box ${side} ${side} 0.05`, rotX: 0, rotY: 0, rotZ: 0, posZ: z, objectScale: 1 });
const glass = (roughness = 0) => node('g', 'material', { model: 'glass', seeThrough: true, roughness, baseColor: [1, 1, 1, 1] });
const scene = node('s', 'scene-3d', {});

/** The cube (unless left out) behind `plates` glass plates, seen from the front. */
function graph(plates: number, roughness = 0, withCube = true): GraphDoc {
  const nodes = [scene, glass(roughness)];
  const edges: Edge[] = [];
  let n = 0;
  if (withCube) { nodes.push(cube); edges.push(wire(++n, 'c', 'model', 's', 'models')); }
  for (let i = 0; i < plates; i++) {
    nodes.push(plate(`p${i}`, -0.5 * i));
    edges.push(wire(++n, 'g', 'material', `p${i}`, 'material'), wire(++n, `p${i}`, 'model', 's', 'models'));
  }
  return doc(nodes, edges);
}

/** How much redder than green the middle pixel is. */
const redness = (p: { at(x: number, y: number): ArrayLike<number> }) => p.at(48, 36)[0] - p.at(48, 36)[1];
const hash = (d: Uint8ClampedArray) => createHash('sha1').update(d).digest('hex');

it('a cube behind a glass plate shows through it', async () => {
  const bare = await px(graph(1, 0, false));
  const behind = await px(graph(1));
  expect(redness(bare)).toBeLessThan(30);
  expect(redness(behind)).toBeGreaterThan(80);
}, T.timeout);

it('the cube shows through two plates in line, and through more than four', async () => {
  expect(redness(await px(graph(2)))).toBeGreaterThan(70);
  expect(redness(await px(graph(6)))).toBeGreaterThan(30);
}, T.timeout);

it('rough glass blurs the edge behind it', async () => {
  const steepest = async (roughness: number) => {
    const p = await px(graph(1, roughness));
    let max = 0;
    // inside the plate, so only the cube behind has an edge here
    for (let x = 31; x < 66; x++) max = Math.max(max, Math.abs(p.at(x, 36)[1] - p.at(x - 1, 36)[1]));
    return max;
  };
  const sharp = await steepest(0);
  const frosted = await steepest(0.8);
  expect(sharp).toBeGreaterThan(40);
  expect(frosted).toBeLessThan(sharp * 0.6);
}, T.timeout);

// the two hashes were taken with the renderer as it was before clear glass got its own draw
it('glass saved before See-through existed still hides what is behind it', T, async () => {
  const g = graph(1);
  const old = { ...g, nodes: g.nodes.map((n) => (n.id === 'g' ? { ...n, params: { model: 'glass', roughness: 0, baseColor: [1, 1, 1, 1] } } : n)) };
  expect(redness(await px(old))).toBeLessThan(redness(await px(g)) / 2);
});

it('a scene without glass is drawn as before, byte for byte', async () => {
  const metal = node('m', 'material', { model: 'metal' });
  const g = doc([cube, metal, plate('p', 1.5), scene], [wire(1, 'm', 'material', 'c', 'material'), wire(2, 'c', 'model', 's', 'models'), wire(3, 'p', 'model', 's', 'models')]);
  expect(hash((await px(g)).data)).toBe('2f7ffb9bacc87c273dd0731a49e3056769bbc357');
}, T.timeout);

it('glass with nothing behind it looks as before', async () => {
  expect(hash((await px(graph(1, 0.4, false))).data)).toBe('df44c662eaa8aa5dcdd4094d96c69ef1710d32d9');
}, T.timeout);
