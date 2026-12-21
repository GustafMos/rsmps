import { defineNode } from '../../define';
import type { ImageValue } from '../../types';
import { upscaleArtGrid } from '../../lib/art-grid';
import { assertTextureSize } from '../../lib/pixel-gpu';
import { gaussianBlur } from '../filter/blur.node';

const MAX_SIDE = 4096;

/** Art-grid size for the chosen mode. Depends only on the params and the source aspect, never on its resolution. */
export function artSize(mode: string, value: number, blockTexels: number, srcW: number, srcH: number): { width: number; height: number } {
  let w = srcW;
  let h = srcH;
  const v = Math.max(1, value);
  switch (mode) {
    case 'fixed-height':
      h = v;
      w = (srcW / srcH) * v;
      break;
    case 'fixed-width':
      w = v;
      h = (srcH / srcW) * v;
      break;
    case 'short-side': {
      const k = v / Math.min(srcW, srcH);
      w = srcW * k;
      h = srcH * k;
      break;
    }
    case 'block-size':
      w = srcW / Math.max(1, blockTexels);
      h = srcH / Math.max(1, blockTexels);
      break;
  }
  return {
    width: Math.max(1, Math.min(MAX_SIDE, Math.round(w))),
    height: Math.max(1, Math.min(MAX_SIDE, Math.round(h))),
  };
}

/**
 * The edge-aware shift search reads the edge map (`sub` texels per art pixel) at 25 overlapping windows of sub x sub nearest samples: up to
 * 400 reads of the same few dozen texels. For the usual sub = 4 each texel is read once instead and the windows add up from that cache.
 * This returns which cached column / row every sample of every shift lands in (rows of 4 samples, one per shift -2..2), relative to
 * `4 * cell + lo`. Null when a sample falls on (or very near) a texel border, where only the sampler itself can say which texel it takes.
 */
export function shiftCache(align: number): { lo: number; span: number; k: number[][] } | null {
  const at = [-2, -1, 0, 1, 2].map((s) => [0, 1, 2, 3].map((i) => 2 + s * 0.84 * align + (i - 1.5) * 0.98));
  const all = at.flat();
  if (all.some((v) => Math.abs(v - Math.round(v)) < 0.02)) return null;
  const lo = Math.floor(Math.min(...all));
  const span = Math.floor(Math.max(...all)) - lo + 1;
  return span <= 8 ? { lo, span, k: at.map((row) => row.map((v) => Math.floor(v) - lo)) } : null;
}

/** The sum over one window, from samples or from the cache. */
const SAMPLED_SUM = /* wgsl */ `for (var j = 0; j < n; j++) {
        for (var i = 0; i < n; i++) {
          let q = px + off + ((vec2f(f32(i), f32(j)) + 0.5) / f32(n) - 0.5) * 0.98;
          sum += textureSampleLevel(edge, smpNearest, q / u.size, 0.0).r;
        }
      }`;
const CACHED_SUM = /* wgsl */ `let kx = ks[sx + 2];
      let ky = ks[sy + 2];
      for (var j = 0; j < 4; j++) {
        let row = ky[j] * 8;
        sum += cache[row + kx.x];
        sum += cache[row + kx.y];
        sum += cache[row + kx.z];
        sum += cache[row + kx.w];
      }`;
const CACHE_FILL = /* wgsl */ `var cache: array<f32, 64>;
  let last = vec2i(textureDimensions(edge)) - 1;
  let first = vec2i(floor(px)) * 4 + i32(u.lo);
  let span = i32(u.span);
  for (var y = 0; y < span; y++) {
    for (var x = 0; x < span; x++) {
      cache[y * 8 + x] = textureLoad(edge, clamp(first + vec2i(x, y), vec2i(0), last), 0).r;
    }
  }
  var ks = array<vec4i, 5>(vec4i(u.k0), vec4i(u.k1), vec4i(u.k2), vec4i(u.k3), vec4i(u.k4));`;

/** Blend the average towards the most common colour of a 3x3 / 5x5 sample grid. Only in the shader when it is used. */
const DOMINANT = /* wgsl */ `  {
    var cols: array<vec3f, 25>;
    var count = 0;
    let m = i32(u.grid);
    for (var j = 0; j < m; j++) {
      for (var i = 0; i < m; i++) {
        let s = tapAt(centre + ((vec2f(f32(i), f32(j)) + 0.5) / f32(m) - 0.5) * span);
        if (s.a > select(0.06, 0.5, u.crisp > 0.5)) { cols[count] = s.rgb / s.a; count++; }
      }
    }
    var bestN = 0;
    var bestI = 0;
    for (var a = 0; a < count; a++) {
      var n = 0;
      for (var b = 0; b < count; b++) {
        let d = cols[a] - cols[b];
        if (dot(d, d) < 0.01) { n++; }
      }
      if (n > bestN) { bestN = n; bestI = a; }
    }
    if (count > 0) {
      var sum = vec3f(0.0);
      var k = 0.0;
      for (var b = 0; b < count; b++) {
        let d = cols[bestI] - cols[b];
        if (dot(d, d) < 0.01) { sum += cols[b]; k += 1.0; }
      }
      colour = mix(colour, sum / k, u.blend);
    }
  }`;

/**
 * DOMINANT for the usual 3x3 grid as straight-line code: no arrays, and each pair of samples is compared once. Same choice (the first sample with
 * the most others close to it) and the same sum in the same order.
 */
function dominant3(): string {
  const nine = [0, 1, 2, 3, 4, 5, 6, 7, 8];
  const taps = nine.map((i) => `  let s${i} = tapAt(centre + ((vec2f(${i % 3}.0, ${Math.floor(i / 3)}.0) + 0.5) / m - 0.5) * span);
    let h${i} = s${i}.a > least;
    let c${i} = s${i}.rgb / s${i}.a;
    var n${i} = select(0, 1, h${i});`);
  const pairs = nine.flatMap((a) => nine.filter((b) => b > a).map((b) => `    if (h${a} && h${b}) { let d = c${a} - c${b}; if (dot(d, d) < 0.01) { n${a}++; n${b}++; } }`));
  return /* wgsl */ `{
    let least = select(0.06, 0.5, u.crisp > 0.5);
    // Divided by the uniform, not by a constant: a constant divisor becomes a multiplication, which samples a hair differently.
    let m = f32(i32(u.grid));
  ${taps.join('\n  ')}
${pairs.join('\n')}
    var bestN = 0;
    var best = vec3f(0.0);
${nine.map((i) => `    if (n${i} > bestN) { bestN = n${i}; best = c${i}; }`).join('\n')}
    if (bestN > 0) {
      var sum = vec3f(0.0);
      var k = 0.0;
${nine.map((i) => `      if (h${i}) { let d = best - c${i}; if (dot(d, d) < 0.01) { sum += c${i}; k += 1.0; } }`).join('\n')}
      colour = mix(colour, sum / k, u.blend);
    }
  }`;
}

/**
 * Downsample to an art grid. The output is the small art-resolution image with `unit: 1`, so every
 * downstream length is in art pixels.
 *
 * Plain mode: each art pixel is the area average of its source cell.
 * Edge-aware mode (a GPU re-implementation of the old sampler, simplified):
 *   1. an edge map (colour + alpha gradient, measured at a distance proportional to the cell so it does
 *      not depend on the source resolution);
 *   2. per cell, search a 5x5 set of window shifts (up to `alignment` x 0.42 cell) for the window that
 *      crosses the fewest edges, with a small pull towards the centre;
 *   3. smooth the shift field so neighbouring cells move coherently;
 *   4. sample each cell at its shifted window: the area average blended with the dominant local colour
 *      (found by clustering a 3x3/5x5 sample grid), which keeps flat regions flat and edges crisp.
 * The old sampler used non-maximum suppression and a percentile threshold; here the threshold is a
 * smooth gradient cutoff, which gives comparable results without a histogram pass.
 */
export default defineNode({
  id: 'pixelate',
  title: 'Pixelate',
  category: 'pixel',
  description:
    'Turns the image into a real low-resolution pixel-art image (the output is the small art grid, so everything after it works in art pixels). Edge-aware mode keeps outlines on cell borders. ' +
    'With a Mask connected (or Mix below 1) only the masked part is pixelated and the frame KEEPS ITS SIZE: the art grid is scaled back up crisply over the original, and later Dither / Quantize nodes follow the same grid. ' +
    'Versus Mosaic: Pixelate changes the resolution of the image (or, masked, builds a true art grid); Mosaic only paints flat blocks on the full-resolution image and has no art grid.',
  keywords: ['downsample', 'resolution', 'art grid', 'sprite', 'low res', 'edge aware', 'block', 'mask', 'tracked'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: {
    image: { type: 'image', label: 'Image' },
    pixelSize: { type: 'number', label: 'Pixel size' },
  },
  guide: {
    does: 'Turns the picture into big chunky pixels.',
    steps: [
      'Wire a picture or clip into Image. Choose how big the pixels are with Size mode (Block size is the easiest to picture).',
      'To make other pixel effects (Mosaic, Halftone, Dot Screen, Dither...) use exactly the same pixel size, open them and pick this node under "Same pixel size as...", or wire this node\'s Pixel size output into their Pixel size.',
      'Tick "Keep source size" if the picture should stay as big as it was.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture or clip you want to pixelate.' }],
    seeAlso: ['mosaic', 'dither', 'halftone'],
  },
  maskable: true,
  params: {
    keepSize: {
      type: 'bool',
      default: false,
      label: 'Keep source size',
      group: 'Grid',
      hint: 'Scale the art grid back up (crisp) to the size of the source, so the frame size is unchanged. Automatic when a Mask is connected or Mix is below 1.',
    },
    mode: {
      type: 'enum',
      default: 'fixed-height',
      label: 'Size mode',
      group: 'Grid',
      options: [
        { value: 'fixed-height', label: 'Fixed height' },
        { value: 'fixed-width', label: 'Fixed width' },
        { value: 'short-side', label: 'Short side' },
        { value: 'block-size', label: 'Block size' },
      ],
    },
    value: {
      type: 'number',
      default: 180,
      min: 2,
      max: 4096,
      softMax: 540,
      step: 1,
      integer: true,
      label: 'Art pixels',
      hint: 'Number of art pixels along the chosen side. The same on every input resolution.',
      group: 'Grid',
      visibleIf: (p) => p.mode !== 'block-size',
    },
    blockSize: {
      type: 'number',
      default: 6,
      min: 1,
      max: 256,
      step: 0.5,
      unit: 'px',
      label: 'Block size',
      hint: 'Size of one art pixel. Follows the media scale, so mixed resolutions still match. Wire another Pixelate or Mosaic Pixel size in, or pick it under Same pixel size as..., to match it.',
      artPixel: { set: { mode: 'block-size' } },
      group: 'Grid',
      visibleIf: (p) => p.mode === 'block-size',
    },
    preBlur: {
      type: 'number',
      default: 0,
      min: 0,
      max: 2,
      step: 0.01,
      label: 'Pre-blur',
      hint: 'Blur before sampling, in art pixels. 0 = crisp. Raise for a soft, out-of-focus look.',
      group: 'Grid',
    },
    edgeAware: { type: 'bool', default: true, label: 'Edge-aware', group: 'Edges' },
    alignment: {
      type: 'number',
      default: 0.68,
      min: 0,
      max: 1,
      step: 0.01,
      label: 'Alignment',
      hint: 'How far a cell may slide to avoid cutting through an edge.',
      group: 'Edges',
      visibleIf: (p) => p.edgeAware === true,
    },
    edgeThreshold: {
      type: 'number',
      default: 0.52,
      min: 0,
      max: 1,
      step: 0.01,
      label: 'Edge sensitivity',
      hint: '0 = only the strongest edges, 1 = fine detail too.',
      group: 'Edges',
      visibleIf: (p) => p.edgeAware === true,
    },
    smoothing: {
      type: 'number',
      default: 2,
      min: 0,
      max: 4,
      step: 1,
      integer: true,
      label: 'Grid smoothing',
      hint: 'Smoothing passes on the cell shifts. More = a calmer, more regular grid.',
      group: 'Edges',
      visibleIf: (p) => p.edgeAware === true,
    },
    colorBlend: {
      type: 'number',
      default: 0.85,
      min: 0,
      max: 1,
      step: 0.01,
      label: 'Dominant color',
      hint: '0 = average of the cell, 1 = the most common color in the cell (crisper).',
      group: 'Color',
    },
    sharpen: { type: 'number', default: 0.15, min: 0, max: 1, step: 0.01, label: 'Sharpen', group: 'Color' },
    edges: {
      type: 'enum',
      default: 'crisp',
      label: 'Silhouette',
      group: 'Color',
      options: [
        { value: 'crisp', label: 'Crisp' },
        { value: 'soft', label: 'Soft' },
      ],
    },
    alphaThreshold: {
      type: 'number',
      default: 0.5,
      min: 0,
      max: 1,
      step: 0.01,
      label: 'Alpha threshold',
      hint: 'Crisp: a cell more covered than this is fully opaque (colored from its covered pixels only), otherwise fully transparent. Soft: coverage below this is dropped.',
      group: 'Color',
    },
  },
  summary: (p) => (p.mode === 'block-size' ? `blocks of ${p.blockSize} px` : `${p.mode.replace('fixed-', '').replace('-', ' ')} ${p.value}`),
  render(ctx) {
    const src = ctx.in.image;
    const p = ctx.params;
    const { width: W, height: H } = artSize(p.mode, p.value, p.blockSize, src.width, src.height);
    const cellW = src.width / W;
    const cellH = src.height / H;
    const cell = (cellW + cellH) / 2;
    assertTextureSize(ctx.gpu, W, H, 'Pixelate');
    const gpu = ctx.gpu;
    const out = { width: W, height: H, unit: 1 };

    // 0. pre-blur: sigma = preBlur art pixels (gaussianBlur takes radius = 2 sigma).
    const base: ImageValue = p.preBlur > 0.001 && cell > 1.05 ? gaussianBlur(gpu, src, p.preBlur * cell * 2) : src;

    // 1-3. Edge-aware window shifts.
    let shifts: ImageValue | null = null;
    if (p.edgeAware && p.alignment > 0.001 && cell >= 1.5) {
      let sub = 4;
      while (sub > 1 && (W * sub > MAX_SIDE || H * sub > MAX_SIDE)) sub /= 2;
      const sens = p.edgeThreshold;
      const cutoff = 0.3 + (0.05 - 0.3) * sens;
      const edges = gpu.pass({
        label: 'pixelate-edges',
        size: { width: W * sub, height: H * sub },
        textures: { src: base },
        uniforms: { d: [(0.35 * cellW) / base.width, (0.35 * cellH) / base.height], cutoff },
        wgsl: /* wgsl */ `
fn at(uv: vec2f, o: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv + o * u.d, 0.0); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  // The four corners count in both directions: read once.
  let tl = at(uv, vec2f(-1, -1));
  let tr = at(uv, vec2f(1, -1));
  let bl = at(uv, vec2f(-1, 1));
  let br = at(uv, vec2f(1, 1));
  let gx = (tr + 2.0 * at(uv, vec2f(1, 0)) + br) - (tl + 2.0 * at(uv, vec2f(-1, 0)) + bl);
  let gy = (bl + 2.0 * at(uv, vec2f(0, 1)) + br) - (tl + 2.0 * at(uv, vec2f(0, -1)) + tr);
  let mag = sqrt(dot(gx, gx) + dot(gy, gy)) / 4.0;
  let e = smoothstep(u.cutoff * 0.7, u.cutoff * 1.3, mag);
  return vec4f(e, e, e, 1.0);
}`,
      });
      const cache = sub === 4 ? shiftCache(p.alignment) : null;
      let field = gpu.pass({
        label: 'pixelate-shift',
        size: { width: W, height: H },
        textures: { edge: edges },
        format: 'rgba16float',
        uniforms: { align: p.alignment, sub, ...(cache ? { lo: cache.lo, span: cache.span, k0: cache.k[0], k1: cache.k[1], k2: cache.k[2], k3: cache.k[3], k4: cache.k[4] } : {}) },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = i32(u.sub);
  var best = vec2f(0.0);
  var bestScore = 1e9;
  // The centred window has no penalty. A window whose penalty alone is above that score can never win, so it is not sampled.
  var centre = 0.0;
  for (var j = 0; j < n; j++) {
    for (var i = 0; i < n; i++) {
      let q = px + ((vec2f(f32(i), f32(j)) + 0.5) / f32(n) - 0.5) * 0.98;
      centre += textureSampleLevel(edge, smpNearest, q / u.size, 0.0).r;
    }
  }
  centre = centre / f32(n * n);
  // No edge at all under the centred window: every other window has a penalty, so none can win.
  if (centre == 0.0) { return vec4f(0.0, 0.0, 0.0, 1.0); }
  ${cache ? CACHE_FILL : ''}
  for (var sy = -2; sy <= 2; sy++) {
    for (var sx = -2; sx <= 2; sx++) {
      let off = vec2f(f32(sx), f32(sy)) * 0.21 * u.align;
      let penalty = 0.055 * dot(off, off);
      if (penalty > centre) { continue; }
      var sum = 0.0;
      ${cache ? CACHED_SUM : SAMPLED_SUM}
      let score = sum / f32(n * n) + penalty;
      if (score < bestScore) { bestScore = score; best = off; }
    }
  }
  return vec4f(best, 0.0, 1.0);
}`,
      });
      for (let i = 0; i < p.smoothing; i++) {
        field = gpu.pass({
          label: 'pixelate-smooth',
          size: { width: W, height: H },
          textures: { src: field },
          format: 'rgba16float',
          wgsl: /* wgsl */ `
fn at(x: i32, y: i32) -> vec2f {
  let d = vec2i(textureDimensions(src));
  return textureLoad(src, clamp(vec2i(x, y), vec2i(0), d - vec2i(1)), 0).rg;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let x = i32(floor(px.x));
  let y = i32(floor(px.y));
  let v = at(x, y) * 4.0
    + (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) * 2.0
    + at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1);
  return vec4f(v / 16.0, 0.0, 1.0);
}`,
        });
      }
      shifts = field;
    }

    // 4. Sample every cell.
    const useDominant = p.colorBlend > 0.01 && cell > 1.2;
    const taps = (n: number) => Math.max(2, Math.min(12, Math.ceil(n)));
    let image = gpu.pass({
      label: 'pixelate',
      size: out,
      textures: { src: base, shifts },
      uniforms: {
        srcSize: [base.width, base.height],
        nx: taps(cellW * 0.98),
        ny: taps(cellH * 0.98),
        grid: cell > 8 ? 5 : 3,
        blend: useDominant ? p.colorBlend : 0,
        crisp: p.edges === 'crisp',
        cutoff: p.edges === 'crisp' ? p.alphaThreshold : Math.min(p.alphaThreshold, 0.02),
      },
      wgsl: /* wgsl */ `
fn tapAt(p: vec2f) -> vec4f { return textureSampleLevel(src, smp, p / u.srcSize, 0.0); }
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let cellSz = u.srcSize / u.size;
  var o = vec2f(0.0);
  ${shifts ? 'o = textureLoad(shifts, vec2i(floor(px)), 0).rg;' : ''}
  let centre = (px + o) * cellSz;
  let span = cellSz * 0.98;
  let nx = i32(u.nx);
  let ny = i32(u.ny);
  var acc = vec4f(0.0);
  for (var j = 0; j < ny; j++) {
    for (var i = 0; i < nx; i++) {
      acc += tapAt(centre + ((vec2f(f32(i), f32(j)) + 0.5) / vec2f(f32(nx), f32(ny)) - 0.5) * span);
    }
  }
  acc = acc / f32(nx * ny);
  var colour = vec3f(0.0);
  if (acc.a > 0.0001) { colour = acc.rgb / acc.a; }

  ${useDominant ? (cell > 8 ? DOMINANT : dominant3()) : ''}
  var a = acc.a;
  if (u.crisp > 0.5) { a = select(0.0, 1.0, a >= max(u.cutoff, 0.0001)); }
  else if (a < u.cutoff) { a = 0.0; }
  return premul(vec4f(clamp(colour, vec3f(0.0), vec3f(1.0)), a));
}`,
    });

    // 5. Light unsharp mask on the art image.
    if (p.sharpen > 0.001) {
      image = gpu.pass({
        label: 'pixelate-sharpen',
        size: out,
        textures: { src: image },
        uniforms: { amount: p.sharpen },
        wgsl: /* wgsl */ `
fn at(x: i32, y: i32) -> vec4f {
  let d = vec2i(textureDimensions(src));
  return textureLoad(src, clamp(vec2i(x, y), vec2i(0), d - vec2i(1)), 0);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let x = i32(floor(px.x));
  let y = i32(floor(px.y));
  let c = at(x, y);
  if (c.a <= 0.0001) { return c; }
  let blur = (at(x, y) * 4.0 + (at(x - 1, y) + at(x + 1, y) + at(x, y - 1) + at(x, y + 1)) * 2.0
    + at(x - 1, y - 1) + at(x + 1, y - 1) + at(x - 1, y + 1) + at(x + 1, y + 1)) / 16.0;
  let s = unpremul(c);
  let sb = unpremul(blur);
  return premul(vec4f(clamp(s.rgb + (s.rgb - sb.rgb) * u.amount, vec3f(0.0), vec3f(1.0)), c.a));
}`,
      });
    }
    // Keep the frame size: the kernel does this itself when a mask / mix < 1 is in play; this is the explicit switch.
    if (p.keepSize) {
      const art = image;
      image = upscaleArtGrid(gpu, art, { width: src.width, height: src.height, unit: src.unit }, src.height / H);
      gpu.recycle(art);
    }
    // Pixel size: the size of one art pixel in THIS node's output picture, in unit pixels (the unit of every 'px' setting). The small picture has
    // one pixel per art pixel: 1. When the frame keeps its size (switch, a mask, Mix below 1) one art pixel is `cell` source texels.
    const keeps = p.keepSize || !!(ctx.in as { mask?: unknown }).mask || (p as { mix?: number }).mix! < 1;
    return { image, pixelSize: keeps ? cell / src.unit : 1 };
  },
});
