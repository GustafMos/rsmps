/**
 * Infinite Zoom with a delay: each past picture has its own short run of layers instead of every pixel choosing between eight pictures for
 * every layer (about 4 times faster in Chrome's software renderer), and empty layers skip their color work. The picture must stay byte for
 * byte the same (old node kept here).
 */
import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { addNode, connect, createGraph } from '../../graph';
import { COPY_COMMON_WGSL, rad } from '../../lib/copy-wgsl';
import { genPaletteTexture } from '../../lib/gen-common';
import { pullSliceFrames, SLICE_GROUP } from '../../lib/time-slices';
import { harness } from '../../testing';
import type { ImageValue } from '../../types';
import zoom, { effectiveDelay, zoomLoop } from './infinite-zoom.node';

const MAX_LEVELS = 64;
const SLOT_NEAREST = Array.from({ length: SLICE_GROUP }, (_, j) => {
  const v = j < 4 ? `u.mv0.${'xyzw'[j]}` : `u.mv1.${'xyzw'[j - 4]}`;
  return `  { let d = abs(${v} - m); if (d < bd) { bd = d; best = ${j}; } }`;
}).join('\n');

const wgsl = (hasInner: boolean, usePal: boolean, delayed: boolean, hasAcc: boolean) => /* wgsl */ `
${COPY_COMMON_WGSL}
fn palAtK(i: i32) -> vec3f { ${usePal ? 'return textureLoad(pal, vec2i(pmodi(i, i32(u.palN + 0.5)), 0), 0).rgb;' : 'return vec3f(1.0);'} }
fn palFlow(x: f32) -> vec3f {
  let i = i32(floor(x));
  return mix(palAtK(i), palAtK(i + 1), smoothstep(0.0, 1.0, fract(x)));
}
fn cmul(a: vec2f, b: vec2f) -> vec2f { return vec2f(a.x * b.x - a.y * b.y, a.x * b.y + a.y * b.x); }
fn cdiv(a: vec2f, b: vec2f) -> vec2f { return cmul(a, vec2f(b.x, -b.y)) / max(dot(b, b), 1e-20); }
/** G(kd) = (q^-kd - 1) / (1 - q): finite for q = 1 (then kd). */
fn gAt(kd: f32, sc: f32) -> vec2f {
  if (length(u.eps) < 0.002) {
    let e = u.eps;
    return vec2f(kd, 0.0) + e * (kd * (kd + 1.0) * 0.5) + cmul(e, e) * (kd * (kd + 1.0) * (kd + 2.0) / 6.0);
  }
  let th = -u.rho * kd;
  return cdiv(sc * vec2f(cos(th), sin(th)) - vec2f(1.0, 0.0), u.eps);
}
${delayed ? `fn sampleSlot(i: i32, uv: vec2f, tpp: f32) -> vec4f {
  switch (i) {
${Array.from({ length: SLICE_GROUP }, (_, k) => `    case ${k}: { return sampleCopy(s${k}, uv, tpp); }`).join('\n')}
    default: { return sampleCopy(s0, uv, tpp); }
  }
}` : ''}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var pp = px;
  if (u.spiral != 0.0) {
    var w = px - u.fixedPt;
    let ang = u.spiral * TAU * log(max(length(w), 0.001)) / u.lnS;
    let cs = cos(ang); let sn = sin(ang);
    w = vec2f(w.x * cs - w.y * sn, w.x * sn + w.y * cs);
    pp = u.fixedPt + w;
  }
  let bq = (pp - u.ctr) - cmul(u.qv, pp - u.hmid);
  var acc = ${hasAcc ? 'textureSampleLevel(acc, smpNearest, uv, 0.0)' : 'vec4f(0.0)'};
  let lv = u.levels;
  let hS = u.srcSize * 0.5;
  // The visible layers are those with depth kd = k - t in (-1, levels + 1): k runs from floor(t) up to levels + 1 + t, so a rising (negative)
  // travel and the deep end of a falling one are drawn too, which is what lets any whole travel close the loop.
  for (var n = 0; n < ${MAX_LEVELS + 4}; n++) {
    let fk = u.k0 + f32(n);
    if (fk > u.kEnd) { break; }
    let kd = fk - u.t;
    var wt = saturate(lv + 1.0 - kd);
    if (kd < 0.0) { wt = wt * smoothstep(0.0, 1.0, saturate((kd + 1.0) / max(u.dissolve, 0.001))); }
    if (wt <= 0.0) { continue; }
    let sc = exp(-kd * u.lnS);
    ${delayed ? `let m = floor(max(kd, 0.0) * u.delayF + 0.5);
    if (m < u.mLo || m >= u.mHi) { continue; }
    var best = 0; var bd = 1e9;
${SLOT_NEAREST}` : ''}
    let pk = pp + cmul(gAt(kd, sc), bq);
    let e = (hS - abs(pk - hS)) / sc;
    let cov = saturate(e.x + 0.5) * saturate(e.y + 0.5);
    if (cov <= 0.0) { continue; }
    let suv = pk / u.srcSize;
    var t = unpremul(${delayed ? 'sampleSlot(best, suv, sc)' : 'sampleCopy(src, suv, sc)'});
    ${hasInner ? 'if (kd > 0.0) { let ti = unpremul(sampleCopy(inner, suv, sc)); t = mix(t, ti, saturate(kd)); }' : ''}
    let idx = select(kd, fk, u.attached > 0.5);
    var rgb = t.rgb;
    if (u.recolor > 0.5) {
      var col = vec3f(1.0);
      ${usePal ? 'col = select(palFlow(idx), palFlow(fk * u.idxStep + u.palDrift * u.ph), u.attached > 0.5);' : ''}
      rgb = select(rgb * col, col, u.recolor > 1.5);
    }
    rgb = hueShift(rgb, select(u.hueStep * kd, u.hueTurns * fk + u.hueDrift * u.ph, u.attached > 0.5));
    let a = t.a * cov * wt * pow(max(1.0 - u.fade, 0.0), max(kd, 0.0));
    let layer = vec4f(clamp(rgb, vec3f(0.0), vec3f(1.0)) * a, a);
    acc = acc + layer * (1.0 - acc.a);
    if (acc.a > 0.996) { break; }
  }
  return acc;
}`;

const reference = defineNode({
  ...zoom,
  id: 'infinite-zoom-reference',
  async render(ctx) {
    const p = ctx.params;
    const src = ctx.in.image;
    const inner = ctx.in.inner;
    const S: [number, number] = [src.width, src.height];
    const sigma = Math.min(1, Math.max(0.02, p.scale));
    const rho = rad(p.rotatePerLevel);
    const q: [number, number] = [sigma * Math.cos(rho), sigma * Math.sin(rho)];
    const h: [number, number] = [S[0] / 2, S[1] / 2];
    const c: [number, number] = [p.centre[0] * S[0], p.centre[1] * S[1]];
    // eps = 1 - q. The fixed point f = (c - q h) / eps is only needed by the twist, which is ignored when the copies are nearly the same size.
    const eps: [number, number] = [1 - q[0], -q[1]];
    const dd = eps[0] * eps[0] + eps[1] * eps[1];
    const num: [number, number] = [c[0] - (q[0] * h[0] - q[1] * h[1]), c[1] - (q[0] * h[1] + q[1] * h[0])];
    const fixedPt: [number, number] = dd > 1e-12 ? [(num[0] * eps[0] + num[1] * eps[1]) / dd, (num[1] * eps[0] - num[0] * eps[1]) / dd] : [0, 0];
    const lnS = Math.log(sigma);
    const fade01 = (x: number) => {
      const u = Math.min(1, Math.max(0, (x - 0.01) / 0.03));
      return u * u * (3 - 2 * u);
    };
    const spiral = p.spiral * fade01(Math.abs(lnS));
    const usePal = p.recolor !== 'off';
    const pal = usePal ? genPaletteTexture(ctx.gpu, p.palette as [number, number, number][]) : null;
    const z = p.speed !== 0 ? zoomLoop(p, { loop: ctx.time.loop }) : zoomLoop(p, undefined);
    const phase = p.speed !== 0 ? ctx.time.phase : 0;
    const t = z.travel !== 0 ? z.travel * phase : 0;
    const k0 = z.loop ? Math.floor(t) - 1 : 0;
    const kEnd = z.loop ? p.levels + 1 + t : p.levels + 1;
    const base = {
      srcSize: S,
      fixedPt,
      lnS,
      rho,
      qv: q,
      eps,
      ctr: c,
      hmid: h,
      t,
      // Loop on: draw every visible depth (also the deep end of a falling travel and the outer layers of a rising one), which is what lets
      // the last frame be followed by the first. Loop off keeps the original range.
      k0,
      kEnd,
      levels: p.levels,
      spiral,
      dissolve: p.dissolve,
      fade: p.fade,
      recolor: p.recolor === 'fill' ? 2 : p.recolor === 'multiply' ? 1 : 0,
      palN: pal ? pal.count : 1,
      attached: p.attached,
      hueStep: p.hueStep / 360,
      hueTurns: z.hueTurns,
      hueDrift: z.hueDrift,
      idxStep: z.idxStep,
      palDrift: z.palDrift,
      ph: phase,
      smoothTex: p.filter === 'smooth',
    };
    const delay = effectiveDelay(p.delay, p.levels);
    if (delay === 0) {
      const image = ctx.gpu.pass({
        label: 'infinite-zoom',
        size: src,
        textures: { src, inner: inner ?? null, pal: pal ? pal.texture : null },
        uniforms: base,
        wgsl: wgsl(!!inner, usePal, false, false),
      });
      return { image };
    }
    // Which past frames are needed: the distinct m = round(depth * delay) over the layers that can be seen.
    const need = new Set<number>([0]);
    for (let n = 0; n < MAX_LEVELS + 4; n++) {
      const fk = k0 + n;
      if (fk > kEnd) break;
      const kd = fk - t;
      if (p.levels + 1 - kd <= 0 || kd <= -1) continue;
      need.add(Math.floor(Math.max(kd, 0) * delay + 0.5));
    }
    const ms = [...need].sort((a, b) => a - b);
    const frames = await pullSliceFrames(ctx as never, 'image', ms.map((m) => -m));
    const groups = Math.ceil(ms.length / SLICE_GROUP);
    let acc: ImageValue | null = null;
    for (let g = 0; g < groups; g++) {
      const cnt = Math.min(SLICE_GROUP, ms.length - g * SLICE_GROUP);
      const textures: Parameters<typeof ctx.gpu.pass>[0]['textures'] = { acc, inner: inner ?? null, pal: pal ? pal.texture : null };
      const mv = new Array<number>(SLICE_GROUP).fill(1e6);
      for (let j = 0; j < SLICE_GROUP; j++) {
        const idx = g * SLICE_GROUP + Math.min(j, cnt - 1);
        textures[`s${j}`] = frames[idx];
        if (j < cnt) mv[j] = ms[idx];
      }
      const last = g === groups - 1;
      const next: ImageValue = ctx.gpu.pass({
        label: 'infinite-zoom',
        size: src,
        format: last ? undefined : 'rgba16float',
        textures,
        uniforms: {
          ...base,
          delayF: delay,
          mLo: g === 0 ? -1e9 : ms[g * SLICE_GROUP],
          mHi: last ? 1e9 : ms[(g + 1) * SLICE_GROUP],
          mv0: mv.slice(0, 4),
          mv1: mv.slice(4),
        },
        wgsl: wgsl(!!inner, usePal, true, !!acc),
      });
      if (acc) ctx.gpu.recycle(acc);
      acc = next;
    }
    return { image: acc as ImageValue };
  },
} as typeof zoom);

/** A thin glowing line that moves every frame on a see-through background, like an Oscilloscope. */
const line = defineNode({
  id: 'zoom-test-line',
  title: 'line',
  category: 'input',
  description: 'test source',
  inputs: {},
  outputs: { image: { type: 'image' } },
  params: {},
  render(ctx) {
    return {
      image: ctx.gpu.pass({
        size: ctx.canvas,
        uniforms: { f: ctx.time.frame },
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let d = abs(uv.y - 0.5 - 0.2 * sin(uv.x * 20.0 + u.f * 0.4)) * u.size.y;
  let a = max(1.0 - smoothstep(1.0, 3.0, d), 0.8 * exp(-d / 7.0) * step(d, 40.0));
  return vec4f(vec3f(0.3, 0.6, 1.0) * a, a);
}`,
      }),
    };
  },
});

const WATERFALL = { scale: 0.92, centre: [0.5, 0.465], levels: 16, delay: 2, fade: 0.05, hueStep: 4, dissolve: 0.05 };
const CASES: Record<string, Record<string, unknown>> = {
  'the Scope Waterfall': WATERFALL,
  'no delay': { ...WATERFALL, delay: 0 },
  falling: { ...WATERFALL, speed: 1, scale: 0.7 },
  rising: { ...WATERFALL, speed: -2, delay: 3 },
  'spiral with a palette': { ...WATERFALL, recolor: 'multiply', hueStep: 0, spiral: 0.3 },
  'turned, smooth, 30 levels': { ...WATERFALL, rotatePerLevel: 9, filter: 'smooth', levels: 30, delay: 1 },
};

describe('infinite-zoom: cheaper, same picture', () => {
  for (const [name, params] of Object.entries(CASES)) {
    it(name, async () => {
      const t = await harness([line, reference]);
      const draw = async (type: string, seconds: number) => {
        const g = createGraph('zoom-equal');
        g.project = { ...g.project, fps: 24, duration: 4, loop: true, width: 192, height: 108 };
        const s = addNode(g, t.registry, 'zoom-test-line');
        const n = addNode(s.graph, t.registry, type, { x: 0, y: 0 }, params);
        const wired = connect(n.graph, t.registry, { node: s.node.id, port: 'image' }, { node: n.node.id, port: 'image' });
        return t.pixels((await t.evalGraph(wired, n.node.id, { seconds })) as never);
      };
      for (const frame of [0, 50, 95]) {
        const a = await draw('infinite-zoom-reference', frame / 24);
        const b = await draw('infinite-zoom', frame / 24);
        let off = 0;
        let lit = 0;
        for (let y = 0; y < 108; y++) for (let x = 0; x < 192; x++) {
          const p = a.at(x, y);
          const q = b.at(x, y);
          if (p[3]) lit++;
          for (let k = 0; k < 4; k++) if (p[k] !== q[k]) off++;
        }
        expect(lit).toBeGreaterThan(500);
        expect(off).toBe(0);
      }
    });
  }
});
