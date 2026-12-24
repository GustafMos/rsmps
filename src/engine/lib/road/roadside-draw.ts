/** Draws the big events of the Endless Road inside its pass: one instanced draw per picture, one for each kind of shape. */
import type { NodeGpu } from '../../types';
import { buildMips, Frame, keptTexture, mipCount, once, type Tex } from '../fall/gpu';
import { box, Mesh, STRIDE } from './geo';
import { placeY, type Road, type V3 } from './scene';
import { GLOBAL_FLOATS, HEAD, SOLID } from './shaders';
import { SKY, sway, type Faller, type Figure, type RoadsideState, type Scene } from './roadside';

export interface Cut {
  tex: Tex;
  aspect: number;
}

/** What `drawRoadside` needs of the pass it draws into. */
export type RoadsidePass = (rp: GPURenderPassEncoder, layer: 'sky' | 'world', globals: GPUBuffer, buffer: (data: Float32Array, usage: number) => GPUBuffer) => void;

export interface RoadsideDraw {
  scene: Scene;
  road: Road;
  state: RoadsideState | null;
  /** The picture of a cut-out by number; null while it loads. */
  cut: (n: number, shape: Shape) => Cut | null;
  /** The pictures in the train's windows. */
  windows: Cut[];
  phase: number;
  loopSeconds: number;
}

/* ------------------------------------------------------------------ made-up shapes */

export type Shape = 'figure' | 'face' | 'badge' | 'plane';

/** A simple made-up cut-out for when no pictures are added. */
export function demoCut(gpu: NodeGpu, shape: Shape, i = 0): Cut {
  const kind = ((i % 4) + 4) % 4;
  return once(gpu, `road cut ${shape} ${kind}`, () => {
    const [w, h] = shape === 'figure' ? [128, 224] : shape === 'plane' ? [256, 112] : [256, 208];
    const data = new Uint8Array(w * h * 4);
    const coats = [[232, 62, 40], [40, 150, 220], [250, 200, 30], [60, 170, 90]];
    const inOval = (x: number, y: number, cx: number, cy: number, rx: number, ry: number) => ((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 <= 1;
    for (let py = 0; py < h; py++) {
      for (let px = 0; px < w; px++) {
        const x = (px + 0.5) / w;
        const y = (py + 0.5) / h;
        let c: number[] | null = null;
        if (shape === 'figure') {
          if (inOval(x, y, 0.5, 0.2, 0.26, 0.16)) c = [246, 206, 160];
          else if (inOval(x, y, 0.5, 0.58, 0.34, 0.24) && y < 0.72) c = coats[kind];
          else if (y > 0.68 && y < 0.98 && (Math.abs(x - 0.36) < 0.09 || Math.abs(x - 0.64) < 0.09)) c = [50, 44, 80];
          if (inOval(x, y, 0.41, 0.18, 0.035, 0.022) || inOval(x, y, 0.59, 0.18, 0.035, 0.022)) c = [20, 16, 30];
        } else if (shape === 'plane') {
          if (inOval(x, y, 0.5, 0.55, 0.47, 0.16)) c = [236, 238, 246];
          else if (inOval(x, y, 0.46, 0.62, 0.14, 0.36)) c = [200, 60, 50];
          else if (x > 0.82 && x < 0.95 && y > 0.14 && y < 0.55) c = [200, 60, 50];
          if (Math.abs(y - 0.5) < 0.035 && x > 0.18 && x < 0.72 && px % 14 < 7) c = [40, 60, 120];
        } else {
          const r = Math.hypot((x - 0.5) / 0.46, (y - 0.5) / 0.48);
          if (r <= 1 || shape === 'badge') c = shape === 'badge' ? [255, 190, 40] : [214, 150, 120];
          if (c && (inOval(x, y, 0.34, 0.3, 0.07, 0.07) || inOval(x, y, 0.66, 0.3, 0.07, 0.07))) c = [30, 20, 50];
          if (c && shape === 'badge' && Math.abs(Math.hypot(x - 0.5, y - 0.48) - 0.24) < 0.035 && y > 0.6) c = [30, 20, 50];
          if (c && shape === 'face' && Math.abs(y - 0.19) < 0.03 && (Math.abs(x - 0.34) < 0.11 || Math.abs(x - 0.66) < 0.11)) c = [90, 50, 40];
        }
        if (c) data.set([...c, 255], (py * w + px) * 4);
      }
    }
    const tex = keptTexture(gpu, w, h, 'rgba8unorm', mipCount(w, h));
    gpu.device.queue.writeTexture({ texture: tex }, data as unknown as BufferSource, { bytesPerRow: w * 4 }, [w, h]);
    const frame = new Frame(gpu);
    buildMips(gpu, frame, tex);
    frame.submit();
    return { tex, aspect: w / h };
  });
}

/* ------------------------------------------------------------------ shaders */

/** A picture on a grid of 8 x 8, x -0.5..0.5 and y 0..1 (from its foot), placed by three rows. kind: 0 cut-out, 1 window, 2 face, 3 shadow. */
const CARD = HEAD + /* wgsl */ `
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var map: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) d: f32, @location(2) p: vec4f, @location(3) crop: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) m0: vec4f, @location(1) m1: vec4f, @location(2) m2: vec4f, @location(3) rect: vec4f, @location(4) p: vec4f) -> V {
  var corner = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let cell = i / 6u;
  let t = (vec2f(f32(cell % 8u), f32(cell / 8u)) + corner[i % 6u]) / 8.0;
  let q = vec4f(t.x - 0.5, t.y, 0.0, 1.0);
  let w = bend(vec3f(dot(m0, q), dot(m1, q), dot(m2, q)));
  let o = clip(w);
  let uv = vec2f(t.x, 1.0 - t.y);
  return V(o, uv, o.w, p, rect.xy + uv * rect.zw);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  let c = textureSample(map, smp, v.crop);
  let kind = v.p.x;
  if (kind > 2.5) {
    let q = (v.uv - 0.5) * 2.0;
    let a = max(smoothstep(1.0, 0.4, length(q * vec2f(1.0, 3.0))), smoothstep(1.0, 0.3, length(q * vec2f(6.0, 1.0)))) * 0.4;
    return vec4f(vec3f(0.0, 0.0, 0.05) * a, a);
  }
  if (kind > 1.5) {
    // the face: a mouth to drive into, dark at the lips with a warm rim
    let m = length((v.uv - vec2f(0.537, 0.595)) / v.p.yz);
    if (m < 1.0 || c.a < 0.4) { discard; }
    var o = mix(vec3f(0.02, 0.0, 0.01), c.rgb * 1.25, smoothstep(1.0, 1.16, m));
    o += vec3f(1.0, 0.35, 0.05) * smoothstep(1.3, 1.0, m) * 0.45;
    return vec4f(mix(o, g.fog.rgb, smoothstep(200.0, 520.0, v.d) * 0.8), 1.0);
  }
  if (kind < 0.5 && c.a < 0.45) { discard; }
  var o = mix(c.rgb, thermal(c.rgb), g.hill.y * 0.55);
  o = mix(o, g.fog.rgb, smoothstep(g.fog.w * 1.6, g.sun.w * 1.15, v.d) * 0.92);
  return vec4f(o, 1.0);
}
`;

/** The tube of a tunnel, seen from inside: ringed in two colours, or a rainbow. Instance: metres ahead, length, rainbow, two turns. */
const TUBE = HEAD + /* wgsl */ `
struct V { @builtin(position) pos: vec4f, @location(0) p: vec3f, @location(1) t: vec4f, @location(2) len: f32, @location(3) eye: vec2f }
@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) a: vec4f, @location(1) b: vec4f) -> V {
  var corner = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let cell = i / 6u;
  let c = corner[i % 6u];
  let ang = (f32(cell % 32u) + c.x) / 32.0 * 6.2831853;
  let s = (f32(cell / 32u) + c.y) / 58.0 * a.y;
  let p = vec3f(sin(ang) * 12.6, cos(ang) * 12.6, -s);
  let w = bend(vec3f(p.x, p.y, p.z - a.x));
  return V(clip(w), p, vec4f(a.z, a.w, b.x, 0.0), a.y, g.eye.xy);
}
@fragment fn fs(v: V) -> @location(0) vec4f {
  // nothing below the road, and nothing of the outside
  if (v.p.y < -0.2 || dot(v.eye - v.p.xy, v.p.xy) > 0.0) { discard; }
  let s = -v.p.z;
  let a = atan2(v.p.x, v.p.y);
  var c: vec3f;
  if (v.t.x < 0.5) {
    c = vec3f(0.012, 0.05, 0.07) + 0.02 * step(0.5, fract(a * 5.0)) * step(0.5, fract(s / 6.0));
    let cell = floor(s / 26.0); let f = fract(s / 26.0);
    let teal = vec3f(0.05, 0.85, 0.8); let orange = vec3f(1.0, 0.42, 0.05);
    let even = cell - floor(cell / 2.0) * 2.0 < 0.5;
    let col = select(orange, teal, even);
    let ring = smoothstep(0.06, 0.0, abs(f - 0.5));
    c += col * (ring + 0.22 * smoothstep(0.45, 0.0, abs(f - 0.5)));
    c += select(teal, orange, even) * smoothstep(0.03, 0.0, abs(abs(a) - 1.15)) * step(0.25, fract(s / 6.0));
  } else {
    let w = a * 3.0 / 3.14159 + s / 44.0 - v.t.y;
    let k = fract(w);
    c = 0.5 + 0.5 * cos(6.283 * (floor(w) / 6.0 + vec3f(0.0, 0.33, 0.62)));
    c = mix(c, vec3f(1.0), smoothstep(0.06, 0.0, abs(k - 0.5)));
    c *= 0.25 + 0.75 * smoothstep(0.0, 0.5, abs(fract(s / 34.0 - v.t.z) - 0.5));
  }
  c *= 0.55 + 0.45 * smoothstep(v.len, 60.0, s);
  return vec4f(c, 1.0);
}
`;

/** A giant picture in the sky, 500 m off, gone behind the far hills. */
const HIGH = HEAD + /* wgsl */ `
@group(0) @binding(1) var smp: sampler;
@group(0) @binding(2) var map: texture_2d<f32>;
struct V { @builtin(position) pos: vec4f, @location(0) uv: vec2f, @location(1) dir: vec3f, @location(2) halo: vec4f, @location(3) spin: f32 }
@vertex fn vs(@builtin(vertex_index) i: u32, @location(0) a: vec4f, @location(1) b: vec4f, @location(2) halo: vec4f) -> V {
  var corner = array<vec2f, 6>(vec2f(0.0, 0.0), vec2f(1.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 0.0), vec2f(1.0, 1.0), vec2f(0.0, 1.0));
  let c = corner[i % 6u];
  let q = (c - 0.5) * a.xy;
  let dir = b.xyz + vec3f(q.x * cos(a.z) - q.y * sin(a.z), q.x * sin(a.z) + q.y * cos(a.z), 0.0);
  let o = clip(g.eye.xyz + dir);
  return V(vec4f(o.xy, o.w, o.w), vec2f(c.x, 1.0 - c.y), dir, halo, b.w);
}
fn h11(p: f32) -> f32 { return fract(sin(p * 91.3) * 4375.5); }
fn n1(x: f32) -> f32 { let i = floor(x); var f = fract(x); f = f * f * (3.0 - 2.0 * f); return mix(h11(i), h11(i + 1.0), f); }
@fragment fn fs(v: V) -> @location(0) vec4f {
  let d = normalize(v.dir);
  let az = atan2(d.x, -d.z) + g.sunP.z;
  let ridge = g.ridgeC.w * (0.35 + n1(az * 7.0) * 0.8 + n1(az * 23.0 + 4.0) * 0.28) * (0.45 + 0.55 * smoothstep(0.05, 0.5, abs(az))) - 0.03;
  let p = v.uv * 2.0 - 1.0;
  let r = length(p);
  let shape = v.halo.w;
  var q = vec2f(p.x, p.y) / 0.66;
  if (shape > 1.5) {
    let t = v.spin - (1.0 - r) * 1.4;
    q = vec2f(cos(t) * q.x - sin(t) * q.y, sin(t) * q.x + cos(t) * q.y);
  }
  let uv = select(v.uv, q * 0.5 + 0.5, shape > 0.5);
  var c = textureSample(map, smp, uv);
  if (d.y < ridge) { discard; }
  if (shape > 0.5) {
    let ql = length(q);
    let ray = 0.5 + 0.5 * sin(atan2(p.y, p.x) * 14.0 + v.spin * 1.6);
    let ring = smoothstep(1.0, 0.62, r) * (0.75 + 0.25 * ray) * 0.95;
    if (ql > 1.0) { return vec4f(v.halo.rgb * ring, ring); }
    let inner = mix(c.rgb, v.halo.rgb, smoothstep(0.82, 1.0, ql));
    let a = smoothstep(1.0, 0.97, ql);
    return vec4f(inner * a, a);
  }
  if (c.a < 0.05) { discard; }
  return vec4f(c.rgb * c.a, c.a);
}
`;

/* ------------------------------------------------------------------ pipelines and meshes */

function train(): Float32Array {
  const g = new Mesh();
  g.add(box(3, 3.6, 12), '#f2eee0', { p: [0, 2.7, 0] })
    .add(box(3.06, 0.45, 12.04), '#c81c16', { p: [0, 1.35, 0] })
    .add(box(3.06, 0.3, 12.04), '#1d34a8', { p: [0, 4.25, 0] })
    .add(box(2.4, 0.5, 11.4), '#22242e', { p: [0, 0.65, 0] })
    .add(box(0.3, 0.3, 13.4), '#22242e', { p: [0, 1, 0] });
  return g.array();
}
const stick = (): Float32Array => new Mesh().add(box(1.7, 0.22, 0.7), '#2c2648', { p: [0, 0.1, -0.15] }).add(box(0.14, 1, 0.14), '#2c2648', { p: [0, 0.5, -0.2] }).array();

function kit(gpu: NodeGpu) {
  return once(gpu, 'roadside pipes', () => {
    const device = gpu.device;
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const uniform: GPUBindGroupLayoutEntry = { binding: 0, visibility: both, buffer: { type: 'uniform' } };
    const plain = device.createBindGroupLayout({ entries: [uniform] });
    const pictured = device.createBindGroupLayout({ entries: [uniform, { binding: 1, visibility: both, sampler: { type: 'filtering' } }, { binding: 2, visibility: both, texture: { sampleType: 'float' } }] });
    const floats = (sizes: number[], step: GPUVertexStepMode, first: number): GPUVertexBufferLayout => {
      let offset = 0;
      const attributes = sizes.map((n, i) => {
        const a = { shaderLocation: first + i, offset, format: (n === 1 ? 'float32' : `float32x${n}`) as GPUVertexFormat };
        offset += n * 4;
        return a;
      });
      return { arrayStride: offset, stepMode: step, attributes };
    };
    const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
    const make = (name: string, code: string, layout: GPUBindGroupLayout, buffers: GPUVertexBufferLayout[], blend: boolean, write: boolean, compare: GPUCompareFunction = 'less-equal') => {
      const module = device.createShaderModule({ label: `roadside ${name}`, code });
      return device.createRenderPipeline({
        label: `roadside ${name}`,
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module, entryPoint: 'vs', buffers },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', ...(blend ? { blend: { color: over, alpha: over } } : {}) }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: write, depthCompare: compare },
        multisample: { count: 4 },
      });
    };
    const mesh = (data: Float32Array) => {
      const buffer = gpu.createBuffer({ label: 'roadside mesh', size: data.byteLength, usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }, 'road');
      device.queue.writeBuffer(buffer, 0, data as unknown as BufferSource);
      return { buffer, count: data.length / STRIDE };
    };
    const card = [floats([4, 4, 4, 4, 4], 'instance', 0)];
    return {
      plain,
      pictured,
      sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 4 }),
      card: make('card', CARD, pictured, card, false, true),
      shadow: make('shadow', CARD, pictured, card, true, false),
      tube: make('tube', TUBE, plain, [floats([4, 4], 'instance', 0)], false, true),
      high: make('high', HIGH, pictured, [floats([4, 4, 4], 'instance', 0)], true, false, 'always'),
      solid: make('solid', SOLID, plain, [floats([3, 3, 1], 'vertex', 0), floats([4, 4, 4], 'instance', 3)], false, true),
      train: mesh(train()),
      stick: mesh(stick()),
    };
  });
}

/* ------------------------------------------------------------------ the frame */

/** Turned about x, then y, then z, and moved; the card w wide and h tall. */
function stand(p: V3, w: number, h: number, rx = 0, ry = 0, rz = 0): number[] {
  const [cx, sx, cy, sy, cz, sz] = [Math.cos(rx), Math.sin(rx), Math.cos(ry), Math.sin(ry), Math.cos(rz), Math.sin(rz)];
  return [
    cy * cz * w, -cy * sz * h, sy, p[0],
    (cx * sz + sx * sy * cz) * w, (cx * cz - sx * sy * sz) * h, -sx * cy, p[1],
    (sx * sz - cx * sy * cz) * w, (sx * cz + cx * sy * sz) * h, cx * cy, p[2],
  ];
}
const WHOLE = [0, 0, 1, 1];

export function roadsidePass(gpu: NodeGpu, o: RoadsideDraw): RoadsidePass {
  return (rp, layer, globals, buffer) => {
    const K = kit(gpu);
    const { scene, road } = o;
    const G = { binding: 0, resource: { buffer: globals, size: GLOBAL_FLOATS * 4 } };
    const pictured = (tex: Tex) => gpu.device.createBindGroup({ layout: K.pictured, entries: [G, { binding: 1, resource: K.sampler }, { binding: 2, resource: gpu.view(tex) }] });
    const instances = (data: number[]) => rp.setVertexBuffer(0, buffer(new Float32Array(data), GPUBufferUsage.VERTEX));
    const turn = (rate: number) => o.phase * Math.PI * 2 * Math.max(1, Math.round((rate * o.loopSeconds) / (Math.PI * 2)));
    const portrait = road.portrait;

    if (layer === 'sky') {
      const up = scene.sky;
      if (!up) return;
      const kind = SKY[up.kind];
      const cut = o.cut(up.n, up.kind === 'badge' || up.kind === 'spin' ? 'badge' : 'figure');
      if (!cut) return;
      const D = 500;
      const sc = (portrait ? 0.7 : 1) * 1.15;
      const h = kind.h * sc;
      const w = kind.shape ? h : h * cut.aspect;
      const x = portrait ? kind.x * 0.3 : kind.x;
      const y = (kind.y + (portrait ? 0.08 : 0)) * D - (1 - up.rise) * D * 0.5 + Math.sin(turn(0.8)) * 4;
      // the whole turns of the spinning one close with the loop
      const spin = o.phase * Math.PI * 2 * Math.max(1, Math.round((0.5 * o.loopSeconds) / (Math.PI * 2)));
      rp.setPipeline(K.high);
      rp.setBindGroup(0, pictured(cut.tex));
      instances([w, h, kind.shape === 2 ? 0 : Math.sin(turn(0.5)) * 0.05, 0, x * D, y, -D, spin, ...kind.halo, kind.shape]);
      rp.draw(6);
      return;
    }

    /* cards, gathered by picture: one draw each */
    const cards = new Map<Tex, number[]>();
    const card = (tex: Tex, m: number[], rect = WHOLE, kind = 0, a = 0, b = 0) => {
      let list = cards.get(tex);
      if (!list) cards.set(tex, (list = []));
      list.push(...m, ...rect, kind, a, b, 0);
    };
    const bare: number[] = [];
    const plain = gpu.device.createBindGroup({ layout: K.plain, entries: [G] });
    const solid = (mesh: { buffer: GPUBuffer; count: number }, list: number[]) => {
      if (!list.length) return;
      rp.setPipeline(K.solid);
      rp.setBindGroup(0, plain);
      rp.setVertexBuffer(0, mesh.buffer);
      rp.setVertexBuffer(1, buffer(new Float32Array(list), GPUBufferUsage.VERTEX));
      rp.draw(mesh.count, list.length / 12);
    };

    const tubes: number[] = [];
    for (const t of scene.tunnels) {
      if (t.d < 300) {
        const loop = o.loopSeconds;
        const hues = 6 * Math.max(1, Math.round((0.2 * loop) / 6));
        tubes.push(t.d, t.length, t.rainbow ? 1 : 0, (o.phase * hues) % 6, (o.phase * Math.max(1, Math.round(0.25 * loop))) % 1, 0, 0, 0);
      }
      const face = t.face >= 0 && t.d > -2 && t.d < 480 ? o.cut(t.face, 'face') : null;
      if (face) {
        const h = 62.8;
        const w = h * face.aspect;
        card(face.tex, stand([-0.037 * w, 10.3 - h / 2, -t.d + 1], w, h), WHOLE, 2, 8.1 / w, 7.66 / h);
      }
    }
    if (tubes.length) {
      rp.setPipeline(K.tube);
      rp.setBindGroup(0, plain);
      instances(tubes);
      rp.draw(32 * 58 * 6, tubes.length / 8);
    }

    /* figures: standing on their sticks, or flying */
    const gone = new Set(o.state?.gone.map(([k]) => k));
    const sticks: number[] = [];
    const figure = (f: Figure, at: V3, rx: number, rz: number, tall: number) => {
      const cut = o.cut(f.n, 'figure');
      if (cut) card(cut.tex, stand(at, f.h * cut.aspect, f.h * tall, rx, 0, rz));
    };
    for (const f of scene.figures) {
      const d = f.s - road.s;
      if (gone.has(f.key) || d < -20 || d > 300) continue;
      const m = sway(f, o);
      figure(f, [f.x, 0, -d], 0, m.lean, m.tall);
      sticks.push(...placeY(f.x, 0, -d, 0, 1));
    }
    for (const f of o.state?.flyers ?? []) {
      const d = ((((f.s - road.s + road.length / 2) % road.length) + road.length) % road.length) - road.length / 2;
      figure(f, [f.x, f.y, -d], f.rx, f.rz, 1);
    }
    solid(K.stick, sticks);

    if (scene.train) {
      const tx = portrait ? -11 : -14.5;
      const cars: number[] = [];
      for (let i = 0; i < 6; i++) {
        const d = scene.train.d + i * 13.6;
        cars.push(...placeY(tx, 0, -d, 0, 1));
        for (let w = 0; w < 3; w++) {
          const shown = o.windows[(i * 3 + w) % Math.max(1, o.windows.length)];
          if (!shown) continue;
          const shape = 3.2 / 2.1;
          const cw = Math.min(1, shape / shown.aspect);
          const ch = Math.min(1, shown.aspect / shape);
          card(shown.tex, stand([tx + 1.53, 1.85, -(d + (w - 1) * 3.8)], 3.2, 2.1, 0, Math.PI / 2), [(1 - cw) / 2, (1 - ch) / 2, cw, ch], 1);
        }
      }
      solid(K.train, cars);
    }

    if (scene.plane) {
      const p = scene.plane;
      const cut = o.cut(p.n, 'plane');
      if (cut) {
        card(cut.tex, stand([p.x, p.y - 6.5, -p.d], 13 * cut.aspect, 13));
        // its shadow, flat on the road, 6 m behind
        bare.push(...stand([p.x, 0.08, -p.d + 8.5], 26, 5, -Math.PI / 2), ...WHOLE, 3, 0, 0, 0);
      }
    }

    if (scene.fall) {
      const cut = o.cut(scene.fall.n, 'figure');
      const list: Faller[] = o.state ? (o.state.faller ? [o.state.faller] : []) : scene.fall.pure;
      for (const f of list) {
        if (!cut) break;
        const d = f.s - road.s;
        const x = f.x * (portrait ? 6 : 11);
        // turning about its middle
        card(cut.tex, stand([x + Math.sin(f.r) * 3, f.y - Math.cos(f.r) * 3, -d], 6 * cut.aspect, 6, 0, 0, f.r));
      }
    }

    rp.setPipeline(K.card);
    for (const [tex, list] of cards) {
      rp.setBindGroup(0, pictured(tex));
      instances(list);
      rp.draw(384, list.length / 20);
    }
    if (bare.length) {
      rp.setPipeline(K.shadow);
      rp.setBindGroup(0, pictured(demoCut(gpu, 'plane').tex));
      instances(bare);
      rp.draw(384, 1);
    }
  };
}
