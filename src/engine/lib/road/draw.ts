/** Draws the Endless Road: sky, ground, scenery and billboards, the car, then the soft things, with four samples a pixel. */
import type { ImageValue, NodeGpu } from '../../types';
import { Frame, buildMips, keptTexture, mipCount, once, pipe, type Tex } from '../fall/gpu';
import { keep } from '../tvwall/render';
import { carBody, carWheel, propMeshes, rgb, STRIDE } from './geo';
import type { RoadsidePass } from './roadside-draw';
import { placeY, type Road, type Board, type V3 } from './scene';
import { GLOBAL_FLOATS, GROUND, PAINT, PICTURE, SIGN, SKY, SOFT, SOLID } from './shaders';

const SAMPLES = 4;
const TAU = Math.PI * 2;

interface Meshes {
  props: Record<string, { buffer: GPUBuffer; count: number; cap: number }>;
  ground: { vertices: GPUBuffer; index: GPUBuffer; count: number };
  wheel: { buffer: GPUBuffer; count: number };
  bodies: Map<string, { buffer: GPUBuffer; count: number }>;
}

function upload(gpu: NodeGpu, data: Float32Array | Uint32Array, usage: number): GPUBuffer {
  const b = gpu.createBuffer({ label: 'road mesh', size: data.byteLength, usage: usage | GPUBufferUsage.COPY_DST }, 'road');
  gpu.device.queue.writeBuffer(b, 0, data as unknown as BufferSource);
  return b;
}

function meshes(gpu: NodeGpu): Meshes {
  return once(gpu, 'road meshes', () => {
    const solid = (data: Float32Array) => ({ buffer: upload(gpu, data, GPUBufferUsage.VERTEX), count: data.length / STRIDE });
    const props: Meshes['props'] = {};
    for (const [k, m] of Object.entries(propMeshes())) props[k] = { ...solid(m.data), cap: m.cap };
    // the ground: rows along the road, denser near the car
    const xs = [-260, -150, -90, -55, -34, -22, -14, -9, -5, 0, 5, 9, 14, 22, 34, 55, 90, 150, 260];
    const zs: number[] = [];
    for (let d = -24; d < 520; d += d < 60 ? 4 : d < 200 ? 7 : 16) zs.push(-d);
    const pos = new Float32Array(zs.flatMap((z) => xs.flatMap((x) => [x, 0, z])));
    const idx: number[] = [];
    for (let j = 0; j < zs.length - 1; j++) {
      for (let i = 0; i < xs.length - 1; i++) {
        const a = j * xs.length + i;
        idx.push(a, a + 1, a + xs.length, a + 1, a + xs.length + 1, a + xs.length);
      }
    }
    return { props, ground: { vertices: upload(gpu, pos, GPUBufferUsage.VERTEX), index: upload(gpu, new Uint32Array(idx), GPUBufferUsage.INDEX), count: idx.length }, wheel: solid(carWheel()), bodies: new Map() };
  });
}

function body(gpu: NodeGpu, m: Meshes, paint: string): { buffer: GPUBuffer; count: number } {
  let b = m.bodies.get(paint);
  if (b) return b;
  const data = carBody(paint);
  b = { buffer: upload(gpu, data, GPUBufferUsage.VERTEX), count: data.length / STRIDE };
  m.bodies.set(paint, b);
  while (m.bodies.size > 6) {
    const [k, old] = m.bodies.entries().next().value as [string, { buffer: GPUBuffer }];
    m.bodies.delete(k);
    gpu.destroyBuffer(old.buffer);
  }
  return b;
}

type Name = 'sky' | 'ground' | 'solid' | 'paint' | 'picture' | 'soft';

function pipes(gpu: NodeGpu) {
  return once(gpu, 'road pipes', () => {
    const device = gpu.device;
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: both, buffer: { type: 'uniform' } },
        { binding: 1, visibility: both, buffer: { type: 'uniform' } },
        { binding: 2, visibility: both, sampler: { type: 'filtering' } },
        { binding: 3, visibility: both, texture: { sampleType: 'float' } },
        { binding: 4, visibility: both, texture: { sampleType: 'float' } },
      ],
    });
    const floats = (sizes: number[], step: GPUVertexStepMode, first: number): GPUVertexBufferLayout => {
      let offset = 0;
      const attributes = sizes.map((n, i) => {
        const a = { shaderLocation: first + i, offset, format: (n === 1 ? 'float32' : `float32x${n}`) as GPUVertexFormat };
        offset += n * 4;
        return a;
      });
      return { arrayStride: offset, stepMode: step, attributes };
    };
    const solid = [floats([3, 3, 1], 'vertex', 0), floats([4, 4, 4], 'instance', 3)];
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    const spec: Record<Name, { code: string; buffers?: GPUVertexBufferLayout[]; blend?: boolean; write: boolean; compare?: GPUCompareFunction }> = {
      sky: { code: SKY, write: false, compare: 'always' },
      ground: { code: GROUND, buffers: [floats([3], 'vertex', 0)], write: true },
      solid: { code: SOLID, buffers: solid, write: true },
      paint: { code: PAINT, buffers: solid, write: true },
      picture: { code: PICTURE, write: true },
      soft: { code: SOFT, buffers: [floats([4, 4, 4], 'instance', 0)], blend: true, write: false },
    };
    const made = {} as Record<Name, GPURenderPipeline>;
    for (const [name, s] of Object.entries(spec) as [Name, (typeof spec)[Name]][]) {
      const module = device.createShaderModule({ label: `road ${name}`, code: s.code });
      made[name] = device.createRenderPipeline({
        label: `road ${name}`,
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module, entryPoint: 'vs', buffers: s.buffers ?? [] },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', ...(s.blend ? { blend: { color: over, alpha: over } } : {}) }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: s.write, depthCompare: s.compare ?? 'less-equal' },
        multisample: { count: SAMPLES },
      });
    }
    return { layout, pipes: made, sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 4 }), empty: keptTexture(gpu, 1, 1) };
  });
}

/* ------------------------------------------------------------------ painted signs */

export interface Word {
  tex: Tex;
  width: number;
  height: number;
}

/** A road sign (title, second line, year badge) 1024 x 288, or a number plate 256 x 128, with its smaller versions. */
export function signTexture(gpu: NodeGpu, key: string, words: (Word | null)[], plate: boolean): Tex {
  return keep(gpu, `road ${plate ? 'plate' : 'sign'} ${key}`, () => {
    const [W, H] = plate ? [256, 128] : [1024, 288];
    const out = keptTexture(gpu, W, H, 'rgba8unorm', mipCount(W, H));
    const empty = pipes(gpu).empty;
    const [title, sub, year] = words;
    const rect = (w: Word | null | undefined, x: number, mid: number, most: number, centred = false): number[] => {
      if (!w) return [0, 0, 1, 1];
      const k = Math.min(1, most / w.width);
      return [centred ? x - (w.width * k) / 2 : x, mid - (w.height * k) / 2, w.width * k, w.height * k];
    };
    const yearW = year ? year.width : 0;
    const r = plate
      ? [rect(title, 145, 68, 200, true), rect(null, 0, 0, 0), rect(null, 0, 0, 0)]
      : [rect(title, 52, sub || year ? 108 : 144, W - 110), rect(sub, 52, 220, W - 170 - yearW), year ? rect(year, W - 65 - yearW, 221, 200) : [0, 0, 1, 1]];
    const p = pipe(gpu, { key: 'road sign', code: SIGN, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 3 });
    const frame = new Frame(gpu);
    frame.pass({ texture: out, view: out.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, [{ pipe: p, uniforms: new Float32Array([W, H, plate ? 1 : 0, year ? 1 : 0, ...r.flat()]), textures: [title?.tex ?? empty, sub?.tex ?? empty, year?.tex ?? empty], verts: 3 }]);
    buildMips(gpu, frame, out);
    frame.submit();
    return out;
  });
}

/* ------------------------------------------------------------------ the frame */

export interface Screen {
  tex: Tex;
  aspect: number;
}

export interface Look3d {
  width: number;
  height: number;
  unit: number;
  road: Road;
  /** The picture on each billboard of road.boards (same order), and the next one wiping in. */
  screens: ({ a: Screen; b: Screen; wipe: number; bright: number } | null)[];
  /** The sign texture of each of road.signs. */
  signs: (Tex | null)[];
  plate: Tex | null;
  /** The big events, drawn with the rest (roadside-draw.ts). */
  roadside?: RoadsidePass;
  car: boolean;
  paint: string;
  steer: number;
  phase: number;
  loopSeconds: number;
}

/** A picture cropped to fill a shape, as a rectangle of texture coordinates. */
export function cover(picture: number, shape: number): [number, number, number, number] {
  const w = Math.min(1, shape / picture);
  const h = Math.min(1, picture / shape);
  return [(1 - w) / 2, (1 - h) / 2, w, h];
}

/** Rows of a placement: the unit quad (-0.5..0.5) made w by h, turned about the upright and moved. */
const panel = (b: { x: number; y: number; d: number; rot: number; w: number; h: number }): number[] => placeY(b.x, b.y + b.h / 2, -b.d, b.rot, b.w, b.h, b.w);

/** Two placements (three rows each), `b` applied first. */
function times(a: number[], b: number[]): number[] {
  const out: number[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) out.push(a[i * 4] * b[j] + a[i * 4 + 1] * b[4 + j] + a[i * 4 + 2] * b[8 + j] + (j === 3 ? a[i * 4 + 3] : 0));
  return out;
}

/** Turn (x, y, z as matrices) and move, as three rows; `then` is applied first. */
function rows(p: V3, r: V3, then?: number[]): number[] {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(r[0]), Math.sin(r[0]), Math.cos(r[1]), Math.sin(r[1]), Math.cos(r[2]), Math.sin(r[2])];
  const m = [
    cy * cz, -cy * sz, sy, p[0],
    cx * sz + sx * sy * cz, cx * cz - sx * sy * sz, -sx * cy, p[1],
    sx * sz - cx * sy * cz, sx * cz + cx * sy * sz, cx * cy, p[2],
  ];
  return then ? times(m, then) : m;
}

function globals(o: Look3d): Float32Array {
  const { road: r, phase } = o;
  const a = r.air;
  const c = r.camera;
  const whole = (m: number) => r.period / Math.max(1, Math.round(r.period / m));
  const ground = (l: Road['ground']['a']) => [...rgb(l.g1), l.ground, ...rgb(l.g2), l.night, ...rgb(l.road), 0, ...rgb(l.line), 0];
  const data = new Float32Array(GLOBAL_FLOATS);
  data.set(c.vp, 0);
  data.set(
    [
      ...c.eye, phase * TAU,
      r.s, r.curve[0], r.curve[1], 0.00032,
      r.hill, a.thermal, a.night, r.car.brake,
      ...a.fog, 60,
      ...a.sun, 380,
      ...a.amb, c.tanY,
      ...a.top, a.stars,
      ...a.hor, a.cloud,
      ...a.cloudCol, Math.sin(phase * TAU) * 0.05,
      ...a.ridgeCol, a.ridge,
      ...a.sunCol, a.sunSize,
      a.sunX, a.sunY, r.turned, r.period,
      ...c.right, c.aspect,
      ...c.up, c.shift[0],
      ...c.forward, c.shift[1],
      ...ground(r.ground.a),
      ...ground(r.ground.b),
      r.ground.edge, whole(9), whole(24), whole(4),
    ],
    16,
  );
  return data;
}

/** The soft things of the frame, 12 numbers each: place and kind, size, colour. */
function softThings(o: Look3d): number[] {
  const { road: r, phase, loopSeconds } = o;
  const out: number[] = [];
  const add = (p: V3, kind: number, w: number, h: number, col: number[]) => out.push(...p, kind, w, h, 0, 0, ...col);
  const night = r.air.night;
  if (o.car) {
    const x = r.car.x;
    add([x, 0.02, 0], 0, 3, 5.2, [0, 0, 0.03, 0.7]);
    // tyre marks behind the back wheels on a hard swerve or at speed, curling back the way the car came
    const skid = Math.max(Math.min(1, Math.max(0, (Math.abs(o.steer) - 0.3) / 0.35)), Math.min(1, r.fast * 2.5)) * (1 - r.park);
    if (skid > 0.02) {
      for (let i = 0; i < 16; i++) {
        const back = 1.6 + i * 0.75;
        const bendBack = o.steer * 0.035 * (back - 1.6) ** 2;
        for (const wheel of [-0.72, 0.72]) add([x + wheel - bendBack, 0.03, back], 0, 0.5, 2.2, [0.01, 0, 0.03, 0.55 * skid * (1 - i / 16)]);
      }
    }
    if (night > 0.01) add([x, 0.04, -12.8], 1, 9, 22, [1, 0.93, 0.7, 0.5 * night]);
    add([x, 0.05, 2.8], 2, 3.4, 3, [1, 0.08, 0.04, 0.2 * night + 0.6 * r.car.brake]);
    const puffs = Math.max(1, Math.round(loopSeconds / 0.55));
    for (let i = 0; i < 4; i++) {
      const life = (phase * puffs + i / 4) % 1;
      const k = Math.sin(life * Math.PI) * (0.05 + 0.09 * life) * (1 + r.fast * 2);
      add([x - 0.52 + Math.sin(i * 7) * 0.04, 0.34 + life * 0.22, 2.1 + life * (1.6 + r.fast * 3)], 3, k * 1.6, k, [0.9, 0.86, 0.96, 0.16 * (1 - life * 0.6)]);
    }
  }
  if (r.fast > 0.02) {
    const turns = Math.max(1, Math.round((r.period * 1.4) / 34));
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * TAU + Math.sin(i * 12.9) * 0.5;
      const far = 3.2 + ((Math.sin(i * 78.2) * 43758.5) % 1) ** 2 * 5;
      const z = (((r.s / r.period) * turns + i * 0.618) % 1) * 34 - 32;
      add([r.camera.eye[0] + Math.cos(a) * far, r.camera.eye[1] + Math.sin(a) * far * 0.8, r.camera.eye[2] + z - 6], 4, 0.025, 1 + r.fast * 4, [1, 1, 1, r.fast * 0.5]);
    }
  }
  return out;
}

export function drawRoad(gpu: NodeGpu, o: Look3d): ImageValue {
  const device = gpu.device;
  const { width, height, road } = o;
  const P = pipes(gpu);
  const M = meshes(gpu);
  const scratch: GPUBuffer[] = [];
  const buffer = (data: Float32Array, usage: number) => {
    const b = gpu.scratch(data.byteLength, usage, 'road');
    scratch.push(b);
    device.queue.writeBuffer(b, 0, data as unknown as BufferSource);
    return b;
  };
  const target = gpu.alloc(width, height, o.unit, 'rgba8unorm');
  const attach = (format: GPUTextureFormat) => gpu.scratchTexture({ width, height, format, usage: GPUTextureUsage.RENDER_ATTACHMENT, sampleCount: SAMPLES, label: 'road' });
  const colour = attach('rgba8unorm');
  const depth = attach('depth24plus');

  const G = buffer(globals(o), GPUBufferUsage.UNIFORM);
  const none = buffer(new Float32Array(24), GPUBufferUsage.UNIFORM);
  const group = (u: GPUBuffer, a: Tex, b: Tex) =>
    device.createBindGroup({ layout: P.layout, entries: [{ binding: 0, resource: { buffer: G, size: GLOBAL_FLOATS * 4 } }, { binding: 1, resource: { buffer: u, size: 96 } }, { binding: 2, resource: P.sampler }, { binding: 3, resource: gpu.view(a) }, { binding: 4, resource: gpu.view(b) }] });
  const plain = group(none, P.empty, P.empty);

  const enc = device.createCommandEncoder({ label: 'road' });
  const rp = enc.beginRenderPass({
    colorAttachments: [{ view: gpu.view(colour), resolveTarget: gpu.view(target.texture), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 1] }],
    depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  });
  rp.setBindGroup(0, plain);
  rp.setPipeline(P.pipes.sky);
  rp.draw(3);
  o.roadside?.(rp, 'sky', G, buffer);
  rp.setBindGroup(0, plain);
  rp.setPipeline(P.pipes.ground);
  rp.setVertexBuffer(0, M.ground.vertices);
  rp.setIndexBuffer(M.ground.index, 'uint32');
  rp.drawIndexed(M.ground.count);

  rp.setPipeline(P.pipes.solid);
  for (const [kind, m] of Object.entries(M.props)) {
    const list = road.props[kind];
    if (!list?.length) continue;
    const count = Math.min(m.cap, list.length / 12);
    rp.setVertexBuffer(0, m.buffer);
    rp.setVertexBuffer(1, buffer(new Float32Array(list.slice(0, count * 12)), GPUBufferUsage.VERTEX));
    rp.draw(m.count, count);
  }

  const picture = (m: number[], a: Screen, b: Screen, shape: number, wipe: number, bent: boolean, fogged: boolean, bright: number) => {
    const u = buffer(new Float32Array([...m, ...cover(a.aspect, shape), ...cover(b.aspect, shape), wipe, bent ? 1 : 0, fogged ? 1 : 0, bright]), GPUBufferUsage.UNIFORM);
    rp.setBindGroup(0, group(u, a.tex, b.tex));
    rp.draw(36);
  };
  rp.setPipeline(P.pipes.picture);
  road.boards.forEach((b: Board, i) => {
    const s = o.screens[i];
    if (s) picture(panel(b), s.a, s.b, b.w / b.h, s.wipe, true, true, s.bright);
  });
  road.signs.forEach((s, i) => {
    const tex = o.signs[i];
    if (tex) picture(panel({ x: 0, y: 7.9 - 1.97, d: s.d, rot: 0, w: 14, h: 3.94 }), { tex, aspect: 14 / 3.94 }, { tex, aspect: 14 / 3.94 }, 14 / 3.94, 0, true, true, 1);
  });

  o.roadside?.(rp, 'world', G, buffer);

  if (o.car) {
    const c = road.car;
    const root = rows([c.x, 0, 0], [0, c.yaw, 0]);
    const rootShell = rows([c.x, 0, 0], [0, c.yaw, 0], rows([0, c.bob, 0], [c.pitch, 0, c.roll]));
    const painted = body(gpu, M, o.paint);
    rp.setBindGroup(0, plain);
    rp.setPipeline(P.pipes.paint);
    rp.setVertexBuffer(0, painted.buffer);
    rp.setVertexBuffer(1, buffer(new Float32Array(rootShell), GPUBufferUsage.VERTEX));
    rp.draw(painted.count);
    const wheels = [[-0.77, -1.22, 1], [0.77, -1.22, 1], [-0.77, 1.2, 0], [0.77, 1.2, 0]].flatMap(([x, z, front]) => {
      const hub = rows([x, 0.315, z], [0, front ? c.steer : 0, 0], rows([0, 0, 0], [c.spin, 0, 0]));
      return times(root, hub);
    });
    rp.setVertexBuffer(0, M.wheel.buffer);
    rp.setVertexBuffer(1, buffer(new Float32Array(wheels), GPUBufferUsage.VERTEX));
    rp.draw(M.wheel.count, 4);
    if (o.plate) {
      // the unit quad at the plate's place on the back, moving with the body
      const place = [0.5, 0, 0, 0, 0, 0.2, 0, 0.79, 0, 0, 1, 1.945];
      const m = times(rootShell, place);
      rp.setPipeline(P.pipes.picture);
      picture(m, { tex: o.plate, aspect: 2.5 }, { tex: o.plate, aspect: 2.5 }, 2.5, 0, false, false, 1);
    }
  }

  const soft = softThings(o);
  if (soft.length) {
    rp.setBindGroup(0, plain);
    rp.setPipeline(P.pipes.soft);
    rp.setVertexBuffer(0, buffer(new Float32Array(soft), GPUBufferUsage.VERTEX));
    rp.draw(6, soft.length / 12);
  }
  rp.end();
  device.queue.submit([enc.finish()]);
  for (const b of scratch) gpu.releaseScratch(b);
  gpu.releaseScratchTexture(colour);
  gpu.releaseScratchTexture(depth);
  return target;
}
