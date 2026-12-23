import { describe, expect, it } from 'vitest';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { createRegistry } from '../cli/nodes';
import { createPictureRenderer } from '../cli/picture';
import { validateGraph } from '../engine/graph';
import { lookParams } from './looks';
import { ROOM_EXAMPLE, VILLAGE_EXAMPLE, sceneReference } from './scene-page';
import { mergeChange, TOP_KEYS, type SceneInput } from './scene-request';
import { FIT, lampParams } from './scene-stage';
import { makeScene, type SceneResult } from './scene-tool';
import { createMcpServer } from './server';
import type { ToolCtx } from './tools';

const registry = createRegistry();
const ctx: ToolCtx = { registry, appUrl: 'https://example.test/app/' };

const made = async (input: SceneInput) => {
  const r = await makeScene(ctx, input);
  if (!r.ok) throw new Error(r.errors.join('\n'));
  expect(validateGraph(r.build.graph, registry)).toEqual([]);
  return r;
};
type Made = Extract<SceneResult, { ok: true }>;
const node = (r: Made, id: string) => r.build.graph.nodes.find((n) => n.id === id)!;
const p = (r: Made, id: string) => node(r, id).params as Record<string, number & string>;
const wired = (r: Made, from: string, to: string) => r.build.graph.edges.some((e) => `${e.from.node}.${e.from.port}` === from && `${e.to.node}.${e.to.port}` === to);
const box = { recipe: 'box 10 10 10 | at 0 5 0' };

describe('make_scene: the full request', () => {
  it('builds one Modeler per shape in the caller unit, a Group per group and one World', async () => {
    const r = await made({ parts: { car: { parts: { body: box, roof: { recipe: 'box 4 2 4 | at 0 11 0' } }, at: [100, 0, 0], turn: 90 }, floor: { recipe: 'box 400 2 400 | at 0 -1 0' } } });
    expect(p(r, 'body')).toMatchObject({ objectScale: 1, rotX: 0, rotY: 0 });
    expect(wired(r, 'body.model', 'car.models') && wired(r, 'roof.model', 'car.models')).toBe(true);
    expect(wired(r, 'car.model', 'car_place.models') && wired(r, 'car_place.model', 'world.models')).toBe(true);
    expect(p(r, 'car_place')).toMatchObject({ moveX: 100, rotY: 90 });
    // framed on the car, not on the floor 40 times its size
    expect(p(r, 'world').objectScale).toBeCloseTo(FIT / 12, 3);
    expect(r.text).toMatch(/car: 10 x 12 x 10; 95 0 -5 \.\. 105 12 5/);
  });

  it('copies are a Model Array on the CPU as in the engine, standing on another part', async () => {
    const r = await made({ parts: { hill: { recipe: 'box 100 10 100 | at 0 5 0' }, post: { recipe: 'box 2 6 2 | at 0 3 0', copies: { list: [[10, 0, 0], [-10, 0, 0], [500, 0, 0]] }, on: 'hill' } } });
    expect(wired(r, 'post.model', 'post_copies.model') && wired(r, 'hill.model', 'post_copies.surface')).toBe(true);
    expect(r.text).toMatch(/post: 22 x 6 x 2; 2 of 3 placed; -11 10 -1 \.\. 11 16 1/);
    expect(r.text).toContain('! post: nothing under 1 of 3 copies');
    const ring = await made({ parts: { a: { recipe: 'box 1 1 1', copies: { ring: 6, radius: 5 } } } });
    expect(JSON.parse(p(ring, 'a_copies').list)).toHaveLength(6);
    const scatter = await made({ parts: { a: { recipe: 'box 1 1 1', copies: { scatter: 12, area: [50, 50], gap: 3, seed: 2 } } } });
    expect(scatter.text).toMatch(/12 of 12 placed/);
  });

  it('use repeats a part, hidden sources are not drawn, another look makes it again', async () => {
    const r = await made({ parts: { src: { ...box, hide: true }, a: { use: 'src', at: [20, 0, 0] }, b: { use: 'src', look: 'red plastic' } } });
    expect(wired(r, 'src.model', 'a_place.models')).toBe(true);
    expect(wired(r, 'src.model', 'world.models')).toBe(false);
    expect(r.build.graph.nodes.filter((n) => n.type === 'modeler-3d')).toHaveLength(2);
  });

  it('moving: 3D Path, Follow Path with a wheelbase, wheels that roll, a camera that watches', async () => {
    const r = await made({
      parts: { car: { parts: { body: box, wheel: { recipe: 'cyl 2 1 | rot 0 0 90', roll: 2, copies: { list: [[5, 2, 3], [-5, 2, 3]] } } }, path: { points: [[0, 0, 0], [0, 0, 100]], ease: 'gravity', wheelbase: 8 } } },
      camera: { from: [80, 40, 0], to: 'car' },
    });
    expect(p(r, 'car_ride')).toMatchObject({ mode: 'once', ease: 'gravity', wheelbase: 8 });
    expect(wired(r, 'car_path.path', 'car_ride.path') && wired(r, 'car_ride.motion', 'car_place.motion')).toBe(true);
    expect(wired(r, 'car_ride.distance', 'wheel_roll.distance') && wired(r, 'wheel_roll.model', 'wheel_copies.model')).toBe(true);
    expect(p(r, 'wheel_roll')).toMatchObject({ pivot: 'middle', rollRadius: 2 });
    expect(wired(r, 'cam_target.motion', 'cam.lookAt')).toBe(true);
    expect(r.times).toHaveLength(3);
  });

  it('lamps: brightness 1 lights white at a third of reach like the sun; "in" puts the lamp in the part', async () => {
    const { params } = lampParams({ at: [0, 1, 0], reach: 6, size: 0.1 }, (v) => [v[0], v[1], v[2]], 1, 1);
    const [d, reach, size] = [2, 6, 0.1];
    const q = (d * d) / (reach * reach);
    const fall = (1 - q * q) ** 2 / (d * d + size * size);
    expect((params.brightness as number) * fall).toBeCloseTo(0.65, 1);
    const r = await made({ parts: { lamp: { recipe: 'cyl 2 20 | at 0 10 0', at: [30, 0, 0] } }, lights: { bulb: { in: 'lamp', at: [0, 22, 0] }, sun2: { kind: 'spot', at: [0, 50, 0], aim: [0, 90, 0] } } });
    expect(wired(r, 'bulb.model', 'bulb_unit.models') && wired(r, 'bulb_unit.model', 'lamp_lit.models')).toBe(true);
    // the lamp's own numbers times the unit group give the place in the part
    expect(p(r, 'bulb').posY * p(r, 'bulb_unit').objectScale).toBeCloseTo(22, 2);
    expect(wired(r, 'sun2.model', 'scene.models')).toBe(true);
    expect(r.text).toContain('! lights.sun2: aimed away');
  });

  it('sea, floating, sky, backdrop, haze, depth of field, rain and finish in a readable chain', async () => {
    const r = await made({
      parts: { boat: { ...box, floats: true }, rock: box },
      sea: { y: 0, waves: 0.5, color: '#112233' },
      sky: 'sunset',
      backdrop: ['#000000', '#ffffff'],
      haze: 0.3,
      weather: 'rain',
      camera: { focus: 'rock', blur: 0.5, lens: 50 },
      finish: { bloom: 0.3, grain: 0.1, exposure: 0.2 },
      raytraced: true,
    });
    expect(wired(r, 'sea.water', 'boat_float.water') && wired(r, 'sea.model', 'scene.models') && wired(r, 'cam.camera', 'sea.camera')).toBe(true);
    expect(p(r, 'boat_float').moveY).toBe(0);
    expect(p(r, 'scene')).toMatchObject({ raytraced: true, skyBehind: false });
    const order = ['behind', 'haze', 'defocus', 'rain', 'bloom', 'exposure', 'grain', 'out'];
    for (let i = 1; i < order.length; i++) expect(r.build.graph.edges.some((e) => e.from.node === order[i - 1] && e.to.node === order[i]), order[i]).toBe(true);
    expect(p(r, 'cam').fov).toBeCloseTo(27, 0);
  });

  it('backdrop colours over a sea become the sky that is mirrored', async () => {
    const r = await made({ parts: { a: box }, sea: {}, backdrop: ['#203060', '#f0a070'] });
    expect(wired(r, 'sky_colours.image', 'sky.picture')).toBe(true);
    expect(p(r, 'sky')).toMatchObject({ sky: 'own' });
    expect(r.build.graph.nodes.some((n) => n.id === 'behind')).toBe(false);
    const dry = await made({ parts: { a: box }, backdrop: '#203060' });
    expect(p(dry, 'sky')).toMatchObject({ sky: 'studio' });
    expect(wired(dry, 'behind.image', 'out.image')).toBe(true);
    const set = await made({ parts: { a: box }, sea: {}, backdrop: '#203060', sky: 'sunset' });
    expect(p(set, 'sky')).toMatchObject({ sky: 'sunset' });
  });

  it('the Studio lights the models but only its plain grey stands behind them', async () => {
    for (const sky of [undefined, 'studio', { sky: 'studio', brightness: 0.3 }]) {
      const r = await made({ parts: { a: box }, camera: { from: [3, 2, 5], to: [0, 0, 0] }, ...(sky ? { sky: sky as never } : {}) });
      expect(p(r, 'scene').skyBehind).toBe(false);
      expect(wired(r, 'sky.sky', 'scene.sky') && wired(r, 'backdrop.image', 'behind.background')).toBe(true);
    }
    // a photographed sky is a place, and a sea needs its horizon
    expect(p(await made({ parts: { a: box }, camera: { from: [3, 2, 5], to: [0, 0, 0] }, sky: 'sunset' }), 'scene').skyBehind ?? true).toBe(true);
    expect(p(await made({ parts: { a: box }, camera: { from: [3, 2, 5], to: [0, 0, 0] }, sea: {} }), 'scene').skyBehind ?? true).toBe(true);
  });

  it('the focus follows a moving part and a moving camera; a still one keeps its number', async () => {
    const car = { ...box, path: { points: [[0, 0, -60], [0, 0, 60]] } };
    const r = await made({ parts: { car, rock: { ...box, at: [30, 0, 0] } }, camera: { from: [0, 30, -150], to: 'rock', focus: 'car', blur: 0.4 } });
    expect(wired(r, 'focus_target.motion', 'cam.focusOn') && wired(r, 'cam.focusDistance', 'focus_map.value') && wired(r, 'focus_map.value', 'defocus.focus')).toBe(true);
    expect(p(r, 'focus_map')).toMatchObject({ toMin: 1, toMax: 0 });
    const flown = await made({ parts: { a: box }, camera: { from: [0, 30, -150], to: [0, 0, 0], move: [[0, 30, -40]], focus: 'a' } });
    expect(wired(flown, 'focus_target.motion', 'cam.focusOn') && wired(flown, 'cam.focusDistance', 'focus_map.value')).toBe(true);
    const still = await made({ parts: { a: box }, camera: { focus: 'a', blur: 0.4 } });
    expect(still.build.graph.nodes.some((n) => n.type === 'remap')).toBe(false);
  });

  it('floating copies each ride their own water; copies inside a floating group move as one', { timeout: 60000 }, async () => {
    const r = await made({ parts: { boats: { recipe: 'box 3 2 9 | at 0 1 0', floats: true, copies: { list: [[-12, 0, 0], [0, 0, 4, 50], [14, 0, -3]] } }, raft: { parts: { log: { recipe: 'box 1 1 6', copies: { row: 3, step: [2, 0, 0] } } }, floats: true } }, sea: { waves: 0.4 } });
    expect(wired(r, 'sea.water', 'boats_copies.water') && wired(r, 'boats_copies.model', 'scene.models') && wired(r, 'boats_scaled.model', 'boats_copies.model')).toBe(true);
    expect(wired(r, 'sea.water', 'log_copies.water')).toBe(false);
    expect(wired(r, 'sea.water', 'raft_float.water')).toBe(true);
    const got = await createPictureRenderer(registry).measure!(r.build.graph, ['boats_copies']);
    const ups = got.get('boats_copies')!.map((q) => `${q.matrix[4].toFixed(5)} ${q.matrix[6].toFixed(5)} ${q.matrix[13].toFixed(4)}`);
    expect(new Set(ups).size).toBe(3);
  });

  it('terrain: the terrain nodes in a chain to Terrain to Mesh, sea level at y 0', async () => {
    const r = await made({ parts: { coast: { terrain: { start: 'island', steps: [['erosion', { time: 0.2 }], ['coastline', { sea: 0.2 }]] }, width: 600, height: 60, colors: 'hills' } } });
    expect(node(r, 'coast_land').type).toBe('terrain-shape');
    expect(wired(r, 'coast_erosion.terrain', 'coast_coastline.terrain') && wired(r, 'coast_coastline.terrain', 'coast_mesh.terrain')).toBe(true);
    expect(wired(r, 'coast_colors.image', 'coast_mesh.color')).toBe(true);
    expect(p(r, 'coast').objectScale).toBe(100);
    expect(p(r, 'coast_mesh').moveY).toBeCloseTo(1.5 - 0.2 * 0.6, 4);
    expect(r.text).toContain('sea level at y 0');
    expect(r.text).toContain('estimated');
  });

  it('with graphics, land is measured and copies stand on its real shape', { timeout: 60000 }, async () => {
    const measure = createPictureRenderer(registry).measure!;
    const r = await makeScene(ctx, { parts: { coast: { terrain: { start: 'mountain', detail: '256', steps: [['coastline', { sea: 0.2 }]] }, width: 300, height: 60 }, house: { recipe: 'box 4 4 4', copies: { scatter: 8, area: [200, 200], gap: 10 }, on: 'coast' } } }, { measure });
    if (!r.ok) throw new Error(r.errors.join('\n'));
    expect(r.text).not.toContain('estimated');
    expect(r.text).toMatch(/house: .*8 of 8 placed/);
    // nothing stands in the sea
    expect(Number(/house: [^;]+; 8 of 8 placed; \S+ (\S+)/.exec(r.text)![1])).toBeGreaterThan(0);
  });

  it('pour and jelly work in the full form too', async () => {
    const r = await made({ parts: { a: { ...box, at: [0, 0, 0] } }, water: 'pour', jelly: true, seconds: 3 });
    expect(wired(r, 'jelly.model', 'water.things') && wired(r, 'water.model', 'scene.models')).toBe(true);
    const rain = await made({ parts: { a: box }, water: 'rain', sea: {} });
    expect(rain.build.graph.edges.some((e) => e.from.node === 'sea' && e.to.port === 'things')).toBe(false);
  });

  it('extra nodes can be wired into a look as maps', async () => {
    const r = await made({ parts: { a: { ...box, look: { base: 'matte white', colorMap: 'pic.image' } } }, nodes: [{ id: 'pic', type: 'gradient' }] });
    expect(r.build.graph.edges.some((e) => e.from.node === 'pic' && e.to.port === 'colorMap')).toBe(true);
  });

  it('says every problem at once, each with its place', async () => {
    const r = await makeScene(ctx, {
      parts: { board: { parts: { wheel: { recipe: 'box 1 1 1', loko: 'oak', on: 'deck' } as never } }, t: { node: 'tree' }, c: { recipe: 'box 1 1 1', copies: {} } },
      lights: { l: { at: [0, 1] } },
      camera: { to: 'nobody' },
      colour: 1,
    } as never);
    expect(r.ok).toBe(false);
    const errors = r.ok ? [] : r.errors;
    for (const want of ['parts.board.parts.wheel: unknown word "loko". Did you mean "look"?', 'parts.board.parts.wheel.on', 'parts.t: a node part needs "size"', 'parts.c.copies', 'lights.l.at', 'camera.to', 'unknown word "colour"']) expect(errors.join('\n'), want).toContain(want);
  });

  it('change merges into the last request; null removes', async () => {
    await made({ parts: { a: box, b: box }, lights: { x: { at: [0, 20, 0] } } });
    const r = await made({ change: 'last', parts: { b: { at: [30, 0, 0] } as never }, lights: { x: null } as never });
    expect(p(r, 'b_place').moveX).toBe(30);
    expect(r.build.graph.nodes.some((n) => n.type === 'light-3d')).toBe(false);
    expect(mergeChange({ a: { b: 1, c: [1] } }, { a: { b: null, c: [2] } })).toEqual({ a: { c: [2] } });
  });

  it('both handbook examples build, and the page names them', async () => {
    for (const example of [ROOM_EXAMPLE, VILLAGE_EXAMPLE]) {
      const r = await made(example);
      expect(r.build.warnings.filter((w) => w.includes('does not feed'))).toEqual([]);
      expect(r.text).not.toContain('nothing under');
    }
    expect(sceneReference()).toContain('EXAMPLE 2');
  });

  it('new looks', () => {
    expect(lookParams('glowing red')).toMatchObject({ params: { model: 'emissive' } });
    expect(lookParams('neon blue')).toMatchObject({ params: { emissionStrength: 2.6 } });
    expect(lookParams('warm light')).toHaveProperty('params');
  });

  it('over MCP: a small description, the request kept beside a saved graph', async () => {
    const [a, b] = InMemoryTransport.createLinkedPair();
    await createMcpServer(registry, { appUrl: ctx.appUrl, allowFiles: false }).connect(a);
    const c = new Client({ name: 't', version: '1' });
    await c.connect(b);
    const tool = (await c.listTools()).tools.find((t) => t.name === 'make_scene')!;
    expect(tool.description!.length).toBeLessThan(900);
    // a request word missing here is dropped without a word before make_scene sees it (the left out ones need a renderer or files)
    const words = Object.keys(tool.inputSchema.properties ?? {});
    expect(TOP_KEYS.filter((k) => !words.includes(k) && !['picture', 'picture_size', 'save_to'].includes(k))).toEqual([]);
    const page = await c.callTool({ name: 'handbook', arguments: { page: 'scene' } });
    expect((page.content as { text: string }[])[0].text).toContain('MAKE_SCENE');
  });
});

describe('make_scene center', () => {
  it('a bulb and a lamp land on the axis of a tilted shade', async () => {
    const r = await made({
      parts: {
        lamp: { at: [10, 20, 0], parts: { shade: { recipe: 'cone 4 2 6 32 | at 0 10 0', turn: [0, 0, 90] }, bulb: { recipe: 'sphere 1 8', center: 'shade' } } },
      },
      lights: { glow: { center: 'lamp.shade' } as never },
    });
    // the shade's middle (0, 10, 0) turned a quarter about z is (-10, 0, 0), inside a group at (10, 20, 0)
    const bulb = r.build.graph.nodes.find((n) => n.id === 'bulb_place')!;
    expect(bulb.params.moveX).toBeCloseTo(-10, 3);
    expect(bulb.params.moveY ?? 0).toBeCloseTo(0, 3);
  });
});

describe('make_scene real speed and springs', () => {
  it('a car in cm rolls at real speed with its body on springs', async () => {
    const r = await made({
      unit: 'cm',
      parts: {
        car: {
          parts: { body: { recipe: 'box 8 3 16 | at 0 4 0', springs: 0.7 }, axle: { recipe: 'box 9 1 1 | at 0 1 0' } },
          path: { points: [[-60, 20, 0], [-30, 0, 0], [40, 0, 0]], ease: 'gravity', speed: 'real', wheelbase: 11, poses: [[0.5, { pitch: 10 }]] },
        },
      },
    });
    const types = r.build.graph.nodes.map((n) => n.type);
    expect(types.filter((t) => t === 'follow-path')).toHaveLength(2);
    expect(r.build.graph.edges.some((e) => e.from.port === 'body')).toBe(true);
    expect(r.text).toMatch(/car: [\d.]+ s down the path at real speed, shown at 1x/);
  });
});

describe('make_scene overlap report', () => {
  it('says what cuts into what, not what is one group or only rests', async () => {
    const r = await made({
      parts: {
        table: { recipe: 'box 40 2 30 | at 0 -1 0' },
        book: { recipe: 'box 6 2 4 | at 0 1 0', at: [-12, 0, 0] },
        mug: { parts: { cup: { recipe: 'cyl 3 6 24 | at 0 3 0' }, handle: { recipe: 'box 3 1 1 | at 3.5 3 0' } }, at: [5, 0, 0] },
        keyboard: { recipe: 'box 10 2 6 | at 0 1 0', at: [12, 0, 0] },
      },
    });
    expect(r.text).toMatch(/! mug\.(handle|cup) cuts [\d.]+ into keyboard/);
    expect(r.text).not.toMatch(/handle cuts [\d.]+ into mug|book cuts|into table/);
  });

  it('a wheel through its deck and a car over the floor are told', async () => {
    const r = await made({
      parts: {
        floor: { recipe: 'box 100 2 40 | at 0 -1 0' },
        car: {
          parts: { deck: { recipe: 'box 6 1 16 | at 0 3 0' }, wheel: { recipe: 'cyl 2 1 24 | rot 0 0 90', roll: 2, copies: { list: [[2.5, 2, 6], [-2.5, 2, -6]] } } },
          path: { points: [[-30, 3, 0], [30, 3, 0]] },
        },
      },
    });
    expect(r.text).toMatch(/! car\.wheel cuts [\d.]+ into car\.deck/);
    expect(r.text).toMatch(/! car: wheels 3 above floor/);
  });
});

describe('make_scene motion blur', () => {
  it('is the Motion Blur node, sampling in-between moments', async () => {
    const r = await made({ parts: { a: { recipe: 'box 1 1 1' } }, finish: { motionBlur: 0.5 } });
    expect(r.build.graph.nodes.find((n) => n.type === 'motion-blur')!.params).toMatchObject({ method: 'exact', shutter: 180 });
  });
});

describe('make_scene cloud sky', () => {
  it('the clouds are seen by the camera and light the scene', async () => {
    const r = await made({ parts: { a: { recipe: 'box 1 1 1' } }, sky: { clouds: 'sunset', cover: 0.6 }, sun: { from: [40, 8] } });
    const edges = r.build.graph.edges.map((e) => `${e.from.node}.${e.from.port}>${e.to.node}.${e.to.port}`);
    expect(edges).toEqual(expect.arrayContaining(['cam.camera>clouds.camera', 'clouds.panorama>sky.picture', 'clouds.image>behind.background']));
  });
});
