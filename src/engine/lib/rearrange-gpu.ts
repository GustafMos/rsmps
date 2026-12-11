/**
 * Rearrange Pixels on the graphics card: boiling a picture down to cells, and drawing the flying pixels with no gaps.
 *
 * Drawing: every pixel of the picture takes the colour of its NEAREST flying pixel (a Voronoi picture), so the frame is covered however
 * the pixels have spread out. Found with jump flooding: each particle writes its number into the output pixel it sits on, then
 * log2(size) passes let every pixel look at nine neighbours a step away and keep the nearest particle seen; a last pass paints. All
 * three steps are compute passes over plain storage buffers (no 32-bit float textures, which a pass cannot sample on every device).
 * The "Squares" look paints a square of one cell around each particle over the background instead.
 */
import type { ImageValue, NodeGpu } from '../types';

const SEED_WGSL = /* wgsl */ `
struct U { w: u32, h: u32, n: u32, step: i32, look: u32, hw: f32, hh: f32, pad: f32, bg: vec4f };
@group(0) @binding(0) var<uniform> u: U;
@group(0) @binding(1) var<storage, read> parts: array<vec4f>;   // x, y, unused, unused (pixel centres)
@group(0) @binding(2) var<storage, read_write> idsA: array<u32>; // particle number + 1, 0 = none
@group(0) @binding(3) var<storage, read_write> idsB: array<u32>;
@group(0) @binding(4) var<storage, read> cols: array<vec4f>;
@group(0) @binding(5) var dst: texture_storage_2d<rgba8unorm, write>;

@compute @workgroup_size(64)
fn splat(@builtin(global_invocation_id) gid: vec3u) {
  let i = gid.x;
  if (i >= u.n) { return; }
  let p = parts[i].xy;
  let x = i32(floor(p.x));
  let y = i32(floor(p.y));
  if (x < 0 || y < 0 || x >= i32(u.w) || y >= i32(u.h)) { return; }
  idsA[u32(y) * u.w + u32(x)] = i + 1u;
}

@compute @workgroup_size(8, 8)
fn flood(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.w || gid.y >= u.h) { return; }
  let c = vec2f(f32(gid.x) + 0.5, f32(gid.y) + 0.5);
  var best = 0u;
  var bestD = 1.0e30;
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let q = vec2i(gid.xy) + vec2i(dx, dy) * u.step;
      if (q.x < 0 || q.y < 0 || q.x >= i32(u.w) || q.y >= i32(u.h)) { continue; }
      let id = idsA[u32(q.y) * u.w + u32(q.x)];
      if (id == 0u) { continue; }
      let d = parts[id - 1u].xy - c;
      let dd = dot(d, d);
      if (dd < bestD) { bestD = dd; best = id; }
    }
  }
  idsB[gid.y * u.w + gid.x] = best;
}

@compute @workgroup_size(8, 8)
fn paint(@builtin(global_invocation_id) gid: vec3u) {
  if (gid.x >= u.w || gid.y >= u.h) { return; }
  let id = idsA[gid.y * u.w + gid.x];
  var out = vec4f(u.bg.rgb * u.bg.a, u.bg.a);
  if (id != 0u) {
    let c = vec2f(f32(gid.x) + 0.5, f32(gid.y) + 0.5);
    let d = abs(parts[id - 1u].xy - c);
    if (u.look == 0u || (d.x <= u.hw && d.y <= u.hh)) {
      let k = cols[id - 1u];
      out = vec4f(k.rgb * k.a, k.a);
    }
  }
  textureStore(dst, vec2i(gid.xy), out);
}
`;

export interface DrawOptions {
  width: number;
  height: number;
  unit: number;
  /** Straight rgba 0..1 behind the pixels (and, for squares, between them). */
  background: [number, number, number, number];
  /** 'cells': every output pixel takes its nearest pixel's colour, no gaps. 'squares': a square of one cell round each pixel. */
  look: 'cells' | 'squares';
  /** Size of one cell in output pixels (half of it is the half-width of a square). */
  cellW: number;
  cellH: number;
}

/** Draws the particles (centres in output pixels x, y interleaved; straight rgba 0..1 four per particle) as one picture. */
export function drawParticles(gpu: NodeGpu, pos: Float32Array, col: Float32Array, o: DrawOptions): ImageValue {
  const { width: W, height: H } = o;
  const n = pos.length / 2;
  const dev = gpu.device;
  const out = gpu.alloc(W, H, o.unit, 'rgba8unorm');
  const packed = new Float32Array(Math.max(1, n) * 4);
  for (let i = 0; i < n; i++) {
    packed[i * 4] = pos[i * 2];
    packed[i * 4 + 1] = pos[i * 2 + 1];
  }
  const sizeOf = (bytes: number) => Math.max(16, bytes);
  const partsBuf = gpu.scratch(sizeOf(packed.byteLength), GPUBufferUsage.STORAGE, 'rearrange-parts');
  const colBuf = gpu.scratch(sizeOf(col.byteLength), GPUBufferUsage.STORAGE, 'rearrange-colours');
  const idBytes = sizeOf(W * H * 4);
  const idsA = gpu.scratch(idBytes, GPUBufferUsage.STORAGE, 'rearrange-ids-a', { clear: true });
  const idsB = gpu.scratch(idBytes, GPUBufferUsage.STORAGE, 'rearrange-ids-b', { clear: true });
  const ubo = gpu.scratch(64, GPUBufferUsage.UNIFORM, 'rearrange-uniforms');
  try {
    dev.queue.writeBuffer(partsBuf, 0, packed as BufferSource);
    dev.queue.writeBuffer(colBuf, 0, col as BufferSource);
    const splat = gpu.computePipeline('rearrange', SEED_WGSL, 'splat');
    const flood = gpu.computePipeline('rearrange', SEED_WGSL, 'flood');
    const paint = gpu.computePipeline('rearrange', SEED_WGSL, 'paint');
    const entry = (binding: number, resource: GPUBindingResource): GPUBindGroupEntry => ({ binding, resource });
    const buf = (b: GPUBuffer, bytes: number): GPUBindingResource => ({ buffer: b, size: bytes });
    const groupFor = (pipe: GPUComputePipeline, a: GPUBuffer, b: GPUBuffer): GPUBindGroup => {
      const layout = pipe.getBindGroupLayout(0);
      // each entry point only declares the bindings it uses ('auto' layout), so build the list per pipeline
      const all: Record<number, GPUBindingResource> = {
        0: buf(ubo, 64),
        1: buf(partsBuf, sizeOf(packed.byteLength)),
        2: buf(a, idBytes),
        3: buf(b, idBytes),
        4: buf(colBuf, sizeOf(col.byteLength)),
        5: gpu.view(out.texture),
      };
      const used = pipe === splat ? [0, 1, 2] : pipe === flood ? [0, 1, 2, 3] : [0, 1, 2, 4, 5];
      return dev.createBindGroup({ layout, entries: used.map((k) => entry(k, all[k])) });
    };
    const params = new ArrayBuffer(64);
    const u32 = new Uint32Array(params);
    const i32 = new Int32Array(params);
    const f32 = new Float32Array(params);
    const run = (pipe: GPUComputePipeline, step: number, a: GPUBuffer, b: GPUBuffer, x: number, y: number) => {
      u32.set([W, H, n, 0, o.look === 'squares' ? 1 : 0], 0);
      i32[3] = step;
      f32.set([o.cellW / 2, o.cellH / 2, 0, o.background[0], o.background[1], o.background[2], o.background[3]], 5);
      // one uniform buffer for every submit: writeBuffer is ordered before the next submit, so a later step cannot overwrite an earlier one
      dev.queue.writeBuffer(ubo, 0, params);
      const enc = dev.createCommandEncoder({ label: 'rearrange' });
      const pass = enc.beginComputePass();
      pass.setPipeline(pipe);
      pass.setBindGroup(0, groupFor(pipe, a, b));
      pass.dispatchWorkgroups(x, y);
      pass.end();
      dev.queue.submit([enc.finish()]);
    };
    run(splat, 0, idsA, idsB, Math.ceil(n / 64), 1);
    let src = idsA;
    let dst = idsB;
    let step = 1;
    while (step * 2 < Math.max(W, H)) step *= 2;
    const gx = Math.ceil(W / 8);
    const gy = Math.ceil(H / 8);
    for (let s = step; s >= 1; s = Math.floor(s / 2)) {
      run(flood, s, src, dst, gx, gy);
      [src, dst] = [dst, src];
      if (s === 1) {
        // one more step of 1 settles the cells that jump flooding can get wrong
        run(flood, 1, src, dst, gx, gy);
        [src, dst] = [dst, src];
      }
    }
    run(paint, 0, src, dst, gx, gy);
  } finally {
    for (const b of [partsBuf, colBuf, idsA, idsB, ubo]) gpu.releaseScratch(b);
  }
  return out;
}

/**
 * A picture boiled down to `cols` x `rows` cells: each cell is the average colour of the part of the picture under it (the picture
 * fills the grid and is cropped to its shape), laid over `bg` where it is transparent. Straight rgba bytes, row 0 on top.
 */
export async function pictureToCells(gpu: NodeGpu, image: ImageValue, cols: number, rows: number, bg: [number, number, number, number]): Promise<Uint8ClampedArray> {
  const small = gpu.pass({
    label: 'rearrange-cells',
    size: { width: cols, height: rows, unit: 1 },
    textures: { src: image },
    uniforms: { bg, grid: [cols, rows], img: [image.width, image.height] },
    wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  // cover: scale the picture until it fills the grid, crop what hangs over
  let ga = u.grid.x / u.grid.y;
  let ia = u.img.x / u.img.y;
  var scale = vec2f(1.0);
  if (ia > ga) { scale.x = ga / ia; } else { scale.y = ia / ga; }
  let cell = vec2f(1.0) / u.grid;
  var acc = vec4f(0.0);
  const N = 6;
  for (var j = 0; j < N; j++) {
    for (var i = 0; i < N; i++) {
      let o = (vec2f(f32(i), f32(j)) + 0.5) / f32(N) - 0.5;
      let p = uv + o * cell;
      let q = (p - 0.5) * scale + 0.5;
      acc += textureSampleLevel(src, smp, q, 0.0);
    }
  }
  acc = acc / f32(N * N);
  let rgb = acc.rgb + u.bg.rgb * u.bg.a * (1.0 - acc.a);
  let a = acc.a + u.bg.a * (1.0 - acc.a);
  return vec4f(rgb, a);
}`,
  });
  try {
    return await gpu.read(small, true);
  } finally {
    gpu.recycle(small);
  }
}
