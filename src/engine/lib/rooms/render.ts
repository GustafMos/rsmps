/**
 * Draws the rooms: five of them, deepest first, each in its own slice of depth, four samples a pixel, then the last pass.
 * Render pipelines only, no storage, no readback, so a live web page runs it (WebGL2). Geometry is made once per room and shape.
 */
import type { ImageValue, NodeGpu, RoomValue, Spot } from '../../types';
import { blit, buildMips, Frame, keptTexture, mipCount, once, pipe, type Tex } from '../fall/gpu';
import { glassOf, mod, turn, viewProj, type Post, type View } from './camera';
import { FLOATS } from './geo';
import { figureItem, figureKey, SCREEN_SPOT, type Fig } from './live';
import { GLASS, PIC, POST, ROOM, SCREEN } from './shaders';
import { buildSet, place, standing, titleBox, type Built, type Shape } from './sets';

export interface Picture {
  tex: Tex;
  aspect: number;
}

/** What one room has to show this frame; a null picture is not here yet. */
export interface RoomPictures {
  walls: (Picture | null)[];
  figures: ({ tex: Tex | null; aspect: number } | null)[];
  face: { tex: Tex | null; aspect: number } | null;
  title: Picture | null;
  /** On the screen you sit in front of. */
  screen: Picture | null;
}

export interface Frame3 {
  width: number;
  height: number;
  unit: number;
  view: View;
  rooms: readonly RoomValue[];
  shape: Shape;
  pictures: (room: number) => RoomPictures | null;
  settings: { glass: number; sway: number; open: number; vignette: number; grain: number };
  post: Post;
  phase: number;
  loopSeconds: number;
  grainSeed: number;
  /** On a live page: figures pop and hop, a flash between screen pictures, and what can be clicked. */
  live?: { figures: Record<number, Fig>; cut: number; position: number; far: boolean };
}

interface Held {
  built: Built;
  buffer: GPUBuffer;
}
interface Pipes {
  scene: GPUBindGroupLayout;
  picture: GPUBindGroupLayout;
  room: GPURenderPipeline;
  pic: GPURenderPipeline;
  screen: GPURenderPipeline;
  glass: GPURenderPipeline;
  sampler: GPUSampler;
}

/** At most this many rooms keep their geometry. */
export const MAX_ROOMS = 6;
const MAX_TEXTURES = 96;
const SAMPLES = 4;
const caches = new WeakMap<GPUDevice, { sets: Map<string, Held>; textures: Map<string, Tex> }>();
const cacheOf = (device: GPUDevice) => {
  let c = caches.get(device);
  if (!c) caches.set(device, (c = { sets: new Map(), textures: new Map() }));
  return c;
};

/** How many rooms' geometry this device holds (tests). */
export const heldRooms = (device: GPUDevice): number => cacheOf(device).sets.size;

export function setOf(gpu: NodeGpu, room: RoomValue, shape: Shape): Held {
  const sets = cacheOf(gpu.device).sets;
  const key = `${room.key}|${shape.W}x${shape.H}|${shape.d.toFixed(3)}`;
  let held = sets.get(key);
  if (held) sets.delete(key);
  else {
    const built = buildSet(room.data, shape);
    const buffer = gpu.createBuffer({ label: 'room', size: Math.max(64, built.vertices.byteLength), usage: GPUBufferUsage.VERTEX | GPUBufferUsage.COPY_DST }, 'rooms');
    gpu.device.queue.writeBuffer(buffer, 0, built.vertices as unknown as BufferSource);
    held = { built, buffer };
  }
  sets.set(key, held);
  while (sets.size > MAX_ROOMS) {
    const [k, old] = sets.entries().next().value as [string, Held];
    sets.delete(k);
    gpu.destroyBuffer(old.buffer);
  }
  return held;
}

function keepTexture(gpu: NodeGpu, key: string, make: () => Tex): Tex {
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

/** A copy of a picture with all its smaller versions, so it stays calm when drawn small or slanted. Kept under `key`. */
export function mipped(gpu: NodeGpu, key: string, image: { texture: GPUTexture; width: number; height: number }): Tex {
  return keepTexture(gpu, `${key}|${image.width}x${image.height}`, () => {
    const t = keptTexture(gpu, image.width, image.height, 'rgba8unorm', mipCount(image.width, image.height));
    const frame = new Frame(gpu);
    blit(gpu, frame, image.texture, t);
    buildMips(gpu, frame, t);
    frame.submit();
    return t;
  });
}

/** The same from premultiplied bytes (a painted title). */
export function paintedTexture(gpu: NodeGpu, key: string, make: () => { data: Uint8ClampedArray; width: number; height: number } | null): Picture | null {
  const textures = cacheOf(gpu.device).textures;
  let t = textures.get(key);
  if (!t) {
    const b = make();
    if (!b) return null;
    t = keptTexture(gpu, b.width, b.height, 'rgba8unorm', mipCount(b.width, b.height));
    gpu.device.queue.writeTexture({ texture: t }, b.data as unknown as BufferSource, { bytesPerRow: b.width * 4 }, [b.width, b.height]);
    const frame = new Frame(gpu);
    buildMips(gpu, frame, t);
    frame.submit();
  }
  const held = t;
  keepTexture(gpu, key, () => held);
  return { tex: held, aspect: held.width / held.height };
}

function pipes(gpu: NodeGpu): Pipes {
  return once(gpu, 'rooms pipes', () => {
    const device = gpu.device;
    const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT;
    const uniform = (binding: number) => ({ binding, visibility: both, buffer: { type: 'uniform' as const } });
    const scene = device.createBindGroupLayout({ entries: [uniform(0), uniform(1)] });
    const picture = device.createBindGroupLayout({
      entries: [uniform(0), uniform(1), { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } }, { binding: 3, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } }],
    });
    const make = (code: string, layout: GPUBindGroupLayout, opts: { buffers?: GPUVertexBufferLayout[]; blend?: boolean } = {}) => {
      const module = device.createShaderModule({ label: 'rooms', code });
      const over: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' };
      return device.createRenderPipeline({
        label: 'rooms',
        layout: device.createPipelineLayout({ bindGroupLayouts: [layout] }),
        vertex: { module, entryPoint: 'vs', buffers: opts.buffers ?? [] },
        fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba8unorm', ...(opts.blend ? { blend: { color: over, alpha: over } } : {}) }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: !opts.blend, depthCompare: 'less' },
        multisample: { count: SAMPLES },
      });
    };
    const sizes = [3, 3, 2, 3, 3, 2];
    let offset = 0;
    const attributes = sizes.map((n, i) => {
      const a = { shaderLocation: i, offset, format: `float32x${n}` as GPUVertexFormat };
      offset += n * 4;
      return a;
    });
    return {
      scene,
      picture,
      room: make(ROOM, scene, { buffers: [{ arrayStride: FLOATS * 4, attributes }] }),
      pic: make(PIC, picture),
      screen: make(SCREEN, picture),
      glass: make(GLASS, scene, { blend: true }),
      sampler: device.createSampler({ magFilter: 'linear', minFilter: 'linear', mipmapFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge', maxAnisotropy: 4 }),
    };
  });
}

const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
type V4 = [number, number, number, number];

export function drawRooms(gpu: NodeGpu, f: Frame3): ImageValue {
  const { width, height, view, rooms, shape, settings } = f;
  const device = gpu.device;
  const P = pipes(gpu);
  const count = rooms.length;
  // everything that copies or paints pictures comes before the main pass is opened
  const sets = view.levels.map((l) => setOf(gpu, rooms[l.room], shape));
  const pictures = view.levels.map((l) => f.pictures(l.room));
  const nothing = keepTexture(gpu, 'nothing', () => keptTexture(gpu, 1, 1));
  // made on the first picture whatever it holds, so the export of a live page finds its shader
  once(gpu, 'rooms warm', () => mipped(gpu, 'warm', { texture: nothing, width: 1, height: 1 }));

  const color = gpu.scratchTexture({ width, height, format: 'rgba8unorm', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'rooms color' });
  const depth = gpu.scratchTexture({ width, height, format: 'depth24plus', sampleCount: SAMPLES, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'rooms depth' });
  const resolved = gpu.scratchTexture({ width, height, format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'rooms scene' });
  const fog = rooms[view.cur].data.light.fog;
  const encoder = device.createCommandEncoder({ label: 'rooms' });
  const rp = encoder.beginRenderPass({
    colorAttachments: [{ view: gpu.view(color), resolveTarget: gpu.view(resolved), loadOp: 'clear', storeOp: 'discard', clearValue: [fog[0], fog[1], fog[2], 1] }],
    depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
  });
  const ubos: GPUBuffer[] = [];
  const uniform = (data: Float32Array): GPUBindingResource => {
    const b = gpu.scratch(data.byteLength, GPUBufferUsage.UNIFORM, 'rooms uniforms');
    ubos.push(b);
    device.queue.writeBuffer(b, 0, data as unknown as BufferSource);
    return { buffer: b, size: data.byteLength };
  };
  let scene: GPUBindingResource;
  const draw = (pipeline: GPURenderPipeline, verts: number, o: { model?: Float32Array; pic?: V4; tint?: V4; crop?: V4 }, tex?: Tex | null) => {
    const data = new Float32Array(28);
    data.set(o.model ?? IDENTITY, 0);
    data.set(o.pic ?? [0, 0, 0, 0], 16);
    data.set(o.tint ?? [0, 0, 0, 0], 20);
    data.set(o.crop ?? [1, 1, 0, 1], 24);
    const entries: GPUBindGroupEntry[] = [{ binding: 0, resource: scene }, { binding: 1, resource: uniform(data) }];
    if (tex !== undefined) entries.push({ binding: 2, resource: P.sampler }, { binding: 3, resource: gpu.view(tex ?? nothing) });
    rp.setPipeline(pipeline);
    rp.setBindGroup(0, device.createBindGroup({ layout: tex !== undefined ? P.picture : P.scene, entries }));
    rp.draw(verts);
  };

  const { W, H, D } = shape;
  const open = Math.min(1, Math.max(0, settings.open));
  const t = (rate: number) => turn(rate, f.phase, f.loopSeconds);
  const still = settings.sway > 0 ? 1 : 0;
  const live = f.live;
  // what can be clicked: the room around the camera, or the next once it is through the glass
  const near = view.u > view.glassAt ? 2 : 1;
  const spots: Spot[] = [];
  const matrix = viewProj(view, width / height);
  const clickable = (level: { pos: readonly number[]; s: number }, model: Float32Array, more: Omit<Spot, 'quad'>) => {
    const quad = quadOf(matrix, level, model);
    if (quad) spots.push({ ...more, quad });
  };
  // (a slow device draws one room fewer: the smallest, deepest one)
  for (let L = live?.far ? 3 : 4; L >= 0; L--) {
    const level = view.levels[L];
    const room = rooms[level.room];
    const { built, buffer } = sets[L];
    const pics = pictures[L];
    const data = room.data;
    const eye: [number, number, number] = [(view.eye[0] - level.pos[0]) / level.s, (view.eye[1] - level.pos[1]) / level.s, (view.eye[2] - level.pos[2]) / level.s];
    const next = rooms[mod(level.room + 1, count)].data;
    const isTarget = level.room === view.target;

    // where the figures stand, and the soft shadows of those on the floor
    const figures = data.figures.spots.flatMap((spot, i) => {
      const pic = pics?.figures[spot.picture - 1];
      return pic ? [{ spot, pic, at: standing(spot, pic.aspect, shape, built.G), seed: i * 1.7 + level.room, index: i }] : [];
    });
    const u = new Float32Array(84);
    u.set(matrix, 0);
    u.set([...level.pos, level.s], 16);
    u.set([W, H, D, data.light.ambient], 20);
    u.set([built.ap.x, built.ap.y, -D + 0.1, f.phase], 24);
    u.set([built.ap.w, built.ap.h, f.loopSeconds, 0], 28);
    u.set([...next.light.spill, 0], 32);
    u.set([-W * 0.18, H * 0.86, -D * 0.32, 0], 36);
    u.set([data.light.key[0] * 0.62, data.light.key[1] * 0.62, data.light.key[2] * 0.62, 0], 40);
    u.set([...eye, 0], 44);
    u.set([...data.light.fog, 0], 48);
    figures.filter((g) => !g.spot.y).slice(0, 6).forEach((g, i) => u.set([g.at.x, g.at.z, g.at.w * 0.42 + 0.08, 0.62], 52 + i * 4));
    scene = uniform(u);
    rp.setViewport(0, 0, width, height, L * 0.2, (L + 1) * 0.2);

    rp.setVertexBuffer(0, buffer);
    draw(P.room, built.still, {});
    for (const a of built.anims) {
      let [x, y, z] = a.pos;
      let ry = 0;
      let rz = 0;
      if (a.kind === 'spin') {
        ry = t(0.5) * still + a.seed;
        y += Math.sin(t(0.8) + a.seed * 2) * 0.04 * still;
      } else if (a.kind === 'coin') {
        ry = t(2.4) * still + a.seed;
        y += Math.sin(t(1.6) + a.seed) * 0.08 * still;
      } else if (a.kind === 'balloon') {
        x += Math.sin(t(0.7)) * 0.14 * still;
        y += Math.sin(t(1.3)) * 0.1 * still;
        rz = Math.sin(t(0.9)) * 0.1 * still;
      } else ry = t(0.15) * still;
      const m = place([x, y, z], 1, 1, ry, rz);
      rp.setVertexBuffer(0, buffer, a.start * FLOATS * 4);
      draw(P.room, a.count, { model: m });
    }

    if (live && L === near && open < 0.5) {
      const ap = built.ap;
      // the screen itself: a tap flies through to the next room
      clickable(level, place([ap.x, ap.y, -D + 0.1], ap.w, ap.h), { item: SCREEN_SPOT, go: L - view.u + 0.04 });
    }

    const tint = data.light.fog;
    built.pictures.forEach((model, i) => {
      if (live && L === near && open < 0.5) clickable(level, model, { item: level.room });
      const pic = pics?.walls[i] ?? null;
      // cut to 16:9
      const a = pic ? pic.aspect / (16 / 9) : 1;
      draw(P.pic, 6, { model, pic: [pic ? 1 : 0, 0.72, 0, 0], tint: [...tint, 1], crop: [a > 1 ? 1 / a : 1, a < 1 ? a : 1, 0, 1] }, pic?.tex ?? null);
    });
    if (pics?.face?.tex && data.face) {
      const iw = built.ap.w * data.face.width;
      const ih = iw / pics.face.aspect;
      const model = place([built.ap.x + (0.5 - data.face.mouthX) * iw, built.ap.y + (data.face.mouthY - 0.5) * ih, -D + 0.03], iw, ih);
      draw(P.pic, 6, { model, pic: [1, 0.8, 0, 2] }, pics.face.tex);
    }
    for (const g of figures) {
      if (!g.pic.tex) continue;
      const { spot, at, seed } = g;
      const ry = Math.min(0.6, Math.max(-0.6, Math.atan2(eye[0] - at.x, Math.max(eye[2] - at.z, 0.5)))) * 0.75;
      const breathe = 1 + Math.sin(t(2.1) + seed) * 0.008 * still;
      // anyone standing in front of the playing screen ducks out of the way
      const duck = isTarget && Math.abs(at.x) - at.w / 2 < view.rect.w / 2 + 0.15 ? 1 - open : 1;
      if (duck <= 0.001) continue;
      const bob = spot.bob ? Math.sin(t(1.1) + seed) * 0.09 * still : 0;
      const fig = live?.figures[figureKey(level.room, g.index)];
      const size = fig?.s ?? 1;
      const hop = fig?.hop ?? 0;
      const rz = spot.bob ? Math.sin(t(0.7) + seed) * 0.09 * still : hop * 0.12 * Math.sin(seed);
      // it hops when tapped, squashed and stretched
      const model = place([at.x, at.y + bob + Math.max(0, hop) * at.h * 0.45, at.z], at.w * size * (1 - hop * 0.35), at.h * size * breathe * (1 + hop * 0.5) * duck, ry, rz, 0, true);
      if (live && L === near && open < 0.5) clickable(level, model, { item: figureItem(level.room, g.index), stay: true });
      draw(P.pic, 6, { model, pic: [1, spot.unlit ? 1 : 0.42, spot.pix, 1], crop: [1, 1, spot.flip ? 1 : 0, 1] }, g.pic.tex);
    }
    // the wall title steps back while the set is playing
    if (pics?.title && !(open > 0.5 && isTarget)) {
      const box = titleBox(data.title.at, built);
      let w = box.maxW;
      let h = w / pics.title.aspect;
      if (h > box.maxH) {
        h = box.maxH;
        w = h * pics.title.aspect;
      }
      const c = box.center;
      draw(P.pic, 6, { model: place([c[0], c[1], c[2] + data.title.forward], w, h, 0, 0, box.tip), pic: [1, 0.92, 0, 1] }, pics.title.tex);
    }

    // glass: strongest on the screen you are about to go through
    const camZ = (view.eye[2] - level.pos[2]) / level.s;
    const glass = glassOf(L, view.u, camZ, shape.d, open) * settings.glass;
    if (glass > 0.01 && camZ > 0) draw(P.glass, 24 * 18 * 6, { tint: [glass, level.room * 0.22, 0, 0] });

    if (open > 0.01 && isTarget && L === view.targetLevel) {
      const lerp = (a: number, b: number) => a + (b - a) * open;
      const ap = built.ap;
      const sw = lerp(ap.w, view.rect.w);
      const sh = lerp(ap.h, view.rect.h);
      const pic = pics?.screen ?? null;
      const s = data.title.shadow;
      const bezel: V4 = s[0] + s[1] + s[2] < 0.01 ? [0.067, 0.067, 0.067, 1] : [s[0], s[1], s[2], 1];
      const model = place([ap.x, lerp(ap.y, view.rect.y), lerp(-D + 0.12, view.rect.z)], sw, sh);
      if (live && open > 0.5) clickable(level, model, { item: level.room, only: true });
      draw(P.screen, 6, { model, pic: [pic ? 1 : 0, live?.cut ?? 0, 0, 0], tint: bezel, crop: [sw, sh, pic?.aspect ?? 16 / 9, 0] }, pic?.tex ?? null);
    }
  }
  rp.end();
  device.queue.submit([encoder.finish()]);
  for (const b of ubos) gpu.releaseScratch(b);
  gpu.releaseScratchTexture(color);
  gpu.releaseScratchTexture(depth);

  const image = gpu.alloc(width, height, f.unit);
  const last = pipe(gpu, { key: 'rooms post', code: POST, vs: 'vs', fs: 'fs', format: image.texture.format, textures: 1 });
  const frame = new Frame(gpu);
  const uniforms = new Float32Array([f.post.rip, f.post.ripAt, f.post.speed, width / height, settings.vignette, settings.grain, f.grainSeed, t(3) / (Math.PI * 2) % 1]);
  frame.pass({ texture: image.texture }, [{ pipe: last, uniforms, textures: [resolved], verts: 3 }]);
  frame.submit();
  gpu.releaseScratchTexture(resolved);
  return live ? { ...image, spots } : image;
}

/** The corners of a unit square under a model in a level, as 0..1 of the picture from its top left; null when behind the eye. */
function quadOf(m: Float32Array, level: { pos: readonly number[]; s: number }, model: Float32Array): number[] | null {
  const quad: number[] = [];
  for (const [u, v] of [[-0.5, -0.5], [0.5, -0.5], [0.5, 0.5], [-0.5, 0.5]]) {
    const p = [0, 1, 2].map((a) => level.pos[a] + (model[a] * u + model[4 + a] * v + model[12 + a]) * level.s);
    const [x, y, , w] = [0, 1, 2, 3].map((r) => m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r]);
    if (w <= 0.001) return null;
    quad.push((x / w) * 0.5 + 0.5, 0.5 - (y / w) * 0.5);
  }
  return quad;
}
