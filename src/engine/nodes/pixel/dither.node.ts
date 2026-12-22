import { defineNode } from '../../define';
import { PIXEL_SIZE_PARAM, withArtGrid } from '../../lib/art-grid';
import type { DitherSpace } from '../../lib/pixel-color';
import { diffuseGpu } from '../../lib/pixel-diffuse-gpu';
import { diffuseWavefront } from '../../lib/pixel-wavefront-gpu';
import { DITHER_ALGORITHMS, algorithmFamily, thresholdMatrix } from '../../lib/pixel-dither-data';
import { PALETTE_WGSL, SPACE_INDEX, SPACE_OPTIONS, clampPalette, matrixTexture, paletteTexture } from '../../lib/pixel-gpu';
import { FALLBACK_PARAM, paletteSummary, resolvePalette } from '../../lib/pixel-palettes';

/**
 * Dither: image + palette in, image out that uses ONLY palette colours.
 *
 * Ordered / pattern / palette-blend run on the GPU. Ordered dithering works for any palette (not just
 * greys) through Knoll's method: for each pixel, accumulate the quantisation error over 16 trial steps,
 * sort the 16 resulting palette colours by lightness and let the threshold matrix pick one. For a
 * black/white palette that is exactly classic ordered dithering; for colour palettes it keeps the average
 * colour right, which a "add noise then snap" offset cannot do.
 *
 * Error diffusion is inherently sequential: it runs as a single-invocation compute pass that walks the
 * (small) art-resolution image in scan order (Hilbert order for Riemersma), chunked into short dispatches.
 * `diffuseImage` in pixel-dither-data.ts is the CPU reference it is tested against.
 *
 * What was wrong with the old tool's last groups (pattern + palette blend + Riemersma), all fixed here:
 *  - dot screen used a Chebyshev distance with only 3 distinct values in 0.33..1.0 (mean 0.82): the image
 *    came out far too dark/light with huge flat blobs. Crosshatch used sine sums (7 distinct, bell shaped),
 *    diagonal lines used values 0..0.75 (mean 0.375), "horizontal" lines varied along x (so they drew
 *    vertical lines), checker had only 2 thresholds, and "clustered dot 8x8" was really the Bayer 8x8
 *    table. None of those matrices was a rank matrix, so tones were not preserved. Now every matrix is a
 *    bijective rank matrix (see pixel-dither-data.ts).
 *  - ordered offsets were a fixed fraction of the average palette spacing, so for uneven or colour
 *    palettes the pattern was too weak/strong and shifted hues. Replaced by the Knoll mix above.
 *  - Yliluoma blended the two *nearest* colours, which are often not on opposite sides of the pixel's
 *    colour (so the ratio clamped to 0 and areas banded), and added random noise whenever strength < 1.
 *    Now it searches the best pair among the nearest four and strength only softens the mix.
 *  - Riemersma's Hilbert index rotated with `s - 1 - x` instead of `n - 1 - x`, so the visiting order was
 *    not a continuous curve and error was fed to unrelated pixels (worm-like streaks). Fixed curve.
 *  - the "blue noise" table was broken: 376 of its 4096 cells were 0 (the whole darkest 9% collapsed),
 *    so dark tones got clumpy white-noise-like dots. Regenerated as a true void-and-cluster rank matrix.
 *  - error diffusion in OKLab let the carried error grow without limit for small palettes; the working
 *    colour is now clamped to the gamut.
 */

/** Serpentine and Riemersma walk pixels one at a time (~2.4 s per megapixel): refused above this size, with an error. */
const SEQUENTIAL_BUDGET = 350_000;
const isSequential = (p: { algorithm: string; serpentine: boolean }): boolean => p.algorithm === 'riemersma' || p.serpentine;

/** Batcher's odd-even merge sort for 16 values as min / max on the scalar variables v0..v15. */
function sort16(): string {
  let out = '';
  for (let p = 1; p < 16; p *= 2) {
    for (let k = p; k >= 1; k /= 2) {
      for (let j = k % p; j + k < 16; j += 2 * k) {
        for (let i = 0; i < k && i + j + k < 16; i++) {
          if (Math.floor((i + j) / (2 * p)) !== Math.floor((i + j + k) / (2 * p))) continue;
          const [a, b] = [`v${i + j}`, `v${i + j + k}`];
          out += `  { let lo = min(${a}, ${b}); ${b} = max(${a}, ${b}); ${a} = lo; }\n`;
        }
      }
    }
  }
  return out;
}

const SIXTEEN = Array.from({ length: 16 }, (_, i) => i);

/**
 * Palettes up to the last size are read once per pixel and searched with straight-line code; bigger ones loop over the texture. One shader
 * per size BUCKET (not per count, so dragging a color count compiles little): entries the palette may not have are behind a guard on palCount.
 */
const BUCKETS = [2, 3, 4, 6, 8, 12, 16, 24, 32, 48, 64];
const bucketOf = (colours: number): number => BUCKETS.find((b) => b >= colours) ?? 0;

/** `count` lines of straight-line code for a bucket; the ones past the previous bucket run only when the palette has that entry. */
function eachEntry(bucket: number, line: (i: number) => string): string {
  const sure = BUCKETS[BUCKETS.indexOf(bucket) - 1] ?? 0;
  return Array.from({ length: bucket }, (_, i) => (i <= sure ? line(i) : `  if (${i} < i32(u.palCount)) {\n${line(i)}\n  }`)).join('\n');
}

/**
 * Knoll: 16 trial colours from accumulated error, sorted dark to light, the matrix picks one.
 * Each trial is packed as (lightness key, trial number, palette index) into one integer, so a fixed sorting network puts them in the same
 * order as a stable sort by lightness. The key is a half float in the palette texture and never negative, so its bits sort like its value.
 */
function knollWgsl(bucket: number): string {
  const cached = bucket > 0;
  const each = (fn: (i: number) => string) => eachEntry(bucket, fn);
  const load = cached
    ? `
var<private> cachedColour: array<vec3f, ${bucket}>;
var<private> cachedKey: array<u32, ${bucket}>;
fn loadPalette() {
${each((i) => `  cachedColour[${i}] = palSpace(${i}); cachedKey[${i}] = keyBits(${i});`)}
}
fn trialNearest(c: vec3f) -> i32 {
  var best = 0;
  var bestD = 1e30;
${each((i) => `  { let d = spaceDist(c, cachedColour[${i}]); if (d < bestD) { bestD = d; best = ${i}; } }`)}
  return best;
}`
    : `
fn loadPalette() {}
fn trialNearest(c: vec3f) -> i32 { return nearestIdx(c); }`;
  return `
fn keyBits(i: i32) -> u32 { return (pack2x16float(vec2f(palKey(i), 0.0)) & 0xffffu) << 14u; }
${load}
fn pick(tgt: vec3f, t: f32) -> i32 {
  loadPalette();
  var cand: array<u32, 16>;
  var err = vec3f(0.0);
  for (var i = 0; i < 16; i++) {
    let q = trialNearest(clampWork(tgt + err * u.strength));
    cand[i] = ${cached ? 'cachedKey[q]' : 'keyBits(q)'} | (u32(i) << 10u) | u32(q);
    err += tgt - ${cached ? 'cachedColour[q]' : 'palSpace(q)'};
  }
${SIXTEEN.map((i) => `  var v${i} = cand[${i}];`).join('\n')}
${sort16()}  cand = array<u32, 16>(${SIXTEEN.map((i) => `v${i}`).join(', ')});
  return i32(cand[clamp(i32(floor(t * 16.0)), 0, 15)] & 1023u);
}
`;
}

// Yliluoma-style: best two-colour mix among the four nearest palette colours, matrix decides which one.
function yliluomaWgsl(bucket: number): string {
  // Small palettes: straight-line code, as for Knoll. `consider` keeps the four nearest in order.
  const scan = bucket > 0
    ? eachEntry(bucket, (i) => `  consider(spaceDist(tgt, palSpace(${i})), ${i});`)
    : '  for (var i = 0; i < n; i++) { consider(spaceDist(tgt, palSpace(i)), i); }';
  return /* wgsl */ `
var<private> ids: array<i32, 4>;
var<private> ds: array<f32, 4>;
fn consider(d: f32, i: i32) {
  if (d < ds[3]) {
    ds[3] = d;
    ids[3] = i;
    if (ds[2] <= ds[3]) { return; }
    let td = ds[2]; ds[2] = ds[3]; ds[3] = td;
    let ti = ids[2]; ids[2] = ids[3]; ids[3] = ti;
    if (ds[1] <= ds[2]) { return; }
    let td1 = ds[1]; ds[1] = ds[2]; ds[2] = td1;
    let ti1 = ids[1]; ids[1] = ids[2]; ids[2] = ti1;
    if (ds[0] <= ds[1]) { return; }
    let td0 = ds[0]; ds[0] = ds[1]; ds[1] = td0;
    let ti0 = ids[0]; ids[0] = ids[1]; ids[1] = ti0;
  }
}
fn pick(tgt: vec3f, t: f32) -> i32 {
  let n = i32(u.palCount);
  ids = array<i32, 4>(0, 0, 0, 0);
  ds = array<f32, 4>(1e30, 1e30, 1e30, 1e30);
${scan}
  let m = min(4, n);
  var wv = vec3f(0.3, 0.59, 0.11);
  if (i32(u.colorSpace) == 0) { wv = vec3f(1.0, 1.6, 1.6); }
  var bestErr = 1e30;
  var bestA = ids[0];
  var bestB = ids[0];
  var bestR = 0.0;
  for (var a = 0; a < m; a++) {
    for (var b = a + 1; b < m; b++) {
      let pa = palSpace(ids[a]);
      let pb = palSpace(ids[b]);
      let v = pb - pa;
      let denom = max(dot(wv * v, v), 1e-9);
      let r = clamp(dot(wv * (tgt - pa), v) / denom, 0.0, 1.0);
      let e = spaceDist(tgt, pa + v * r) + 0.08 * spaceDist(pa, pb);
      if (e < bestErr) { bestErr = e; bestA = ids[a]; bestB = ids[b]; bestR = r; }
    }
  }
  // Order the pair dark -> light; ratio = share of the lighter colour.
  var lo = bestA;
  var hi = bestB;
  var ratio = bestR;
  if (palKey(bestA) > palKey(bestB)) { lo = bestB; hi = bestA; ratio = 1.0 - bestR; }
  let soft = mix(step(0.5, ratio), ratio, u.strength);
  if (t < soft) { return hi; }
  return lo;
}
`;
}

// Plain nearest colour.
const NEAREST_WGSL = /* wgsl */ `
fn pick(tgt: vec3f, t: f32) -> i32 { return nearestIdx(tgt); }
`;

/** "Bits per color": each of red, green and blue is cut to 2^bits steps, the pattern deciding which way a value in between goes. */
const BITS_WGSL = /* wgsl */ `
fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
fn threshold(cell: vec2i) -> f32 {
  if (i32(u.kind) == 1) {
    let h = pcg(pcg(u32(cell.x) + 0x9e3779b9u * u32(u.seed + 1.0)) + u32(cell.y));
    return (f32(h >> 8u) + 0.5) / 16777216.0;
  }
  if (i32(u.kind) == 2) { return 0.5; }
  return textureLoad(mat, vec2i(cell.x % i32(u.matW), cell.y % i32(u.matH)), 0).r;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  if (s.a <= 0.0001) { return s; }
  let t = mix(0.5, threshold(vec2i(floor(px / u.scale))), u.strength);
  let q = clamp(floor(s.rgb / s.a * u.steps + vec3f(t)), vec3f(0.0), vec3f(u.steps)) / u.steps;
  return premul(vec4f(q, s.a));
}
`;

/** One shader per method, so a pixel never pays for a method it does not use. */
function ditherWgsl(kind: number, colours: number): string {
  const pick = kind === 2 ? NEAREST_WGSL : kind === 3 ? yliluomaWgsl(bucketOf(colours)) : knollWgsl(bucketOf(colours));
  return /* wgsl */ `
${PALETTE_WGSL}

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

fn threshold(cell: vec2i) -> f32 {
  if (i32(u.kind) == 1) {
    let h = pcg(pcg(u32(cell.x) + 0x9e3779b9u * u32(u.seed + 1.0)) + u32(cell.y));
    return (f32(h >> 8u) + 0.5) / 16777216.0;
  }
  let mw = i32(u.matW);
  let mh = i32(u.matH);
  return textureLoad(mat, vec2i(cell.x % mw, cell.y % mh), 0).r;
}

fn clampWork(c: vec3f) -> vec3f {
  if (i32(u.colorSpace) == 0) { return vec3f(clamp(c.x, 0.0, 1.0), clamp(c.yz, vec2f(-0.5), vec2f(0.5))); }
  return clamp(c, vec3f(0.0), vec3f(1.0));
}

${pick}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let s = textureSampleLevel(src, smpNearest, uv, 0.0);
  if (s.a <= 0.0001) { return s; }
  let tgt = toSpace(s.rgb / s.a);
  ${kind === 2 ? 'let t = 0.0;' : 'let t = threshold(vec2i(floor(px / u.scale)));'}
  return premul(vec4f(palSrgb(pick(tgt, t)), s.a));
}
`;
}

export default defineNode({
  id: 'dither',
  title: 'Dither',
  category: 'pixel',
  description:
    'Reduces an image to the wired palette with a dither pattern: ordered, pattern, palette-blend or error diffusion. ' +
    'Works on the pixel grid: after a (masked) Pixelate it follows that grid, and on a full-resolution image set Pixel size to dither in chunky, fast art pixels (e.g. footage + tracked mask -> Dither).',
  guide: {
    does: 'Reduces an image to the wired palette with a dither pattern: ordered, pattern, palette-blend or error diffusion.',
    steps: [
      'Wire a picture into Image.',
      'You can also wire a color list into Palette and a mask into Mask (optional).',
      'Change Palette, Pixel size and Algorithm in the panel until it looks right.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['batch-palette', 'palette', 'palette-lock'],
  },
  keywords: ['bayer', 'floyd', 'steinberg', 'atkinson', 'halftone', 'blue noise', 'ordered', 'diffusion', 'retro', 'palette'],
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    palette: { type: 'palette', label: 'Palette' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  maskable: true,
  params: {
    mode: {
      type: 'enum',
      default: 'palette',
      label: 'Colors from',
      options: [
        { value: 'palette', label: 'Palette' },
        { value: 'bits', label: 'Bits per color' },
      ],
      aka: ['15 bit', 'high color', 'color depth', 'posterize', 'PSX'],
    },
    bits: { type: 'number', default: 5, min: 1, max: 8, step: 1, integer: true, label: 'Bits per color', hint: 'Steps of red, green and blue: 5 is the 15-bit color of early 3D consoles, 3 is very coarse. Error diffusion methods use the Bayer 4x4 pattern here.', visibleIf: (p) => p.mode === 'bits' },
    fallback: { ...FALLBACK_PARAM, visibleIf: (p) => p.mode !== 'bits' },
    pixelSize: PIXEL_SIZE_PARAM,
    algorithm: {
      type: 'enum',
      default: 'bayer-4',
      label: 'Algorithm',
      options: DITHER_ALGORITHMS.map((a) => ({ value: a.id, label: a.label })),
    },
    strength: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Strength', hint: '0 = plain nearest color, 1 = full dithering.' },
    errorAmount: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: 'Error amount', group: 'Error diffusion', hint: 'Share of the quantisation error that is passed on. Below 1 reduces worm artifacts at the cost of tone accuracy.', visibleIf: (p) => algorithmFamily(p.algorithm as string) === 'diffusion' },
    jitter: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Jitter', group: 'Error diffusion', hint: 'Blue-noise threshold modulation. Breaks up worms and structured patterns in flat areas. Position-only, so it does not shimmer in video. Not used by serpentine / Riemersma.', visibleIf: (p) => algorithmFamily(p.algorithm as string) === 'diffusion' },
    edgeKeep: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Edge keep', group: 'Error diffusion', hint: 'Stops error from spreading across strong edges of the source, keeping outlines crisp. Not used by serpentine / Riemersma.', visibleIf: (p) => algorithmFamily(p.algorithm as string) === 'diffusion' },
    stable: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Video stability', group: 'Error diffusion', hint: 'Snaps source values to a coarse step (up to 15/255) before diffusing, so small frame-to-frame changes (noise, compression) give identical output instead of shimmering. All noise terms already depend on position only. Not used by serpentine / Riemersma.', visibleIf: (p) => algorithmFamily(p.algorithm as string) === 'diffusion' },
    scale: {
      type: 'number',
      default: 1,
      min: 1,
      max: 64,
      softMax: 16,
      step: 1,
      unit: 'px',
      label: 'Pattern scale',
      hint: 'Size of one pattern cell. 1 = one art pixel (one texel after Pixelate, or one grid cell when Pixel size is used). On other images it scales with the media. Always rounded to a whole number of texels, never below 1, so patterns stay even on coarse or fine render grids.',
      visibleIf: (p) => algorithmFamily(p.algorithm as string) !== 'diffusion',
    },
    colorSpace: { type: 'enum', default: 'oklab', options: SPACE_OPTIONS, label: 'Color space', visibleIf: (p) => p.mode !== 'bits' },
    serpentine: {
      type: 'bool',
      default: false,
      label: 'Serpentine scan',
      group: 'Error diffusion',
      hint: 'Alternate the scan direction each row. Exact but strictly sequential, so it is limited to 0.35 megapixels (Pixelate first); the default left-to-right scan runs in parallel at any size.',
      visibleIf: (p) => algorithmFamily(p.algorithm as string) === 'diffusion' && p.algorithm !== 'riemersma',
    },
    seed: { type: 'number', default: 0, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', visibleIf: (p) => p.algorithm === 'white-noise' },
  },
  summary: (p, wired) => p.mode === 'bits' ? `${DITHER_ALGORITHMS.find((a) => a.id === p.algorithm)?.label ?? p.algorithm} · ${p.bits} bits per color` : `${DITHER_ALGORITHMS.find((a) => a.id === p.algorithm)?.label ?? p.algorithm}${algorithmFamily(p.algorithm) === 'diffusion' ? (isSequential(p) ? ' · sequential (max 0.35 MP)' : ' · exact parallel') : ''} · ${paletteSummary(!!wired?.has('palette'), p.fallback)}`,
  async render(ctx) {
    const input = ctx.in.image;
    const p = ctx.params;
    if (p.mode === 'bits') {
      const family = algorithmFamily(p.algorithm);
      // the patterns as they are; a method that needs a palette (diffusion, the palette blend) falls back to Bayer 4x4
      const algorithm = family === 'diffusion' || p.algorithm === 'yliluoma' ? 'bayer-4' : p.algorithm;
      const matrix = thresholdMatrix(algorithm);
      const kind = family === 'none' ? 2 : algorithm === 'white-noise' ? 1 : 0;
      const image = withArtGrid(ctx.gpu, input, p.pixelSize, (src, grid) => {
        const mat = matrix ? matrixTexture(ctx.gpu, matrix.width, matrix.height, matrix.data) : matrixTexture(ctx.gpu, 1, 1, new Float32Array([0.5]));
        return ctx.gpu.pass({
          label: 'dither bits',
          size: src,
          textures: { src, mat: { texture: mat.texture } },
          uniforms: { steps: 2 ** p.bits - 1, strength: p.strength, scale: Math.max(1, Math.round(grid.toArt(p.scale))), kind, matW: mat.width, matH: mat.height, seed: p.seed },
          wgsl: BITS_WGSL,
        });
      });
      return { image };
    }
    const colors = clampPalette(resolvePalette(ctx.in.palette, p.fallback));
    if (colors.length === 0) return { image: input };
    const space = p.colorSpace as DitherSpace;
    const family = algorithmFamily(p.algorithm);

    // Everything below runs on the art grid when the image carries one (or Pixel size > 0): see lib/art-grid.ts.
    const image = withArtGrid(ctx.gpu, input, p.pixelSize, (src, grid) => {
      if (family === 'diffusion') {
        if (isSequential(p)) {
          if (src.width * src.height > SEQUENTIAL_BUDGET) {
            throw new Error(`Dither: ${p.algorithm === 'riemersma' ? 'Riemersma' : 'Serpentine scan'} walks pixels one by one and is limited to ${SEQUENTIAL_BUDGET / 1000}k pixels (this working grid is ${src.width}x${src.height}). Turn off Serpentine / choose another algorithm, or raise Pixel size.`);
          }
          return diffuseGpu(ctx.gpu, src, colors, { algorithm: p.algorithm, strength: p.strength * p.errorAmount, space, serpentine: p.serpentine });
        }
        return diffuseWavefront(ctx.gpu, src, colors, { algorithm: p.algorithm, space, amount: p.strength * p.errorAmount, jitter: p.jitter, edgeKeep: p.edgeKeep, snap: p.stable * 0.06 });
      }

      const algorithm = p.algorithm;
      const matrix = thresholdMatrix(algorithm);
      const kind = family === 'none' ? 2 : algorithm === 'white-noise' ? 1 : algorithm === 'yliluoma' ? 3 : 0;
      const mat = matrix ? matrixTexture(ctx.gpu, matrix.width, matrix.height, matrix.data) : matrixTexture(ctx.gpu, 1, 1, new Float32Array([0.5]));
      return ctx.gpu.pass({
        label: 'dither',
        size: src,
        textures: { src, pal: paletteTexture(ctx.gpu, colors, space), mat: { texture: mat.texture } },
        uniforms: {
          palCount: colors.length,
          colorSpace: SPACE_INDEX[space],
          strength: p.strength,
          scale: Math.max(1, Math.round(grid.toArt(p.scale))),
          kind,
          matW: mat.width,
          matH: mat.height,
          seed: p.seed,
        },
        wgsl: ditherWgsl(kind, colors.length),
      });
    });
    return { image };
  },
});
