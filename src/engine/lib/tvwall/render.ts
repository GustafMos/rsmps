/**
 * Draws the TV Wall: the light every screen throws (one pixel a set, read on the graphics card), its spill on floor and wall,
 * the mirrored pile for the floor, the room with four samples a pixel, a soft bloom, the last pass and, on an open set, its
 * tube. Render pipelines only, no storage and no readback, so a live web page runs it (WebGL2).
 */
import type { ImageValue, NodeGpu, Spot } from '../../types';
import { blit, buildMips, Frame, keptTexture, mipCount, once, pipe, type Tex } from '../fall/gpu';
import { tubeBox, type Framing, type Slot } from './layout';
import { BODY, FLOATS, glassGeometry, MODELS, poseMatrix, propsGeometry, rgb, tvGeometry } from './models';
import { CABINET, DOWN, DUST, FINAL, FLOOR, GLASS, LIGHT, LIGHTMAP, MIP, NEON, SIGN, TUBE, WALL } from './shaders';

type V3 = [number, number, number];
const SAMPLES = 4;
const TAU = Math.PI * 2;
const LIGHTS = 40;

/* ------------------------------------------------------------------ what was made once */

interface Held {
  textures: Map<string, Tex>;
  meshes: Map<string, { buffer: GPUBuffer; count: number }>;
}
const caches = new WeakMap<GPUDevice, Held>();
const cacheOf = (device: GPUDevice): Held => {
  let c = caches.get(device);
  if (!c) caches.set(device, (c = { textures: new Map(), meshes: new Map() }));
  return c;
};
const MAX_TEXTURES = 130;

/** A texture kept under `key` while it keeps being asked for. */
export function keep(gpu: NodeGpu, key: string, make: () => Tex): Tex {
  const textures = cacheOf(gpu.device).textures;
  let t = textures.get(key);
  if (t) textures.delete(key);
  else t = make();
  textures.set(key, t);
  while (textures.size > MAX_TEXTURES) {
    const [k, old] = textures.entries().next().value as [string, Tex];
    textures.delete(k);
    gpu.destroyTexture(old);
  }
  return t;
}
export const have = (gpu: NodeGpu, key: string): Tex | null => cacheOf(gpu.device).textures.get(key) ?? null;

/** A copy of a picture with all its smaller versions, so it stays calm drawn small. */
export function mipped(gpu: NodeGpu, key: string, image: { texture: GPUTexture; width: number; height: number }): Tex {
  return keep(gpu, `${key}|${image.width}x${image.height}`, () => {
    const t = keptTexture(gpu, image.width, image.height, 'rgba8unorm', mipCount(image.width, image.height));
    const frame = new Frame(gpu);
    blit(gpu, frame, image.texture, t);
    buildMips(gpu, frame, t);
    frame.submit();
    return t;
  });
}

/** A painted word (straight RGBA, white) as a texture. */
export function painted(gpu: NodeGpu, key: string, make: () => { data: Uint8ClampedArray; width: number; height: number } | null): Tex | null {
  const old = have(gpu, key);
  if (old) return keep(gpu, key, () => old);
  const b = make();
  if (!b) return null;
  // (words not drawn yet, in the export without a browser: never kept under the real name)
  return keep(gpu, (b as { pending?: boolean }).pending ? `${key} pending` : key, () => {
    const t = keptTexture(gpu, b.width, b.height);
    gpu.device.queue.writeTexture({ texture: t }, b.data as unknown as BufferSource, { bytesPerRow: b.width * 4 }, [b.width, b.height]);
    return t;
  });
}

/** The painted sign word as a neon tube with its glow, 1024 x 180. */
export function neonSign(gpu: NodeGpu, key: string, word: Tex): Tex {
  return keep(gpu, `neon ${key}`, () => {
    const W = 1024;
    const H = 180;
    const out = keptTexture(gpu, W, H);
    const a = keptTexture(gpu, W, H);
    const b = keptTexture(gpu, W, H);
    const p = pipe(gpu, { key: 'tvwall neon', code: NEON, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 1 });
    const frame = new Frame(gpu);
    const fit = Math.min(1, 940 / word.width);
    const run = (to: Tex, from: Tex, pass: number) => frame.pass({ texture: to }, [{ pipe: p, uniforms: new Float32Array([pass, word.width, word.height, fit, 0, 0, 0, 0]), textures: [from], verts: 3 }]);
    run(a, word, 0);
    run(b, a, 1);
    run(out, b, 2);
    frame.submit();
    gpu.destroyTexture(a);
    gpu.destroyTexture(b);
    return out;
  });
}

function mesh(gpu: NodeGpu, key: string, stride: number, make: () => Float32Array): { buffer: GPUBuffer; count: number } {
  const meshes = cacheOf(gpu.device).meshes;
  let m = meshes.get(key);
  if (m) return m;
  const data = make();
  const buffer = gpu.createBuffer({ label: 'tv wall mesh', size: Math.max(64, data.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }, 'tvwall');
  gpu.device.queue.writeBuffer(buffer, 0, data as unknown as BufferSource);
  m = { buffer, count: data.length / stride };
  meshes.set(key, m);
  while (meshes.size > 40) {
    const [k, old] = meshes.entries().next().value as [string, { buffer: GPUBuffer }];
    meshes.delete(k);
    gpu.destroyBuffer(old.buffer);
  }
  return m;
}

/* ------------------------------------------------------------------ pipelines */

type Name = 'cabinet' | 'glass' | 'sign' | 'floor' | 'wall' | 'dust';
interface Pipes {
  layout: GPUBindGroupLayout;
  sampler: GPUSampler;
  get(name: Name, samples: number): GPURenderPipeline;
}

const attributes = (sizes: number[]): GPUVertexAttribute[] => {
  let offset = 0;
  return sizes.map((n, i) => {
    const a = { shaderLocation: i, offset, format: (n === 1 ? 'float32' : `float32x${n}`) as GPUVertexFormat };
    offset += n * 4;
    return a;
  });
};

function pipes(gpu: NodeGpu): Pipes {
  return once(gpu, 'tvwall pipes', () => {
    const device = gpu.device;
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const layout = device.createBindGroupLayout({
      entries: [
        { binding: 0, visibility: both, buffer: { type: 'uniform' } },
        { binding: 1, visibility: both, buffer: { type: 'uniform' } },
        { binding: 2, visibility: both, sampler: { type: 'filtering' } },
        ...[3, 4, 5, 6].map((binding) => ({ binding, visibility: both, texture: { sampleType: 'float' as const } })),
      ],
    });
    const spec: Record<Name, { code: string; buffers?: GPUVertexBufferLayout[]; blend?: GPUBlendState; write: boolean }> = {
      cabinet: { code: CABINET, buffers: [{ arrayStride: FLOATS * 4, attributes: attributes([3, 3, 3, 1]) }], write: true },
      glass: { code: GLASS, buffers: [{ arrayStride: 32, attributes: attributes([3, 3, 2]) }], blend: over(), write: true },
      sign: { code: SIGN, blend: over(), write: false },
      floor: { code: FLOOR, write: true },
      wall: { code: WALL, write: true },
      dust: { code: DUST, buffers: [{ arrayStride: 16, stepMode: 'instance', attributes: attributes([4]) }], blend: over('one'), write: false },
    };
    const made = new Map<string, GPURenderPipeline>();
    return {
      layout,
      sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', maxAnisotropy: 4 }),
      get(name: Name, samples: number) {
        let p = made.get(`${name}${samples}`);
        if (p) return p;
        const s = spec[name];
        const module = device.createShaderModule({ label: `tvwall ${name}`, code: s.code });
        p = device.createRenderPipeline({
          label: `tvwall ${name}`,
          layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
          vertex: { module, entryPoint: 'vs', buffers: s.buffers ?? [] },
          fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', ...(s.blend ? { blend: s.blend } : {}) }] },
          primitive: { topology: 'triangle-list', cullMode: 'none' },
          depthStencil: { format: 'depth24plus', depthWriteEnabled: s.write, depthCompare: 'less' },
          multisample: { count: samples },
        });
        made.set(`${name}${samples}`, p);
        return p;
      },
    };
  });
}

function over(dst: GPUBlendFactor = 'one-minus-src-alpha'): GPUBlendState {
  const c: GPUBlendComponent = { srcFactor: 'one', dstFactor: dst, operation: 'add' };
  return { color: c, alpha: c };
}

/* ------------------------------------------------------------------ matrices */

/** perspective (depth 0..1) times look-at, column major. */
function viewProj(eye: V3, at: V3, fovy: number, aspect: number): Float32Array {
  const near = 0.1;
  const far = 80;
  const n = (v: V3): V3 => {
    const l = Math.hypot(...v) || 1;
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const dot = (a: V3, b: V3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const z = n([eye[0] - at[0], eye[1] - at[1], eye[2] - at[2]]);
  const x = n(cross([0, 1, 0], z));
  const y = cross(z, x);
  const view = [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, eye), -dot(y, eye), -dot(z, eye), 1];
  const t = 1 / Math.tan(fovy / 2);
  const proj = [t / aspect, 0, 0, 0, 0, t, 0, 0, 0, 0, far / (near - far), -1, 0, 0, (far * near) / (near - far), 0];
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) out[c * 4 + r] += proj[k * 4 + r] * view[c * 4 + k];
  return out;
}

const apply = (m: Float32Array, p: V3): V3 => [
  m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12],
  m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
  m[2] * p[0] + m[6] * p[1] + m[10] * p[2] + m[14],
];

/** A point of the room on the picture, 0..1 from the top left. */
export function project(vp: Float32Array, p: V3): [number, number] {
  const x = vp[0] * p[0] + vp[4] * p[1] + vp[8] * p[2] + vp[12];
  const y = vp[1] * p[0] + vp[5] * p[1] + vp[9] * p[2] + vp[13];
  const w = vp[3] * p[0] + vp[7] * p[1] + vp[11] * p[2] + vp[15];
  return [(x / w) * 0.5 + 0.5, 0.5 - (y / w) * 0.5];
}

/* ------------------------------------------------------------------ the frame */

export interface SetState {
  slot: Slot;
  /** The picture on its tube; null = none here yet. */
  tex: Tex | null;
  aspect: number;
  /** Turn of the colours, for made-up pictures. */
  hue: number;
  /** A letter on the screen instead of the picture. */
  letter: { color: string; glyph: Tex | null } | null;
  title: Tex | null;
  /** 0..1: the title and volume bar are up. */
  osd: number;
  tear: number;
  roll: number;
  /** A light colour of its own (letter screens). */
  light: V3 | null;
}

export interface Scene {
  width: number;
  height: number;
  unit: number;
  sets: SetState[];
  frame: Framing;
  /** The project pointed at, or -1, and where the pointer is (0..1 from the top left); else the first set of it lights. */
  hoverItem: number;
  pointer: [number, number];
  primary: Map<number, number>;
  /** The open set, and how far the camera has flown to it (0..1) and its tube has taken over (0..1). */
  open: number;
  fly: number;
  tube: number;
  yaw: number;
  pitch: number;
  phase: number;
  loopSeconds: number;
  loopFrames: number;
  signTex: Tex | null;
  signColor: V3;
  signLit: number;
  tint: V3;
  reflection: boolean;
  bloom: number;
  dust: boolean;
  cables: boolean;
  tall: boolean;
  /** `at` = where its subject is, from the left and the top: the crop keeps it in view. */
  picture: { tex: Tex | null; aspect: number; depth: Tex | null; hue: number; at?: readonly [number, number] };
  shade: number;
  collapse: number;
  css: number;
  /** The camera raised by this many units. */
  lift?: number;
  /** How far each set leans toward you (0..1, may overshoot) and how much the others are dimmed; unset = at once, for the pointed one. */
  lean?: number[];
  dim?: number;
  /** A set that was hit: how hard it shakes and for how long it has. */
  shake?: { set: number; amount: number; age: number };
  /** Find the open set under this point (0..1 from the top left) among those of this project. */
  find?: { item: number; at: [number, number] };
  /** 4 (smooth edges) or 1 (a slow machine). */
  samples?: number;
}

export interface Drawn {
  image: ImageValue;
  /** Where the sets are on the picture, far ones first (a later one lies on top). */
  spots: Spot[];
  /** The set that is open, and every set's front on the picture (by set). */
  opened: number;
  quads: number[][];
}

export function drawWall(gpu: NodeGpu, s: Scene): Drawn {
  const { width, height, sets, frame: F } = s;
  const device = gpu.device;
  const P = pipes(gpu);
  const n = Math.min(LIGHTS, sets.length);
  /** `rate` radians a second as an angle that comes round with the loop. */
  const wave = (rate: number) => s.phase * TAU * Math.max(1, Math.round((rate * s.loopSeconds) / TAU));
  const count = (rate: number) => {
    const k = Math.max(1, Math.round(rate * s.loopSeconds));
    return (Math.floor(s.phase * k) % k) % 997;
  };
  const frameNo = (Math.floor(s.phase * s.loopFrames + 1e-3) % Math.max(1, s.loopFrames)) % 997;

  // where every set stands this frame
  const place = (set: SetState, h: number) => {
    const q = set.slot;
    const M = MODELS[q.m];
    const sh = s.shake && sets[s.shake.set] === set ? s.shake.amount : 0;
    const t = s.shake?.age ?? 0;
    const model = poseMatrix([q.x + Math.sin(t * 70) * sh * 0.028, q.y + q.h / 2 + h * 0.012 + Math.abs(Math.sin(t * 46)) * sh * 0.035, q.z + h * 0.14], h * -0.012, q.ry, q.rz + (q.side ? Math.PI / 2 : 0) + Math.sin(t * 55) * sh * 0.02);
    const world = apply(model, [M.s[2], M.s[3], 0.02]);
    return { model, world, area: M.s[0] * M.s[1] * 0.62 };
  };
  const placed = sets.map((set, i) => place(set, s.lean?.[i] ?? 0));
  /** The four corners of a set's front on the picture. */
  const front = (vp: Float32Array, i: number) => {
    const M = MODELS[sets[i].slot.m];
    const corners: V3[] = [[-M.w / 2, M.h / 2, 0], [M.w / 2, M.h / 2, 0], [M.w / 2, -M.h / 2, 0], [-M.w / 2, -M.h / 2, 0]];
    return corners.flatMap((p) => project(vp, apply(placed[i].model, p)));
  };
  const near = placed.map((p, i) => {
    const d = (j: number) => (placed[j].world[0] - p.world[0]) ** 2 + (placed[j].world[1] - p.world[1]) ** 2 + (placed[j].world[2] - p.world[2]) ** 2;
    const others = placed.map((_, j) => j).filter((j) => j !== i && j < n).sort((a, b) => d(a) - d(b)).slice(0, 6);
    while (others.length < 6) others.push(i);
    return [i, ...others];
  });

  // the camera: looking at the pile, or on its way into one tube
  const aspect = width / height;
  const fovy = (F.fov * Math.PI) / 180;
  const tanH = Math.tan(fovy / 2);
  const pixels = Math.min(width / F.ww, height / F.wh);
  const dist = height / 2 / (pixels * tanH);
  const yaw = s.yaw + Math.sin(wave(0.23)) * 0.022;
  const pitch = s.pitch + Math.sin(wave(0.17) + 1) * 0.007;
  const up = F.cy + (s.lift ?? 0);
  let eye: V3 = [Math.sin(yaw) * Math.cos(pitch) * dist, up + Math.sin(pitch) * dist, Math.cos(yaw) * Math.cos(pitch) * dist];
  let at: V3 = [0, up, 0];
  const f = s.fly;
  let open = s.open >= 0 && s.open < sets.length ? s.open : -1;
  if (s.find) {
    const rest = viewProj(eye, at, fovy, aspect);
    let best = Infinity;
    sets.forEach((set, i) => {
      if (set.slot.item !== s.find!.item || !inQuad(front(rest, i), ...s.find!.at)) return;
      const d = (placed[i].world[0] - eye[0]) ** 2 + (placed[i].world[1] - eye[1]) ** 2 + (placed[i].world[2] - eye[2]) ** 2;
      if (d < best) [best, open] = [d, i];
    });
  }
  if (open >= 0 && f > 0) {
    const q = sets[open].slot;
    const M = MODELS[q.m];
    const look = apply(placed[open].model, [M.s[2], M.s[3], -0.01]);
    const sw = q.side ? M.s[1] : M.s[0];
    const sh = q.side ? M.s[0] : M.s[1];
    const d = Math.min(sh / 2 / tanH, sw / 2 / (tanH * aspect)) * 0.93;
    const to: V3 = [look[0] + Math.sin(q.ry) * d, look[1], look[2] + Math.cos(q.ry) * d];
    eye = eye.map((v, k) => v + (to[k] - v) * f) as V3;
    const g = Math.min(1, f * 1.25 - f * f * 0.25);
    at = at.map((v, k) => v + (look[k] - v) * g) as V3;
  }
  const vp = viewProj(eye, at, fovy, aspect);
  const far = (i: number) => (placed[i].world[0] - eye[0]) ** 2 + (placed[i].world[1] - eye[1]) ** 2 + (placed[i].world[2] - eye[2]) ** 2;
  // the set pointed at: of that project's sets the nearest under the pointer, else its first; it leans toward you
  let hover = -1;
  if (s.hoverItem >= 0) {
    sets.forEach((set, i) => {
      if (set.slot.item === s.hoverItem && inQuad(front(vp, i), ...s.pointer) && (hover < 0 || far(i) < far(hover))) hover = i;
    });
    if (hover < 0) hover = s.primary.get(s.hoverItem) ?? -1;
    if (hover >= 0 && !s.lean) placed[hover] = place(sets[hover], 1);
  }

  const scratch: GPUBuffer[] = [];
  const textures: GPUTexture[] = [];
  const uniform = (data: Float32Array): GPUBindingResource => {
    const b = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'tv wall uniforms');
    scratch.push(b);
    device.queue.writeBuffer(b, 0, data as unknown as BufferSource);
    return { buffer: b, size: data.byteLength };
  };
  const target = (w: number, h: number, o: { mips?: number; samples?: number; format?: GPUTextureFormat } = {}) => {
    const t = gpu.scratchTexture({
      width: w,
      height: h,
      format: o.format ?? 'rgba8unorm',
      mips: o.mips,
      sampleCount: o.samples,
      usage: GPUTextureUsage.RENDER_ATTACHMENT | (o.samples || o.format ? 0 : GPUTextureUsage.TEXTURE_BINDING),
      label: 'tv wall',
    });
    textures.push(t);
    return t;
  };
  const nothing = keep(gpu, 'nothing', () => keptTexture(gpu, 1, 1));
  // made on the first picture whatever it holds, so the export of a live page finds these shaders
  once(gpu, 'tvwall warm', () => mipped(gpu, 'warm', { texture: nothing, width: 1, height: 1 }));
  once(gpu, 'tvwall warm neon', () => neonSign(gpu, 'warm', nothing));

  const enc = device.createCommandEncoder({ label: 'tv wall' });
  const full = (to: GPUTexture, p: ReturnType<typeof pipe>, data: Float32Array, src: GPUTexture[], o: { clear?: boolean; viewport?: number } = {}) => {
    const rp = enc.beginRenderPass({ colorAttachments: [{ view: gpu.view(to), loadOp: o.clear === false ? 'load' : 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    if (o.viewport !== undefined) rp.setViewport(o.viewport, 0, 1, 1, 0, 1);
    const clamp = P.sampler;
    rp.setPipeline(p.pipeline);
    rp.setBindGroup(0, device.createBindGroup({ layout: p.layout, entries: [{ binding: 0, resource: uniform(data) }, { binding: 1, resource: clamp }, { binding: 2, resource: clamp }, ...src.map((t, i) => ({ binding: 3 + i, resource: gpu.view(t) }))] }));
    rp.draw(3);
    rp.end();
  };
  const post = (key: string, code: string, textureCount: number, blend = false) => pipe(gpu, { key, code, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: textureCount, blend });

  // 1. one pixel of light a set
  const lights = target(LIGHTS, 1);
  const lightPipe = post('tvwall light', LIGHT, 1);
  for (let i = 0; i < n; i++) {
    const set = sets[i];
    const h = Math.min(1, Math.max(0, s.lean?.[i] ?? (i === hover ? 1 : 0)));
    const gain = 1 + 0.5 * h - 0.3 * (s.dim ?? (hover >= 0 ? 1 : 0)) * (1 - h);
    const data = new Float32Array([gain, set.tex ? 1 : 0, set.hue, set.tex ? Math.max(0, set.tex.mipLevelCount - 3) : 0, ...(set.light ?? [0, 0, 0]), set.light ? 1 : 0]);
    full(lights, lightPipe, data, [set.tex ?? nothing], { clear: i === 0, viewport: i });
  }

  // 2. its spill on the floor and the wall
  const floorMap = target(96, 60);
  const wallMap = target(96, 54);
  const mapPipe = post('tvwall lightmap', LIGHTMAP, 1);
  for (const [mode, map] of [floorMap, wallMap].entries()) {
    const data = new Float32Array(4 + LIGHTS * 4);
    data.set([map.width, map.height, mode, n], 0);
    for (let i = 0; i < n; i++) data.set([placed[i].world[0], placed[i].world[1], placed[i].world[2] + 0.1, placed[i].area], 4 + i * 4);
    full(map, mapPipe, data, [lights]);
  }

  // shared by the scene passes
  const dim = f * 0.55;
  const frameData = (vpm: Float32Array, flip: number, w: number, h: number, mirror: boolean) => {
    const d = new Float32Array(16 + 4 * 9);
    d.set(vpm, 0);
    d.set([eye[0], eye[1] * flip, eye[2], flip], 16);
    d.set([dim, 1, s.signLit, s.phase], 20);
    d.set([w, h, mirror ? 1 : 0, frameNo], 24);
    d.set([wave(2.2), wave(30), wave(5), wave(3)], 28);
    d.set([count(7), count(24), count(19), s.phase * Math.max(1, Math.round(s.loopSeconds * 0.006))], 32);
    d.set([wave(0.11), wave(0.09), wave(0.7), 0], 36);
    d.set([...s.tint, 0], 40);
    d.set([0, F.sign.y, F.sign.z, F.sign.w], 44);
    return d;
  };

  const objects = sets.map((set, i) => {
    const q = set.slot;
    const M = MODELS[q.m];
    const d = new Float32Array(16 + 28 + 8 + 4 * 7);
    d.set(placed[i].model, 0);
    for (let k = 0; k < 7; k++) {
      const j = near[i][k];
      d.set([placed[j].world[0], placed[j].world[1], placed[j].world[2] + 0.1, placed[j].area], 16 + k * 4);
    }
    d.set([...near[i], 0], 44);
    const on = i === hover;
    const half = (q.side ? M.w : M.h) / 2;
    d.set([q.side ? 1 : 0, q.side ? 0 : 1, half, i === open ? 0 : dim], 52);
    const screenAspect = q.side ? M.s[1] / M.s[0] : M.s[0] / M.s[1];
    d.set([screenAspect, q.side ? 1 : 0, (i * 3.7) % 100, set.letter ? 1 : 0], 56);
    const a = set.aspect || screenAspect;
    const cover: [number, number] = a > screenAspect ? [screenAspect / a, 1] : [1, a / screenAspect];
    const onScreen = ((q.side ? M.s[1] : M.s[0]) * height) / 2 / (dist * tanH);
    const lod = set.tex ? Math.max(0, Math.log2((set.tex.width * cover[0]) / (onScreen * (1 + f * 5)))) : 0;
    const h = Math.min(1, Math.max(0, s.lean?.[i] ?? (on ? 1 : 0)));
    const bright = 0.94 + 0.28 * h - 0.3 * (s.dim ?? (hover >= 0 ? 1 : 0)) * (1 - h) + set.tear * 0.05;
    d.set([...cover, lod, bright], 60);
    d.set([set.tear, set.roll, h, set.title ? (on ? 1 : set.osd) : 0], 64);
    d.set([set.tex ? 1 : 0, set.hue, set.title?.width ?? 1, set.title?.height ?? 1], 68);
    d.set([...(set.letter ? rgb(set.letter.color) : [0, 0, 0]), 0], 72);
    const g = set.letter?.glyph;
    d.set([g?.width ?? 1, g?.height ?? 1, 0, 0], 76);
    return d;
  });

  const bind = (o: Float32Array, frameU: GPUBindingResource, t: (GPUTexture | null)[]) =>
    device.createBindGroup({
      layout: P.layout,
      entries: [
        { binding: 0, resource: frameU },
        { binding: 1, resource: uniform(o) },
        { binding: 2, resource: P.sampler },
        ...[0, 1, 2, 3].map((i) => ({ binding: 3 + i, resource: gpu.view(t[i] ?? nothing) })),
      ],
    });
  const groups = sets.map((set, i) => {
    const u = uniform(objects[i]);
    const make = (frameU: GPUBindingResource, t: (GPUTexture | null)[]) =>
      device.createBindGroup({ layout: P.layout, entries: [{ binding: 0, resource: frameU }, { binding: 1, resource: u }, { binding: 2, resource: P.sampler }, ...[0, 1, 2, 3].map((k) => ({ binding: 3 + k, resource: gpu.view(t[k] ?? nothing) }))] });
    return { cabinet: (fu: GPUBindingResource) => make(fu, [null, null, null, lights]), glass: (fu: GPUBindingResource) => make(fu, [set.tex, set.letter?.glyph ?? null, set.title, lights]) };
  });

  // the floor's odds and ends are lit by the seven lowest sets of the pile
  let props: { mesh: { buffer: GPUBuffer; count: number }; obj: Float32Array } | null = null;
  if (s.cables && n) {
    const wide = s.tall ? 1.75 : Math.max(1.6, (F.ww / 8.95) * 4.3);
    const low = sets.map((set, i) => i).filter((i) => !sets[i].slot.stacked && i < n).sort((a, b) => sets[a].slot.y - sets[b].slot.y || sets[a].slot.x - sets[b].slot.x);
    const obj = new Float32Array(objects[0].length);
    obj.set(poseMatrix([0, 0, 0], 0, 0, 0), 0);
    for (let k = 0; k < 7; k++) {
      const i = low[k % Math.max(1, low.length)] ?? 0;
      obj.set([placed[i].world[0], placed[i].world[1], placed[i].world[2] + 0.1, placed[i].area], 16 + k * 4);
      obj[44 + k] = i;
    }
    obj.set([0, 1, 9, dim], 52);
    props = { mesh: mesh(gpu, `props ${wide.toFixed(2)} ${s.tall}`, FLOATS, () => propsGeometry(wide, s.tall ? 0.8 : 1)), obj };
  }
  const sign = s.signTex;
  const signObj = new Float32Array(objects[0]?.length ?? 80);
  signObj.set([...s.signColor, 0], 72);

  const drawSets = (rp: GPURenderPassEncoder, fu: GPUBindingResource, samples: number, visible: (slot: Slot) => boolean) => {
    rp.setPipeline(P.get('cabinet', samples));
    sets.forEach((set, i) => {
      if (!visible(set.slot)) return;
      const m = mesh(gpu, `tv ${set.slot.m} ${set.slot.col}`, FLOATS, () => tvGeometry(set.slot.m, set.slot.col));
      rp.setVertexBuffer(0, m.buffer);
      rp.setBindGroup(0, groups[i].cabinet(fu));
      rp.draw(m.count);
    });
    if (props) {
      rp.setVertexBuffer(0, props.mesh.buffer);
      rp.setBindGroup(0, bind(props.obj, fu, [null, null, null, lights]));
      rp.draw(props.mesh.count);
    }
    rp.setPipeline(P.get('glass', samples));
    sets.forEach((set, i) => {
      if (!visible(set.slot)) return;
      const M = MODELS[set.slot.m];
      const m = mesh(gpu, `glass ${set.slot.m}`, 8, () => {
        const g = glassGeometry(M.s[0] + 0.012, M.s[1] + 0.012);
        for (let k = 0; k < g.length; k += 8) {
          g[k] += M.s[2];
          g[k + 1] += M.s[3];
        }
        return g;
      });
      rp.setVertexBuffer(0, m.buffer);
      rp.setBindGroup(0, groups[i].glass(fu));
      rp.draw(m.count);
    });
    // drawn without a word too (it shows nothing then), so the export of a live page finds its shader
    rp.setPipeline(P.get('sign', samples));
    rp.setBindGroup(0, bind(signObj, fu, [sign]));
    rp.draw(6);
  };

  // 3. the pile upside down, for the floor to mirror
  const rw = Math.max(2, Math.round(width * 0.42));
  const rh = Math.max(2, Math.round(height * 0.42));
  const mips = Math.min(5, mipCount(rw, rh));
  const refl = target(rw, rh, { mips });
  const reflDepth = target(rw, rh, { format: 'depth24plus' });
  {
    const fu = uniform(frameData(vp, -1, rw, rh, false));
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: refl.createView({ baseMipLevel: 0, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store', clearValue: [0.02, 0.02, 0.031, 1] }],
      depthStencilAttachment: { view: gpu.view(reflDepth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    if (s.reflection) drawSets(rp, fu, 1, (slot) => slot.y < 1.9);
    rp.end();
  }
  const half = post('tvwall mip', MIP, 1);
  for (let level = 1; level < mips; level++) {
    const w = Math.max(1, rw >> level);
    const h = Math.max(1, rh >> level);
    const rp = enc.beginRenderPass({ colorAttachments: [{ view: refl.createView({ baseMipLevel: level, mipLevelCount: 1 }), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }] });
    rp.setPipeline(half.pipeline);
    rp.setBindGroup(0, device.createBindGroup({ layout: half.layout, entries: [{ binding: 0, resource: uniform(new Float32Array([1 / w, 1 / h, 0, 0])) }, { binding: 1, resource: P.sampler }, { binding: 2, resource: P.sampler }, { binding: 3, resource: refl.createView({ baseMipLevel: level - 1, mipLevelCount: 1 }) }] }));
    rp.draw(3);
    rp.end();
  }

  // 4. the room
  const samples = s.samples === 1 ? 1 : SAMPLES;
  const color = samples > 1 ? target(width, height, { samples }) : null;
  const depth = target(width, height, samples > 1 ? { samples, format: 'depth24plus' } : { format: 'depth24plus' });
  const scene = target(width, height);
  {
    const fu = uniform(frameData(vp, 1, width, height, s.reflection));
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(color ?? scene), ...(color ? { resolveTarget: gpu.view(scene) } : {}), loadOp: 'clear', storeOp: color ? 'discard' : 'store', clearValue: [0.0196, 0.0196, 0.0314, 1] }],
      depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    const room = new Float32Array(14 * 4 + 4);
    const feet = sets.map((set) => set.slot).filter((q) => q.y < 0.02).slice(0, 14);
    feet.forEach((q, i) => {
      const M = MODELS[q.m];
      room.set([q.x, q.z - M.d * 0.3, q.w / 2 - 0.04, M.d * 0.32], i * 4);
    });
    const spread = Math.max(1.6, (F.ww / 8.95) * 4.3);
    room.set([feet.length, s.tall ? 2.2 : spread, (height / (2 * tanH)) * 2.2, 0], 56);
    rp.setPipeline(P.get('floor', samples));
    rp.setBindGroup(0, bind(room, fu, [floorMap, refl]));
    rp.draw(6);
    const wall = room.slice();
    wall.set([...s.signColor, 0], 0);
    rp.setPipeline(P.get('wall', samples));
    rp.setBindGroup(0, bind(wall, fu, [wallMap]));
    rp.draw(6);
    drawSets(rp, fu, samples, () => true);
    if (s.dust) {
      const many = s.tall ? 130 : 260;
      const wide = s.tall ? 5 : 10;
      const m = mesh(gpu, `dust ${many} ${wide} ${F.wh.toFixed(2)}`, 4, () => {
        const out = new Float32Array(many * 4);
        let r = 5;
        const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < many; i++) out.set([(rnd() - 0.5) * wide, rnd() * F.wh, rnd() * 2.6 - 0.8, rnd()], i * 4);
        return out;
      });
      rp.setPipeline(P.get('dust', samples));
      rp.setVertexBuffer(0, m.buffer);
      rp.setBindGroup(0, bind(room, fu, [wallMap]));
      rp.draw(6, many);
    }
    rp.end();
  }

  // 5. bloom and the last pass
  const small = (d: number) => target(Math.max(2, Math.floor(width / d)), Math.max(2, Math.floor(height / d)));
  const [a, b, c, d] = [small(4), small(4), small(10), small(10)];
  const down = post('tvwall down', DOWN, 1);
  const downPass = (src: GPUTexture, dst: GPUTexture, x: number, y: number, cut: number) => full(dst, down, new Float32Array([x / dst.width, y / dst.height, cut, 0, dst.width, dst.height, 0, 0]), [src]);
  if (s.bloom > 0) {
    downPass(scene, a, 1.4, 0, 0.55);
    downPass(a, b, 0, 1.4, 0);
    downPass(b, c, 1.6, 0, 0);
    downPass(c, d, 0, 1.6, 0);
  }
  const image = gpu.alloc(width, height, s.unit);
  const last = pipe(gpu, { key: 'tvwall final', code: FINAL, vs: 'vs', fs: 'fs', format: image.texture.format, textures: 3 });
  full(image.texture, last, new Float32Array([width, height, s.bloom, (frameNo % 97) * 1.37]), [scene, s.bloom > 0 ? b : nothing, s.bloom > 0 ? d : nothing]);

  // 6. the tube of the open set
  {
    const p = s.picture;
    const k = s.tube;
    const [bx, by, bw, bh] = tubeBox(width / s.css, height / s.css);
    const box = [bx * s.css, height - (by + bh) * s.css, bw * s.css, bh * s.css];
    const boxAspect = box[2] / box[3];
    const pa = p.aspect || 16 / 9;
    const cover = pa > boxAspect ? [boxAspect / pa, 1] : [1, pa / boxAspect];
    const set = open >= 0 ? sets[open] : null;
    const body = set ? rgb(BODY[set.slot.m][set.slot.col % 2]) : [0.1, 0.1, 0.12];
    const glow = set?.light ?? [0.25, 0.27, 0.35];
    const data = new Float32Array([
      width, height, s.css, k,
      ...box,
      cover[0], cover[1], 1.07 + 0.035 * Math.sin(wave(0.21)), p.depth ? 1 : 0,
      Math.sin(wave(0.45)) * 0.016, Math.sin(wave(0.31) + 2) * 0.007, Math.max(0, Math.sin(Math.min(1, k) * Math.PI)) * 0.75, s.collapse,
      ...body, s.shade,
      ...glow, p.hue,
      wave(2), frameNo, count(24), p.tex ? 1 : 0,
      // the crop goes to the subject, as far as the picture reaches
      Math.max(-(1 - cover[0]) / 2, Math.min((1 - cover[0]) / 2, (p.at?.[0] ?? 0.5) - 0.5)), Math.max(-(1 - cover[1]) / 2, Math.min((1 - cover[1]) / 2, 0.5 - (p.at?.[1] ?? 0.5))), 0, 0,
    ]);
    const tube = post('tvwall tube', TUBE, 2, true);
    // drawn once even when closed (invisible), so the export of a live page finds its shader
    const show = k > 0.001 || !once(gpu, 'tvwall tube seen', () => ({ v: false })).v;
    if (show) {
      full(image.texture, tube, data, [p.tex ?? nothing, p.depth ?? nothing], { clear: false });
      once(gpu, 'tvwall tube seen', () => ({ v: false })).v = true;
    }
  }
  device.queue.submit([enc.finish()]);
  for (const x of scratch) gpu.releaseScratch(x);
  for (const t of textures) gpu.releaseScratchTexture(t);

  // where each set's front is on the picture, the farthest first
  const quads = sets.map((_, i) => front(vp, i));
  const spots = sets
    .map((set, i) => ({ item: set.slot.item, quad: quads[i], far: far(i) }))
    .sort((x, y) => y.far - x.far)
    .map(({ item, quad }) => ({ item, quad }));
  return { image, spots, opened: open, quads };
}

function inQuad(q: readonly number[], x: number, y: number): boolean {
  let inside = false;
  for (let i = 0, j = 3; i < 4; j = i++) {
    if (q[i * 2 + 1] > y !== q[j * 2 + 1] > y && x < ((q[j * 2] - q[i * 2]) * (y - q[i * 2 + 1])) / (q[j * 2 + 1] - q[i * 2 + 1]) + q[i * 2]) inside = !inside;
  }
  return inside;
}
