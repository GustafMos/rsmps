import { defineNode } from '../../define';
import { rgba } from '../../lib/gen-common';
import { sceneToFrame } from '../../lib/path';
import { MAX_GPU_POINTS, pointsTexture, thin } from '../../lib/path-gpu';
import { buildTextStrip, textStart } from '../../lib/path-text';
import type { PathValue } from '../../types';
import { wiredColors } from '../../lib/color-source';
import { rateClock, rateText } from '../../lib/rate-clock';

const SIDES = [
  { value: 'above', label: 'Above the line' },
  { value: 'on', label: 'Centered on the line' },
  { value: 'below', label: 'Below the line' },
];

/**
 * Text on Path: the letters follow the curve of a Path drawn on the picture. The text is one straight strip (lib/path-text.ts); the shader
 * finds, for every pixel, the nearest bit of the path (how far along it, how far to its side) and reads the strip there, so the letters bend
 * with the curve and stay upright against it. Text longer than an open path carries on straight past its end.
 */
export default defineNode({
  id: 'text-path',
  title: 'Text on Path',
  category: 'curve',
  description: 'Writes text along a curve you drew with Draw Path. The letters follow the bends and stay upright against the line. Slide the text along the path, or let it scroll round a loop. Needs the app to draw fonts.',
  keywords: ['text on path', 'type on a path', 'curved text', 'text along', 'arc', 'circle text', 'wavy text', 'baseline', 'ticker', 'marquee', 'scroll', 'curve', 'path', 'type', 'caption', 'words', 'font', 'letters'],
  guide: {
    does: 'Writes your text along a curve: each letter turns to follow the line. It draws on a transparent picture, ready to put over your footage.',
    steps: [
      'Wire a Path into Path (from Draw Path: draw a curve on the picture first). The text appears along it. Wire the Image output over your picture, for instance into a Merge, to see it there.',
      'Type your words in Text, pick a Font and a Size, and choose a Color. Spacing opens or closes the gaps between letters.',
      'Pick Above, Centered or Below the line. The letters read in the direction the path was drawn: draw it the other way round to flip the text.',
      'Slide moves the text along the path. Laps per loop makes it scroll round by itself (on a closed loop it keeps going round).',
    ],
    needs: [{ input: 'path', hint: 'Wire a path into Path (from Draw Path).' }],
    seeAlso: ['draw-path', 'text', 'merge'],
  },
  inputs: {
    path: { type: 'path', label: 'Path', required: true },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  defaultPins: ['offset'],
  params: {
    text: { type: 'string', default: 'Text along a curve', label: 'Text' },
    font: { type: 'string', kind: 'font', default: 'sans-serif', label: 'Font', hint: 'Pick a font, or type the name of any font installed on this computer.' },
    fontSize: { type: 'number', default: 90, min: 4, max: 800, softMax: 300, unit: 'px', label: 'Size' },
    color: { type: 'color', perPixel: 'new', default: [1, 1, 1, 1], label: 'Color' },
    spacing: { type: 'number', default: 0, min: -20, max: 200, softMax: 40, step: 0.5, unit: 'px', label: 'Letter spacing', hint: 'Extra gap between letters. Negative squeezes them together.' },
    side: { type: 'enum', default: 'above', options: SIDES, label: 'Sits', hint: 'Which side of the line the letters stand on.' },
    offset: { type: 'number', default: 0, min: 0, max: 1, step: 0.001, label: 'Slide', hint: 'Moves the text along the path. On a loop, 1 = once round. On a line, 0 = starts at the beginning, 1 = ends at the end. Wire a number to animate it.' },
    laps: { type: 'number', default: 0, min: 0, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Laps', aka: ['Laps per loop'], hint: 'The text travels along the path by itself, this many times per loop (whole numbers: the loop closes exactly) or per second. 0 = it stays put. A line goes there and back.' },
    weight: { type: 'number', default: 700, min: 100, max: 900, step: 100, integer: true, label: 'Weight', advanced: true, hint: '400 = regular, 700 = bold.' },
    italic: { type: 'bool', default: false, label: 'Italic', advanced: true },
  },
  summary: (p, wired) => {
    if (!wired?.has('path')) return 'Wire a path into Path';
    const t = p.text.trim();
    return `“${t.length > 22 ? `${t.slice(0, 22)}…` : t}” · ${p.side === 'on' ? 'on the line' : `${p.side} the line`}${p.laps > 0 ? ` · scrolls ${rateText(p, 'laps', (v) => `${v}x per loop`)}` : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const path = ctx.in.path as PathValue;
    const size = ctx.in.size ?? ctx.canvas;
    const blank = () => ctx.gpu.pass({ label: 'text-path-blank', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' });
    if (!p.text.trim() || !ctx.host.rasterizeText || path.pts.length < 2 || path.length <= 0) return { image: blank() };
    const strip = buildTextStrip((s) => ctx.host.rasterizeText!(s), { text: p.text, font: p.font, sizePx: Math.max(1, p.fontSize), weight: p.weight, italic: p.italic, spacing: p.spacing });
    if (!strip) return { image: blank() };

    // the path on the picture, in pixels, and how far along it each point is
    const frame: [number, number][] = path.frame && path.frame.length === path.pts.length ? path.frame : path.pts.map((q) => sceneToFrame(q));
    const pts = thin(frame, Math.min(MAX_GPU_POINTS, 512));
    const px = pts.map((q) => [q[0] * size.width, q[1] * size.height]);
    const cum: [number, number][] = [[0, 0]];
    const segs = path.closed ? px.length : px.length - 1;
    for (let i = 0; i < segs; i++) {
      const a = px[i];
      const b = px[(i + 1) % px.length];
      cum.push([cum[i][0] + Math.hypot(b[0] - a[0], b[1] - a[1]), 0]);
    }
    const pathLen = cum[segs][0];
    if (pathLen <= 0) return { image: blank() };
    const travel = p.laps > 0 ? rateClock(ctx.time, p, 'laps') : null;
    const startS = textStart({ offset: p.offset, laps: travel?.cycles ?? 0, phase: travel?.phase ?? 0, closed: path.closed, pathLen, textLen: strip.length });
    const fs = Math.max(1, p.fontSize);
    // the row of the strip that stands on the path: the letters' baseline sits a little off the line (above), centred (on) or hangs below it
    const base = strip.height / 2 + (p.side === 'above' ? 0.2 * fs : p.side === 'below' ? -0.58 * fs : 0);
    const c = rgba(p.color);
    const tex = ctx.gpu.upload(strip.data, strip.width, strip.height, size.unit ?? 1, true);
    const cs = wiredColors(ctx, ['color']);
    const ink = cs.at('color', 'u.c');
    const image = ctx.gpu.pass({
      label: 'text-path',
      size,
      textures: { pathPts: pointsTexture(ctx.gpu, pts), cum: pointsTexture(ctx.gpu, cum), tx: tex, ...cs.textures },
      uniforms: { n: pts.length, closed: path.closed, total: pathLen, startS, stripSize: [strip.width, strip.height], pad: strip.pad, base, reach: strip.height * 1.2, c },
      wgsl:
        cs.wgsl +
        /* wgsl */ `
fn pathPt(i: i32) -> vec2f {
  let t = textureLoad(pathPts, vec2i(i, 0), 0);
  return (t.xy + t.zw) * u.size;
}
fn cumAt(i: i32) -> f32 {
  let t = textureLoad(cum, vec2i(i, 0), 0);
  return t.x + t.z;
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let n = i32(u.n);
  let closed = u.closed > 0.5;
  let segs = select(n - 1, n, closed);
  var best = 1e20;
  var s = 0.0;
  var du = 0.0;
  for (var i = 0; i < segs; i++) {
    let a = pathPt(i);
    let b = pathPt((i + 1) % n);
    let e = b - a;
    let l2 = max(dot(e, e), 1e-9);
    let w = px - a;
    var h = dot(w, e) / l2;
    // an open path carries straight on past its two ends, so long text does not stop short
    let lo = select(0.0, -1e6, !closed && i == 0);
    let hi = select(1.0, 1e6, !closed && i == segs - 1);
    h = clamp(h, lo, hi);
    let q = a + e * h;
    let d = length(px - q);
    if (d < best) {
      best = d;
      let len = sqrt(l2);
      s = cumAt(i) + h * len;
      let tg = e / len;
      du = dot(px - q, vec2f(tg.y, -tg.x));
    }
  }
  if (best > u.reach) { return vec4f(0.0); }
  var sp = s - u.startS;
  if (closed) { sp = sp - u.total * floor(sp / u.total); }
  let tu = sp + u.pad;
  let ty = u.base - du;
  if (tu < 0.0 || ty < 0.0 || tu > u.stripSize.x || ty > u.stripSize.y) { return vec4f(0.0); }
  let g = textureSampleLevel(tx, smp, vec2f(tu, ty) / u.stripSize, 0.0);
  let lc = ${ink};
  return vec4f(g.rgb * lc.rgb * lc.a, g.a * lc.a);
}`,
    });
    return { image };
  },
});
