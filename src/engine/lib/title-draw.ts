/**
 * The Text node's title path: your words as one picture each, sized to fit (one line, or a few on a tall screen), and one line of
 * the text per word number, fading into the next. Each word is rasterised and uploaded once per size and kept, so a number that
 * moves every frame costs one pass. Pure apart from that cache.
 */
import type { ColorValue, ImageValue, RenderCtx } from '../types';
import { colorSources } from './color-source';
import { rasterPad } from './letters';
import { fitLines } from './title-fit';
import { wordAt } from './word-at';

export interface TitleParams {
  text: string;
  weight: number;
  italic: boolean;
  fontSize: number;
  align: string;
  letterSpacing: number;
  lineHeight: number;
  x: number;
  y: number;
  outline: number;
  color: ColorValue;
  outlineColor: ColorValue;
  perLine: boolean;
  index: number;
  fitWidth: number;
  anchor: string;
  tallSize: number;
  tallY: number;
  tallLines: number;
}

interface Kept {
  image: ImageValue;
  w: number;
  h: number;
  pad: number;
}

/** Words kept on the graphics card (the current one, the next and the ones just seen). */
const KEEP = 6;
const caches = new WeakMap<GPUDevice, Map<string, Kept>>();
/** A screen this much narrower than high counts as tall. */
const TALL = 0.8;

function bitmapOf(ctx: RenderCtx<any, any>, p: TitleParams, face: string, text: string, size: { width: number; height: number; unit?: number }): Kept | null {
  const tall = size.width / size.height < TALL;
  const sizePx = Math.max(1, tall && p.tallSize > 0 ? p.tallSize : p.fontSize);
  let cache = caches.get(ctx.gpu.device);
  if (!cache) caches.set(ctx.gpu.device, (cache = new Map()));
  const key = JSON.stringify([face, text, sizePx, p.weight, p.italic, p.align, p.lineHeight, p.letterSpacing, p.fitWidth, p.tallLines, size.width, tall]);
  const hit = cache.get(key);
  if (hit) {
    cache.delete(key);
    cache.set(key, hit);
    return hit;
  }
  const spec = (t: string, px: number, maxWidthPx: number) => ({ text: t, font: face, sizePx: px, weight: p.weight, italic: p.italic, align: p.align as 'left' | 'center' | 'right', lineHeight: p.lineHeight, maxWidthPx, spacingPx: p.letterSpacing * px });
  const raster = ctx.host.rasterizeText!.bind(ctx.host);
  let lines = text;
  let px = sizePx;
  if (p.fitWidth > 0) {
    const width = (t: string) => (raster(spec(t, sizePx, 0))?.width ?? 0) - 2 * rasterPad(sizePx);
    // a no-break space keeps its words on one line
    const words = text.split(/[ \t\n]+/).filter(Boolean);
    const widths = words.map(width);
    const space = words.length > 1 ? width('n n') - 2 * width('n') : 0;
    const fit = fitLines(words, widths, space, p.fitWidth * size.width, tall ? p.tallLines : 1);
    lines = fit.lines.join('\n');
    px = Math.max(1, sizePx * fit.scale);
  }
  const bmp = raster(spec(lines, px, p.fitWidth > 0 ? 0 : size.width));
  if (!bmp || bmp.width < 1 || bmp.height < 1) return null;
  // room for the outline beyond the glyph edges
  const pad = Math.ceil(Math.max(0, p.outline)) + 2;
  const w = bmp.width + pad * 2;
  const h = bmp.height + pad * 2;
  const data = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < bmp.height; y++) data.set(bmp.data.subarray(y * bmp.width * 4, (y + 1) * bmp.width * 4), ((y + pad) * w + pad) * 4);
  // premultiplied, in a texture of its own that lasts as long as it is kept
  for (let i = 0; i < data.length; i += 4) {
    const a = data[i + 3] / 255;
    data[i] *= a;
    data[i + 1] *= a;
    data[i + 2] *= a;
  }
  const texture = ctx.gpu.createTexture({ label: 'text-title word', size: [w, h], format: 'rgba8unorm', usage: GPUTextureUsage.TEXTURE_BINDING | GPUTextureUsage.COPY_DST }, 'texture');
  ctx.gpu.device.queue.writeTexture({ texture }, data, { bytesPerRow: w * 4 }, [w, h]);
  const made: Kept = { image: { kind: 'image', texture, width: w, height: h, unit: size.unit ?? 1 }, w, h, pad: pad + rasterPad(px) };
  // (the export's stand-in, shown until the words can be drawn, is not kept)
  if (!(bmp as { pending?: boolean }).pending) cache.set(key, made);
  if (cache.size > KEEP) {
    const oldest = cache.keys().next().value as string;
    ctx.gpu.destroyTexture(cache.get(oldest)!.image.texture);
    cache.delete(oldest);
  }
  return made;
}

/** The word that shows at a share `f` of the way to the next, and how strongly: it pales, the next one comes in its place. Never both at once. */
export function fadeAt(f: number): { second: boolean; alpha: number } {
  const t = Math.min(1, Math.max(0, Math.abs(f - 0.5) / 0.08));
  return { second: f >= 0.5, alpha: f === 0 ? 1 : 0.6 + 0.4 * t * t * (3 - 2 * t) };
}

export function drawTitle(ctx: RenderCtx<any, any>, p: TitleParams, face: string, size: { width: number; height: number; unit?: number }): ImageValue {
  const blank = () => ctx.gpu.pass({ label: 'text-blank', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' });
  if (!ctx.host.rasterizeText) return blank();
  const list = p.perLine ? p.text.split('\n').map((l) => l.trim()).filter(Boolean) : [p.text.trim()].filter(Boolean);
  if (!list.length) return blank();
  const at = wordAt(p.perLine ? p.index : 0, list.length);
  const fade = fadeAt(list.length > 1 ? at.f : 0);
  const a = bitmapOf(ctx, p, face, list[fade.second ? at.next : at.word], size);
  if (!a) return blank();
  const tall = size.width / size.height < TALL;
  const x = p.x * size.width;
  const y = (tall && p.tallY >= 0 ? p.tallY : p.y) * size.height;
  const place = (k: Kept): [number, number] => [
    Math.round(p.align === 'left' ? x - k.pad : p.align === 'right' ? x - k.w + k.pad : x - k.w / 2),
    Math.round(p.anchor === 'top' ? y - k.pad : y - k.h / 2),
  ];
  const cs = colorSources(ctx as never, ['color', 'outlineColor']);
  return ctx.gpu.pass({
    label: 'text-title',
    size,
    textures: { ta: a.image, ...cs.textures },
    uniforms: { ...cs.uniforms, asize: [a.w, a.h], aorigin: place(a), alpha: fade.alpha, outline: Math.max(0, p.outline), rings: Math.max(1, Math.min(8, Math.ceil(p.outline))) },
    wgsl: cs.wgsl + /* wgsl */ `
fn cov_a(q: vec2f) -> vec4f {
  if (q.x < 0.0 || q.y < 0.0 || q.x > u.asize.x || q.y > u.asize.y) { return vec4f(0.0); }
  return textureSampleLevel(ta, smp, q / u.asize, 0.0);
}
fn both(px: vec2f) -> vec4f {
  return cov_a(px - u.aorigin) * u.alpha;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let g = both(px);
  let c = color_at(uv);
  let ta_ = g.a * c.a;
  var out = vec4f(g.rgb * c.rgb * c.a, ta_);
  if (u.outline > 0.0) {
    var o = g.a;
    for (var k = 1; k <= 8; k++) {
      if (f32(k) > u.rings) { break; }
      let r = u.outline * f32(k) / u.rings;
      for (var i = 0; i < 24; i++) {
        let a = f32(i) * (TAU / 24.0);
        o = max(o, both(px + r * vec2f(cos(a), sin(a))).a);
      }
    }
    let oc = outlineColor_at(uv);
    let oa = o * oc.a;
    out = out + vec4f(oc.rgb * oa, oa) * (1.0 - ta_);
  }
  return out;
}`,
  });
}
