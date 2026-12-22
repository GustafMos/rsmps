import { defineNode } from '../../define';
import { AIR } from '../../lib/block-world';
import type { BlocksValue } from '../../types';
import { clamp } from '../../lib/num';
import { wiredColors } from '../../lib/color-source';

interface ViewState {
  cx: number;
  cy: number;
  /** The character is drawn at this height: it eases to its real one, so a step up is a quick hop and not a jump cut. */
  dy: number;
  px: number;
  py: number;
  vy: number;
  vx: number;
  phase: number;
  dir: 1 | -1;
}


/**
 * Draw Blocks: the part of a Voxel World around the character, with the character and a frame on the block a dig or build would hit.
 * The camera follows the character smoothly. The sky is see-through: put a Gradient behind it with a Merge.
 */
const cellDataCache = new Map<string, Float32Array>();
/** Per cell: red = block id / 16 (in 1/255 steps), green = open sky. Cached per world key (a few worlds at most). */
function cellData(g: BlocksValue): Float32Array {
  const hit = g.key ? cellDataCache.get(g.key) : undefined;
  if (hit && hit.length === g.w * g.h * 4) return hit;
  const data = new Float32Array(g.w * g.h * 4);
  for (let y = 0; y < g.h; y++) {
    for (let x = 0; x < g.w; x++) {
      const id = g.cells[y * g.w + x];
      const i = (y * g.w + x) * 4;
      data[i] = (id * 16) / 255;
      data[i + 1] = id === AIR && y < g.surface[x] ? 1 : 0;
      data[i + 3] = 1;
    }
  }
  if (g.key) {
    cellDataCache.set(g.key, data);
    while (cellDataCache.size > 3) cellDataCache.delete(cellDataCache.keys().next().value as string);
  }
  return data;
}

export default defineNode({
  id: 'blocks-view',
  title: 'Draw Blocks',
  category: 'game',
  madeFor: ['game'],
  keepsState: true,
  description:
    'Draws a Voxel World as a side view that follows your character: grass, dirt, stone, caves, glowing crystals, and the little character with a frame on the block you would dig. The sky is see-through, so merge it over a Gradient.',
  guide: {
    does: 'Shows your block world and your character on the screen.',
    steps: [
      'Wire a Voxel World\'s Blocks and a Platformer\'s Position into this node. Wire the Platformer\'s Aim too to see the frame on the next block you would dig.',
      'Merge its Image over a Gradient sky (Gradient is the background, this is the foreground).',
      'Raise Zoom to see more blocks across, lower it to see closer.',
    ],
    needs: [{ input: 'blocks', hint: 'Wire a Voxel World\'s Blocks.' }, { input: 'player', hint: 'Wire a Platformer\'s Position: the camera follows it.' }],
    seeAlso: ['block-world', 'platformer'],
  },
  keywords: ['blocks', 'draw', 'world', 'view', 'side', 'scroller', 'platformer', 'game', 'camera', 'dig', 'tiles', 'character'],
  inputs: {
    blocks: { type: 'blocks', label: 'Blocks', hint: 'From a Voxel World.' },
    player: { type: 'vector', label: 'Player', hint: 'A Platformer\'s Position. The camera follows it and the character is drawn there.' },
    aim: { type: 'vector', label: 'Aim', hint: 'A Platformer\'s Aim: the block to put a frame on. The eyes look at it.' },
  },
  outputs: { image: { type: 'image', label: 'Image', hint: 'The world, see-through where there is sky.' } },
  params: {
    zoom: { type: 'number', default: 20, min: 6, max: 80, step: 1, label: 'Zoom', hint: 'How many blocks fit across the screen.' },
    showAim: { type: 'bool', default: true, label: 'Show aim frame', hint: 'A frame on the block a dig or build would hit.' },
    body: { type: 'color', perPixel: 'new', default: [1, 0.42, 0.55, 1], label: 'Character color' },
    shine: { type: 'bool', default: true, label: 'Crystals sparkle' },
  },
  summary: (_p, wired) => {
    if (!wired?.has('blocks')) return 'nothing to draw: wire a Voxel World\'s Blocks';
    if (!wired.has('player')) return 'no character yet: wire a Platformer\'s Position';
    return `follows the character${wired.has('aim') ? ' · frame on the block you would dig' : ''}`;
  },
  render(ctx) {
    const p = ctx.params;
    const g = ctx.in.blocks;
    const size = ctx.canvas;
    if (!g) return { image: ctx.gpu.pass({ label: 'blocks-blank', size, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' }) };
    const pl = ctx.in.player;
    const aim = ctx.in.aim;
    const last = ctx.lastState<ViewState>();
    const dt = last ? clamp((ctx.time.frame - last.frame) / ctx.time.fps, 0, 0.1) : 0;
    const tx = pl ? pl[0] : g.w / 2;
    const ty = pl ? pl[1] : g.surface[g.w >> 1];
    const asp = size.width / Math.max(1, size.height);
    const halfW = p.zoom / 2;
    const halfH = p.zoom / asp / 2;
    const k = 1 - Math.exp(-dt * 7);
    const ls = last?.state;
    const near = ls && Math.abs(ls.px - tx) < 6 && Math.abs(ls.py - ty) < 6;
    const wantY = ty + 0.8;
    const st: ViewState = {
      cx: ls && near ? ls.cx + (tx - ls.cx) * k : tx,
      cy: ls && near ? ls.cy + (wantY - ls.cy) * k : wantY,
      dy: ls && near ? ls.dy + (ty - ls.dy) * (1 - Math.exp(-dt * 28)) : ty,
      px: tx,
      py: ty,
      vy: ls && dt > 0 && near ? ls.vy * 0.6 + ((ty - ls.py) / dt) * 0.4 : 0,
      vx: ls && dt > 0 && near ? ls.vx * 0.6 + ((tx - ls.px) / dt) * 0.4 : 0,
      phase: (ls && near ? ls.phase : 0) + Math.abs(tx - (ls?.px ?? tx)) * 2.4,
      dir: ls?.dir ?? 1,
    };
    if (aim && Math.abs(aim[0] + 0.5 - tx) > 0.3) st.dir = aim[0] + 0.5 > tx ? 1 : -1;
    else if (Math.abs(st.vx) > 0.5) st.dir = st.vx > 0 ? 1 : -1;
    // keep the picture inside the world (when the world is smaller than the screen, show its middle)
    const camX = g.w <= p.zoom ? g.w / 2 : clamp(st.cx, halfW, g.w - halfW);
    const camY = g.h <= halfH * 2 ? g.h / 2 : clamp(st.cy, halfH - 1, g.h - halfH);

    // The world picture only changes when the world does: the data is built once per world key, and the GPU keeps the texture by its content.
    const tex = ctx.gpu.dataTexture(cellData(g), g.w, g.h);
    const col = (i: number): number[] => g.colors[i] ?? [1, 0, 1, 1];
    const avgSurface = g.surface.reduce((a, b) => a + b, 0) / Math.max(1, g.surface.length);
    const stretch = clamp(st.vy * 0.018, -0.16, 0.22);
    const cs = wiredColors(ctx, ['body']);
    const image = ctx.gpu.pass({
      label: 'blocks-view',
      size,
      textures: { cells: tex, ...cs.textures },
      uniforms: {
        cam: [camX, camY],
        zoom: p.zoom,
        wh: [g.w, g.h],
        t: ctx.time.seconds,
        aim: aim ? [Math.floor(aim[0]), Math.floor(aim[1])] : [-99, -99],
        showAim: p.showAim && aim ? 1 : 0,
        who: pl ? [st.px, st.dy] : [-999, -999],
        walk: [st.phase, clamp(Math.abs(st.vx) / 4, 0, 1), st.dir, stretch],
        depth: avgSurface,
        shine: p.shine ? 1 : 0,
        grass: col(1), dirt: col(2), stone: col(3), crystal: col(4), built: col(5), bedrock: col(6), back: col(7),
        bodyCol: p.body,
      },
      wgsl:
        cs.wgsl +
        /* wgsl */ `
fn h21(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn idAt(c: vec2f) -> vec2f {
  if (c.x < 0.0 || c.x >= u.wh.x || c.y < 0.0) { return vec2f(6.0, 0.0); }
  if (c.y >= u.wh.y) { return vec2f(0.0, 0.0); }
  let t = textureSampleLevel(cells, smpNearest, vec2f((c.x + 0.5) / u.wh.x, (c.y + 0.5) / u.wh.y), 0.0);
  return vec2f(floor(t.r * 255.0 / 16.0 + 0.5), t.g);
}
fn sdSeg(p: vec2f, a: vec2f, b: vec2f) -> f32 {
  let pa = p - a; let ba = b - a;
  return length(pa - ba * clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0));
}
fn over(top: vec4f, bottom: vec4f) -> vec4f { return top + bottom * (1.0 - top.a); }
fn solid(c: vec3f, a: f32) -> vec4f { return vec4f(c * a, a); }

fn blockCol(id: f32, cell: vec2f, f: vec2f) -> vec3f {
  let r = h21(cell);
  var c = u.stone.rgb;
  if (id < 1.5) {
    // grass on top, dirt below, with a wavy edge between
    let edge = 0.66 + 0.07 * sin(cell.x * 2.3 + f.x * 6.28);
    c = select(u.dirt.rgb, u.grass.rgb, f.y > edge);
    if (f.y > edge && f.y < edge + 0.06) { c = c * 0.78; }
  } else if (id < 2.5) {
    c = u.dirt.rgb;
    let sp = h21(floor(f * 4.0) + cell * 7.0);
    if (sp > 0.86) { c = c * 0.86; }
  } else if (id < 3.5 || id < 4.5) {
    c = u.stone.rgb;
    if (f.x + f.y * 0.7 > 1.15) { c = c * 1.1; }
    if (h21(floor(f * 3.0) + cell * 5.0) > 0.88) { c = c * 0.88; }
  } else if (id < 5.5) {
    // bricks
    let row = floor(f.y * 2.0);
    let fx = fract(f.x * 2.0 + select(0.0, 0.5, row > 0.5));
    let fy = fract(f.y * 2.0);
    c = u.built.rgb * (0.96 + 0.08 * h21(vec2f(floor(f.x * 2.0 + select(0.0, 0.5, row > 0.5)), row) + cell));
    if (fx < 0.07 || fy < 0.09) { c = u.built.rgb * 0.62; }
  } else {
    c = u.bedrock.rgb;
    if (h21(floor(f * 4.0) + cell * 3.0) > 0.8) { c = c * 1.5; }
  }
  // each block is a little different, a soft light edge on top and dark edge below
  c = c * (0.94 + 0.12 * r);
  let down = clamp((u.depth - cell.y) / 55.0, 0.0, 1.0);
  c = c * (1.0 - 0.38 * down);
  if (id > 0.5 && id < 5.5) {
    if (f.y > 0.9) { c = c + vec3f(0.07); }
    if (f.y < 0.08 || f.x < 0.04 || f.x > 0.96) { c = c * 0.86; }
  }
  return c;
}

fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let asp = u.size.x / u.size.y;
  let w = vec2f(u.cam.x + (uv.x - 0.5) * u.zoom, u.cam.y - (uv.y - 0.5) * u.zoom / asp);
  let cell = floor(w);
  let f = w - cell;
  let tile = idAt(cell);
  var out = vec4f(0.0);
  if (tile.x > 0.5) {
    var c = blockCol(tile.x, cell, f);
    if (tile.x > 3.5 && tile.x < 4.5) {
      // a crystal: a faceted diamond with a glow around it
      let p = (f - vec2f(0.5)) * vec2f(1.0, 0.9);
      let dm = abs(p.x) * 1.15 + abs(p.y);
      let sp = select(1.0, 0.82 + 0.18 * sin(u.t * 4.0 + h21(cell) * 6.28), u.shine > 0.5);
      let back = u.stone.rgb * 0.75;
      c = back + u.crystal.rgb * 0.22 * (1.0 - smoothstep(0.2, 0.62, dm));
      if (dm < 0.4) {
        var k = u.crystal.rgb * (0.75 + 0.35 * (0.5 - p.y)) * sp;
        if (p.x > 0.0) { k = k * 0.78; }
        if (abs(p.x) < 0.03 || abs(p.y) < 0.03) { k = k + vec3f(0.25); }
        c = select(k, vec3f(0.05, 0.02, 0.15), dm > 0.36);
      }
    }
    out = solid(c, 1.0);
  } else if (tile.y > 0.5) {
    // the wall behind a cave: dark, a little different from block to block, darker lower down
    let down = clamp((u.depth - cell.y) / 55.0, 0.0, 1.0);
    let c = u.back.rgb * (0.9 + 0.2 * h21(cell + 3.0)) * (1.0 - 0.45 * down);
    out = solid(c, 1.0);
  }
  // the frame on the block a dig or build would hit
  if (u.showAim > 0.5 && cell.x == u.aim.x && cell.y == u.aim.y) {
    let e = min(min(f.x, 1.0 - f.x), min(f.y, 1.0 - f.y));
    let pulse = 0.75 + 0.25 * sin(u.t * 7.0);
    let fr = (1.0 - smoothstep(0.08, 0.11, e)) * pulse;
    out = over(vec4f(vec3f(1.0, 0.98, 0.7) * fr, fr), out);
    out = over(vec4f(vec3f(1.0, 1.0, 1.0) * 0.16, 0.16), out);
  }
  // the character
  let q0 = w - u.who;
  if (abs(q0.x) < 1.6 && q0.y > -0.4 && q0.y < 2.6) {
    let sy = 1.0 + u.walk.w;
    let q = vec2f(q0.x * sy, q0.y / sy);
    let dir = u.walk.z;
    let ol = vec3f(0.14, 0.05, 0.24);
    var ch = vec4f(0.0);
    // feet
    let lift = u.walk.y * 0.12;
    let s1 = sin(u.walk.x * 3.0);
    let s2 = -s1;
    let f1 = length((q - vec2f(-0.15, 0.1 + max(0.0, s1) * lift)) * vec2f(1.0, 1.7));
    let f2 = length((q - vec2f(0.15, 0.1 + max(0.0, s2) * lift)) * vec2f(1.0, 1.7));
    if (min(f1, f2) < 0.17) { ch = vec4f(ol * 1.6 + 0.1, 1.0); }
    // the antenna
    let sway = sin(u.t * 5.0) * 0.05 - dir * 0.1;
    let tip = vec2f(sway, 1.95 + 0.04 * sin(u.t * 3.0));
    if (sdSeg(q, vec2f(0.0, 1.45), tip) < 0.025) { ch = vec4f(ol, 1.0); }
    let bulb = length(q - tip);
    if (bulb < 0.2) { ch = over(vec4f(vec3f(1.0, 0.9, 0.3) * 0.3, 0.3), ch); }
    if (bulb < 0.09) { ch = vec4f(1.0, 0.9, 0.35, 1.0); }
    // the body
    let p = q - vec2f(0.0, 0.8);
    let bd = length(max(abs(p) - vec2f(0.12, 0.5), vec2f(0.0))) - 0.24;
    if (bd < 0.05) { ch = vec4f(ol, 1.0); }
    if (bd < 0.0) {
      var bc = ${cs.at('body', 'u.bodyCol')}.rgb * (0.82 + 0.3 * smoothstep(-0.5, 0.5, p.y));
      let belly = length((p - vec2f(dir * 0.04, -0.2)) * vec2f(1.0, 0.8));
      if (belly < 0.27) { bc = mix(bc, vec3f(1.0, 0.85, 0.8), 0.55); }
      if (p.x * dir < -0.2 && p.y > -0.1) { bc = bc * 0.93; }
      ch = vec4f(bc, 1.0);
      // eyes: they look toward the block you aim at
      var look = vec2f(dir * 0.5, 0.0);
      if (u.showAim > 0.5) {
        let d = vec2f(u.aim.x + 0.5, u.aim.y + 0.5) - u.who - vec2f(0.0, 1.05);
        look = d / max(0.001, length(d));
      }
      let ex = dir * 0.06;
      for (var i = 0; i < 2; i++) {
        let side = select(-1.0, 1.0, i == 1);
        let ec = vec2f(ex + side * 0.13, 1.05);
        let de = length(q - ec);
        if (de < 0.115) { ch = vec4f(vec3f(1.0), 1.0); }
        if (length(q - ec - look * 0.04) < 0.058) { ch = vec4f(ol, 1.0); }
        if (length(q - ec - look * 0.04 - vec2f(0.02, 0.025)) < 0.02) { ch = vec4f(vec3f(1.0), 1.0); }
      }
    }
    out = over(ch, out);
  }
  return out;
}`,
    });
    return { image, state: st };
  },
});
