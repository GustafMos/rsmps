/** Draws the Free Fall far to near: sky, clouds, the pictures and what flies between them, the figure, then what is closest. */
import type { ImageValue, NodeGpu } from '../../types';
import { Frame, buildMips, keptTexture, mipCount, once, pipe, type Draw, type Tex } from '../fall/gpu';
import { cover } from '../road/draw';
import { cloudArt, figureArt, treeArt, type Art } from './art';
import { type Fall, type Figure, type Screen, type Sprite, type V3 } from './scene';
import { BATCH, CLOUDS, CUTOUT, SCREEN, SHARDS, SKY, SPRITES, TUNNEL } from './shaders';

export interface Pic {
  tex: Tex;
  aspect: number;
}

const FORMAT = 'rgba8unorm';
const TAU = Math.PI * 2;
/** Cells a side of the figure's net. */
const NET = 24;

function artTexture(gpu: NodeGpu, key: string, make: () => Art): Tex {
  return once(gpu, `freefall ${key}`, () => {
    const a = make();
    const t = keptTexture(gpu, a.width, a.height, FORMAT, mipCount(a.width, a.height));
    gpu.device.queue.writeTexture({ texture: t }, a.data as unknown as BufferSource, { bytesPerRow: a.width * 4 }, [a.width, a.height]);
    const f = new Frame(gpu);
    buildMips(gpu, f, t);
    f.submit();
    return t;
  });
}

export const madeFigure = (gpu: NodeGpu): Pic => ({ tex: artTexture(gpu, 'figure', figureArt), aspect: 1 });

export interface Look3d {
  width: number;
  height: number;
  unit: number;
  fall: Fall;
  /** The picture of each of fall.screens. */
  screens: ({ pic: Pic; bright: number } | null)[];
  figure: Pic;
  /** The cut-outs by their number. */
  things: (Pic | null)[];
  phase: number;
  loopSeconds: number;
  /** The opening scene's words, made by the node. */
  title?: Pic & { width: number; height: number };
  tag?: Pic & { width: number; height: number };
  /** The stars stream with the fall. */
  lively?: boolean;
  /** The picture on the walls of the tunnel a spiral sky has. */
  tunnel?: Pic | null;
}

export function drawFreeFall(gpu: NodeGpu, o: Look3d): ImageValue {
  const { width, height, fall } = o;
  const phase = fall.phase;
  const { camera, air } = fall;
  const target = gpu.alloc(width, height, o.unit, FORMAT);
  const head = new Float32Array(32);
  head.set(camera.vp, 0);
  head.set([...camera.eye, air.thermal, ...air.fog, phase * TAU, ...camera.right, 0, ...camera.up, 0], 16);
  const spec = { code: '', vs: 'vs', fs: 'fs', format: FORMAT as GPUTextureFormat, blend: true };
  const sky = pipe(gpu, { ...spec, key: 'freefall sky', code: SKY, textures: 0, blend: false });
  const sprites = pipe(gpu, { ...spec, key: 'freefall sprites', code: SPRITES, textures: 4 });
  const clouds = pipe(gpu, { ...spec, key: 'freefall clouds', code: CLOUDS, textures: 4 });
  const screen = pipe(gpu, { ...spec, key: 'freefall screen', code: SCREEN, textures: 1 });
  const cutout = pipe(gpu, { ...spec, key: 'freefall cutout', code: CUTOUT, textures: 1 });
  const cloud = artTexture(gpu, 'cloud', cloudArt);
  const treeA = artTexture(gpu, 'tree a', () => treeArt(96, 11));
  const treeB = artTexture(gpu, 'tree b', () => treeArt(62, 29));
  const empty = once(gpu, 'freefall empty', () => keptTexture(gpu, 1, 1));

  // the sky's rays and spiral move by the fall itself
  const period = 17;
  const draws: Draw[] = [
    { pipe: sky, uniforms: new Float32Array([width, height, width / height, 1 / period, fall.vanish[0], fall.vanish[1], fall.D, phase, ...air.deep, air.stars, ...air.mid, air.spiral, ...air.out, TAU / period, o.lively ? 1 : 0, phase * o.loopSeconds, 0, 0]), textures: [], verts: 3 },
  ];

  if (o.tunnel && air.spiral > 0.02) {
    const wall = pipe(gpu, { ...spec, key: 'freefall tunnel', code: TUNNEL, textures: 1 });
    draws.push({ pipe: wall, uniforms: new Float32Array([...head, fall.D, Math.min(0.9, (air.spiral / 0.55) * 0.9), phase * o.loopSeconds, 0]), textures: [o.tunnel.tex], verts: 240 });
  }

  /** Small things, far to near, as few draws as the pictures they need allow. */
  const small = (list: Sprite[], by = sprites) => {
    let data = new Float32Array(32 + BATCH * 12);
    let n = 0;
    let thing: Tex | null = null;
    const flush = () => {
      if (!n) return;
      data.set(head, 0);
      draws.push({ pipe: by, uniforms: data, textures: [cloud, treeA, treeB, thing ?? empty], verts: 6, instances: n });
      data = new Float32Array(32 + BATCH * 12);
      n = 0;
      thing = null;
    };
    for (const s of list) {
      const kind = s.tex === 'cloud' ? 0 : s.tex === 'tree0' ? 1 : s.tex === 'tree1' ? 2 : s.tex === 'flake' ? 4 : s.tex === 'streak' ? 5 : s.tex === 'foil' ? 6 : 3;
      if (kind === 3) {
        const t = o.things[Number(s.tex)]?.tex;
        if (!t) continue;
        if (thing && thing !== t) flush();
        thing = t;
      }
      data.set(s.data, 32 + n * 12);
      data[32 + n * 12 + 3] = kind;
      if (++n === BATCH) flush();
    }
    flush();
  };

  const screenDraw = (s: Screen, pics: NonNullable<Look3d['screens'][number]>): Draw => {
    const shape = s.w / s.h;
    return {
      pipe: screen,
      uniforms: new Float32Array([...head, ...s.m, s.w, s.h, s.curve, s.broken, ...s.hit, pics.bright, 0, ...cover(pics.pic.aspect, shape), s.fade, s.item * 3 + s.k + (s.show ?? 0) * 0.37, fall.life && !s.opened ? 1 : 0, (phase * Math.max(1, Math.round(o.loopSeconds / 6)) + s.item * 0.3 + s.k * 0.21) % 1]),
      textures: [pics.pic.tex],
      verts: SHARDS[0] * SHARDS[1] * 6,
    };
  };

  /* the arms swing at a rate that fits the loop a whole number of times */
  const beat = fall.beat ?? phase * TAU * Math.max(1, Math.round((6.5 * o.loopSeconds) / TAU));
  const cut = (m: number[], tex: Tex, cells: number, flail: number, alpha: number, tint: Figure['tint'], mouth = 0, soft = 0): Draw => ({
    pipe: cutout,
    uniforms: new Float32Array([...head, ...m, cells, flail, beat, alpha, ...tint, 0, 0, 1, 1, mouth, 0.55, 0.36, soft]),
    textures: [tex],
    verts: cells * cells * 6,
  });

  small(fall.far, clouds);

  /* the big things and the clusters of small ones between them, by distance from the camera */
  const dist = (p: V3) => (p[0] - camera.eye[0]) * camera.forward[0] + (p[1] - camera.eye[1]) * camera.forward[1] + (p[2] - camera.eye[2]) * camera.forward[2];
  const at = (m: number[]): number => dist([m[3], m[7], m[11]]);
  const big: { d: number; draw: Draw[] }[] = [];
  fall.screens.forEach((s, i) => {
    const pics = o.screens[i];
    if (pics) big.push({ d: at(s.m), draw: [screenDraw(s, pics)] });
  });
  for (const a of fall.actors) {
    const t = o.things[a.thing];
    if (t) big.push({ d: at(a.m), draw: [cut(a.m, t.tex, 1, 0, a.alpha, [0, 0, 0, 0], a.mouth, 1)] });
  }
  const f = fall.figure;
  big.push({ d: at(f.m), draw: [...[...fall.ghosts].reverse().map((g) => cut(g.m, o.figure.tex, NET, g.flail, g.alpha, g.tint)), cut(f.m, o.figure.tex, NET, f.flail, f.alpha, f.tint)] });
  /** A flat picture of words, facing the camera, one picture pixel to `pixel` metres. */
  const words = (at: { at: V3; pixel: number; right: V3; up: V3 }, p: NonNullable<Look3d['title']>, alpha: number): Draw => {
    const { right: r, up: u, at: c, pixel } = at;
    const w = p.width * pixel;
    const h = p.height * pixel;
    return cut([r[0] * w, u[0] * h, 0, c[0], r[1] * w, u[1] * h, 0, c[1], r[2] * w, u[2] * h, 0, c[2]], p.tex, 1, 0, alpha, [0, 0, 0, 0]);
  };
  if (fall.title && o.title) big.push({ d: dist(fall.title.at), draw: [words(fall.title, o.title, 1)] });
  big.sort((a, b) => b.d - a.d);
  let from = 0;
  for (const b of big) {
    let to = from;
    while (to < fall.mid.length && fall.mid[to].d > b.d) to++;
    small(fall.mid.slice(from, to));
    from = to;
    draws.push(...b.draw);
  }
  small(fall.mid.slice(from));
  small(fall.near, clouds);
  if (fall.tag && o.tag) draws.push(words(fall.tag, o.tag, fall.tag.alpha));

  const frame = new Frame(gpu);
  frame.pass({ texture: target.texture }, draws);
  frame.submit();
  return target;
}

