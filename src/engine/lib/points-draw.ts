/**
 * Drawing a Points wire on the GPU (Draw Points, and the preview of To Points): one instanced quad per point in a single render pass.
 * Round dots and squares are cut out in the shader (4x multisampling with a hand-made coverage mask gives soft edges and honest depth), a
 * picture look samples a sprite; the Cubes look draws a real little box per point (three visible faces, flat light, its own depth). A Glow pass puts an additive halo under the dots. Dots nearer the camera cover farther ones.
 *
 * The vertex shader reads each point from two rgba32float textures by instance index (lib/points-gpu.ts layout: texel i = point i, 2048
 * wide). Points that already live on the card (PointsValue.gpu, from a simulation) are drawn as they are, no copy. CPU-only points are
 * uploaded once per value into textures kept in a small least-recently-used cache that destroys what it drops (through the Gpu, so
 * `gpu.stats()` counts them); nothing waits for garbage collection.
 */
import { cameraBasis, orbitPosition, PROJECTION_ID } from './gen-camera';
import { defaultPointSize, PICTURE_WIDTH, pointsBounds, type PointsBounds } from './points';
import { gpuPointsBounds, packPoints, writeTexels, type GpuPointsBounds } from './points-gpu';
import type { CameraValue, ImageValue, NodeGpu, PointsValue } from '../types';

export type DotLook = 'round' | 'square' | 'sprite' | 'cube';

export interface DrawPointsOptions {
  look: DotLook;
  /** Multiplies every point's own size (the `size` value, or about the spacing between points). */
  sizeScale: number;
  /** 0..1 and up: how strong the soft halo under each dot is. */
  glow: number;
  /** 0..1: how much farther dots fade. */
  fade: number;
  /** How overlapping halos mix: 'soft' keeps each dot's colour (never burns to white), 'add' adds the light up (the old look). Default 'soft'. */
  glowBlend?: 'soft' | 'add';
  camera: CameraValue | null;
  /** The sprite of the Picture look (premultiplied, like every picture). */
  sprite?: ImageValue | null;
  width: number;
  height: number;
  unit: number;
  /** Told the camera the points were drawn through. */
  onView?: (cam: CameraValue) => void;
}

const MAX_CACHED = 3;
const MAX_CACHE_BYTES = 384 * 1024 * 1024;

interface Uploaded {
  gpuPoints: NonNullable<PointsValue['gpu']>;
  gpu: NodeGpu;
  device: GPUDevice;
  bytes: number;
}
const uploads = new Map<PointsValue, Uploaded>();

function dropUpload(key: PointsValue): void {
  const u = uploads.get(key);
  if (!u) return;
  u.gpu.destroyTexture(u.gpuPoints.pos);
  u.gpu.destroyTexture(u.gpuPoints.col);
  uploads.delete(key);
}

/** The textures a value is drawn from: its own on the card, or a cached upload of its CPU data. */
function pointTextures(gpu: NodeGpu, points: PointsValue): NonNullable<PointsValue['gpu']> {
  if (points.gpu) return points.gpu;
  const device = gpu.device;
  const hit = uploads.get(points);
  if (hit && hit.device === device) {
    uploads.delete(points);
    uploads.set(points, hit); // most recently used last
    return hit.gpuPoints;
  }
  if (hit) dropUpload(points);
  const pk = packPoints(points);
  const usage = GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST;
  const make = (label: string) => gpu.createTexture({ label, size: [pk.width, pk.rows], format: 'rgba32float', usage }, 'points');
  const gp = { width: pk.width, pos: make('points pos'), col: make('points col') };
  writeTexels(device, gp.pos, pk.pos, pk.width, pk.rows);
  writeTexels(device, gp.col, pk.col, pk.width, pk.rows);
  const bytes = pk.width * pk.rows * 32;
  uploads.set(points, { gpuPoints: gp, gpu, device, bytes });
  let total = 0;
  for (const u of uploads.values()) total += u.bytes;
  for (const k of [...uploads.keys()]) {
    if (k === points) continue;
    if (uploads.size <= MAX_CACHED && total <= MAX_CACHE_BYTES) break;
    total -= uploads.get(k)!.bytes;
    dropUpload(k);
  }
  return gp;
}

/** How many uploaded point copies are kept right now (tests). */
export const pointBufferCount = (): number => uploads.size;
/** Free every kept upload (tests, device loss). */
export function freePointBuffers(): void {
  for (const k of [...uploads.keys()]) dropUpload(k);
}

/**
 * The camera used when none is wired: flat points (a picture) are seen straight from the front, filling the frame, so a picture made
 * into points looks like the picture; a 3D cloud is seen from a little above and to the side.
 */
export function framePointsCamera(points: PointsValue, width: number, height: number, box?: PointsBounds & { maxSize?: number }): CameraValue {
  const b = box ?? pointsBounds(points);
  // leave room for the dots themselves (the biggest one, by its `size` value)
  let pad = defaultPointSize(points, b);
  const sz = points.attrs.size;
  if (box?.maxSize !== undefined && points.P.length < points.count * 3) {
    pad = box.maxSize; // points that only live on the card: the biggest dot was found there
  } else if (sz && sz.size === 1 && sz.data.length >= points.count) {
    pad = 0;
    for (let i = 0; i < points.count; i++) if (sz.data[i] > pad) pad = sz.data[i];
  }
  const w = b.max[0] - b.min[0] + pad;
  const h = b.max[1] - b.min[1] + pad;
  const d = b.max[2] - b.min[2];
  const big = Math.max(w, h, d, 1e-6);
  const short = Math.min(width, height);
  const base = { kind: 'camera' as const, roll: 0, shift: [0, 0] as [number, number], fov: 35, orthoSize: 2 };
  if (d < big * 0.05) {
    const os = 1.1 * Math.max((w * short) / width, (h * short) / height, 0.01);
    return { ...base, projection: 'orthographic', orthoSize: os, position: [b.center[0], b.center[1], b.center[2] - 10], target: b.center };
  }
  const radius = Math.max(0.01, Math.hypot(w, h, d) / 2);
  const flatY = h < big * 0.2;
  const dist = (radius / Math.sin((base.fov * Math.PI) / 360)) * 1.08;
  return { ...base, projection: 'perspective', position: orbitPosition(b.center, dist, 22, flatY ? 40 : 16), target: b.center };
}

/** Points that only live on the card are never read back to be framed (that would stall every frame), so they are seen through this fixed view. */
const CARD_VIEW = { center: [0, 0, 0] as [number, number, number], distance: 6.3 };

/**
 * The camera used when none is wired AND the points move or live on the card: it never depends on where the points are right now, so
 * a cloud that spreads, shrinks or drifts does not make the view zoom in and out. A picture made into points is seen flat, the
 * whole picture filling the frame (its size is fixed: PICTURE_WIDTH wide). Other cards-only clouds are seen from a little above.
 */
export function fixedPointsCamera(points: PointsValue, width: number, height: number): CameraValue {
  const base = { kind: 'camera' as const, roll: 0, shift: [0, 0] as [number, number], fov: 35, orthoSize: 2 };
  const from = points.from;
  if (from && (from.kind === 'picture' || from.kind === 'mask') && from.width > 0 && from.height > 0) {
    const unit = PICTURE_WIDTH / from.width;
    const pad = Math.max(0, from.step) * unit;
    const w = PICTURE_WIDTH + pad;
    const h = from.height * unit + pad;
    const short = Math.min(width, height);
    const os = 1.1 * Math.max((w * short) / width, (h * short) / height, 0.01);
    return { ...base, projection: 'orthographic', orthoSize: os, position: [0, 0, -10], target: [0, 0, 0] };
  }
  return { ...base, projection: 'perspective', position: orbitPosition(CARD_VIEW.center, CARD_VIEW.distance, 22, 16), target: CARD_VIEW.center };
}

/** The picture of points whose positions are fixed by their source (a picture) can be framed without looking at them. */
const framedBySource = (v: PointsValue): boolean => !!v.from && (v.from.kind === 'picture' || v.from.kind === 'mask');

const SHADER = /* wgsl */ `
struct U { c: array<vec4f, 7> }
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var tex: texture_2d<f32>;
@group(0) @binding(2) var smp: sampler;
@group(0) @binding(3) var posTex: texture_2d<f32>;
@group(0) @binding(4) var colTex: texture_2d<f32>;

struct VOut {
  @builtin(position) pos: vec4f,
  @location(0) q: vec2f,
  @location(1) col: vec4f,
}

fn place(vi: u32, p: vec3f, c: vec4f, s: f32, grow: f32) -> VOut {
  var kx = array<f32, 6>(-1.0, 1.0, -1.0, 1.0, 1.0, -1.0);
  var ky = array<f32, 6>(-1.0, -1.0, 1.0, -1.0, 1.0, 1.0);
  let corner = vec2f(kx[vi], ky[vi]);
  let d = p - u.c[0].xyz;
  let v = vec3f(dot(d, u.c[1].xyz), dot(d, u.c[2].xyz), dot(d, u.c[3].xyz));
  let persp = u.c[0].w > 0.5;
  let tanH = u.c[1].w;
  let orthoHalf = u.c[2].w;
  let near = u.c[3].w;
  let far = u.c[6].z;
  let sw = u.c[4].x; let sh = u.c[4].y;
  let hs = s * u.c[5].x * 0.5 * grow;
  var o: VOut;
  o.q = corner;
  if (s <= 0.0) {
    // dead or unborn point: collapse to nothing off screen, so no pixel is shaded
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    o.col = vec4f(0.0);
    return o;
  }
  var centre = vec2f(0.0);
  var half = vec2f(0.0);
  if (persp) {
    if (v.z < near) {
      o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
      o.col = vec4f(0.0);
      return o;
    }
    centre = vec2f(v.x / (tanH * v.z) + u.c[4].z, v.y / (tanH * v.z) + u.c[4].w) * vec2f(sw, sh);
    half = vec2f(hs / (tanH * v.z)) * vec2f(sw, sh);
  } else {
    centre = vec2f(v.x / orthoHalf + u.c[4].z, v.y / orthoHalf + u.c[4].w) * vec2f(sw, sh);
    half = vec2f(hs / orthoHalf) * vec2f(sw, sh);
  }
  let depth = clamp((v.z - near) / max(far - near, 1e-6), 0.0, 1.0);
  o.pos = vec4f(centre + corner * half, depth, 1.0);
  let fadeT = clamp((v.z - u.c[6].x) * u.c[6].y, 0.0, 1.0);
  var col = c;
  col.a = col.a * (1.0 - u.c[5].z * fadeT);
  o.col = col;
  return o;
}

fn load(ii: u32) -> array<vec4f, 2> {
  let w = u32(u.c[6].w);
  let xy = vec2u(ii % w, ii / w);
  return array<vec4f, 2>(textureLoad(posTex, xy, 0), textureLoad(colTex, xy, 0));
}

@vertex fn vsDot(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let d = load(ii);
  return place(vi, d[0].xyz, d[1], d[0].w, 1.0);
}
@vertex fn vsHalo(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let d = load(ii);
  return place(vi, d[0].xyz, d[1], d[0].w, 3.0);
}

struct FOut {
  @location(0) c: vec4f,
  @builtin(sample_mask) m: u32,
}

@fragment fn fsDot(i: VOut) -> FOut {
  var a = i.col.a;
  var rgb = i.col.rgb;
  let look = i32(u.c[5].w + 0.5);
  if (look == 0) {
    let r = length(i.q);
    if (r > 1.0) { discard; }
    a = a * (1.0 - smoothstep(0.78, 1.0, r));
  } else if (look == 2) {
    let t = textureSampleLevel(tex, smp, vec2f(i.q.x * 0.5 + 0.5, 0.5 - i.q.y * 0.5), 0.0);
    var tr = vec3f(0.0);
    if (t.a > 0.00001) { tr = t.rgb / t.a; }
    rgb = rgb * tr;
    a = a * t.a;
  }
  // coverage of the 4 samples from the edge softness and the colour's own alpha (dithered by pixel), so alpha stays right after the resolve
  let px = vec2u(i.pos.xy);
  let dither = f32((px.x * 3u + px.y * 5u) & 3u) * 0.25 + 0.125;
  let n = u32(clamp(floor(a * 4.0 + dither), 0.0, 4.0));
  if (n == 0u) { discard; }
  let m0 = (1u << n) - 1u;
  let k = (px.x + px.y * 2u) & 3u;
  var o: FOut;
  o.c = vec4f(rgb, 1.0);
  o.m = ((m0 << k) | (m0 >> (4u - k))) & 15u;
  return o;
}

// Cubes look: one box per point, only the 3 faces that look at the camera (18 vertices), each face lit flat by a fixed light. Depth is
// perspective-correct (w = view depth), so near cubes hide far ones and neighbours cut each other cleanly.
@vertex fn vsCube(@builtin(vertex_index) vi: u32, @builtin(instance_index) ii: u32) -> VOut {
  let d = load(ii);
  let p = d[0].xyz;
  let s = d[0].w;
  let hs = s * u.c[5].x * 0.5;
  let persp = u.c[0].w > 0.5;
  let tanH = u.c[1].w;
  let orthoHalf = u.c[2].w;
  let near = u.c[3].w;
  let far = u.c[6].z;
  var o: VOut;
  o.q = vec2f(0.0);
  let rel = p - u.c[0].xyz;
  let cz = dot(rel, u.c[3].xyz);
  if (s <= 0.0 || (persp && cz - 1.8 * hs < near)) {
    o.pos = vec4f(2.0, 2.0, 2.0, 1.0);
    o.col = vec4f(0.0);
    return o;
  }
  var kx = array<f32, 6>(-1.0, 1.0, -1.0, 1.0, 1.0, -1.0);
  var ky = array<f32, 6>(-1.0, -1.0, 1.0, -1.0, 1.0, 1.0);
  let face = vi / 6u;
  let k = vi % 6u;
  var n = vec3f(1.0, 0.0, 0.0);
  var a = vec3f(0.0, 1.0, 0.0);
  var b = vec3f(0.0, 0.0, 1.0);
  if (face == 1u) { n = vec3f(0.0, 1.0, 0.0); a = vec3f(0.0, 0.0, 1.0); b = vec3f(1.0, 0.0, 0.0); }
  if (face == 2u) { n = vec3f(0.0, 0.0, 1.0); a = vec3f(1.0, 0.0, 0.0); b = vec3f(0.0, 1.0, 0.0); }
  // the face that looks at the camera: its normal points against the viewing direction
  let toward = select(rel, u.c[3].xyz, !persp);
  if (dot(toward, n) > 0.0) { n = -n; }
  let world = p + hs * (n + kx[k] * a + ky[k] * b);
  let dd = world - u.c[0].xyz;
  let v = vec3f(dot(dd, u.c[1].xyz), dot(dd, u.c[2].xyz), dot(dd, u.c[3].xyz));
  let sw = u.c[4].x; let sh = u.c[4].y;
  var centre = vec2f(0.0);
  var w = 1.0;
  if (persp) {
    w = max(v.z, 1e-4);
    centre = vec2f(v.x / (tanH * w) + u.c[4].z, v.y / (tanH * w) + u.c[4].w) * vec2f(sw, sh);
  } else {
    centre = vec2f(v.x / orthoHalf + u.c[4].z, v.y / orthoHalf + u.c[4].w) * vec2f(sw, sh);
  }
  let depth = clamp((v.z - near) / max(far - near, 1e-6), 0.0, 1.0);
  o.pos = vec4f(centre * w, depth * w, w);
  let light = normalize(vec3f(0.45, 0.8, -0.4));
  let facing = abs(dot(n, normalize(toward)));
  let shade = mix(0.6 + 0.4 * max(dot(n, light), 0.0), 1.0, facing * facing);
  let fadeT = clamp((cz - u.c[6].x) * u.c[6].y, 0.0, 1.0);
  o.col = vec4f(d[1].rgb * shade, d[1].a * (1.0 - u.c[5].z * fadeT));
  return o;
}

@fragment fn fsCube(i: VOut) -> FOut {
  let px = vec2u(i.pos.xy);
  let dither = f32((px.x * 3u + px.y * 5u) & 3u) * 0.25 + 0.125;
  let n = u32(clamp(floor(i.col.a * 4.0 + dither), 0.0, 4.0));
  if (n == 0u) { discard; }
  let m0 = (1u << n) - 1u;
  let kk = (px.x + px.y * 2u) & 3u;
  var o: FOut;
  o.c = vec4f(i.col.rgb, 1.0);
  o.m = ((m0 << kk) | (m0 >> (4u - kk))) & 15u;
  return o;
}

@fragment fn fsHalo(i: VOut) -> @location(0) vec4f {
  let r = length(i.q);
  if (r > 1.0) { discard; }
  let k = u.c[5].y * 0.3 * (1.0 - r) * (1.0 - r) * i.col.a;
  return vec4f(i.col.rgb * k, k);
}
`;

interface Pipes {
  dot: GPURenderPipeline;
  halo: GPURenderPipeline;
  cube: GPURenderPipeline;
  haloSoft: GPURenderPipeline;
  layout: GPUBindGroupLayout;
  linear: GPUSampler;
}
const pipes = new WeakMap<GPUDevice, Promise<Pipes>>();

function getPipes(device: GPUDevice): Promise<Pipes> {
  let p = pipes.get(device);
  if (!p) {
    p = (async () => {
      const module = device.createShaderModule({ label: 'draw-points', code: SHADER });
      const info = await module.getCompilationInfo();
      const errors = info.messages.filter((m) => m.type === 'error');
      if (errors.length) throw new Error(`Draw Points shader failed to compile: ${errors.map((e) => `line ${e.lineNum}: ${e.message}`).join('; ')}`);
      const layout = device.createBindGroupLayout({
        entries: [
          { binding: 0, visibility: GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT, buffer: { type: 'uniform' } },
          { binding: 1, visibility: GPUShaderStage.FRAGMENT, texture: { sampleType: 'float' } },
          { binding: 2, visibility: GPUShaderStage.FRAGMENT, sampler: { type: 'filtering' } },
          { binding: 3, visibility: GPUShaderStage.VERTEX, texture: { sampleType: 'unfilterable-float' } },
          { binding: 4, visibility: GPUShaderStage.VERTEX, texture: { sampleType: 'unfilterable-float' } },
        ],
      });
      const pl = device.createPipelineLayout({ bindGroupLayouts: [layout] });
      const add: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one', operation: 'add' } };
      // soft: premultiplied "over", so a crowd of halos settles to the dots' own colour instead of adding up to white
      const over: GPUBlendState = { color: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' }, alpha: { srcFactor: 'one', dstFactor: 'one-minus-src-alpha', operation: 'add' } };
      const haloPipe = (label: string, blend: GPUBlendState) => device.createRenderPipeline({
        label,
        layout: pl,
        vertex: { module, entryPoint: 'vsHalo' },
        fragment: { module, entryPoint: 'fsHalo', targets: [{ format: 'rgba8unorm', blend }] },
        primitive: { topology: 'triangle-list', cullMode: 'none' },
        depthStencil: { format: 'depth24plus', depthWriteEnabled: false, depthCompare: 'always' },
        multisample: { count: 4 },
      });
      return {
        layout,
        linear: device.createSampler({ magFilter: 'linear', minFilter: 'linear', addressModeU: 'clamp-to-edge', addressModeV: 'clamp-to-edge' }),
        dot: device.createRenderPipeline({
          label: 'draw-points dots',
          layout: pl,
          vertex: { module, entryPoint: 'vsDot' },
          fragment: { module, entryPoint: 'fsDot', targets: [{ format: 'rgba8unorm' }] },
          primitive: { topology: 'triangle-list', cullMode: 'none' },
          depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
          multisample: { count: 4 },
        }),
        cube: device.createRenderPipeline({
          label: 'draw-points cubes',
          layout: pl,
          vertex: { module, entryPoint: 'vsCube' },
          fragment: { module, entryPoint: 'fsCube', targets: [{ format: 'rgba8unorm' }] },
          primitive: { topology: 'triangle-list', cullMode: 'none' },
          depthStencil: { format: 'depth24plus', depthWriteEnabled: true, depthCompare: 'less-equal' },
          multisample: { count: 4 },
        }),
        halo: haloPipe('draw-points halos (add)', add),
        haloSoft: haloPipe('draw-points halos (soft)', over),
      };
    })();
    pipes.set(device, p);
  }
  return p;
}

const LOOK_ID: Record<DotLook, number> = { round: 0, square: 1, sprite: 2, cube: 3 };

/**
 * The camera `drawPoints` looks through: the wired one, else its own (a fixed view for pictures and points on the card, else framed by the box).
 * `box` is the measured box of card points that stand in for a processor result (cpuLike): they are framed by it like CPU points.
 */
export function drawPointsCamera(points: PointsValue, camera: CameraValue | null, width: number, height: number, box?: GpuPointsBounds | null): { cam: CameraValue; fixedView: boolean; onCard: boolean } {
  // CPU points are framed by their box. Other points that live on the card, and pictures made into points, are never measured: they are seen
  // through a fixed view, and only the depth range comes from a nominal box around what the camera looks at (no readback, no per-frame zoom).
  const onCard = points.P.length < points.count * 3;
  const fixedView = !camera && (framedBySource(points) || (onCard && !box));
  const W = Math.max(1, Math.round(width));
  const H = Math.max(1, Math.round(height));
  const cam = camera ?? (fixedView ? fixedPointsCamera(points, W, H) : framePointsCamera(points, W, H, box ?? pointsBounds(points)));
  return { cam, fixedView, onCard };
}

/** The picture of the points, premultiplied, transparent where nothing is drawn. */
export async function drawPoints(gpu: NodeGpu, points: PointsValue, o: DrawPointsOptions): Promise<ImageValue> {
  const device = gpu.device;
  const W = Math.max(1, Math.round(o.width));
  const H = Math.max(1, Math.round(o.height));
  if (W > device.limits.maxTextureDimension2D || H > device.limits.maxTextureDimension2D) {
    throw new Error(`Draw Points: the picture (${W}x${H}) is too large for this device. Use a smaller frame.`);
  }
  const pl = await getPipes(device);
  const image = gpu.alloc(W, H, o.unit, 'rgba8unorm');
  // Card points that stand in for a processor result (cpuLike) are framed by their box like CPU points (a few bytes read back, not them)
  let box: GpuPointsBounds | null = null;
  let sizeScale = o.sizeScale;
  if (points.P.length < points.count * 3 && points.gpu?.cpuLike && points.count > 0) {
    box = await gpuPointsBounds(gpu, points, true);
    if (points.gpu.made?.includes('size') && box.maxSize > 0) {
      // the filler size on the card may be from before the points moved: use what the processor would give them now
      const now = defaultPointSize(points, box);
      sizeScale *= now / box.maxSize;
      box = { ...box, maxSize: now };
    }
  }
  const { cam, fixedView, onCard } = drawPointsCamera(points, o.camera, W, H, box);
  o.onView?.(cam);
  let bb: PointsBounds;
  if ((onCard && !box) || fixedView) {
    const t = cam.target;
    const reach = Math.max(4, Math.hypot(cam.position[0] - t[0], cam.position[1] - t[1], cam.position[2] - t[2]));
    bb = { min: [t[0] - reach, t[1] - reach, t[2] - reach], max: [t[0] + reach, t[1] + reach, t[2] + reach], center: [t[0], t[1], t[2]], radius: reach };
  } else {
    bb = box ?? pointsBounds(points);
  }
  const b = cameraBasis(cam);
  const ortho = cam.projection === 'orthographic';
  // depth range along the view direction, from the corners of the box around the points
  let zMin = Infinity;
  let zMax = -Infinity;
  for (let k = 0; k < 8; k++) {
    const x = k & 1 ? bb.max[0] : bb.min[0], y = k & 2 ? bb.max[1] : bb.min[1], z = k & 4 ? bb.max[2] : bb.min[2];
    const zz = (x - b.position[0]) * b.forward[0] + (y - b.position[1]) * b.forward[1] + (z - b.position[2]) * b.forward[2];
    if (zz < zMin) zMin = zz;
    if (zz > zMax) zMax = zz;
  }
  const grow = Math.max(0.01, bb.radius * 0.5 + 0.1);
  const near = ortho ? zMin - grow : Math.max(0.02, Math.min(zMin - grow, zMin * 0.5));
  const far = Math.max(zMax + grow, near + 1e-3);
  const short = Math.min(W, H);
  const fovTan = Math.tan((Math.min(179, Math.max(1, cam.fov)) * Math.PI) / 360);
  const tx = points.count > 0 ? pointTextures(gpu, points) : null;
  const uni = new Float32Array([
    ...b.position, ortho ? 0 : 1,
    ...b.right, fovTan,
    ...b.up, Math.max(0.001, cam.orthoSize) / 2,
    ...b.forward, near,
    short / W, short / H, cam.shift[0] * 2, cam.shift[1] * 2,
    Math.max(0, sizeScale), Math.max(0, o.glow), Math.min(1, Math.max(0, o.fade)), LOOK_ID[o.look] ?? 0,
    Math.max(zMin, near), 1 / Math.max(zMax - Math.max(zMin, near), 1e-6), far, tx ? tx.width : 1,
  ]);
  void PROJECTION_ID;
  const ubo = gpu.scratch(uni.byteLength, GPUBufferUsage.UNIFORM, 'draw-points frame');
  device.queue.writeBuffer(ubo, 0, uni);
  const sprite = o.look === 'sprite' && o.sprite ? o.sprite : null;
  const white = sprite ? null : gpu.upload(new Uint8Array([255, 255, 255, 255]), 1, 1, 1, false);
  const msaa = gpu.scratchTexture({ width: W, height: H, format: 'rgba8unorm', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'draw-points msaa' });
  const depth = gpu.scratchTexture({ width: W, height: H, format: 'depth24plus', sampleCount: 4, usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'draw-points depth' });
  try {
    const group = device.createBindGroup({
      layout: pl.layout,
      entries: [
        { binding: 0, resource: { buffer: ubo, size: uni.byteLength } },
        { binding: 1, resource: gpu.view((sprite ?? white!).texture) },
        { binding: 2, resource: pl.linear },
        { binding: 3, resource: gpu.view(tx ? tx.pos : (sprite ?? white!).texture) },
        { binding: 4, resource: gpu.view(tx ? tx.col : (sprite ?? white!).texture) },
      ],
    });
    const enc = device.createCommandEncoder({ label: 'draw-points' });
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(msaa), resolveTarget: gpu.view(image.texture), loadOp: 'clear', storeOp: 'discard', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    if (tx) {
      rp.setBindGroup(0, group);
      if (o.look === 'cube') {
        rp.setPipeline(pl.cube);
        rp.draw(18, points.count);
      } else {
      if (o.glow > 0) {
        rp.setPipeline(o.glowBlend === 'add' ? pl.halo : pl.haloSoft);
        rp.draw(6, points.count);
      }
      rp.setPipeline(pl.dot);
      rp.draw(6, points.count);
      }
    }
    rp.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratchTexture(msaa);
    gpu.releaseScratchTexture(depth);
    gpu.releaseScratch(ubo);
    if (white) gpu.recycle(white);
  }
  return image;
}
