/**
 * Volumes as points: a cloud of smoke, fire or fog (a gas field, a fog, a Volume from Points cloud) turned back into points, one point
 * wherever the cloud is thick enough. The other direction (points to cloud) is lib/points-fog.ts and the gas nodes.
 *
 *  - `gasPointsGpu`: a gas field as a picture of tiles (lib/gas/render.ts `GasAtlas`) to points ON THE CARD (PointsValue.gpu), one compute
 *    pass, no copy back. Point i looks at one cell (cells are strided past MAX_VOLUME_POINTS, a random cell of each group, so the cloud
 *    stays even). Empty cells are NOT compacted: their point has size 0 and alpha 0, which Draw Points skips. Position = the cell with a
 *    little jitter, size = about the gap between points, colour = the look's smoke colour (flame colours where it is hot) with ALPHA = how
 *    thick the cloud is there (0..1; the GPU points have no other values), velocity = the air's velocity where the simulation has one.
 *  - `fogPointsCpu`: a Fog 3D (plain numbers, no grid) as CPU points with `density` (0..1) values; the same density formula as the shader.
 *  - `volumeToPoints`: a 3D Model whose parts are volumes (the model-to-points way).
 */
import type { ImageValue, ModelPart, ModelValue, NodeGpu, PointsValue } from '../types';
import type { FogParams } from './fog';
import type { GasLook, Rgb } from './gas/render';
import { pointsFromModel, makePoints } from './points';
import { gpuPointsTextures, pointsOnCpu } from './points-gpu';

/** Most points one volume makes (the cells are strided past it). */
export const MAX_VOLUME_POINTS = 200_000;
/** Most points a Fog 3D makes on the processor. */
export const MAX_FOG_POINTS = 50_000;

export interface GasPointsOptions {
  atlas: ImageValue;
  cols: number;
  nx: number;
  ny: number;
  nz: number;
  lo: [number, number, number];
  hi: [number, number, number];
  look: GasLook;
  /** `gas`: density 0..4 (a simulation). `unit`: density already 0..1 (Volume from Points), times `scale`. */
  densityIs?: 'gas' | 'unit';
  scale?: number;
  /** The simulation's velocity per cell (vec4f, in cells per second), when it has one. */
  velocity?: GPUBuffer | null;
  maxPoints?: number;
}

const WGSL = /* wgsl */ `
@group(0) @binding(0) var atlas: texture_2d<f32>;
@group(0) @binding(1) var<uniform> U: array<vec4f, 12>;
@group(0) @binding(2) var<storage, read> V: array<vec4f>;
@group(0) @binding(3) var outPos: texture_storage_2d<rgba32float, write>;
@group(0) @binding(4) var outCol: texture_storage_2d<rgba32float, write>;
@group(0) @binding(5) var outVel: texture_storage_2d<rgba32float, write>;

fn hash(n: u32) -> u32 {
  var x = n * 747796405u + 2891336453u;
  x = ((x >> ((x >> 28u) + 4u)) ^ x) * 277803737u;
  return (x >> 22u) ^ x;
}
fn rnd(n: u32) -> f32 { return f32(hash(n) & 0xffffffu) / 16777216.0; }
fn ramp(x: f32) -> vec3f {
  let t = clamp(x, 0.0, 1.0) * 3.0;
  let k = min(u32(floor(t)), 2u);
  return mix(U[8u + k].xyz, U[9u + k].xyz, t - f32(k));
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) g: vec3u) {
  let i = g.x;
  let count = u32(U[1].x);
  if (i >= count) { return; }
  let nx = u32(U[0].x); let ny = u32(U[0].y); let nz = u32(U[0].z); let cols = u32(U[0].w);
  let width = u32(U[1].y); let stride = u32(U[1].z);
  let total = nx * ny * nz;
  let cell = min(i * stride + (hash(i) % stride), total - 1u);
  let x = cell % nx; let y = (cell / nx) % ny; let z = cell / (nx * ny);
  let s = textureLoad(atlas, vec2u((z % cols) * nx + x, (z / cols) * ny + y), 0);
  let lo = U[2].xyz; let size = U[3].xyz;
  let id = vec2u(i % width, i / width);
  // fade at the open sides of the box, as the picture does
  let e = min(min(x, nx - 1u - x), min(min(z, nz - 1u - z), ny - 1u - y));
  let edge = smoothstep(0.0, 7.0, f32(e));
  var dens = s.x;
  if (U[1].w < 0.5) { dens = 1.0 - exp(-1.2 * dens); } else { dens = clamp(dens * U[2].w, 0.0, 1.0); }
  dens = dens * edge;
  let heat = clamp((s.y * edge - 0.28) / 1.25, 0.0, 1.0);
  let hot = select(0.0, heat, U[4].w > 0.0);
  let a = max(dens * 0.85, hot * 0.9);
  let keep = a > 0.03;
  let jit = vec3f(rnd(i * 3u + 1u), rnd(i * 3u + 2u), rnd(i * 3u + 3u)) - vec3f(0.5);
  let p = lo + (vec3f(f32(x), f32(y), f32(z)) + vec3f(0.5) + jit * 0.9) * size;
  let sz = max(size.x, max(size.y, size.z)) * U[5].x * (0.6 + 0.4 * max(dens, hot));
  var rgb = U[4].xyz;
  if (hot > 0.0) { rgb = mix(rgb, ramp(heat), clamp(hot * 2.0, 0.0, 1.0)); }
  var v = vec3f(0.0);
  if (U[3].w > 0.5) { v = V[cell].xyz * size; }
  textureStore(outPos, id, select(vec4f(p, 0.0), vec4f(p, sz), keep));
  textureStore(outCol, id, select(vec4f(rgb, 0.0), vec4f(rgb, min(1.0, a)), keep));
  textureStore(outVel, id, vec4f(v, 0.0));
}
`;

/** A gas field (or a fog cloud) as GPU points. `count` is the number of cells, strided down to `maxPoints`. */
export function gasPointsGpu(gpu: NodeGpu, o: GasPointsOptions): PointsValue {
  const cells = o.nx * o.ny * o.nz;
  const cap = Math.max(1, Math.min(o.maxPoints ?? MAX_VOLUME_POINTS, MAX_VOLUME_POINTS));
  const stride = Math.max(1, Math.ceil(cells / cap));
  const count = Math.ceil(cells / stride);
  const t = gpuPointsTextures(gpu, count, true);
  const f = new Float32Array(48);
  f.set([o.nx, o.ny, o.nz, o.cols], 0);
  f.set([count, t.width, stride, o.densityIs === 'unit' ? 1 : 0], 4);
  f.set([o.lo[0], o.lo[1], o.lo[2], o.scale ?? 1], 8);
  const cx = (o.hi[0] - o.lo[0]) / o.nx, cy = (o.hi[1] - o.lo[1]) / o.ny, cz = (o.hi[2] - o.lo[2]) / o.nz;
  f.set([cx, cy, cz, o.velocity ? 1 : 0], 12);
  f.set([o.look.smoke[0], o.look.smoke[1], o.look.smoke[2], o.look.flameGain], 16);
  o.look.flame.forEach((c, k) => f.set([c[0], c[1], c[2], 0], 32 + k * 4));
  // flame ramp sits at U[8..11]; the size factor is U[5].x (one point is a little bigger than the gap between points)
  f.set([1.2 * Math.cbrt(stride), 0, 0, 0], 20);
  const device = gpu.device;
  const pipe = gpu.computePipeline('volume to points', WGSL);
  const ub = gpu.scratch(f.byteLength, GPUBufferUsage.UNIFORM, 'volume points');
  device.queue.writeBuffer(ub, 0, f);
  const dummy = o.velocity ? null : gpu.scratch(16, GPUBufferUsage.STORAGE, 'volume points no velocity', { clear: true });
  const enc = device.createCommandEncoder({ label: 'volume to points' });
  const pass = enc.beginComputePass();
  pass.setPipeline(pipe);
  pass.setBindGroup(
    0,
    device.createBindGroup({
      layout: pipe.getBindGroupLayout(0),
      entries: [
        { binding: 0, resource: gpu.view(o.atlas.texture) },
        { binding: 1, resource: { buffer: ub, size: f.byteLength } },
        { binding: 2, resource: { buffer: (o.velocity ?? dummy)! } },
        { binding: 3, resource: gpu.view(t.pos) },
        { binding: 4, resource: gpu.view(t.col) },
        { binding: 5, resource: gpu.view(t.vel!) },
      ],
    }),
  );
  pass.dispatchWorkgroups(Math.ceil(count / 64));
  pass.end();
  device.queue.submit([enc.finish()]);
  gpu.releaseScratch(ub);
  if (dummy) gpu.releaseScratch(dummy);
  return { kind: 'points', count, P: new Float32Array(0), attrs: {}, gpu: t };
}

/* ------------------------------------------ Fog 3D, on the processor ------------------------------------------ */

const fract = (v: number) => v - Math.floor(v);
function hash31(x: number, y: number, z: number): number {
  let qx = fract(x * 0.1031), qy = fract(y * 0.1031), qz = fract(z * 0.1031);
  const d = qx * (qz + 31.32) + qy * (qy + 31.32) + qz * (qx + 31.32);
  qx += d; qy += d; qz += d;
  return fract((qx + qy) * qz);
}
const smooth = (t: number) => t * t * (3 - 2 * t);
/** The shader's value noise (prelude.ts `vnoise3`), 0..1. */
function vnoise3(px: number, py: number, pz: number): number {
  const ix = Math.floor(px), iy = Math.floor(py), iz = Math.floor(pz);
  const wx = smooth(px - ix), wy = smooth(py - iy), wz = smooth(pz - iz);
  const h = (a: number, b: number, c: number) => hash31(ix + a, iy + b, iz + c);
  const l = (a: number, b: number, w: number) => a + (b - a) * w;
  const z0 = l(l(h(0, 0, 0), h(1, 0, 0), wx), l(h(0, 1, 0), h(1, 1, 0), wx), wy);
  const z1 = l(l(h(0, 0, 1), h(1, 0, 1), wx), l(h(0, 1, 1), h(1, 1, 1), wx), wy);
  return l(z0, z1, wz);
}
function clumpAt(x: number, y: number, z: number, detail: number): number {
  const sx = 0.62, sy = 0.95, sz = 0.62;
  let n = 0.58 * vnoise3(x * sx, y * sy, z * sz) + 0.3 * vnoise3(x * sx * 2.13 + 7, y * sy * 2.13 + 3, z * sz * 2.13 + 5);
  let w = 0.88;
  if (detail > 0.001) {
    n += detail * 0.2 * vnoise3(x * sx * 4.7 + 13, y * sy * 4.7 + 1, z * sz * 4.7 + 9);
    w += detail * 0.2;
  }
  return Math.min(1, Math.max(0, (n / w - 0.5) * 2.1 + 0.5));
}
/** How much fog per unit length at a point: the shader's `fogDens` (lib/fog.ts), without the loop blend. */
export function fogDensityAt(f: FogParams, x: number, y: number, z: number): number {
  const h = Math.max(y - f.floorY, 0);
  let d = f.sig * (0.03 + 0.97 * Math.exp((-h * 4) / f.hgt)) * Math.exp(-Math.max(f.floorY - y, 0) * 3);
  if (f.pat > 0.001) {
    const n = clumpAt(x - f.offA[0], y - f.offA[1], z - f.offA[2], f.detail);
    d *= Math.max(0, 1 + f.pat * (n - 0.5) * 3.2);
  }
  return d;
}

export interface FogPointsOptions {
  /** Half width of the box round the middle, scene units (a fog goes on for ever; the box is the part that is made into points). */
  half?: number;
  maxPoints?: number;
}

/**
 * A fog as points: the box (x and z from -half to half, from the floor up to where the fog has thinned out) is cut in cells, and each cell
 * where the fog is thick enough gives one point, in the fog's colour. Values: `density` 0..1 (the chance a ray of one unit is stopped there).
 */
export function fogPointsCpu(f: FogParams, o: FogPointsOptions = {}): PointsValue {
  const half = o.half ?? 4;
  const top = f.floorY + Math.min(6, Math.max(0.5, f.hgt * 3));
  const lo: [number, number, number] = [-half, f.floorY, -half];
  const span: [number, number, number] = [2 * half, top - f.floorY, 2 * half];
  const cap = Math.min(o.maxPoints ?? MAX_FOG_POINTS, MAX_FOG_POINTS);
  // about 0.25 across, coarser when the box would need more cells than the cap
  const cell = Math.max(0.25, Math.cbrt((span[0] * span[1] * span[2]) / cap));
  const n = span.map((s) => Math.max(1, Math.round(s / cell)));
  const P: number[] = [], D: number[] = [], C: number[] = [], S: number[] = [];
  let k = 0;
  for (let zi = 0; zi < n[2]; zi++) for (let yi = 0; yi < n[1]; yi++) for (let xi = 0; xi < n[0]; xi++, k++) {
    const jx = hash31(k, 1, 2) - 0.5, jy = hash31(k, 3, 4) - 0.5, jz = hash31(k, 5, 6) - 0.5;
    const cx = span[0] / n[0], cy = span[1] / n[1], cz = span[2] / n[2];
    const x = lo[0] + (xi + 0.5 + 0.9 * jx) * cx, y = lo[1] + (yi + 0.5 + 0.9 * jy) * cy, z = lo[2] + (zi + 0.5 + 0.9 * jz) * cz;
    const dens = 1 - Math.exp(-fogDensityAt(f, x, y, z));
    if (dens < 0.03) continue;
    P.push(x, y, z);
    D.push(dens);
    C.push(f.fogCol[0], f.fogCol[1], f.fogCol[2], Math.min(1, dens * 2));
    S.push(Math.max(cx, cy, cz) * 1.2);
  }
  return makePoints(new Float32Array(P), { density: { size: 1, data: new Float32Array(D) }, Cd: { size: 4, data: new Float32Array(C) }, size: { size: 1, data: new Float32Array(S) } });
}

/* ------------------------------------------ a 3D Model of volumes ------------------------------------------ */

const isVolume = (p: ModelPart) => !!p.volume && (!!p.volume.gas || !!p.volume.fog);

/** Points of one volume part (null when it has none). */
function partPoints(gpu: NodeGpu, part: ModelPart): PointsValue | null {
  const g = part.volume?.gas;
  if (g) return gasPointsGpu(gpu, { atlas: g.atlas, cols: g.cols, nx: g.nx, ny: g.ny, nz: g.nz, lo: g.lo, hi: g.hi, look: g.look });
  const f = part.volume?.fog;
  if (f) return fogPointsCpu(f);
  return null;
}

/** Put several points values in one list on the processor (positions and the values they all have). */
async function joinPoints(gpu: NodeGpu, list: PointsValue[]): Promise<PointsValue> {
  const cpu = await Promise.all(list.map((v) => pointsOnCpu(gpu, v)));
  const total = cpu.reduce((s, v) => s + v.count, 0);
  const P = new Float32Array(total * 3);
  const attrs: PointsValue['attrs'] = {};
  const names = new Set<string>(['size', 'Cd']);
  for (const [name, a] of Object.entries(cpu[0]?.attrs ?? {})) if (cpu.every((v) => v.attrs[name]?.size === a.size)) names.add(name);
  let at = 0;
  for (const v of cpu) {
    P.set(v.P.subarray(0, v.count * 3), at * 3);
    at += v.count;
  }
  for (const name of names) {
    const size = (cpu.find((v) => v.attrs[name])?.attrs[name]?.size ?? (name === 'Cd' ? 4 : 1)) as 1 | 2 | 3 | 4;
    const data = new Float32Array(total * size);
    let o = 0;
    for (const v of cpu) {
      const a = v.attrs[name];
      if (a && a.size === size) data.set(a.data.subarray(0, v.count * size), o * size);
      else if (name === 'Cd') data.fill(1, o * 4, (o + v.count) * 4);
      o += v.count;
    }
    attrs[name] = { size, data };
  }
  return makePoints(P, attrs);
}

/**
 * The model-to-points way for a model with volume parts. Models of meshes only are not handled here (null). One gas part alone stays on the
 * card; anything else is joined on the processor (the faces and the "made from" note are dropped when the model also has real meshes).
 */
export async function volumeToPoints(gpu: NodeGpu, model: ModelValue): Promise<PointsValue | null> {
  const parts = model.parts.filter(isVolume);
  if (!parts.length) return null;
  const made = parts.map((p) => partPoints(gpu, p)).filter((v): v is PointsValue => !!v);
  const solid = model.parts.filter((p) => !isVolume(p));
  const hasMesh = solid.some((p) => p.mesh && p.mesh.vertexCount > 0);
  if (!hasMesh && made.length === 1) return made[0];
  const list = hasMesh ? [pointsFromModel({ ...model, parts: solid }), ...made] : made;
  return joinPoints(gpu, list);
}
