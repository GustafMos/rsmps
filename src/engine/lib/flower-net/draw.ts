/** Flower Net on the GPU: ground, cords, beads, buds, framed pictures, words. */
import type { ImageValue, NodeGpu } from '../../types';
import { Frame, buildMips, depthBuffer, gridIndex, keptTexture, mipCount, once, pipe, type Draw, type Tex } from '../fall/gpu';
import { keep, have } from '../tvwall/render';
import { CREAM, INK, PETALS, hex } from './graph';
import { BALL, BG, CELL, CORD, CORD_SEG, LABEL, LABEL_SEG, MAX_BALLS, MAX_CORDS, PETAL, PETAL_NU, PETAL_NV, SCREEN, TITLE } from './shaders';
import type { Scene, Word } from './scene';

/** One cell of the picture sheet, and how many across. */
export const CELL_W = 320;
export const CELL_H = 180;
export const COLS = 6;
export const MAX_CELLS = 112;

export interface CellPic {
  tex: Tex | null;
  aspect: number;
  /** Colour behind see-through parts, or of the made-up view. */
  tint: [number, number, number];
  /** Number of the made-up view, used without a picture. */
  seed: number;
  /** Where the subject is, 0..1 across and down; the crop keeps it in view. */
  at?: readonly [number, number] | null;
}

/** How much closer the framed picture is shown. */
const SCREEN_ZOOM = 1.12;

/** Crop that fills a shape `want` from a picture of shape `aspect`. */
export const coverCrop = (aspect: number, want: number): [number, number] => (aspect > want ? [want / aspect, 1] : [1, aspect / want]);

/** How far the middle of a crop moves (of the picture) so that the subject is in its middle, without leaving the picture. */
export const cropShift = (crop: readonly [number, number], at?: readonly [number, number] | null): [number, number] => {
  const one = (c: number, a: number): number => Math.min(0.5 - c / 2, Math.max(c / 2 - 0.5, a - 0.5));
  return at ? [one(crop[0], at[0]), one(crop[1], at[1])] : [0, 0];
};

function cellDraw(gpu: NodeGpu, rect: number[], c: CellPic, want: number): Draw {
  const cell = pipe(gpu, { key: 'net cell', code: CELL, vs: 'vs', fs: 'fs', format: 'rgba8unorm', textures: 1, topology: 'triangle-strip' });
  const crop: [number, number] = c.tex ? coverCrop(c.aspect, want) : [1, 1];
  const blank = once(gpu, 'net blank', () => keptTexture(gpu, 1, 1));
  return { pipe: cell, uniforms: new Float32Array([...rect, ...crop, ...cropShift(crop, c.at), ...c.tint, c.tex ? -1 : c.seed]), textures: [c.tex ?? blank], verts: 4 };
}

/** All pictures on one sheet (one per node), made again only when `key` changes. */
export function sheetOf(gpu: NodeGpu, owner: string, key: string, cells: readonly CellPic[]): { tex: Tex; rows: number } {
  const rows = Math.max(1, Math.ceil(cells.length / COLS));
  const held = once(gpu, `net sheet ${owner}`, () => ({ key: '', tex: null as Tex | null }));
  if (held.key !== key || !held.tex) {
    // thrown away here, before this picture uses it
    if (held.tex) gpu.destroyTexture(held.tex);
    const t = keptTexture(gpu, COLS * CELL_W, rows * CELL_H, 'rgba8unorm', Math.min(4, mipCount(COLS * CELL_W, rows * CELL_H)));
    const frame = new Frame(gpu);
    frame.pass({ texture: t, view: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, cells.map((c, i) => cellDraw(gpu, [(i % COLS) / COLS, Math.floor(i / COLS) / rows, 1 / COLS, 1 / rows], c, CELL_W / CELL_H)));
    frame.submit();
    buildMips(gpu, frame, t);
    frame.submit();
    held.key = key;
    held.tex = t;
  }
  return { tex: held.tex, rows };
}

/** A made-up view at a size fit for the large framed picture. */
export function madeUp(gpu: NodeGpu, seed: number, tint: [number, number, number]): Tex {
  const key = `net made ${seed} ${tint.join(',')}`;
  return (have(gpu, key) ?? keep(gpu, key, () => {
    const t = keptTexture(gpu, 960, 600, 'rgba8unorm', mipCount(960, 600));
    const frame = new Frame(gpu);
    frame.pass({ texture: t, view: t.createView({ baseMipLevel: 0, mipLevelCount: 1 }) }, [cellDraw(gpu, [0, 0, 1, 1], { tex: null, aspect: 1.6, tint, seed }, 1.6)]);
    frame.submit();
    buildMips(gpu, frame, t);
    frame.submit();
    return t;
  })) as Tex;
}

export interface DrawInput {
  width: number;
  height: number;
  unit: number;
  /** Page units across and down, and canvas pixels per unit. */
  W: number;
  H: number;
  k: number;
  scene: Scene;
  sheet: { tex: Tex; rows: number };
  /** Cells of each project: its face first. */
  cells: number[][];
  colors: [number, number, number][];
  /** The framed picture of a project. */
  face: (film: number) => { tex: Tex; aspect: number; at?: readonly [number, number] | null };
  word: (w: Pick<Word, 'text' | 'size'>) => { tex: Tex; w: number; h: number } | null;
  phase: number;
  loopSeconds: number;
}

export function drawNet(gpu: NodeGpu, d: DrawInput): ImageValue {
  const { scene, W, H, k } = d;
  const image = gpu.alloc(d.width, d.height, d.unit);
  const format = image.texture.format;
  const depth = depthBuffer(gpu, d.width, d.height);
  const frame = new Frame(gpu);
  const target = { texture: image.texture };
  const loop = d.phase * Math.PI * 2;
  const res = [W, H, k, loop * Math.max(1, Math.round(d.loopSeconds / (Math.PI * 2)))];
  const g = scene.ground;
  // the ground colour as it looks at the middle, for rims and faded cords
  const mid = Math.hypot(W / 2 - g.x, H / 2 - g.y) < g.radius ? g.wave : g.base;
  const make = (key: string, code: string, textures: number, extra: Partial<Parameters<typeof pipe>[1]> = {}) => pipe(gpu, { key, code, vs: 'vs', fs: 'fs', format, textures, blend: true, topology: 'triangle-strip', ...extra });
  const bg = make('net ground', BG, 0, { topology: 'triangle-list', blend: false });
  const cord = make('net cord', CORD, 0, { depth: { write: true } });
  const ball = make('net ball', BALL, 1, { depth: { write: true } });
  const petal = make('net petal', PETAL, 1, { topology: 'triangle-list', depth: { write: true } });
  const screen = make('net screen', SCREEN, 1);
  const label = make('net label', LABEL, 1);

  frame.pass(target, [{ pipe: bg, uniforms: new Float32Array([...res, ...g.base, 1, ...g.wave, 1, g.x, g.y, g.radius, 0, loop * Math.max(1, Math.round((d.loopSeconds * 0.3) / (Math.PI * 2))), 0, 0, 0]), textures: [], verts: 3 }]);

  // the big name lies on the ground, behind everything that moves
  const named: Draw[] = [];
  for (const t of scene.title ?? []) {
    const w = d.word(t);
    if (!w) continue;
    const x = t.align === 'left' ? t.x : t.x - w.w;
    named.push({ pipe: make('net title', TITLE, 1), uniforms: new Float32Array([...res, x, t.y - w.h / 2, w.w, w.h, ...hex(INK), t.alpha]), textures: [w.tex], verts: 4 });
  }
  if (named.length) frame.pass(target, named, { clear: false });
  const draws: Draw[] = [];
  const cu = new Float32Array(8 + MAX_CORDS * 4 * 5);
  cu.set([...res, ...mid, 1]);
  scene.cords.forEach((c, i) => {
    const at = (j: number, v: number[]) => cu.set(v, 8 + j * MAX_CORDS * 4 + i * 4);
    at(0, [...c.a, ...c.m]);
    at(1, [...c.b, c.w, c.fade]);
    at(2, [c.za, c.zb, c.swing, c.bead]);
    at(3, [...c.ca, 1]);
    at(4, [...c.cb, 1]);
  });
  if (scene.cords.length) draws.push({ pipe: cord, uniforms: cu, textures: [], verts: (CORD_SEG + 1) * 2, instances: scene.cords.length });
  const bu = new Float32Array(12 + MAX_BALLS * 4 * 3);
  bu.set([...res, ...mid, 1, COLS, d.sheet.rows, 0, 0]);
  scene.balls.forEach((b, i) => {
    const at = (j: number, v: number[]) => bu.set(v, 12 + j * MAX_BALLS * 4 + i * 4);
    at(0, [b.x, b.y, b.z, b.r]);
    at(1, [...b.color, b.film >= 0 ? d.cells[b.film][b.film % d.cells[b.film].length] : -1]);
    at(2, [b.fade, 0, 0, 0]);
  });
  if (scene.balls.length) draws.push({ pipe: ball, uniforms: bu, textures: [d.sheet.tex], verts: 4, instances: scene.balls.length });

  const grid = gridIndex(gpu, PETAL_NU, PETAL_NV);
  const budDraw = (b: Scene['buds'][number], z: number, zs: number): Draw => {
    const u = new Float32Array(28 + PETALS * 8);
    const own = d.cells[b.film];
    u.set([...res, b.x, b.y, b.R * (1 - 0.2 * Math.min(1, Math.max(0, b.o))), b.o, z, zs, b.spin, b.seed, 1 - b.dv * 0.75, b.dim, b.blink, 0, ...d.colors[b.film], own[0], ...mid, 1, ...b.look, COLS, d.sheet.rows]);
    u.set(b.pet, 28);
    for (let j = 0; j < PETALS; j++) u.set([b.wid[j], own[(j + 1) % own.length], 0, 0], 28 + PETALS * 4 + j * 4);
    return { pipe: petal, uniforms: u, textures: [d.sheet.tex], verts: grid.count, instances: PETALS, index: grid.buffer };
  };
  const screenDraw = (s: Scene['screens'][number]): Draw => {
    const pic = d.face(s.film);
    const crop = coverCrop(pic.aspect, s.hw / Math.max(1, s.hh));
    // (the shader takes the shift away, and shows the middle a little closer)
    const [sx, sy] = cropShift([crop[0] / SCREEN_ZOOM, crop[1] / SCREEN_ZOOM], pic.at);
    return { pipe: screen, uniforms: new Float32Array([...res, s.x, s.y, s.hw, s.hh, s.rim, 0, s.rad, SCREEN_ZOOM, ...d.colors[s.film], s.alpha, crop[0], crop[1], -sx, -sy]), textures: [pic.tex], verts: 4 };
  };
  const top = scene.buds.filter((b) => b.big > 0.05 || b.dv > 0).sort((a, b) => a.big + a.dv * 2 - (b.big + b.dv * 2));
  for (const b of scene.buds) if (!top.includes(b)) draws.push(budDraw(b, b.z, 1 / 4000));
  const small = scene.screens.filter((s) => !top.some((b) => b.film === s.film));
  if (scene.dive < 0.985) {
    frame.pass(target, draws, { clear: false, depth });
    if (small.length) frame.pass(target, small.map(screenDraw), { clear: false });
  }
  // closing flowers first, the open one on top
  for (const b of top) {
    const s = scene.screens.find((x) => x.film === b.film);
    if (b.dv > 0.5 && s) frame.pass(target, [screenDraw(s)], { clear: false });
    frame.pass(target, [budDraw(b, 0.5, 1 / 4000)], { clear: false, depth });
    if (!(b.dv > 0.5) && s) frame.pass(target, [screenDraw(s)], { clear: false });
  }
  const words: Draw[] = [];
  const ink = hex(INK);
  const cream = hex(CREAM);
  for (const w of scene.words) {
    const t = d.word(w);
    if (!t) continue;
    const half = w.size * 0.7;
    words.push({ pipe: label, uniforms: new Float32Array([...res, ...w.a, ...w.m, ...w.b, w.t0, w.t1, half, t.w, t.h, w.alpha, ...(w.dark ? ink : cream), 1, ...(w.dark ? cream : ink), 1]), textures: [t.tex], verts: (LABEL_SEG + 1) * 2 });
  }
  if (words.length) frame.pass(target, words, { clear: false });
  frame.submit();
  gpu.releaseScratchTexture(depth);
  return image;
}
