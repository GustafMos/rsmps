import { defineNode } from '../../define';
import { capDt } from '../../lib/horde';
import type { CrowdValue } from '../../types';
import { clamp } from '../../lib/num';
import { wiredColors } from '../../lib/color-source';

interface ViewState {
  px: number;
  py: number;
  /** Which way the hero faces, in radians. */
  face: number;
  /** Where the hero was: flat x, y pairs, oldest first. The neon trail. */
  trail: number[];
  drain: number;
}

const CELL = 2; // world steps per grid cell
const SLOTS = 8; // things kept per cell
const TRAIL_MAX = 14;
const FX_W = 64;

/**
 * Draw Arena: the whole top-down picture, centred on the hero: a dark glowing ground, the enemies, gems, the weapon and the hero.
 * The enemies and gems are sorted into a coarse grid on the CPU and uploaded as one small float texture, so a pixel only looks at the nine
 * cells around it (a few dozen things) however big the crowd is. The weapon and the trail ride in a second tiny texture.
 */
export default defineNode({
  id: 'arena-view',
  title: 'Draw Arena',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'Draws the top-down game: a dark glowing field that scrolls under your hero, the enemies, the gems, your weapon and the hero with a neon trail. It follows the hero. Needs nothing behind it: its picture is complete.',
  guide: {
    does: 'Shows your whole survival game on the screen.',
    steps: [
      'Wire the Walker\'s Position into Hero, the Horde\'s Enemies into Enemies, a Gem Drops\' Gems into Gems and an Auto Attack\'s Shots into Weapon.',
      'Wire a Health\'s Left (0..1) into Health to show the bar under the hero. The picture turns grey at 0.',
      'Merge a Score Text over it for the numbers. Raise Zoom to see more of the field.',
    ],
    needs: [{ input: 'hero', hint: 'Wire the Walker\'s Position: the picture follows it.' }],
    seeAlso: ['arena-walker', 'horde', 'auto-attack', 'gem-drops', 'health'],
  },
  keywords: ['arena', 'draw', 'view', 'top', 'down', 'survivor', 'horde', 'game', 'camera', 'enemies', 'neon'],
  inputs: {
    hero: { type: 'vector', label: 'Hero', hint: 'The Walker\'s Position. The picture follows it.' },
    enemies: { type: 'crowd', label: 'Enemies', hint: 'The Horde\'s Enemies.' },
    gems: { type: 'crowd', label: 'Gems', hint: 'A Gem Drops\' Gems.' },
    weapon: { type: 'crowd', label: 'Weapon', hint: 'An Auto Attack\'s Shots: the blades, shots or ring.' },
    health: { type: 'number', label: 'Health', hint: 'A Health\'s Left (0..1): a bar under the hero. At 0 the picture goes grey.' },
  },
  outputs: { image: { type: 'image', label: 'Image', hint: 'The whole game picture.' } },
  params: {
    zoom: { type: 'number', default: 14, min: 6, max: 40, step: 1, label: 'Zoom', hint: 'How many steps fit across the shorter side of the screen. Higher shows more of the field.' },
    heroColor: { type: 'color', perPixel: 'new', default: [0.3, 0.95, 1, 1], label: 'Hero color' },
    groundColor: { type: 'color', perPixel: 'new', default: [0.04, 0.03, 0.13, 1], label: 'Ground color', hint: 'The dark color of the field.' },
    trail: { type: 'bool', default: true, label: 'Neon trail', hint: 'A glowing trail behind the hero.' },
  },
  summary: (_p, wired) => {
    if (!wired?.has('hero')) return 'no hero yet: wire the Walker\'s Position';
    const miss = ['enemies', 'weapon', 'gems'].filter((k) => !wired.has(k)).map((k) => (k === 'enemies' ? 'Enemies' : k === 'weapon' ? 'Weapon' : 'Gems'));
    return miss.length ? `follows the hero · not drawn yet: ${miss.join(', ')}` : 'follows the hero';
  },
  render(ctx) {
    const p = ctx.params;
    const size = ctx.canvas;
    const hero = ctx.in.hero;
    const hx = hero ? hero[0] : 0;
    const hy = hero ? hero[1] : 0;
    const arena = hero ? hero[2] : 0;
    const last = ctx.lastState<ViewState>();
    const ls = last && Array.isArray(last.state.trail) ? last.state : null;
    const dt = last ? capDt((ctx.time.frame - last.frame) / ctx.time.fps) : 0;

    // facing and trail from how the hero moved
    const st: ViewState = { px: hx, py: hy, face: ls?.face ?? Math.PI / 2, trail: ls ? ls.trail.slice() : [], drain: ls?.drain ?? 0 };
    if (ls) {
      const mx = hx - ls.px;
      const my = hy - ls.py;
      if (Math.hypot(mx, my) > 0.002 && dt > 0) st.face = Math.atan2(my, mx);
      const n = st.trail.length;
      const lx = n ? st.trail[n - 2] : ls.px;
      const ly = n ? st.trail[n - 1] : ls.py;
      if (Math.hypot(hx - lx, hy - ly) > 0.3 && Math.hypot(mx, my) < 3) {
        st.trail.push(hx, hy);
        if (st.trail.length > TRAIL_MAX * 2) st.trail.splice(0, 2);
      } else if (Math.hypot(mx, my) < 0.002 && st.trail.length) {
        st.drain += dt;
        if (st.drain > 0.06) {
          st.drain = 0;
          st.trail.splice(0, 2);
        }
      }
      if (Math.hypot(mx, my) > 3) st.trail = [];
    }

    const asp = size.width / Math.max(1, size.height);
    const viewW = asp >= 1 ? p.zoom * asp : p.zoom;
    const viewH = asp >= 1 ? p.zoom : p.zoom / asp;
    // sort the things into the grid around the view
    const ox = Math.floor((hx - viewW / 2) / CELL) * CELL - CELL;
    const oy = Math.floor((hy - viewH / 2) / CELL) * CELL - CELL;
    const nx = clamp(Math.ceil(viewW / CELL) + 3, 4, 64);
    const ny = clamp(Math.ceil(viewH / CELL) + 3, 4, 64);
    const grid = new Float32Array(nx * SLOTS * ny * 4);
    const fill = new Uint8Array(nx * ny);
    const put = (c: CrowdValue | null | undefined, code: (i: number) => number, aux: (i: number) => number): void => {
      if (!c) return;
      for (let i = 0; i < c.n; i++) {
        const cx = Math.floor((c.x[i] - ox) / CELL);
        const cy = Math.floor((c.y[i] - oy) / CELL);
        if (cx < 0 || cy < 0 || cx >= nx || cy >= ny) continue;
        const f = fill[cy * nx + cx];
        if (f >= SLOTS) continue;
        fill[cy * nx + cx] = f + 1;
        const o = ((cy * nx + cx) * SLOTS + f) * 4;
        grid[o] = c.x[i] - (ox + cx * CELL);
        grid[o + 1] = c.y[i] - (oy + cy * CELL);
        grid[o + 2] = code(i);
        grid[o + 3] = aux(i);
      }
    };
    const en = ctx.in.enemies;
    const gm = ctx.in.gems;
    put(gm, (i) => 4 + clamp(Math.round(gm!.v[i]) - 1, 0, 2), (i) => gm!.id[i] % 16);
    put(en, (i) => 1 + clamp(en!.k[i] | 0, 0, 2), (i) => (en!.id[i] % 16) + clamp(en!.v[i], 0, 0.99));

    // weapon and trail, relative to the view centre (small numbers keep half floats precise)
    const fx = new Float32Array(FX_W * 4);
    let fi = 0;
    const add = (a: number, b: number, c: number, d: number): void => {
      if (fi >= FX_W) return;
      fx[fi * 4] = a;
      fx[fi * 4 + 1] = b;
      fx[fi * 4 + 2] = c;
      fx[fi * 4 + 3] = d;
      fi++;
    };
    if (p.trail) {
      const m = st.trail.length / 2;
      for (let i = 0; i < m; i++) add(st.trail[i * 2] - hx, st.trail[i * 2 + 1] - hy, (i + 1) / (m + 1), 1);
    }
    const w = ctx.in.weapon as CrowdValue | undefined;
    if (w) {
      for (let i = 0; i < w.n; i++) {
        const life = w.id[i] / 1000;
        if (w.k[i] === 0) add(w.x[i] - hx, w.y[i] - hy, w.v[i], 2);
        else if (w.k[i] === 1) add(w.x[i] - hx, w.y[i] - hy, clamp(life, 0, 1), 3);
        else add(w.x[i] - hx, w.y[i] - hy, w.v[i], 4 + clamp(life, 0, 0.98));
      }
    }
    const gridTex = ctx.gpu.dataTexture(grid, nx * SLOTS, ny);
    const fxTex = ctx.gpu.dataTexture(fx, FX_W, 1);
    const hasHealth = ctx.in.health != null;
    const left = clamp(ctx.in.health ?? 1, 0, 1);

    // pictures wired into the two colors are read pixel by pixel
    const cs = wiredColors(ctx, ['heroColor', 'groundColor']);
    const painted = Object.keys(cs.textures).length > 0;
    const heroInk = cs.at('heroColor', 'u.heroCol', 'gUv');
    const groundInk = cs.at('groundColor', 'u.groundCol', 'gUv');
    const image = ctx.gpu.pass({
      label: 'arena-view',
      size,
      textures: { grid: gridTex, fxl: fxTex, ...cs.textures },
      uniforms: {
        cam: [hx, hy],
        view: [viewW, viewH],
        origin: [ox, oy],
        cells: [nx, ny],
        t: ctx.time.seconds,
        face: st.face,
        arena,
        heroCol: p.heroColor,
        groundCol: p.groundColor,
        nfx: fi,
        health: [hasHealth ? 1 : 0, left],
      },
      wgsl:
        (painted ? `\nvar<private> gUv: vec2f;${cs.wgsl}` : '') +
        /* wgsl */ `
fn hh(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn vn(p: vec2f) -> f32 {
  let i = floor(p); let f = fract(p);
  let s = f * f * (3.0 - 2.0 * f);
  return mix(mix(hh(i), hh(i + vec2f(1.0, 0.0)), s.x), mix(hh(i + vec2f(0.0, 1.0)), hh(i + vec2f(1.0, 1.0)), s.x), s.y);
}
fn rot(p: vec2f, a: f32) -> vec2f { let c = cos(a); let s = sin(a); return vec2f(p.x * c - p.y * s, p.x * s + p.y * c); }
fn sdSeg(p: vec2f, a: vec2f, b: vec2f) -> vec2f {
  let pa = p - a; let ba = b - a;
  let h = clamp(dot(pa, ba) / max(dot(ba, ba), 0.0001), 0.0, 1.0);
  return vec2f(length(pa - ba * h), h);
}
// triangle with its tip at +x (r = size)
fn sdTri(q: vec2f, r: f32) -> f32 {
  let n = vec2f(0.364, 0.931);
  let side = dot(vec2f(q.x, abs(q.y)) - vec2f(1.4 * r, 0.0), n);
  return max(side, -q.x - 0.9 * r);
}

fn ground(w: vec2f, lit0: f32) -> vec3f {
  var c = ${groundInk}.rgb;
  let n = vn(w * 0.8) * 0.6 + vn(w * 2.1 + 7.0) * 0.4;
  c = c * (0.7 + 0.7 * n);
  // glowing cracks
  let ridge = 1.0 - abs(vn(w * 0.32 + 3.0) * 2.0 - 1.0);
  let crack = pow(ridge, 9.0);
  c += vec3f(0.55, 0.12, 0.75) * crack * 0.26;
  let ridge2 = 1.0 - abs(vn(w * 0.55 + 11.0) * 2.0 - 1.0);
  c += vec3f(0.08, 0.5, 0.7) * pow(ridge2, 12.0) * 0.16;
  // tile lines every 3 steps, brighter every 12, dots on the crossings
  let g = abs(fract(w / 3.0 - 0.5) - 0.5) * 3.0;
  c += vec3f(0.2, 0.35, 0.8) * (1.0 - smoothstep(0.0, 0.045, min(g.x, g.y))) * 0.11;
  let g4 = abs(fract(w / 12.0 - 0.5) - 0.5) * 12.0;
  c += vec3f(0.5, 0.35, 0.95) * (1.0 - smoothstep(0.0, 0.07, min(g4.x, g4.y))) * 0.22;
  let dotd = length(g);
  c += vec3f(0.4, 0.8, 1.0) * (1.0 - smoothstep(0.05, 0.16, dotd)) * 0.3;
  // a rune here and there
  let rc = floor(w / 7.0);
  let rh = hh(rc + 4.0);
  if (rh > 0.8) {
    let rp = fract(w / 7.0) - 0.5 + (vec2f(hh(rc), hh(rc + 9.0)) - 0.5) * 0.3;
    let rr = length(rp);
    let ring = (1.0 - smoothstep(0.0, 0.025, abs(rr - 0.16))) + (1.0 - smoothstep(0.0, 0.02, min(abs(rp.x), abs(rp.y)))) * step(rr, 0.1);
    let pulse = 0.6 + 0.4 * sin(u.t * 1.5 + rh * 40.0);
    c += mix(vec3f(0.1, 0.9, 0.8), vec3f(1.0, 0.3, 0.7), step(0.9, rh)) * ring * 0.35 * pulse;
  }
  // the hero's light: brighter close, dim far away (but never black)
  let d = length(w - u.cam);
  c = c * (lit0 + (1.0 - lit0) * exp(-d * d / 90.0));
  // the edge of the field
  if (u.arena > 1.0) {
    let r = length(w);
    let beyond = r - u.arena;
    if (beyond > 0.0) {
      let stripe = step(0.5, fract((w.x + w.y) * 0.5));
      c = mix(c * 0.4, vec3f(0.35, 0.02, 0.18), 0.55 + 0.25 * stripe);
    }
    c += vec3f(1.0, 0.25, 0.75) * exp(-abs(beyond) * 2.2) * (0.55 + 0.25 * sin(u.t * 3.0));
  }
  return c;
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  ${painted ? 'gUv = uv;\n  ' : ''}let v = vec2f((uv.x - 0.5) * u.view.x, -(uv.y - 0.5) * u.view.y);
  let w = u.cam + v;
  var col = ground(w, 0.34);
  var lit = vec3f(0.0);
  var body = vec3f(0.0);
  var bodyA = 0.0;

  // enemies and gems, from the nine grid cells around this pixel
  let cc = vec2i(floor((w - u.origin) / ${CELL}.0));
  let nxy = vec2i(u.cells);
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let cell = cc + vec2i(dx, dy);
      if (cell.x < 0 || cell.y < 0 || cell.x >= nxy.x || cell.y >= nxy.y) { continue; }
      let base = u.origin + vec2f(cell) * ${CELL}.0;
      for (var s = 0; s < ${SLOTS}; s++) {
        let tx = textureLoad(grid, vec2i(cell.x * ${SLOTS} + s, cell.y), 0);
        if (tx.b < 0.5) { break; }
        let pos = base + tx.rg;
        let d = w - pos;
        if (dot(d, d) > 2.8) { continue; }
        let code = i32(tx.b + 0.5);
        if (code <= 3) {
          // an enemy: crawler (diamond), brute (hexagon), dart (arrow); the point of each faces the hero
          let kind = code - 1;
          let seed = floor(tx.a);
          let hpf = clamp(tx.a - seed, 0.0, 1.0);
          let toHero = normalize(u.cam - pos + vec2f(0.0001, 0.0));
          let q = vec2f(dot(d, toHero), dot(d, vec2f(-toHero.y, toHero.x)));
          var rad = 0.45; var sd = 0.0;
          var base_c = vec3f(1.0, 0.18, 0.62);
          if (kind == 0) { rad = 0.45; sd = (abs(q.x) + abs(q.y) * 1.15 - rad * 1.35) * 0.7071; }
          else if (kind == 1) {
            rad = 0.8; let p = abs(q); sd = max(dot(p, vec2f(0.866, 0.5)), p.y) - rad;
            base_c = vec3f(1.0, 0.5, 0.1);
          } else { rad = 0.32; sd = sdTri(q, rad); base_c = vec3f(0.75, 0.35, 1.0); }
          let edge = 1.0 - smoothstep(-0.02, 0.03, sd);
          let rim = smoothstep(-0.17, -0.04, sd);
          let pulse = 0.85 + 0.15 * sin(u.t * 6.0 + seed);
          var fillc = base_c * (0.14 + 0.32 * hpf) * pulse;
          fillc = mix(fillc, base_c * 1.25 + vec3f(0.18), rim);
          let eye = 1.0 - smoothstep(rad * 0.11, rad * 0.17, length(q - vec2f(rad * 0.38, 0.0)));
          fillc = mix(fillc, vec3f(1.0), eye * select(0.0, 1.0, kind <= 1));
          body = mix(body, fillc, edge);
          bodyA = max(bodyA, edge);
          lit += base_c * exp(-max(sd, 0.0) * 4.2) * 0.42;
        } else {
          // a gem: a spinning diamond that bobs
          let value = f32(code - 3);
          let ph = u.t * 3.0 + tx.a * 1.7;
          let gp = vec2f(d.x / max(0.35, abs(cos(ph))), d.y - 0.05 * sin(ph * 1.3));
          let r = 0.3 + 0.06 * value;
          let sd = (abs(gp.x) * 1.05 + abs(gp.y) * 1.25 - r * 1.3) * 0.6;
          let edge = 1.0 - smoothstep(-0.015, 0.02, sd);
          var gc = vec3f(0.35, 1.0, 0.65);
          if (code == 5) { gc = vec3f(1.0, 0.9, 0.3); }
          if (code == 6) { gc = vec3f(1.0, 0.65, 0.95); }
          let shine = 0.6 + 0.4 * smoothstep(-r * 0.5, r * 0.5, d.y + d.x * 0.6);
          body = mix(body, gc * shine + vec3f(0.2) * (1.0 - smoothstep(0.0, 0.06, abs(gp.x))), edge);
          bodyA = max(bodyA, edge);
          lit += gc * exp(-max(sd, 0.0) * 5.0) * (0.45 + 0.15 * sin(ph * 2.0));
        }
      }
    }
  }

  // trail and weapon
  let ca = vec3f(${heroInk}.rgb);
  for (var i = 0; i < ${FX_W}; i++) {
    if (i >= i32(u.nfx)) { break; }
    let f = textureLoad(fxl, vec2i(i, 0), 0);
    let kind = i32(floor(f.a));
    let rel = f.rg;
    if (kind == 1) {
      let dd = length(v - rel);
      let r = 0.1 + 0.2 * f.b;
      lit += ca * exp(-dd / r * 1.4) * 0.45 * f.b;
    } else if (kind == 2) {
      // a blade: a bright slash that points around the hero, with a comet tail behind it
      let rr = max(length(rel), 0.001);
      let tang = vec2f(-rel.y, rel.x) / rr;
      let tail = rel - tang * 1.5;
      let sg = sdSeg(v, rel + tang * 0.3, tail);
      let widthHere = mix(0.13, 0.02, sg.y);
      let sd = sg.x - widthHere;
      let a = 1.0 - smoothstep(-0.01, 0.03, sd);
      let heat = mix(vec3f(1.0, 1.0, 1.0), vec3f(0.35, 0.9, 1.0), sg.y);
      lit += vec3f(0.4, 0.9, 1.0) * exp(-max(sd, 0.0) * 5.0) * (1.0 - sg.y * 0.8) * 0.9;
      body = mix(body, heat, a * (1.0 - sg.y * 0.6));
      bodyA = max(bodyA, a * (1.0 - sg.y));
    } else if (kind == 3) {
      // a shot: a hot line from the hero to where it landed, and a small burst
      let sg = sdSeg(v, vec2f(0.0), rel);
      let wd = 0.05 + 0.06 * f.b;
      let sd = sg.x - wd * (0.4 + 0.6 * sg.y);
      lit += vec3f(1.0, 0.9, 0.45) * exp(-max(sd, 0.0) * 9.0) * f.b * 0.9;
      body = mix(body, vec3f(1.0, 1.0, 0.85), (1.0 - smoothstep(-0.01, 0.02, sd)) * f.b);
      bodyA = max(bodyA, (1.0 - smoothstep(-0.01, 0.02, sd)) * f.b);
      let bd = abs(length(v - rel) - (1.0 - f.b) * 0.9 - 0.1);
      lit += vec3f(1.0, 0.7, 0.3) * (1.0 - smoothstep(0.0, 0.07, bd)) * f.b * 0.8;
    } else if (kind == 4) {
      // the pulse ring
      let fade = clamp(f.a - 4.0, 0.0, 1.0);
      let rr = length(v - rel);
      let sd = abs(rr - f.b) - 0.07;
      let band = exp(-abs(rr - f.b) * 3.0);
      lit += vec3f(0.5, 0.7, 1.0) * (exp(-max(sd, 0.0) * 6.0) * 0.9 + band * 0.18) * fade;
      body = mix(body, vec3f(0.9, 0.97, 1.0), (1.0 - smoothstep(-0.01, 0.03, sd)) * fade);
      bodyA = max(bodyA, (1.0 - smoothstep(-0.01, 0.03, sd)) * fade);
    }
  }

  // the hero, in the middle
  {
    let hd = length(v);
    let ang = u.face;
    let q = rot(v, -ang);
    let alive = select(1.0, 0.0, u.health.x > 0.5 && u.health.y <= 0.001);
    var hc = ${heroInk}.rgb;
    if (u.health.x > 0.5 && u.health.y < 0.3 && alive > 0.5) { hc = mix(hc, vec3f(1.0, 0.2, 0.25), 0.5 + 0.5 * sin(u.t * 14.0)); }
    let sdc = hd - 0.5;
    let ring = smoothstep(-0.14, -0.03, sdc);
    var hb = mix(hc * (0.25 + 0.35 * smoothstep(0.5, -0.5, v.y)), hc * 1.2 + vec3f(0.3), ring);
    hb = mix(hb, vec3f(1.0), 1.0 - smoothstep(0.1, 0.17, hd));
    let ae = 1.0 - smoothstep(-0.02, 0.03, sdc);
    let tri = sdTri(q - vec2f(0.5, 0.0), 0.22);
    let te = 1.0 - smoothstep(-0.02, 0.03, tri);
    body = mix(body, hb, ae);
    body = mix(body, vec3f(1.0, 1.0, 1.0), te);
    bodyA = max(bodyA, max(ae, te));
    lit += hc * exp(-max(sdc, 0.0) * 3.0) * 0.55 + hc * exp(-hd * 0.55) * 0.16;
  }

  var outc = col * (1.0 - bodyA) + body * bodyA + lit;
  // a health bar under the hero
  if (u.health.x > 0.5) {
    let bp = v - vec2f(0.0, -0.95);
    let half = vec2f(0.8, 0.07);
    let q = abs(bp) - half;
    let sd = length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - 0.04;
    let inside = 1.0 - smoothstep(-0.01, 0.015, sd);
    let frac = clamp((bp.x + half.x) / (half.x * 2.0), 0.0, 1.0);
    let on = step(frac, u.health.y);
    let hcol = mix(vec3f(1.0, 0.2, 0.25), vec3f(0.3, 1.0, 0.5), smoothstep(0.2, 0.6, u.health.y));
    let barc = mix(vec3f(0.05, 0.03, 0.12), hcol, on);
    outc = mix(outc, barc, inside * 0.95);
    outc += hcol * exp(-max(sd, 0.0) * 14.0) * 0.12 * u.health.y;
  }
  // dead: grey and dim
  if (u.health.x > 0.5 && u.health.y <= 0.001) {
    let l = dot(outc, vec3f(0.3, 0.59, 0.11));
    outc = mix(outc, vec3f(l), 0.85) * 0.5;
  }
  // soft edges of the screen
  let vg = 1.0 - 0.38 * pow(length((uv - 0.5) * vec2f(1.0, 1.0)) * 1.4, 2.0);
  outc = outc * clamp(vg, 0.5, 1.0);
  // soft clip so bright glows stay colored
  outc = outc / (1.0 + max(outc - vec3f(0.85), vec3f(0.0)) * 0.9);
  return vec4f(clamp(outc, vec3f(0.0), vec3f(1.0)), 1.0);
}`,
    });
    return { image, state: st };
  },
});
