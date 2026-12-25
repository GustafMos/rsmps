/** Pop-up Book, one picture: the table, the boards, the leaves, the paper parts of the open spreads, and the camera. */
import type { ImageValue, NodeGpu } from '../../types';
import { Frame, buildMips, depthBuffer, gridIndex, keptTexture, mipCount, once, pipe, type Draw, type Tex } from '../fall/gpu';
import { find, make } from './kept';
import { COVER_W, V, cameraOf, norm, project, sunMatrix, type V3 } from './camera';
import { NY, PD, PW, SEG, Y0, boardY, clamp, mech, shape, sheetPhi, smooth, wedgeOf, type Mech, type Wedge } from './mech';
import { freshState, partStep, type BookState, type PartState, type Touch } from './live';
import { PART_SPOT, GRAB_SPOT, SCREEN_SPOT, WATCH_SPOT } from './spots';
import { ART, CAST, DOWN, MAX_VERTS, PAGE, PAPER } from './shaders';
import { GROUNDS, MASKS, SHAPES, type PartSpec, type SpreadSpec } from './spreads';

export type Rgb = [number, number, number];
export const rgb = (h: string): Rgb => {
  let s = h.replace('#', '');
  if (s.length === 3) s = [...s].map((c) => c + c).join('');
  const n = parseInt(s, 16);
  return Number.isFinite(n) ? [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255] : [1, 1, 1];
};

export interface Pic {
  tex: Tex;
  aspect: number;
  /** Stays the same while the picture does: what is printed from it is kept under this. */
  key: string;
}
export interface Words {
  tex: Tex;
  w: number;
  h: number;
}

/* ---------- printed art ---------- */

/** The natural box of each shape, in printed pixels. */
const BOX: Record<string, [number, number]> = { sunburst: [900, 480], mountains: [900, 340], hills: [900, 260], wave: [900, 150], arrow: [260, 190], gate: [720, 470], pagoda: [300, 420], cloud: [420, 220], star: [220, 220], flame: [240, 380], tree: [220, 340], moon: [420, 420], disc: [220, 220], sun: [480, 480], heart: [160, 150], band: [900, 90], wheel: [520, 520], spiral: [600, 600] };
const PHOTO: Record<string, [number, number]> = { rect: [380, 250], arch: [360, 460], circle: [420, 420], star: [400, 400], scallop: [520, 340], carriage: [250, 660] };

export function naturalAspect(part: PartSpec, pic: Pic | null): number {
  if (part.shape === 'picture') return pic?.aspect ?? 1;
  const [w, h] = part.shape === 'photo' ? PHOTO[part.mask] : BOX[part.shape];
  return w / h;
}

function artOf(gpu: NodeGpu, part: PartSpec, aspect: number, height: number, pic: Pic | null): Tex {
  const H = Math.round(clamp(height, 96, 640) / 8) * 8;
  const W = Math.round(clamp(H * aspect, 32, 1024) / 8) * 8;
  const colors = part.colors.length ? part.colors : ['#ffd92e'];
  const shapeName = (part.shape === 'picture' || part.shape === 'photo') && !pic ? 'disc' : part.shape;
  const hole = shapeName === 'gate' ? (part.n.hole ?? 0.65) : null;
  const key = `book art ${shapeName} ${part.mask} ${colors.join(' ')} ${hole ?? ''} ${W}x${H} ${pic ? pic.key : ''}`;
  return make(gpu, key, () => {
    const t = keptTexture(gpu, W, H, 'rgba8unorm', mipCount(W, H));
    const p = pipe(gpu, { key: 'book art', code: ART, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 1 });
    const kind = shapeName === 'picture' ? 14 : shapeName === 'photo' ? 15 : SHAPES.indexOf(shapeName);
    const blank = once(gpu, 'book blank', () => keptTexture(gpu, 1, 1));
    const c = (i: number): number[] => [...rgb(colors[i] ?? colors[colors.length - 1]), 1];
    const border = Math.max(3, Math.round(Math.min(W, H) * 0.024));
    const frame = new Frame(gpu);
    frame.pass({ texture: t, view: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, [{ pipe: p, uniforms: new Float32Array([W, H, border, 0, kind, MASKS.indexOf(part.mask), hole ?? pic?.aspect ?? 1, pic ? 1 : 0, ...c(0), ...c(1), ...c(2)]), textures: [pic?.tex ?? blank], verts: 3 }]);
    frame.submit();
    buildMips(gpu, frame, t);
    frame.submit();
    return t;
  });
}

function solid(gpu: NodeGpu, color: Rgb): Tex {
  const key = `book solid ${color.join(',')}`;
  return make(gpu, key, () => {
    const t = keptTexture(gpu, 1, 1);
    gpu.device.queue.writeTexture({ texture: t }, new Uint8Array([...color.map((v) => Math.round(v * 255)), 255]), { bytesPerRow: 4 }, [1, 1]);
    return t;
  });
}

export const PAGE_W = 720;
export const PAGE_H = 940;

export interface PageWords {
  title: Words | null;
  by: Words | null;
  open: Words | null;
}

/** One printed page: ground art, label cards, words. */
function pageOf(gpu: NodeGpu, s: SpreadSpec, side: -1 | 1, words: PageWords, inset: number): Tex {
  const key = `book page ${side} ${s.paper} ${s.label} ${s.ink} ${s.ground} ${inset} ${s.title}|${s.by} ${words.title ? 1 : 0}${words.by ? 1 : 0}${words.open ? 1 : 0}`;
  return make(gpu, key, () => {
    const t = keptTexture(gpu, PAGE_W, PAGE_H, 'rgba8unorm', mipCount(PAGE_W, PAGE_H));
    const p = pipe(gpu, { key: 'book page', code: PAGE, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 3 });
    const blank = once(gpu, 'book blank', () => keptTexture(gpu, 1, 1));
    const width = PAGE_W - inset;
    const x0 = side < 0 ? inset + 46 : 46;
    const none = [0, 0, 0, 0];
    const card = (text: string, y: number, h: number) => (text ? [x0, y, width - 92, h] : none);
    const put = (w: Words | null, rect: number[]) => {
      if (!w || !rect[2]) return none;
      const k = Math.min(1, (rect[2] - 36) / w.w, (rect[3] - 24) / w.h);
      return [rect[0] + (rect[2] - w.w * k) / 2, rect[1] + (rect[3] - w.h * k) / 2, w.w * k, w.h * k];
    };
    // a label is as tall as its words, and stands on the page's lower edge
    const lines = Math.min(300, (side < 0 ? words.title : words.by)?.h ?? 90);
    const tall = side < 0 ? lines + 60 : lines + (words.open ? 126 : 48);
    const c0 = card(side < 0 ? s.title : s.by, 912 - tall, tall);
    // the second card holds who and when, and a pill to open it under them
    const open = side > 0 && words.open && c0[2] ? [x0 + width / 2 - 196, 912 - 98, 300, 78] : none;
    const text = open[2] ? [c0[0], c0[1] + 6, c0[2], lines + 24] : c0;
    const u = new Float32Array([...rgb(s.paper), 1, ...rgb(s.label), 1, ...rgb(s.ink), 1, GROUNDS.indexOf(s.ground), side, PAGE_W, PAGE_H, ...c0, ...open, ...put(side < 0 ? words.title : words.by, text), ...put(words.open, open), ...none]);
    const frame = new Frame(gpu);
    const first = side < 0 ? words.title : words.by;
    frame.pass({ texture: t, view: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, [{ pipe: p, uniforms: u, textures: [first?.tex ?? blank, words.open?.tex ?? blank, blank], verts: 3 }]);
    frame.submit();
    buildMips(gpu, frame, t);
    frame.submit();
    return t;
  });
}

/* ---------- a surface ---------- */

interface Sheet {
  cols: number;
  rows: number;
  pos: Float32Array;
  nor: Float32Array;
  kind: number;
  art: Tex;
  back: Rgb;
  /** 0 the same on both sides, 1 the back colour, 2 the picture of `a` mirrored. */
  backMode: number;
  ink: Rgb;
  label: Rgb;
  a: Tex | null;
  b: Tex | null;
  mix: number;
  fit: number[];
  words: Tex | null;
  wordsW: number;
  casts: boolean;
}

const plain = (o: Partial<Sheet> & Pick<Sheet, 'cols' | 'rows' | 'pos' | 'nor' | 'art'>): Sheet => ({ kind: 0, back: [1, 1, 1], backMode: 0, ink: [0, 0, 0], label: [1, 1, 1], a: null, b: null, mix: 0, fit: [1, 1, 1, 1], words: null, wordsW: 1, casts: true, ...o });

/** A grid from a function of (col, row) giving place, u, v and the normal from its neighbours. */
function grid(cols: number, rows: number, at: (i: number, j: number) => [V3, number, number]): { cols: number; rows: number; pos: Float32Array; nor: Float32Array } {
  const pos = new Float32Array(MAX_VERTS * 4);
  const nor = new Float32Array(MAX_VERTS * 4);
  const p: V3[] = [];
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const [q, u, v] = at(i, j);
      const k = j * cols + i;
      p[k] = q;
      pos.set([...q, u], k * 4);
      nor[k * 4 + 3] = v;
    }
  for (let j = 0; j < rows; j++)
    for (let i = 0; i < cols; i++) {
      const k = j * cols + i;
      const du = V.sub(p[j * cols + Math.min(cols - 1, i + 1)], p[j * cols + Math.max(0, i - 1)]);
      // rows run down the print, so up the card is the row before
      const dv = V.sub(p[Math.max(0, j - 1) * cols + i], p[Math.min(rows - 1, j + 1) * cols + i]);
      nor.set(norm(V.cross(du, dv)), k * 4);
    }
  return { cols, rows, pos, nor };
}

/** A flat rectangle: top left, top right, bottom left, bottom right in the world. */
const quad = (tl: V3, tr: V3, bl: V3, br: V3, v0 = 0, v1 = 1) => grid(2, 2, (i, j) => [j ? (i ? br : bl) : i ? tr : tl, i, j ? v1 : v0]);

/* ---------- the book ---------- */

export interface Part {
  mech: Mech;
  spec: PartSpec;
  pic: Pic | null;
}

export interface SpreadScene {
  spec: SpreadSpec;
  /** 1-based leaf index. */
  i: number;
  pics: Pic[];
  words: PageWords;
  titleSmall: Words | null;
}

export interface BookInput {
  width: number;
  height: number;
  unit: number;
  portrait: boolean;
  /** 0 shut, k = spread k open, spreads+1 the back. */
  p: number;
  spreads: number;
  /** The spreads that can be seen now. */
  open: SpreadScene[];
  cover: { title: Words | null; colors: [string, string, string]; line: Words | null; pics: Pic[] };
  /** The words on the back cover. */
  back: Words | null;
  /** 0..1: the book moves over for words that lie on it. */
  aside: number;
  /** A live page: what the book remembers, and the time since the last picture. */
  live: { state: BookState; dt: number } | null;
  table: Rgb;
  pointer: [number, number];
  phase: number;
  loopSeconds: number;
  openAmount: number;
  hover: boolean;
}

export interface PlacedPart {
  part: Part;
  layer: number;
  pos: Float64Array;
  us: number[];
}

/** The parts of a spread as machines, sized for the screen. */
export function machinesOf(spec: SpreadSpec, pics: readonly Pic[], portrait: boolean): Part[] {
  const made: Part[] = [];
  for (const part of spec.parts) {
    const n = part.n;
    const pic = part.shape === 'picture' || part.shape === 'photo' ? (pics.length ? pics[((part.picture || 1) - 1) % pics.length] : null) : null;
    const kind = part.kind;
    let aspect = kind === 'movie' ? 640 / 424 : naturalAspect(part, pic);
    const backdrop = kind === 'v-fold' && ['sunburst', 'mountains', 'hills', 'wave'].includes(part.shape);
    let h = n.h ?? (n.w ? n.w / aspect : kind === 'floating' ? 0.6 : 1.1);
    let w = n.w ?? h * aspect;
    if (kind === 'movie') {
      w = (n.w ?? 1.5) * (portrait ? 1.08 : 1);
      h = w / aspect;
    }
    aspect = w / h;
    const x = n.x ?? 0;
    if (kind === 'tab') {
      w = n.w ?? 0.56;
      h = n.h ?? 0.42;
      const side = n.side ?? (x < 0 ? -1 : 1);
      made.push({ mech: mech('tab', { w, h, side, x: n.x ?? (portrait ? 1.66 : 1.78), z: n.z ?? 1.44 }), spec: part, pic: null });
      continue;
    }
    const m = mech(kind, { w, h, x, y: n.y ?? (kind === 'floating' ? 1.6 : 0), z: n.z ?? (kind === 'card' ? 0.1 : -0.6), side: x < 0 ? -1 : 1, alpha: ((n.alpha ?? 80) * Math.PI) / 180, d: n.d ?? 1.95, len: n.len ?? 4.9, wide: n.wide ?? 0.5, off: n.off ?? 0.05, lean: n.lean ?? (kind === 'movie' ? 0.13 : 0.06) });
    m.yaw = n.yaw ?? -m.side * 0.22;
    if (kind === 'movie') m.y = n.y ?? 0.3;
    if (portrait) {
      if (kind === 'movie') m.y = n.py ?? m.y * 1.6;
      else if (kind === 'floating') m.tall = 1.55;
      else if (backdrop) m.h *= 1.92;
      else if (kind === 'v-fold' || kind === 'card') {
        m.big = 1.28;
        if (kind === 'card') m.x *= 0.93;
      }
    }
    if (kind === 'rider') {
      const parent = made[(n.on ?? 1) - 1];
      if (!parent) continue;
      m.parent = parent.mech;
    }
    made.push({ mech: m, spec: part, pic });
  }
  return made;
}

/**
 * Every part of a spread folded into its wedge, with the small idle movements. `t` are seconds for what moves by itself,
 * `pull` how far the spread's tab is out, `live` each part's own spring.
 */
export function placeParts(parts: readonly Part[], wedge: Wedge, angle: number, lift: number, t = angle * 2.5, pull = 0, live?: (k: number) => PartState): PlacedPart[] {
  return parts.map((part, k) => {
    const m = part.mech;
    const n = part.spec.n;
    const own = live?.(k);
    const v = pull;
    m.shear = m.kind === 'card' || m.kind === 'v-fold' ? Math.sin(angle + k * 2.1) * (m.kind === 'card' ? 0.015 : 0.004) : 0;
    m.roll = (n.spin ? angle * Math.sign(n.spin) : Math.sin(angle + k) * (m.kind === 'floating' ? 0.04 : 0)) + (n.roll ?? 0) + Math.sin(angle * 2 + k) * (n.swing ?? 0) - (own?.turn ?? 0);
    m.bob = Math.sin(angle * 2 + k * 1.7) * (n.bob ?? 0.035);
    m.lift = m.kind === 'movie' ? lift : 0;
    m.hop = own?.hop ?? 0;
    m.wob = own?.wob ?? 0;
    m.pull = v;
    // moving by itself
    m.dx = m.dy = m.dz = 0;
    m.scale = 1;
    if (n.wave) m.roll += Math.sin(t * 4.2) * n.wave;
    if (n.twinkle) m.scale = 0.75 + Math.sin(t * 2.2 + k * 2) * n.twinkle;
    if (n.orbit) {
      m.dx = Math.sin(t * 0.8) * n.orbit;
      m.roll += Math.cos(t * 0.8) * 0.18;
    }
    if (n.rise) {
      const q = (t * 0.28 + (n.step ?? 0)) % 1;
      m.dy = q * n.rise;
      m.dx = -q * (n.drift ?? 0) + Math.sin(q * 7) * 0.1;
      m.scale = 0.3 + Math.sin(q * Math.PI) * 0.75;
    }
    // with the tab
    const out = Math.max(0, v);
    m.dx += v * (n.gox ?? 0);
    m.dy += v * (n.goy ?? 0) + Math.abs(Math.sin(v * 9.4)) * (n.jump ?? 0);
    m.dz += v * (n.goz ?? 0);
    m.scale *= 1 + out * (n.grow ?? 0);
    m.roll += v * (n.turn ?? 0);
    m.shear += Math.sin(v * 5.5) * (n.tip ?? 0);
    const layer = m.kind === 'tab' ? 0 : 1 + k;
    return { part, layer, ...shape(m, wedge, layer, own?.s ?? wedge.a) };
  });
}

export interface BookResult {
  image: ImageValue;
  spots: { item: number; quad: number[] }[];
  touches: Touch[];
}

export function drawBook(gpu: NodeGpu, b: BookInput): BookResult {
  const n = b.spreads + 1;
  const p = clamp(b.p, 0, n);
  const angle = b.phase * Math.PI * 2 * Math.max(1, Math.round((b.loopSeconds * 0.4) / (Math.PI * 2)));
  const white: Rgb = [1, 1, 1];
  const red = rgb('#b32318');
  const cream = solid(gpu, rgb('#fff1d8'));
  const sheets: Sheet[] = [];
  const state = b.live?.state ?? null;
  // live, a leaf bends with the way and the speed it goes; else a little, as if it were on its way on
  const bend = state ? clamp(state.speed * 0.28, -0.6, 0.6) : 0.35;
  const spreadAt = (i: number) => b.open.find((s) => s.i === i);
  const pageTex = (i: number, side: -1 | 1): Tex => {
    const s = spreadAt(i);
    return s ? pageOf(gpu, s.spec, side, s.words, b.portrait ? (side < 0 ? 74 : 60) : 0) : cream;
  };

  /* the table */
  sheets.push(plain({ ...quad([-30, 0, -30], [30, 0, -30], [-30, 0, 30], [30, 0, 30]), kind: 4, art: cream, back: b.table, casts: false }));
  // seen level (an opened card), the room beyond the table is the table's colour, not black
  sheets.push(plain({ ...quad([-30, 0, -14], [30, 0, -14], [-30, 30, -14], [30, 30, -14]), kind: 4, art: cream, back: b.table, casts: false }));

  /* boxes: the stacks of pages and the boards lying under them */
  const box = (x0: number, x1: number, y0: number, y1: number, depth: number, kind: number, color: Rgb, art: Tex) => {
    const z = depth / 2;
    const face = (tl: V3, tr: V3, bl: V3, br: V3) => sheets.push(plain({ ...quad(tl, tr, bl, br), kind, art, back: color }));
    face([x0, y1, -z], [x1, y1, -z], [x0, y1, z], [x1, y1, z]);
    face([x0, y1, z], [x1, y1, z], [x0, y0, z], [x1, y0, z]);
    face([x0, y1, -z], [x0, y1, z], [x0, y0, -z], [x0, y0, z]);
    face([x1, y1, z], [x1, y1, -z], [x1, y0, z], [x1, y0, -z]);
  };
  const share = clamp(p / n, 0, 1);
  if (p >= 1) box(-(PW + 0.015 + share * 0.07), 0, Y0 - 0.206, Y0 - 0.016, PD + 0.02 + share * 0.03, 3, white, cream);
  if (p < n - 0.999) box(0, PW + 0.015 + (1 - share) * 0.07, Y0 - 0.206, Y0 - 0.016, PD + 0.02 + (1 - share) * 0.03, 3, white, cream);
  if (p <= n - 2) box(0, 2.38, Y0 - 0.26, Y0 - 0.21, 3.14, 2, red, cream);
  if (p >= 2) box(-2.38, 0, Y0 - 0.26, Y0 - 0.21, 3.14, 2, red, cream);

  /* the two boards, turning */
  const board = (front: boolean) => {
    const t = Math.PI * clamp(p - (front ? 0 : n - 1), 0, 1);
    const y = Y0 + boardY(front, t);
    const c = Math.cos(t);
    const s = Math.sin(t);
    const at = (x: number, off: number, z: number): V3 => [x * c - off * s, y + x * s + off * c, z];
    const rect = (x0: number, x1: number, off: number, d: number, flip = false) => (flip ? quad(at(x1, off, -d), at(x0, off, -d), at(x1, off, d), at(x0, off, d)) : quad(at(x0, off, -d), at(x1, off, -d), at(x0, off, d), at(x1, off, d)));
    const CW = 2.38;
    sheets.push(plain({ ...rect(0, CW, 0.015, 1.57), kind: 2, art: cream, back: red }), plain({ ...rect(0, CW, -0.015, 1.57), kind: 2, art: cream, back: red }));
    sheets.push(plain({ ...quad(at(0, 0.015, 1.57), at(CW, 0.015, 1.57), at(0, -0.015, 1.57), at(CW, -0.015, 1.57)), kind: 2, art: cream, back: red }));
    sheets.push(plain({ ...quad(at(CW, 0.015, 1.57), at(CW, 0.015, -1.57), at(CW, -0.015, 1.57), at(CW, -0.015, -1.57)), kind: 2, art: cream, back: red }));
    if (front) {
      sheets.push(plain({ ...rect(0.01, CW - 0.01, 0.0175, 1.56), art: coverOf(gpu, b.cover) }));
      // two cut-outs stand on the lower half of the cover, lying flat on it
      b.cover.pics.slice(0, 2).forEach((pic, j) => {
        const wide = j ? 0.39 * CW : 0.3 * CW;
        const x0 = (j ? 0.5 : 0.1) * CW;
        const long = Math.min(0.98, wide / pic.aspect);
        const at2 = (x: number, z: number): V3 => at(x, 0.0185 + j * 0.0005, z);
        const art = artOf(gpu, { kind: 'card', shape: 'picture', picture: 1, mask: 'rect', colors: [], n: {}, back: '' }, pic.aspect, 512, pic);
        sheets.push(plain({ ...quad(at2(x0, 1.34 - long), at2(x0 + long * pic.aspect, 1.34 - long), at2(x0, 1.34), at2(x0 + long * pic.aspect, 1.34)), art, casts: false }));
      });
      // the underside, the first left page once it is turned
      sheets.push(plain({ ...rect(0, PW, -0.0175, PD / 2, true), art: pageTex(1, -1) }));
    } else {
      sheets.push(plain({ ...rect(0, PW, 0.0175, PD / 2), art: pageTex(n - 1, 1) }));
      // the back cover, seen once it is shut
      if (b.back) sheets.push(plain({ ...rect(0.01, CW - 0.01, -0.0175, 1.56, true), art: backOf(gpu, b.cover.colors, b.back) }));
    }
  };
  if (p < 2) board(true);
  if (p > n - 2) board(false);

  /* the leaves that bend between them */
  const lo = Math.floor(clamp(p, 0, n - 0.0001));
  for (let k = 0; k < 3; k++) {
    const i = lo - 1 + k;
    if (i < 1 || i > n - 2) continue;
    const ph = sheetPhi(i, p, n, bend);
    const lift = i === lo ? 0 : -0.006;
    const g = grid(SEG + 1, 2, (col, row) => {
      const r = (col * PW) / SEG;
      return [[col ? r * Math.cos(ph[col]) : 0, col ? Y0 + r * Math.sin(ph[col]) : Y0 + lift, row ? PD / 2 : -PD / 2], col / SEG, row];
    });
    // turned, the spine is on the right of the print: the under side mirrors u itself
    sheets.push(plain({ ...g, art: pageTex(i, 1), a: pageTex(i + 1, -1), backMode: 2 }));
  }

  /* the flutter of a far jump: two blank leaves that stay ahead of the one that turns and behind the next */
  const flying: { lead: Float64Array | null } = { lead: null };
  if (state && state.riffle < 1.5) {
    const fwd = state.dir > 0;
    const rj = state.leaf;
    const tr = Math.PI * clamp(p - rj, 0, 1);
    if (fwd ? tr < Math.PI - 0.09 : tr > 0.09) {
      const near = sheetPhi(clamp(rj, 0, n - 1), p, n, bend);
      const far = sheetPhi(clamp(rj - state.dir, 0, n - 1), p, n, bend);
      let prev = near;
      for (const k of [1, 0]) {
        const q = smooth(clamp(state.riffle * 1.15 - k * 0.18, 0, 1));
        if (q <= 0) continue;
        const t = Math.PI * (fwd ? q : 1 - q);
        const curl = -state.dir * Math.sin(t) * 0.22;
        const f = new Float64Array(SEG + 1);
        for (let j = 0; j <= SEG; j++) {
          const own = t + curl * (j / SEG) ** 2;
          const gap = 0.004 + 0.0015 / Math.max(0.13, (j * PW) / SEG);
          f[j] = fwd ? Math.min(Math.max(own, prev[j] + gap), far[j] - gap * (k + 1)) : Math.max(Math.min(own, prev[j] - gap), far[j] + gap * (k + 1));
        }
        prev = f;
        flying.lead = f;
        const g = grid(SEG + 1, 2, (col, row) => {
          const r = (col * PW) / SEG;
          return [[col ? r * Math.cos(f[col]) : 0, col ? Y0 + r * Math.sin(f[col]) : Y0, row ? PD / 2 : -PD / 2], col / SEG, row];
        });
        const side = state.speed >= 0 ? 1 : -1;
        const art = solid(gpu, rgb(b.open.find((o) => o.i === clamp(rj + k, 1, n - 1))?.spec.paper ?? '#fff1d8'));
        sheets.push(plain({ ...g, art, back: rgb('#fff1d8'), backMode: side > 0 ? 1 : 1 }));
      }
    }
  }

  /* the paper parts */
  const touches: Touch[] = [];
  const things: { item: number; corners: V3[] }[] = [];
  const hits: { item: number; corners: V3[] }[] = [];
  const near = Math.round(p);
  let watched: V3[] | null = null;
  const spinTurns = b.phase * Math.PI * 2;
  for (const s of b.open) {
    let w = wedgeOf(s.i, p, n, bend);
    if (w && flying.lead && state && s.i === (state.dir > 0 ? state.leaf : state.leaf + 1)) w = pressed(s.i, p, n, bend, flying.lead, state.dir > 0);
    if (!w) continue;
    const c = Math.cos(w.rot);
    const sn = Math.sin(w.rot);
    const world = (x: number, y: number, z: number): V3 => [x * c - y * sn, Y0 + x * sn + y * c, z];
    const parts = machinesOf(s.spec, s.pics, b.portrait);
    const tab = state?.tabs.get(s.i)?.v ?? 0;
    const t = state ? state.clock : angle * 2.5;
    const own = state ? (k: number) => partStep(state, s.i, k, w!.wedge.a, b.live!.dt) : undefined;
    const open = s.i === near ? smooth(b.openAmount) : 0;
    // how high the moving picture must go so nothing stands between it and the reader
    let lift = 0;
    const movie = parts.find((q) => q.mech.kind === 'movie');
    if (movie && (open > 0 || b.hover)) {
      let top = 0;
      for (const q of placeParts(parts, w.wedge, angle, 0)) {
        if (q.part === movie) continue;
        for (let k = 0; k < q.pos.length; k += 3) if (q.pos[k + 2] > movie.mech.z + 0.05 && Math.abs(q.pos[k] - movie.mech.x) < movie.mech.w / 2 + 0.5) top = Math.max(top, q.pos[k + 1]);
      }
      lift = clamp(top + 0.12 - movie.mech.y, 0.1, 3.4) * smooth(open * 1.5) + (s.i === near && b.hover && open === 0 ? 0.08 : 0);
    }
    let k = -1;
    for (const q of placeParts(parts, w.wedge, angle, lift, t, tab, own)) {
      k++;
      const { mech: m, spec, pic } = q.part;
      const cols = q.us.length;
      const g = grid(cols, NY + 1, (i, j) => {
        const k = i * (NY + 1) + (NY - j);
        return [world(q.pos[k * 3], q.pos[k * 3 + 1], q.pos[k * 3 + 2]), q.us[i], j / NY];
      });
      const corner = (i: number, j: number): V3 => {
        const k = j * cols + i;
        return [g.pos[k * 4], g.pos[k * 4 + 1], g.pos[k * 4 + 2]];
      };
      if (m.kind === 'movie') {
        // a movie with a picture number shows the pictures from that one on
        const list = s.pics.slice(Math.min(Math.max(0, s.pics.length - 1), Math.max(0, (spec.picture || 1) - 1)));
        const count = list.length;
        const step = state ? state.clock / 3.4 : (spinTurns * Math.max(1, Math.round(b.loopSeconds / 3.4))) / (Math.PI * 2);
        const at = Math.floor(step);
        const a = count ? list[at % count] : null;
        const nxt = count ? list[(at + 1) % count] : null;
        const fit = (pc: Pic | null) => {
          const want = 576 / 324;
          return pc ? (pc.aspect > want ? [want / pc.aspect, 1] : [1, pc.aspect / want]) : [1, 1];
        };
        const fill = solid(gpu, rgb(s.spec.paper));
        const title = s.titleSmall;
        sheets.push(plain({ ...g, kind: 1, art: cream, a: a?.tex ?? fill, b: nxt?.tex ?? fill, mix: smooth((step - at - 0.7) / 0.3), fit: [...fit(a), ...fit(nxt)].map((v) => v / (1.06 + (step - at) * 0.075)), ink: rgb(s.spec.ink), label: rgb(s.spec.label), words: title?.tex ?? null, wordsW: title ? Math.min(0.8, (title.w / title.h) * 0.08 * (424 / 640)) : 1 }));
        const corners = [corner(0, 0), corner(cols - 1, 0), corner(cols - 1, NY), corner(0, NY)];
        if (s.i === near) {
          if (state) {
            things.push({ item: WATCH_SPOT + s.i - 1, corners });
            // the window of the print, where a video can stand
            if (open > 0.6) {
              const inside = (u: number, v: number): V3 => V.mix(V.mix(corners[0], corners[1], u), V.mix(corners[3], corners[2], u), v);
              things.push({ item: SCREEN_SPOT + s.i - 1, corners: [inside(0.05, 0.07), inside(0.95, 0.07), inside(0.95, 0.835), inside(0.05, 0.835)] });
            }
          } else hits.push({ item: s.i - 1, corners });
          watched = corners;
        }
      } else {
        const height = (m.kind === 'arch' ? 1 : m.h) * (m.kind === 'arch' ? 96 : 240);
        const art = m.kind === 'arch' ? artOf(gpu, spec, 10, height, null) : artOf(gpu, spec, m.w / m.h, height, pic);
        sheets.push(plain({ ...g, art, back: rgb(spec.back || (spec.shape === 'picture' ? s.spec.label : '#e9dcc4')), backMode: 1 }));
      }
      if (state && s.i === near && m.kind !== 'movie' && m.kind !== 'arch' && m.kind !== 'v-fold') {
        const corners = [corner(0, 0), corner(cols - 1, 0), corner(cols - 1, NY), corner(0, NY)];
        const kind = m.kind === 'tab' ? 'tab' : spec.n.wheel ? 'wheel' : 'part';
        touches.push({ kind, i: s.i, k, quad: [] });
        things.push({ item: (kind === 'part' ? PART_SPOT : GRAB_SPOT) + touches.length - 1, corners });
      }
    }
    if (s.i === near) {
      // the two printed label cards open the project too
      const page = (x0: number, x1: number): V3[] => [[x0, Y0 + 0.01, 0.6], [x1, Y0 + 0.01, 0.6], [x1, Y0 + 0.01, 1.45], [x0, Y0 + 0.01, 1.45]];
      hits.unshift({ item: s.i - 1, corners: page(-PW + 0.15, -0.15) }, { item: s.i - 1, corners: page(0.15, PW - 0.15) });
    }
  }
  if (p < 0.5 && !state) hits.push({ item: 0, corners: [[0, Y0 + 0.02, -1.57], [COVER_W + 0.08, Y0 + 0.02, -1.57], [COVER_W + 0.08, Y0 + 0.02, 1.57], [0, Y0 + 0.02, 1.57]] });

  /* draw */
  const { eye, vp } = cameraOf({ aside: b.aside, loop: state ? state.clock * 0.23 : null, width: b.width, height: b.height, portrait: b.portrait, p, last: n, pointer: b.pointer, sway: Math.cos(angle), open: b.openAmount, card: watched ? { corners: watched } : null });
  const ss = Math.min(1.25, 2400 / Math.max(b.width, b.height));
  const W = Math.round(b.width * Math.max(1, ss));
  const H = Math.round(b.height * Math.max(1, ss));
  const image = gpu.alloc(b.width, b.height, b.unit);
  const format = image.texture.format;
  const big = gpu.scratchTexture({ width: W, height: H, format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'book picture' });
  const SHADE = 1024;
  const shade = gpu.scratchTexture({ width: SHADE, height: SHADE, format: 'rgba8unorm', usage: GPUTextureUsage.RENDER_ATTACHMENT | GPUTextureUsage.TEXTURE_BINDING, label: 'book shade' });
  const d1 = depthBuffer(gpu, SHADE, SHADE);
  const d2 = depthBuffer(gpu, W, H);
  const cast = pipe(gpu, { key: 'book cast', code: CAST, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 5, depth: { write: true } });
  const paper = pipe(gpu, { key: 'book paper', code: PAPER, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 5, depth: { write: true } });
  const down = pipe(gpu, { key: 'book down', code: DOWN, vs: 'vs', fs: 'fs', format, textures: 1 });
  const sun = sunMatrix();
  const blank = once(gpu, 'book blank', () => keptTexture(gpu, 1, 1));
  const uniforms = (s: Sheet): Float32Array => {
    const u = new Float32Array(60 + MAX_VERTS * 8);
    u.set(vp, 0);
    u.set(sun, 16);
    u.set([...eye, angle, s.kind, s.mix, s.kind === 4 ? 1 : 0.85, s.backMode, ...s.back, 1, ...s.ink, s.wordsW, ...s.label, 1, ...s.fit], 32);
    u.set(s.pos, 56);
    u.set(s.nor, 56 + MAX_VERTS * 4);
    return u.subarray(0, 56 + MAX_VERTS * 8);
  };
  const made = sheets.map((s) => ({ s, u: uniforms(s), ix: gridIndex(gpu, s.cols - 1, s.rows - 1) }));
  const draw = (pipeline: ReturnType<typeof pipe>, m: (typeof made)[number], shadeTex: Tex): Draw => ({ pipe: pipeline, uniforms: m.u, textures: [m.s.art, shadeTex, m.s.a ?? blank, m.s.b ?? blank, m.s.words ?? blank], verts: m.ix.count, index: m.ix.buffer });
  const frame = new Frame(gpu);
  frame.pass({ texture: shade }, made.filter((m) => m.s.casts).map((m) => draw(cast, m, blank)), { depth: d1, value: 1 });
  frame.pass({ texture: big }, made.map((m) => draw(paper, m, shade)), { depth: d2 });
  frame.pass({ texture: image.texture }, [{ pipe: down, uniforms: new Float32Array([1 / b.width, 1 / b.height, 0, 0]), textures: [big], verts: 3 }]);
  frame.submit();
  for (const t of [big, shade, d1, d2]) gpu.releaseScratchTexture(t);

  const spots = [...hits, ...things].map((h) => ({ item: h.item, quad: h.corners.flatMap((c) => project(vp, c)) }));
  // (the camera is only known now: what was kept to be touched is put into the picture)
  for (const t2 of touches) t2.quad = spots.find((q) => q.item === (t2.kind === 'part' ? PART_SPOT : GRAB_SPOT) + touches.indexOf(t2))!.quad;
  return { image, spots, touches };
}

/** A spread whose one page is the leaf that is passing over it: the scene is pressed flat under it. */
function pressed(i: number, p: number, n: number, bend: number, lead: Float64Array, fwd: boolean): ReturnType<typeof wedgeOf> {
  const up = fwd ? sheetPhi(i - 1, p, n, bend) : lead;
  const lo = fwd ? lead : sheetPhi(i, p, n, bend);
  const mid = SEG >> 1;
  const a = clamp(up[mid] - lo[mid], 0, Math.PI);
  if (a <= 0.06) return null;
  const rot = (up[mid] + lo[mid]) / 2 - Math.PI / 2;
  return { wedge: { up: up.map((v) => v - rot), lo: lo.map((v) => v - rot), a, q: 1 - smooth((a - 0.5) / 1.6) }, rot };
}

/** A cover board's print: a colour, maybe a rule round it, a name and a line under it. */
function board_(gpu: NodeGpu, key: string, colors: [string, string, string], ground: number, word: [Words | null, number[]], line: [Words | null, number[]]): Tex {
  return make(gpu, key, () => {
    const t = keptTexture(gpu, PAGE_W, PAGE_H, 'rgba8unorm', mipCount(PAGE_W, PAGE_H));
    const p = pipe(gpu, { key: 'book page', code: PAGE, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 3 });
    const blank = once(gpu, 'book blank', () => keptTexture(gpu, 1, 1));
    const none = [0, 0, 0, 0];
    const fit = ([w, r]: [Words | null, number[]]) => {
      if (!w) return none;
      const k = Math.min(1.25, r[2] / w.w, r[3] / w.h);
      return [r[0] + (r[2] - w.w * k) / 2, r[1] + (r[3] - w.h * k) / 2, w.w * k, w.h * k];
    };
    // (the page shader prints its first word in ink and its second in the label colour)
    const u = new Float32Array([...rgb(colors[0]), 1, 1, 1, 1, 1, ...rgb(colors[1]), 1, ground, 1, PAGE_W, PAGE_H, ...none, ...none, ...fit(word), ...fit(line), ...none]);
    const frame = new Frame(gpu);
    frame.pass({ texture: t, view: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, [{ pipe: p, uniforms: u, textures: [word[0]?.tex ?? blank, line[0]?.tex ?? blank, blank], verts: 3 }]);
    frame.submit();
    buildMips(gpu, frame, t);
    frame.submit();
    return t;
  });
}
const size = (w: Words | null) => (w ? `${w.w}x${w.h}` : '');
const coverOf = (gpu: NodeGpu, c: BookInput['cover']): Tex => board_(gpu, `book cover ${c.colors.join(' ')} ${size(c.title)} ${size(c.line)}`, c.colors, 7, [c.title, [70, 60, PAGE_W - 140, 400]], [c.line, [90, 478, PAGE_W - 180, 92]]);
const backOf = (gpu: NodeGpu, colors: [string, string, string], words: Words): Tex => board_(gpu, `book back ${colors.join(' ')} ${size(words)}`, colors, 0, [null, []], [words, [60, 340, PAGE_W - 120, 280]]);
