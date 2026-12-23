import { describe, expect, it } from 'vitest';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { createRegistry } from '../cli/nodes';
import { createPictureRenderer } from '../cli/picture';
import { mkdtempSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { anyFiles, folderFiles } from './files';
import { validateGraph } from '../engine/graph';
import { gogglesGraph } from '../io/templates-goggles';
import { LOOKS, lookParams } from './looks';
import { makeScene } from './scene-tool';
import { createMcpServer, type ServerOptions } from './server';
import { buildGraph, type ToolCtx } from './tools';

const registry = createRegistry();
const ctx: ToolCtx = { registry, appUrl: 'https://example.test/app/' };

/** The goggles template's recipes, asked for the way an assistant would. */
const template = gogglesGraph();
const recipe = (id: string): string => template.nodes.find((n) => n.id === id)!.params.recipe as string;
const goggles = {
  name: 'Goggles in the rain',
  parts: {
    frame: { recipe: recipe('frame'), look: 'black plastic' },
    lensL: { recipe: recipe('lensL'), look: 'frosted glass' },
    lensR: { recipe: recipe('lensR'), look: 'frosted glass' },
    arms: { recipe: recipe('arms'), look: 'metal' },
    nose: { recipe: recipe('nose'), look: 'metal' },
  },
  water: 'rain' as const,
};

async function client(opts: Partial<ServerOptions>): Promise<Client> {
  const [a, b] = InMemoryTransport.createLinkedPair();
  await createMcpServer(registry, { appUrl: ctx.appUrl, ...opts }).connect(a);
  const c = new Client({ name: 't', version: '1' });
  await c.connect(b);
  return c;
}
type Content = { type: string; text?: string; data?: string };

describe('looks', () => {
  it('every word makes a Material the graph builder accepts', () => {
    for (const word of [...Object.keys(LOOKS), 'red plastic', 'Blue_Glass']) {
      const look = lookParams(word);
      if ('error' in look) throw new Error(look.error);
      const r = buildGraph(ctx, { nodes: [{ id: 'm', type: 'material', params: look.params }, { id: 'o', type: 'object-3d' }, { id: 'out', type: 'image-out' }], wires: ['m.material -> o.material', 'o.image -> out.image'] });
      expect(r.ok, word).toBe(true);
    }
  });
  it('takes an object form, and names the known words for an unknown one', () => {
    expect(lookParams({ base: 'metal', color: '#112233', roughness: 0.6 })).toMatchObject({ params: { model: 'metal', baseColor: '#112233', roughness: 0.6 } });
    const bad = lookParams('wood');
    expect('error' in bad && bad.error).toContain('frosted glass');
    expect(lookParams({ base: 'lava' })).toHaveProperty('error'); // velvet is a material preset now
  });
});

describe('make_scene', () => {
  it('makes the goggles in the rain with no problems, in few tokens', async () => {
    const r = await makeScene(ctx, goggles);
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(validateGraph(r.build.graph, registry)).toEqual([]);
    expect(r.build.warnings).toEqual([]);
    expect(r.build.graph.nodes.filter((n) => n.type === 'material')).toHaveLength(3);
    expect(r.build.graph.edges.filter((e) => e.to.node === 'water' && e.to.port === 'things')).toHaveLength(5);
    // make_scene rains a little slanted; the template leans harder, at the lenses, and is drawn finer
    expect(r.build.graph.nodes.find((n) => n.id === 'water')!.params).toMatchObject({ slant: 15, slantDir: 0 });
    expect(template.nodes.find((n) => n.id === 'water')!.params).toMatchObject({ slant: 22, slantDir: 0, quality: 'normal' });
    expect((JSON.stringify(goggles).length + r.text.length) / 4).toBeLessThan(1500);
    expect(r.text).toMatch(/frame: 120 x 54 x 16, closed/);
    expect(r.text).not.toContain('"wires"');
  });
  it('gives the same size in the scene for millimetres and for single units', async () => {
    const size = async (r: string) => {
      const made = await makeScene(ctx, { parts: { a: { recipe: r } } });
      if (!made.ok) throw new Error(made.errors.join('\n'));
      const p = made.build.graph.nodes.find((n) => n.id === 'a')!.params as Record<string, number>;
      return { p, cam: made.build.graph.nodes.find((n) => n.id === 'cam')!.params.distance };
    };
    const mm = await size('box 100 50 20 | at 200 0 0');
    const one = await size('box 1 0.5 0.2 | at 2 0 0');
    expect(mm.p.objectScale * 100).toBeCloseTo(1.5, 3);
    expect(one.p.objectScale).toBeCloseTo(1.5, 3);
    expect(mm.p.posX).toBeCloseTo(one.p.posX, 3);
    expect(mm.cam).toBe(one.cam);
    expect([mm.p.rotX, mm.p.rotY, mm.p.rotZ]).toEqual([0, 0, 0]);
  });
  it('jelly takes every part, and pour wires them into the water', async () => {
    const r = await makeScene(ctx, { parts: { a: { recipe: 'sphere 10' }, b: { recipe: 'box 5 5 5 | at 0 20 0' } }, jelly: true, water: 'pour' });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const into = (to: string, port: string) => r.build.graph.edges.filter((e) => e.to.node === to && e.to.port === port).map((e) => e.from.node).sort();
    expect(into('jelly', 'model')).toEqual(['a', 'b']);
    expect(into('water', 'things')).toEqual(['jelly']);
    expect(into('scene', 'models')).toEqual(['jelly', 'water']);
    expect(r.text).toContain('floats');
  });
  it('names the part, line and column of a recipe error and makes nothing', async () => {
    const r = await makeScene(ctx, { parts: { good: { recipe: 'sphere 1' }, bad: { recipe: 'sphere 1\nbox 1' }, odd: { recipe: 'sphere 1', look: 'wood' } } });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.errors.join('\n')).toMatch(/bad: recipe error .*line 2/);
    expect(r.errors.join('\n')).toContain('odd: unknown look');
  });
});

describe('the server', () => {
  const picture = createPictureRenderer(registry);

  it('hosted: makes scenes without a picture and has no render_picture', async () => {
    const c = await client({ picture });
    const names = (await c.listTools()).tools.map((t) => t.name);
    expect(names).toContain('make_scene');
    expect(names).not.toContain('render_picture');
    const res = await c.callTool({ name: 'make_scene', arguments: goggles });
    expect((res.content as Content[]).map((x) => x.type)).toEqual(['text']);
  });
  it('local: render_picture returns a PNG', async () => {
    const c = await client({ files: anyFiles(), local: true, picture });
    expect((await c.listTools()).tools.map((t) => t.name)).toContain('render_picture');
    const graph = { nodes: [{ id: 'o', type: 'object-3d' }, { id: 'out', type: 'image-out' }], wires: ['o.image -> out.image'] };
    const res = await c.callTool({ name: 'render_picture', arguments: { graph, size: 128, time: [0, 1] } });
    const img = (res.content as Content[]).find((x) => x.type === 'image');
    expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
    const png = Buffer.from(img!.data!, 'base64');
    expect(png.subarray(1, 4).toString()).toBe('PNG');
    expect(png.readUInt32BE(16)).toBe(260);
  }, 60000);
  it('render_picture never loads from an address in the graph', async () => {
    let drawn: { type: string; bypass?: boolean }[] = [];
    const c = await client({ files: anyFiles(), local: true, picture: async (g) => ((drawn = g.nodes), { png: new Uint8Array([1]), width: 1, height: 1, warnings: [] }) });
    const graph = { nodes: [{ id: 'web', type: 'url-in', params: { url: 'https://example.com/a.png' } }, { id: 'out', type: 'image-out' }], wires: ['web.image -> out.image'] };
    const res = await c.callTool({ name: 'render_picture', arguments: { graph } });
    expect(res.isError, JSON.stringify(res.content)).toBeFalsy();
    expect(drawn.find((n) => n.type === 'url-in')!.bypass).toBe(true);
    expect((res.content as Content[])[0].text).toContain('example.com');
  });
  it('render_picture raytraced beside the graph reaches its 3D scenes, and is named when there are none', async () => {
    let drawn: { type: string; params: Record<string, unknown> }[] = [];
    const c = await client({ files: anyFiles(), local: true, picture: async (g) => ((drawn = g.nodes), { png: new Uint8Array([1]), width: 1, height: 1, warnings: [] }) });
    const call = async (first: object, wire: string, more: object) => (await c.callTool({ name: 'render_picture', arguments: { graph: { nodes: [first, { id: 'out', type: 'image-out' }], wires: [wire] }, ...more } })).content as Content[];
    const scene = { id: 's', type: 'scene-3d' };
    await call(scene, 's.image -> out.image', {});
    expect(drawn.find((n) => n.type === 'scene-3d')!.params.raytraced).not.toBe(true);
    await call(scene, 's.image -> out.image', { raytraced: true });
    expect(drawn.find((n) => n.type === 'scene-3d')!.params.raytraced).toBe(true);
    const said = await call({ id: 't', type: 'text' }, 't.image -> out.image', { raytraced: true });
    expect(said[0].text).toContain('no 3D scene');
  });
  it('render_picture save_to keeps a .png in the chosen folder, and says when it cannot', async () => {
    const dir = realpathSync(mkdtempSync(join(tmpdir(), 'rsmps-save-')));
    let folder: string | null = dir;
    const asked: unknown[] = [];
    const c = await client({ files: folderFiles(() => folder), local: true, picture: async (_g, o) => (asked.push(o.size, o.maxSize), { png: new Uint8Array([1, 2]), width: 1, height: 1, warnings: [] }) });
    expect(c.getInstructions()).toContain('render_picture save_to');
    const graph = { nodes: [{ id: 'o', type: 'object-3d' }, { id: 'out', type: 'image-out' }], wires: ['o.image -> out.image'] };
    const call = async () => (await c.callTool({ name: 'render_picture', arguments: { graph, save_to: 'card' } })).content as Content[];
    expect((await call())[0].text).toContain(`Saved ${join(dir, 'card.png')}`);
    expect([...readFileSync(join(dir, 'card.png'))]).toEqual([1, 2]);
    expect(asked).toEqual([1920, 4096]);
    folder = null;
    const none = await call();
    expect(none[0].text).toContain('Settings > AI assistant > Folder');
    expect(none.some((x) => x.type === 'image')).toBe(true);
    const built = (await c.callTool({ name: 'build_graph', arguments: { ...graph, save_to: 'p' } })).content as Content[];
    expect(built[0].text).toContain('#g=');
    expect(built[0].text).toContain('Settings > AI assistant > Folder');
    rmSync(dir, { recursive: true, force: true });
  });
  it('local without files: pictures inline, save_to says it was not saved', async () => {
    const c = await client({ local: true, picture: async () => ({ png: new Uint8Array([1]), width: 1, height: 1, warnings: [] }) });
    const tool = (await c.listTools()).tools.find((t) => t.name === 'render_picture')!;
    expect(Object.keys(tool.inputSchema.properties!)).not.toContain('save_to');
    expect(c.getInstructions()).not.toContain('render_picture save_to');
    const res = await c.callTool({ name: 'make_scene', arguments: { parts: { a: { recipe: 'sphere 1' } }, save_to: 'x' } });
    expect((res.content as Content[])[0].text).toContain('does not write files');
    expect((res.content as Content[]).some((x) => x.type === 'image')).toBe(true);
  });
  it('says so plainly without a GPU', async () => {
    const c = await client({ files: anyFiles(), local: true, picture: createPictureRenderer(registry, { device: () => Promise.reject(new Error('none')) }) });
    const res = await c.callTool({ name: 'make_scene', arguments: { parts: { a: { recipe: 'sphere 1' } } } });
    expect((res.content as Content[])[0].text).toContain('no usable graphics');
    expect(res.isError).toBeFalsy();
  });
});

describe('make_scene: copies that differ', () => {
  const house = { parts: { walls: { recipe: 'box 4 4 4 | at 0 2 0', look: 'matte white' }, roof: { recipe: 'box 5 1 5 | at 0 4.5 0', look: 'matte white' } }, hide: true };
  const street = (vary: unknown) => ({ parts: { house, row: { use: 'house', copies: { row: 4, step: [8, 0, 0], vary } } } }) as never;

  it('vary as an object: height, turn and named colors reach the Model Array and the named shapes', async () => {
    const r = await makeScene(ctx, street({ height: 0.3, turn: 9, colors: { Walls: ['#c0392b', '#f3d9b1'] } }));
    if (!r.ok) throw new Error(r.errors.join('\n'));
    const nodes = r.build.graph.nodes;
    expect(nodes.find((n) => n.type === 'model-array')!.params).toMatchObject({ heightVariety: 0.3, turnVariety: 0.05, palette: 'Walls: #c0392b, #f3d9b1' });
    expect(nodes.filter((n) => n.type === 'modeler-3d').map((n) => n.params.partName).filter(Boolean)).toEqual(['Walls']);
    expect(validateGraph(r.build.graph, registry)).toEqual([]);
  });

  it('wrong names are refused with the right ones listed', async () => {
    const errors = async (vary: unknown) => {
      const r = await makeScene(ctx, street(vary));
      return r.ok ? '' : r.errors.join('\n');
    };
    expect(await errors({ colors: { wals: ['#ffffff'] } })).toMatch(/no part is called wals.*walls.*roof|no part is called wals.*roof.*walls/);
    expect(await errors({ zebra: 1 })).toMatch(/zebra.*color/s);
    expect(await errors({ colors: { walls: ['red'] } })).toMatch(/colors:/);
    expect(await errors({ height: 3 })).toMatch(/height: 0 to 1/);
  });
});
