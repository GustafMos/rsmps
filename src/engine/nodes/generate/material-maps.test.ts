/**
 * Pictures on the Physical material: which pins take them, where they land on a surface (both renderers), the height picture's
 * slopes, and that fine detail at a slant does not sparkle.
 */
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connect, connectError, createGraph, validateGraph } from '../../graph';
import { exposeParam, makeGroup } from '../../group';
import { harness } from '../../testing';
import { rtLimits, rtResetForTests } from '../../lib/raytrace/rt-render';
import { rtPipeline } from '../../lib/raytrace/rt-trace';
import type { Edge, GraphDoc, ImageValue, NodeInstance } from '../../types';

const T = { timeout: 900_000 };
const slow = rtLimits.tooSlowTileMs;
beforeEach(() => { rtLimits.tooSlowTileMs = Infinity; });
afterEach(() => { rtLimits.tooSlowTileMs = slow; rtResetForTests(); });
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());
const base = createGraph('t');
const node = (id: string, type: string, params: Record<string, unknown> = {}): NodeInstance => ({ id, type, x: 0, y: 0, params });
const wire = (n: number, from: string, fp: string, to: string, tp: string): Edge => ({ id: `e${n}`, from: { node: from, port: fp }, to: { node: to, port: tp } });
const SIZE = 128;
const BLACK = [0, 0, 0, 1];
const WHITE = [1, 1, 1, 1];

async function render(g: GraphDoc, target = 's'): Promise<Uint8ClampedArray> {
  const h = await H();
  for (let i = 0; ; i++) {
    const r = await h.engine.evaluate({ graph: g, node: target, port: 'image', quality: 'final' });
    if (r.errors.size) throw new Error([...r.errors.values()].join(';'));
    if (!r.provisional?.size || i > 60) return new Uint8ClampedArray((await h.pixels(r.value as ImageValue)).data);
    await rtPipeline(h.gpu.facade());
  }
}

interface Shot {
  mat: Record<string, unknown>;
  /** material input or setting -> picture */
  pictures?: Record<string, ImageValue>;
  obj?: Record<string, unknown>;
  cam?: Record<string, unknown>;
  scene?: Record<string, unknown>;
  rt?: boolean;
}
/** A cube seen by an orthographic camera straight from the front: 4 units across, so 32 pixels per unit. */
async function shot({ mat, pictures = {}, obj = {}, cam = {}, scene = {}, rt = false }: Shot): Promise<Uint8ClampedArray> {
  const h = await H();
  rtResetForTests();
  const nodes = [
    node('m', 'material', { model: 'physical', ...mat }),
    node('o', 'object-3d', { shape: 'cube', rotX: 0, rotY: 0, rotZ: 0, ...obj }),
    node('c', 'camera', { projection: 'orthographic', orthoSize: 4, azimuth: 0, elevation: 0, ...cam }),
    node('s', 'scene-3d', { shadowSoftness: 0, ambient: 0, sun: 0, ...(rt ? { raytraced: true, rtViewSamples: 32, rtRenderSamples: 32 } : {}), ...scene }),
  ];
  const edges = [wire(1, 'm', 'material', 'o', 'material'), wire(2, 'o', 'model', 's', 'models'), wire(3, 'c', 'camera', 's', 'camera')];
  Object.entries(pictures).forEach(([port, image], k) => {
    nodes.push(node(`p${k}`, h.source(image)));
    edges.push(wire(10 + k, `p${k}`, 'out', 'm', port));
  });
  return render({ ...base, project: { ...base.project, width: SIZE, height: SIZE, loop: false }, nodes, edges });
}
/** A material whose picture is seen as it is: black, unlit, glowing with the Emission map. */
const GLOW = { baseColor: BLACK, specularLevel: 0, emissionColor: WHITE, emissionStrength: 1, skyTop: BLACK, skyHorizon: BLACK, skyBottom: BLACK };
const at = (d: Uint8ClampedArray, x: number, y: number, c = 0) => d[(y * SIZE + x) * 4 + c];
/** How often the picture flips between dark and light along a line of the covered pixels. */
function flips(d: Uint8ClampedArray, along: 'row' | 'column', fixed: number, from: number, to: number): number {
  let n = 0, last = -1;
  for (let i = from; i < to; i++) {
    const [x, y] = along === 'row' ? [i, fixed] : [fixed, i];
    const v = at(d, x, y) > 127 ? 1 : 0;
    if (last >= 0 && v !== last) n++;
    last = v;
  }
  return n;
}

it('only settings that read per pixel take a picture, also through a group', T, async () => {
  const h = await H();
  const img = h.checker(64, 64, 16);
  const src = h.source(img);
  const nodes = [node('p', src), node('m', 'material', { model: 'physical' }), node('o', 'object-3d', { shape: 'sphere' })];
  const g: GraphDoc = { ...base, project: { ...base.project, width: 64, height: 64, loop: false }, nodes, edges: [wire(1, 'm', 'material', 'o', 'material')] };
  const P = { node: 'p', port: 'out' };
  for (const port of ['roughness', 'metallic', 'transmission', 'coat', 'coatRoughness', 'subsurface', 'sheen', 'anisotropy', 'opacity', 'specularLevel', 'heightMap'])
    expect(connectError(g, h.registry, P, { node: 'm', port }), port).toBeNull();
  for (const [n, port] of [['m', 'ior'], ['m', 'bumpHeight'], ['o', 'objectScale']]) expect(connectError(g, h.registry, P, { node: n, port }), port).toMatch(/Cannot connect/);
  const wired = connect(g, h.registry, P, { node: 'm', port: 'metallic' });
  expect(validateGraph(wired, h.registry)).toEqual([]);
  const flat = await render(wired, 'o');
  const grouped = makeGroup(wired, h.registry, ['m'], { id: 'grp' });
  expect(validateGraph(grouped.graph, h.registry)).toEqual([]);
  expect(await render(grouped.graph, 'o')).toEqual(flat);
  // an exposed setting of a group takes it too
  let exposed = makeGroup(g, h.registry, ['m'], { id: 'grp' }).graph;
  exposed = exposeParam(exposed, 'grp', 'm', 'metallic', h.registry);
  const id = (exposed.nodes.find((n) => n.id === 'grp')!.params.exposed as { id: string }[])[0].id;
  expect(connectError(exposed, h.registry, P, { node: 'grp', port: id })).toBeNull();
  expect(await render(connect(exposed, h.registry, P, { node: 'grp', port: id }), 'o')).toEqual(flat);
});

it('a checker on Metallic puts metal squares at the same places in both renderers', T, async () => {
  const h = await H();
  // lit from the side: what is metal is black, what is not is lit
  const mat = { baseColor: WHITE, roughness: 0.15, specularLevel: 0, skyTop: BLACK, skyHorizon: BLACK, skyBottom: BLACK, mapScale: 1 };
  const scene = { sun: 1, lightAzimuth: 60, lightElevation: 0 };
  const checker = h.checker(64, 64, 16);
  const masks: number[][] = [];
  for (const rt of [false, true]) {
    const plain = await shot({ mat, scene, rt });
    const d = await shot({ mat, pictures: { metallic: checker }, scene, rt });
    const mask: number[] = [];
    for (let y = 50; y < 78; y++) for (let x = 50; x < 78; x++) mask.push(at(d, x, y) < at(plain, x, y) / 2 ? 1 : 0);
    masks.push(mask);
  }
  const metal = masks[0].reduce((a, b) => a + b, 0) / masks[0].length;
  const same = masks[0].filter((v, i) => v === masks[1][i]).length / masks[0].length;
  console.log(`metal share ${metal.toFixed(2)}, the two renderers agree on ${(same * 100).toFixed(1)}% of the pixels`);
  expect(metal).toBeGreaterThan(0.3);
  expect(metal).toBeLessThan(0.7);
  expect(same).toBeGreaterThan(0.9);
});

it('the picture stays on a part that moves', T, async () => {
  const h = await H();
  const checker = h.checker(64, 64, 8);
  for (const rt of [false, true]) {
    const a = await shot({ mat: { ...GLOW, mapScale: 1.3 }, pictures: { emissionMap: checker }, rt });
    const b = await shot({ mat: { ...GLOW, mapScale: 1.3 }, pictures: { emissionMap: checker }, obj: { posX: 0.5 }, rt });
    let diff = 0, n = 0;
    for (let y = 52; y < 76; y++) for (let x = 52; x < 76; x++) { diff += Math.abs(at(a, x, y) - at(b, x + 16, y)); n++; }
    console.log(`moved part, rt=${rt}: mean difference ${(diff / n).toFixed(2)}`);
    expect(diff / n).toBeLessThan(6);
  }
});

it('Scene size keeps the texel size on a 10x smaller part; Object size grows with it', T, async () => {
  const h = await H();
  const stripes = h.fromFn(64, 64, (x) => (x % 32 < 16 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  for (const rt of [false, true]) {
    const count = async (scale: number, mapFrame: string) => {
      const d = await shot({ mat: { ...GLOW, mapScale: 5, mapFrame }, pictures: { emissionMap: stripes }, obj: { objectScale: scale }, cam: { orthoSize: 2 * scale }, rt });
      return flips(d, 'row', 64, 40, 88);
    };
    const big = await count(1, 'scene');
    const small = await count(0.1, 'scene');
    const grown = await count(0.1, 'object');
    console.log(`stripe edges rt=${rt}: size 1 ${big}, size 0.1 scene ${small}, size 0.1 object ${grown}`);
    expect(big).toBeGreaterThanOrEqual(6);
    expect(small).toBeLessThanOrEqual(1);
    expect(Math.abs(grown - big)).toBeLessThanOrEqual(1);
  }
});

it('grain turns the picture: X, Y and Z on a box', T, async () => {
  const h = await H();
  const stripes = h.fromFn(64, 64, (x) => (x % 32 < 16 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  for (const rt of [false, true]) {
    const see = async (grain: string, elevation = 0) => {
      const d = await shot({ mat: { ...GLOW, mapScale: 3, grain }, pictures: { emissionMap: stripes }, cam: { orthoSize: 2, elevation }, rt });
      return [flips(d, 'row', 61, 40, 88), flips(d, 'column', 61, 40, 88)];
    };
    // front face: X = stripes side by side, Y = stripes one above the other
    const [x, y] = [await see('x'), await see('y')];
    // seen from above: X = along the screen's width, Z = into the distance
    const [topX, topZ] = [await see('x', 89), await see('z', 89)];
    console.log(`grain rt=${rt}: front X ${x} Y ${y}, top X ${topX} Z ${topZ} (edges along row, column)`);
    expect(x[0]).toBeGreaterThan(3); expect(x[1]).toBe(0);
    expect(y[0]).toBe(0); expect(y[1]).toBeGreaterThan(3);
    expect(topX[0]).toBeGreaterThan(3); expect(topX[1]).toBe(0);
    expect(topZ[0]).toBe(0); expect(topZ[1]).toBeGreaterThan(3);
  }
});

it('grain Each piece: the picture runs along a bar, upright or lying', T, async () => {
  const h = await H();
  const stripes = h.fromFn(64, 64, (x) => (x % 32 < 16 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  for (const rt of [false, true]) {
    const see = async (obj: Record<string, unknown>) => {
      const d = await shot({ mat: { ...GLOW, mapScale: 3, grain: 'piece' }, pictures: { emissionMap: stripes }, obj, cam: { orthoSize: 4 }, rt });
      return [flips(d, 'row', 61, 58, 70), flips(d, 'column', 61, 58, 70), flips(d, 'row', 61, 40, 88), flips(d, 'column', 61, 40, 88)];
    };
    const up = await see({ stretchX: 0.5, stretchY: 2.5, stretchZ: 0.5 });
    const lying = await see({ stretchX: 2.5, stretchY: 0.5, stretchZ: 0.5 });
    console.log(`grain piece rt=${rt}: upright ${up}, lying ${lying} (edges along row, column; short and long span)`);
    // upright: the stripes cross the bar (flips up the column), none across its width
    expect(up[0]).toBe(0); expect(up[3]).toBeGreaterThan(3);
    expect(lying[1]).toBe(0); expect(lying[2]).toBeGreaterThan(3);
  }
});

it('a ramp on Height map tilts the surface by the angle its height and size give', T, async () => {
  const h = await H();
  const ramp = h.fromFn(256, 256, (x) => [x, x, x, 255]);
  const mapScale = 0.5; // one picture is 2 units wide
  const bumpHeight = 0.2;
  const want = (Math.atan(bumpHeight * mapScale) * 180) / Math.PI;
  const mat = { baseColor: [0.5, 0.5, 0.5, 1], roughness: 1, specularLevel: 0, skyTop: BLACK, skyHorizon: BLACK, skyBottom: BLACK, mapScale, bumpHeight };
  const lin = (v: number) => { const x = v / 255; return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4; };
  for (const rt of [false, true]) {
    const scene = { sun: 1, lightAzimuth: 60, lightElevation: 0 };
    const flat = await shot({ mat, scene, rt });
    const bent = await shot({ mat, scene, rt, pictures: { heightMap: ramp } });
    let a = 0, b = 0;
    for (let y = 56; y < 72; y++) for (let x = 56; x < 72; x++) { a += lin(at(flat, x, y)); b += lin(at(bent, x, y)); }
    // the light stands 60 degrees to the side of the face
    const angle = Math.abs((Math.acos(Math.min(1, (b / a) * 0.5)) * 180) / Math.PI - 60);
    console.log(`height ramp rt=${rt}: ${angle.toFixed(2)} deg, expected ${want.toFixed(2)}`);
    expect(Math.abs(angle - want)).toBeLessThan(0.8);
  }
});

it('Relief scale multiplies Bump height and Height level, and a material saved without it keeps its relief', T, async () => {
  const h = await H();
  const ramp = h.fromFn(64, 64, (x) => [x * 4, x * 4, x * 4, 255]);
  const relief = async (params: Record<string, unknown>) => {
    const g = {
      ...base,
      nodes: [node('m', 'material', { model: 'physical', heightMode: 'both', ...params }), node('p', h.source(ramp))],
      edges: [wire(1, 'p', 'out', 'm', 'heightMap')],
    };
    const r = await h.engine.evaluate({ graph: g, node: 'm', port: 'material', quality: 'final' });
    const maps = (r.value as { maps: { relief: ImageValue; normalMap: ImageValue } }).maps;
    return { relief: [...(await h.pixels(maps.relief)).data], normal: [...(await h.pixels(maps.normalMap)).data] };
  };
  const old = await relief({ bumpHeight: 0.1, heightLevel: 0.1 });
  expect(await relief({ bumpHeight: 0.1, heightLevel: 0.1, reliefScale: 1 })).toEqual(old);
  const twice = await relief({ bumpHeight: 0.1, heightLevel: 0.1, reliefScale: 2 });
  expect(twice).toEqual(await relief({ bumpHeight: 0.2, heightLevel: 0.2 }));
  expect(twice.relief).not.toEqual(old.relief);
});

it('fine detail on a floor seen at a slant hardly changes when the camera moves by a part of a pixel', T, async () => {
  const h = await H();
  const fine = h.checker(512, 512, 16);
  const floor = { obj: { objectScale: 8, posY: -4.5 }, pictures: { emissionMap: fine } };
  const measure = async (mat: Record<string, unknown>) => {
    const view = (shiftX: number) => shot({ mat, ...floor, cam: { projection: 'perspective', elevation: 7, distance: 9, fov: 40, shiftX } });
    const a = await view(0);
    const b = await view(0.4 / SIZE);
    let diff = 0, spread = 0, n = 0, farDiff = 0, far = 0;
    for (let y = 0; y < SIZE; y++) for (let x = 2; x < SIZE - 2; x++) {
      if (at(a, x, y, 3) < 255 || at(b, x, y, 3) < 255 || at(a, x - 2, y, 3) < 255 || at(a, x + 2, y, 3) < 255) continue;
      diff += Math.abs(at(a, x, y) - at(b, x, y)); spread += Math.abs(at(a, x, y) - at(a, x + 1, y)); n++;
      if (y < 88) { farDiff += Math.abs(at(a, x, y) - at(b, x, y)); far++; }
    }
    return { n, change: diff / n, spread: spread / n, far: farDiff / far };
  };
  // the same pictures on an old kind, which reads them without mips: what would be seen without the filtering
  const phys = await measure({ ...GLOW, mapScale: 1 });
  const old = await measure({ model: 'emissive', baseColor: WHITE, emissionColor: WHITE, emissionStrength: 0.6, mapScale: 1 });
  console.log(`grazing floor, ${phys.n} pixels, change between two shifts (of 255): all ${phys.change.toFixed(1)}, far half ${phys.far.toFixed(1)}; the unfiltered old kind: ${old.change.toFixed(1)}, ${old.far.toFixed(1)}`);
  expect(phys.n).toBeGreaterThan(500);
  // far away, where the cells are much smaller than a pixel, nothing moves; near, where they are about a pixel, far less than unfiltered
  expect(phys.far).toBeLessThan(4);
  expect(phys.change).toBeLessThan(old.change / 3);
  expect(phys.spread).toBeGreaterThan(1); // the picture is still there, not washed to one grey
});

it('a picture on Opacity makes parts see-through, and a picture on the pin wins over the Roughness map', T, async () => {
  const h = await H();
  const half = h.fromFn(64, 64, (x) => (x % 64 < 32 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
  for (const rt of [false, true]) {
    const d = await shot({ mat: { ...GLOW, mapScale: 1 }, pictures: { opacity: half }, scene: { skyBehind: false }, rt });
    let clear = 0, solid = 0;
    for (let x = 50; x < 78; x++) { if (at(d, x, 64, 3) < 40) clear++; if (at(d, x, 64, 3) > 215) solid++; }
    console.log(`opacity rt=${rt}: ${clear} see-through, ${solid} solid of 28`);
    expect(clear).toBeGreaterThan(8);
    expect(solid).toBeGreaterThan(8);
  }
  const mat = { metallic: 1, baseColor: WHITE, skyBottom: BLACK };
  const scene = { sun: 1, lightAzimuth: 20, lightElevation: 10 };
  const pin = await shot({ mat, scene, pictures: { roughness: half } });
  const both = await shot({ mat, scene, pictures: { roughness: half, roughnessMap: h.solid(4, 4, [10, 10, 10, 255]) } });
  expect(both).toEqual(pin);
});

it('the other 3D nodes and Material 2D draw it with every picture wired', T, async () => {
  const h = await H();
  const pic = h.checker(32, 32, 8);
  const ports = ['colorMap', 'roughness', 'metallic', 'coat', 'sheen', 'opacity', 'heightMap', 'normalMap', 'emissionMap'];
  for (const [type, port] of [['object-3d', null], ['sdf-3d', null], ['image-to-3d', 'image'], ['array-3d', 'image'], ['material-2d', 'image'], ['terrain-3d', null]] as [string, string | null][]) {
    const nodes = [node('m', 'material', { model: 'physical', emissionStrength: 0.2 }), node('t', type), node('p', h.source(pic)), node('q', h.source(h.solid(32, 32, [200, 80, 40, 255])))];
    const edges = [wire(1, 'm', 'material', 't', 'material'), ...ports.map((to, k) => wire(10 + k, 'p', 'out', 'm', to)), ...(port ? [wire(2, 'q', 'out', 't', port)] : [])];
    if (type === 'terrain-3d') { nodes.push(node('g', 'terrain-hills')); edges.push(wire(3, 'g', 'terrain', 't', 'terrain')); }
    const d = await render({ ...base, project: { ...base.project, width: 64, height: 64, loop: false }, nodes, edges }, 't');
    let seen = 0;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 0) seen++;
    expect(seen, type).toBeGreaterThan(20);
  }
});
