/**
 * Terrain Stamp: presses a 3D model into a landscape height map, seen from straight above.
 *
 * `stampPlacement` works out where the model lands on the tile (a pure function: the maths is tested without a GPU).
 * `renderStamp` draws the model's depth from an orthographic top camera over the land's window on the GPU: the nearest surface wins
 * (the top of the model, or its underside), and every pixel of the result holds `.rg` = the split height (same split as a terrain),
 * `.b` = 1 where the model covers the pixel, 0 elsewhere. `stampTerrain` then joins that onto the land in one pass.
 *
 * Scale: the model's longest side across the ground becomes `size` (a share of the tile). Its height follows the SAME scale, using the
 * Terrain 3D look at default Width and Height (6 wide, 1.5 tall: a model one tile wide is 4 height units tall), so a rock keeps its shape.
 */
import type { ModelPart, ModelValue, NodeGpu, TerrainRegion, TerrainValue } from '../types';
import { beginMeshFrame, meshBuffers } from './array-3d-mesh';
import { DEFAULT_REGION, TERRAIN_SPLIT_WGSL, regionOf } from './terrain';

/** Height units per tile of width: the default Terrain 3D is 6 wide and 1.5 tall. */
export const STAMP_HEIGHT_PER_TILE = 4;

export interface StampSettings {
  /** Where the model's middle stands, in tiles from the middle of the land (right, toward the viewer). */
  x: number;
  z: number;
  /** Degrees, round the vertical. */
  turn: number;
  /** The longest side of the model across the ground, as a share of the tile. */
  size: number;
  /** Height of the model's lowest point. */
  heightOffset: number;
  /** Which surface is drawn into the land. */
  side: 'top' | 'bottom';
  /**
   * The model stands where it is in its own units (Size and Height offset are then not used): `width` of them span the land, `height`
   * of them go from height 0 to height 1, and its y = 0 is at height `zero`. +Z is the far side, as in Terrain 3D; Turn is about the
   * model's own middle line, as in a 3D Scene; x and z move it on top of that.
   */
  exact?: { width: number; height: number; zero: number };
}

export interface StampPlacement {
  /** Per part: a column-major 4x4 that maps a vertex of the part to (u, height, v, 1); u, v are 0..1 over the land (v down). */
  matrices: number[][];
  /** Lowest and highest height of the stamp. */
  lo: number;
  hi: number;
  /** Where the model's footprint is, 0..1 over the land (before the edge blend). */
  footprint: { u0: number; v0: number; u1: number; v1: number };
}

/** Scene-space bounds of every part (what the stamp is centred and scaled by). Null when there is nothing to stamp. */
export function sceneBounds(parts: readonly ModelPart[]): { min: [number, number, number]; max: [number, number, number] } | null {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const part of parts) {
    const m = part.matrix;
    const pos = part.mesh.positions;
    const n = Math.min(part.mesh.vertexCount, Math.floor(pos.length / 3));
    for (let i = 0; i < n; i++) {
      const x = pos[i * 3], y = pos[i * 3 + 1], z = pos[i * 3 + 2];
      for (let a = 0; a < 3; a++) {
        const v = m[a] * x + m[4 + a] * y + m[8 + a] * z + m[12 + a];
        if (v < min[a]) min[a] = v;
        if (v > max[a]) max[a] = v;
      }
    }
  }
  return Number.isFinite(min[0]) ? { min, max } : null;
}

export function stampPlacement(parts: readonly ModelPart[], s: StampSettings, bounds = sceneBounds(parts)): StampPlacement | null {
  if (!bounds) return null;
  const { min, max } = bounds;
  const cx = (min[0] + max[0]) / 2;
  const cz = (min[2] + max[2]) / 2;
  const ground = Math.max(max[0] - min[0], max[2] - min[2]);
  const k = ground > 1e-9 ? s.size / ground : 1; // tile share per scene unit
  const ang = (s.turn * Math.PI) / 180;
  const c = Math.cos(ang) * k;
  const sn = Math.sin(ang) * k;
  const hk = STAMP_HEIGHT_PER_TILE * k;
  const e = s.exact;
  if (e) {
    const ec = Math.cos(ang) / e.width;
    const es = Math.sin(ang) / e.width;
    const matrices = parts.map((part) => {
      const m = part.matrix;
      const row = (a: number) => [m[a], m[4 + a], m[8 + a], m[12 + a]];
      const X = row(0), Y = row(1), Z = row(2);
      const u = X.map((v, i) => ec * v + es * Z[i]);
      u[3] += 0.5 + s.x;
      const v = X.map((val, i) => es * val - ec * Z[i]);
      v[3] += 0.5 + s.z;
      const h = Y.map((val) => val / e.height);
      h[3] += e.zero;
      const out = new Array<number>(16).fill(0);
      [u, h, v].forEach((r, ri) => r.forEach((val, ci) => { out[ci * 4 + ri] = val; }));
      out[15] = 1;
      return out;
    });
    const lo = e.zero + min[1] / e.height;
    const reachU = Math.max(Math.abs(min[0]), Math.abs(max[0])), reachV = Math.max(Math.abs(min[2]), Math.abs(max[2]));
    const r = Math.hypot(reachU, reachV) / e.width;
    return { matrices, lo, hi: lo + Math.max(1e-6, (max[1] - min[1]) / e.height), footprint: { u0: 0.5 + s.x - r, v0: 0.5 + s.z - r, u1: 0.5 + s.x + r, v1: 0.5 + s.z + r } };
  }
  const matrices = parts.map((part) => {
    const m = part.matrix;
    // scene X, Y, Z of a vertex as rows of 4 coefficients
    const row = (a: number) => [m[a], m[4 + a], m[8 + a], m[12 + a]];
    const X = row(0), Y = row(1), Z = row(2);
    const u = X.map((v, i) => c * v - sn * Z[i]);
    u[3] += 0.5 + s.x - c * cx + sn * cz;
    const v = X.map((val, i) => sn * val + c * Z[i]);
    v[3] += 0.5 + s.z - sn * cx - c * cz;
    const h = Y.map((val) => hk * val);
    h[3] += s.heightOffset - hk * min[1];
    const out = new Array<number>(16).fill(0);
    [u, h, v].forEach((r, ri) => r.forEach((val, ci) => { out[ci * 4 + ri] = val; }));
    out[15] = 1;
    return out;
  });
  const tall = Math.max(1e-6, hk * (max[1] - min[1]));
  const half = (ground * k) / 2;
  const reach = half * Math.SQRT2; // a turned model stays inside this circle
  return {
    matrices,
    lo: s.heightOffset,
    hi: s.heightOffset + tall,
    footprint: { u0: 0.5 + s.x - reach, v0: 0.5 + s.z - reach, u1: 0.5 + s.x + reach, v1: 0.5 + s.z + reach },
  };
}

const SHADER = /* wgsl */ `
struct Part { m: mat4x4f, range: vec4f }   // range: lowest height, highest height, 0 = top / 1 = underside
@group(0) @binding(0) var<uniform> part: Part;
struct VOut { @builtin(position) pos: vec4f, @location(0) h: f32 }
@vertex fn vs(@location(0) p: vec3f) -> VOut {
  let q = part.m * vec4f(p, 1.0);
  let hn = clamp((q.y - part.range.x) / max(part.range.y - part.range.x, 1e-6), 0.0, 1.0);
  // the nearest surface wins: for the top the highest point is nearest, for the underside the lowest
  let z = select(0.99 - 0.98 * hn, 0.01 + 0.98 * hn, part.range.z > 0.5);
  var o: VOut;
  o.pos = vec4f(q.x * 2.0 - 1.0, 1.0 - q.z * 2.0, z, 1.0);
  o.h = q.y;
  return o;
}
${TERRAIN_SPLIT_WGSL}
@fragment fn fs(i: VOut) -> @location(0) vec4f { return vec4f(tsplit(i.h), 1.0, 1.0); }
`;

const pipelines = new WeakMap<GPUDevice, GPURenderPipeline>();
function pipelineOf(device: GPUDevice): GPURenderPipeline {
  let hit = pipelines.get(device);
  if (!hit) {
    const module = device.createShaderModule({ label: 'terrain-stamp', code: SHADER });
    const pipeline = device.createRenderPipeline({
      label: 'terrain-stamp',
      layout: 'auto',
      vertex: { module, entryPoint: 'vs', buffers: [{ arrayStride: 36, attributes: [{ shaderLocation: 0, offset: 0, format: 'float32x3' }] }] },
      fragment: { module, entryPoint: 'fs', targets: [{ format: 'rgba16float' }] },
      primitive: { topology: 'triangle-list', cullMode: 'none' },
      depthStencil: { format: 'depth32float', depthWriteEnabled: true, depthCompare: 'less' },
    });
    pipelines.set(device, (hit = pipeline));
  }
  return hit;
}

/** Draws the model's top (or underside) as heights over a `size` x `size` window of the land. The caller frees the result (`gpu.recycle`). */
export function renderStamp(gpu: NodeGpu, model: ModelValue, place: StampPlacement, side: 'top' | 'bottom', size: number): { texture: GPUTexture } {
  const device = gpu.device;
  const image = gpu.alloc(size, size, 1, 'rgba16float');
  const depth = gpu.scratchTexture({ width: size, height: size, format: 'depth32float', usage: GPUTextureUsage.RENDER_ATTACHMENT, label: 'terrain-stamp depth' });
  const temp: GPUBuffer[] = [];
  try {
    const pipe = pipelineOf(device);
    const enc = device.createCommandEncoder({ label: 'terrain-stamp' });
    const rp = enc.beginRenderPass({
      colorAttachments: [{ view: gpu.view(image.texture), loadOp: 'clear', storeOp: 'store', clearValue: [0, 0, 0, 0] }],
      depthStencilAttachment: { view: gpu.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
    });
    rp.setPipeline(pipe);
    beginMeshFrame();
    model.parts.forEach((part, i) => {
      if (part.mesh.triangleCount === 0 || part.liquid || part.volume) return;
      const ubo = gpu.scratch(80, GPUBufferUsage.UNIFORM, 'terrain-stamp part');
      device.queue.writeBuffer(ubo, 0, new Float32Array([...place.matrices[i], place.lo, place.hi, side === 'bottom' ? 1 : 0, 0]));
      temp.push(ubo);
      const bufs = meshBuffers(gpu, part.mesh, temp, true);
      rp.setBindGroup(0, device.createBindGroup({ layout: pipe.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: ubo, size: 80 } }] }));
      rp.setVertexBuffer(0, bufs.vertex);
      rp.setIndexBuffer(bufs.index, 'uint32');
      rp.drawIndexed(part.mesh.indices.length);
    });
    rp.end();
    device.queue.submit([enc.finish()]);
  } finally {
    gpu.releaseScratchTexture(depth);
    for (const b of temp) gpu.releaseScratch(b);
  }
  return image;
}

export const STAMP_JOINS = { raise: 'Raise', carve: 'Carve', replace: 'Replace inside' } as const;
const JOIN_ID: Record<string, number> = { raise: 0, carve: 1, replace: 2 };

/** The land with the stamp joined on. `land` null = a flat land. The result has the land's size and window; it has no `remake` (the stamp is a picture of one window). */
export function stampTerrain(
  gpu: NodeGpu,
  land: TerrainValue | null,
  stamp: { texture: GPUTexture },
  o: { size: number; join: string; blend: number; flatHeight: number },
): TerrainValue {
  const region: TerrainRegion = land ? regionOf(land) : DEFAULT_REGION;
  const img = gpu.pass({
    label: 'terrain-stamp-join',
    size: { width: o.size, height: o.size, unit: 1 },
    format: 'rgba16float',
    textures: land ? { stamp, land: { texture: land.texture } } : { stamp },
    uniforms: { join: JOIN_ID[o.join] ?? 0, blend: o.blend, flat: o.flatHeight },
    wgsl: /* wgsl */ `${TERRAIN_SPLIT_WGSL}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${land ? 'let ha = th(textureSampleLevel(land, smpNearest, uv, 0.0));' : 'let ha = u.flat;'}
  var k = 0.0;
  var hs = 0.0;
  if (u.blend <= 0.0001) {
    let s = textureSampleLevel(stamp, smpNearest, uv, 0.0);
    k = s.b;
    hs = th(s);
  } else {
    // the stamp seen through a soft disc: the share of the disc it covers is how much of it shows, the average height of the covered
    // part is its height, so the edge slopes from the land up into the stamp
    let r = u.blend * 0.12;
    var cov = 0.0;
    var sum = 0.0;
    for (var i = 0; i < 48; i = i + 1) {
      let f = (f32(i) + 0.5) / 48.0;
      let a = f32(i) * 2.399963;
      let q = uv + vec2f(cos(a), sin(a)) * sqrt(f) * r;
      let s = textureSampleLevel(stamp, smpNearest, q, 0.0);
      cov = cov + s.b;
      sum = sum + s.b * th(s);
    }
    k = smoothstep(0.0, 1.0, cov / 48.0);
    hs = sum / max(cov, 1.0);
  }
  var t = max(ha, hs);
  if (u.join > 0.5) { t = min(ha, hs); }
  if (u.join > 1.5) { t = hs; }
  return vec4f(tsplit(mix(ha, t, k)), 0.0, 0.0);
}`,
  });
  return { kind: 'terrain', texture: img.texture, size: o.size, region, ...(land?.place ? { place: land.place } : {}) };
}
