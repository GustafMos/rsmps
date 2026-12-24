/**
 * The title painted into a room: one or two big lines with a solid or glowing shadow and a second line on a dark pill below.
 * Text comes as white bitmaps from the host; everything else is plain arithmetic on them. Pure.
 */
import type { TextSpec } from '../../types';
import type { V3 } from './geo';

export interface Bitmap {
  data: Uint8ClampedArray;
  width: number;
  height: number;
}
export type Raster = (spec: TextSpec) => Bitmap | null;

export interface TitleSpec {
  text: string;
  second: string;
  color: V3;
  shadow: V3;
  glow: boolean;
  font: string;
  secondFont: string;
  weight: number;
}

const W = 1024;
const padOf = (size: number) => Math.ceil(size * 0.15) + 2;
const spec = (text: string, font: string, sizePx: number, weight: number): TextSpec => ({ text, font, sizePx, weight, italic: false, align: 'center', lineHeight: 1, maxWidthPx: 0 });

/** Premultiplied RGBA, `maxW` x `maxH` = the room units the title may take. Null when there is nothing to write. */
export function paintTitle(raster: Raster, t: TitleSpec, maxW: number, maxH: number): Bitmap | null {
  const title = t.text.trim();
  if (!title) return null;
  const width = (s: string) => {
    const b = raster(spec(s, t.font, 100, t.weight));
    return b ? Math.max(1, b.width - 2 * padOf(100)) / 100 : 0;
  };
  const measure = (lines: string[]) => {
    const size = Math.min(200, 940 / Math.max(0.01, ...lines.map(width)));
    const tall = lines.length * size * 1.18 + 130;
    return { lines, size, glyph: size * Math.min(maxW / W, maxH / tall) };
  };
  let best = measure(title.split('\n').slice(0, 3));
  if (!title.includes('\n')) {
    const words = title.split(/\s+/);
    for (let i = 1; i < words.length; i++) {
      const m = measure([words.slice(0, i).join(' '), words.slice(i).join(' ')]);
      if (m.glyph > best.glyph * (best.lines.length > 1 ? 1 : 1.1)) best = m;
    }
  }
  const { lines, size } = best;
  const sub = t.second.trim();
  let subPx = 46;
  let subW = 0;
  if (sub) {
    const b = raster(spec(sub, t.secondFont, subPx, 600));
    subW = b ? b.width - 2 * padOf(subPx) : 0;
    if (subW > 900) {
      subPx *= 900 / subW;
      subW = 900;
    }
  }
  const height = Math.ceil(lines.length * size * 1.18 + (sub ? subPx * 2.3 : 0) + 24);
  const out = new Uint8ClampedArray(W * height * 4);
  /** Lay `b`'s alpha, centred on (cx, cy), in one colour over what is there. */
  const stamp = (b: Bitmap, cx: number, cy: number, c: V3, alpha = 1) => {
    const x0 = Math.round(cx - b.width / 2);
    const y0 = Math.round(cy - b.height / 2);
    for (let y = Math.max(0, -y0); y < b.height && y + y0 < height; y++) {
      for (let x = Math.max(0, -x0); x < b.width && x + x0 < W; x++) {
        const a = (b.data[(y * b.width + x) * 4 + 3] / 255) * alpha;
        if (a <= 0) continue;
        const i = ((y + y0) * W + x + x0) * 4;
        const keep = 1 - a;
        out[i] = c[0] * 255 * a + out[i] * keep;
        out[i + 1] = c[1] * 255 * a + out[i + 1] * keep;
        out[i + 2] = c[2] * 255 * a + out[i + 2] * keep;
        out[i + 3] = 255 * a + out[i + 3] * keep;
      }
    }
  };
  lines.forEach((line, i) => {
    const b = raster(spec(line, t.font, size, t.weight));
    if (!b) return;
    const y = size * 0.66 + i * size * 1.18;
    if (t.glow) {
      const soft = blurred(b, 34);
      stamp(soft, W / 2, y, t.shadow);
      stamp(soft, W / 2, y, t.shadow);
      stamp(b, W / 2, y, t.shadow);
    } else {
      const depth = Math.max(5, (size * 0.09) | 0);
      for (let k = depth; k > 0; k--) stamp(b, W / 2 + k * 0.7, y + k, t.shadow);
    }
    stamp(b, W / 2, y, t.color);
  });
  if (sub) {
    const b = raster(spec(sub, t.secondFont, subPx, 600));
    const y = lines.length * size * 1.18 + subPx * 1.25 + 6;
    const half = (subW + subPx * 1.3) / 2;
    const r = subPx * 0.95;
    for (let py = Math.max(0, Math.floor(y - r)); py < Math.min(height, Math.ceil(y + r)); py++) {
      for (let px = Math.floor(W / 2 - half); px < Math.ceil(W / 2 + half); px++) {
        const dx = Math.max(0, Math.abs(px + 0.5 - W / 2) - (half - r));
        const a = Math.min(1, Math.max(0, r - Math.hypot(dx, py + 0.5 - y) + 0.5));
        if (a <= 0) continue;
        const i = (py * W + px) * 4;
        out.set([16 * a + out[i] * (1 - a), 12 * a + out[i + 1] * (1 - a), 16 * a + out[i + 2] * (1 - a), 255 * a + out[i + 3] * (1 - a)], i);
      }
    }
    if (b) stamp(b, W / 2, y + 2, [1, 1, 1]);
  }
  return { data: out, width: W, height };
}

/** The alpha of `b` spread about `radius` pixels (three box blurs), in a bitmap with room for it. */
export function blurred(b: Bitmap, radius: number): Bitmap {
  const pad = radius;
  const w = b.width + pad * 2;
  const h = b.height + pad * 2;
  let a = new Float32Array(w * h);
  for (let y = 0; y < b.height; y++) for (let x = 0; x < b.width; x++) a[(y + pad) * w + x + pad] = b.data[(y * b.width + x) * 4 + 3];
  const r = Math.max(1, Math.round(radius / 4));
  const pass = (src: Float32Array, step: number, lines: number, length: number, lineStep: number) => {
    const dst = new Float32Array(src.length);
    for (let l = 0; l < lines; l++) {
      const base = l * lineStep;
      let sum = 0;
      for (let i = 0; i < r && i < length; i++) sum += src[base + i * step];
      for (let i = 0; i < length; i++) {
        if (i + r < length) sum += src[base + (i + r) * step];
        if (i - r - 1 >= 0) sum -= src[base + (i - r - 1) * step];
        dst[base + i * step] = sum / (2 * r + 1);
      }
    }
    return dst;
  };
  for (let k = 0; k < 3; k++) a = pass(pass(a, 1, h, w, w), w, w, h, 1);
  const data = new Uint8ClampedArray(w * h * 4);
  for (let i = 0; i < a.length; i++) data[i * 4 + 3] = a[i];
  return { data, width: w, height: h };
}
