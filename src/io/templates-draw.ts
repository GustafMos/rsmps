/**
 * Templates around the Draw node and Stack Layers: a poster built in layers, a hand-drawn title that writes itself and a sheet of
 * stickers. The drawings are made here, stroke by stroke (drawing units: the picture's shorter side = 1, origin in the middle).
 */
import { makeEllipse, roundItem, type Item, type RGBA, type Sub } from '../engine/lib/drawing/model';
import { build } from './templates-build';
import type { GraphDoc } from '../engine/types';

const rgb = (r: number, g: number, b: number, a = 1): RGBA => [r / 255, g / 255, b / 255, a];

/** A line through hand-placed points; the pen presses lightly at both ends. */
function penLine(points: number[][], press = true): Sub {
  const n = points.length - 1;
  return { p: points.flat(), ...(press && n > 1 ? { w: points.map((_, i) => Math.min(1, 0.35 + Math.min(i, n - i) * 0.3)) } : {}) };
}
const closed = (points: number[][]): Sub => ({ p: points.flat(), closed: true });
/** `n` points round a curve given as a function of the angle. */
const round = (n: number, at: (a: number) => number[]): Sub => closed(Array.from({ length: n }, (_, i) => at((i / n) * Math.PI * 2)));
const disc = (x: number, y: number, rx: number, ry = rx): Sub => round(32, (a) => [x + Math.cos(a) * rx, y + Math.sin(a) * ry]);

/** Ids in the order given, numbers as they are stored. */
const drawing = (items: Omit<Item, 'id'>[]): Item[] => items.map((item, i) => roundItem({ id: `t${i + 1}`, ...item }));

/* -------------------------------------------------------- Poster in layers ------------------------------------------------------- */

function posterDrawing(): Item[] {
  const far = rgb(122, 52, 104);
  const near = rgb(52, 24, 66);
  const foam = rgb(255, 214, 170, 0.85);
  const ink = rgb(43, 20, 56);
  const water: [number, number, number][] = [[-0.19, 0.305, 0.24], [0.09, 0.335, 0.2], [-0.04, 0.375, 0.3], [-0.33, 0.405, 0.17], [0.22, 0.415, 0.19], [-0.14, 0.45, 0.13], [0.08, 0.49, 0.1]];
  return drawing([
    // two ridges of hills over the foot of the sun
    { smooth: true, fill: far, subs: [closed([[-0.56, 0.3], [-0.42, 0.17], [-0.3, 0.2], [-0.17, 0.1], [-0.05, 0.22], [0.08, 0.25], [0.2, 0.14], [0.31, 0.19], [0.42, 0.12], [0.56, 0.24], [0.56, 0.4], [-0.56, 0.4]])] },
    { fill: near, subs: [closed([[-0.56, 0.27], [0.56, 0.27], [0.56, 0.72], [-0.56, 0.72]])] },
    // light on the water
    ...water.map(([x, y, w]) => ({ smooth: true as const, stroke: foam, width: 0.009, subs: [penLine([[x - w / 2, y], [x - w / 6, y - 0.004], [x + w / 6, y + 0.003], [x + w / 2, y]])] })),
    // birds
    ...[[-0.25, -0.2, 1], [-0.14, -0.25, 0.7], [0.27, -0.13, 0.55]].map(([x, y, k]) => ({
      smooth: true as const,
      stroke: ink,
      width: 0.01 * k + 0.002,
      subs: [penLine([[x - 0.06 * k, y - 0.005 * k], [x - 0.028 * k, y - 0.025 * k], [x, y], [x + 0.028 * k, y - 0.027 * k], [x + 0.062 * k, y - 0.012 * k]])],
    })),
  ]);
}

export function posterInLayersGraph(): GraphDoc {
  const g = build(
    'Poster in layers',
    [
      { id: 'sky', type: 'gradient', label: 'Sky', at: [0, 0], params: { angle: 90, colors: [[0.16, 0.09, 0.32], [0.62, 0.2, 0.46], [0.98, 0.52, 0.36], [1, 0.76, 0.5]], scale: 0.85 } },
      { id: 'sun', type: 'shape', label: 'Sun', at: [0, 440], params: { kind: 'ellipse', x: 0.5, y: 0.53, width: 0.66, height: 0.66, fill: [1, 0.87, 0.55, 1] } },
      { id: 'land', type: 'draw', label: 'Hills, water and birds', at: [300, 300], params: { items: posterDrawing() } },
      { id: 'title', type: 'text', label: 'Title', at: [300, 620], params: { text: 'LONG\nSUMMER', fontSize: 170, weight: 900, lineHeight: 0.98, letterSpacing: 0.06, y: 0.175, color: [1, 0.94, 0.84, 1] } },
      { id: 'art', type: 'stack', label: 'Poster layers', at: [600, 0] },
      { id: 'grain', type: 'grain', label: 'Grain (effect layer)', at: [860, 200], params: { amount: 0.13, size: 2 } },
      // what an effect layer is made of: the layers below, then the same again through the effect, replacing it
      { id: 'poster', type: 'stack', label: 'Poster', at: [1120, 0], params: { layers: [null, { blend: 'replace' }] } },
      { id: 'out', type: 'image-out', at: [1380, 0] },
    ],
    ['sky>sun.size', 'sky>land.reference', 'sky>title.size', 'sky>art.images', 'sun>art.images', 'land>art.images', 'title>art.images', 'art>grain', 'art>poster.images', 'grain>poster.images', 'poster>out'],
    { width: 1080, height: 1350 },
  );
  return g;
}

/* ------------------------------------------------------- Hand-drawn title -------------------------------------------------------- */

/** "hello" in joined-up writing, traced on squared paper: baseline 0, small letters 100 high, tall ones 220. */
const HELLO: number[][] = [
  [-42, 8], [-10, 38], [28, 112], [52, 182], [50, 218], [33, 222], [22, 192], [18, 120], [14, 50], [10, -2],
  [17, 48], [40, 88], [63, 98], [76, 80], [71, 40], [70, 12], [84, 0], [104, 12],
  [132, 34], [164, 52], [180, 76], [170, 97], [146, 92], [128, 62], [128, 26], [148, 2], [178, 2], [208, 24],
  [240, 68], [272, 140], [288, 196], [281, 221], [263, 215], [250, 170], [240, 90], [238, 30], [250, 2], [272, 3], [296, 24],
  [328, 72], [358, 142], [372, 196], [366, 221], [348, 215], [335, 170], [326, 90], [324, 30], [336, 2], [358, 3], [384, 26],
  [404, 62], [432, 92], [458, 96], [478, 76], [480, 42], [462, 10], [434, -1], [411, 12], [406, 42], [418, 74], [442, 90], [468, 84], [494, 72], [522, 74], [546, 90],
];

function helloDrawing(): Item[] {
  const k = 0.00255;
  const at = ([x, y]: number[]) => [(x - 252) * k, (100 - y) * k - 0.02];
  const cream = rgb(255, 241, 214);
  const coral = rgb(255, 128, 104);
  const word = HELLO.map(at);
  // the pen is heavier going down than going up
  const w = word.map(([, y], i) => {
    const down = i ? Math.max(0, y - word[i - 1][1]) : 0;
    return Math.min(1, 0.42 + Math.min(0.58, down * 9) + (i < 2 || i > word.length - 3 ? -0.12 : 0));
  });
  return drawing([
    { smooth: true, stroke: cream, width: 0.034, subs: [{ p: word.flat(), w }] },
    { smooth: true, stroke: coral, width: 0.022, subs: [penLine([[10, -52], [150, -70], [300, -58], [430, -44], [520, -52]].map(at))] },
    ...[[505, 172, 522, 205], [540, 148, 575, 164], [468, 190, 466, 226]].map(([x0, y0, x1, y1]) => ({ stroke: coral, width: 0.018, subs: [penLine([at([x0, y0]), at([x1, y1])], false)] })),
  ]);
}

export function handDrawnTitleGraph(): GraphDoc {
  // written from a fifth of the loop on; the finished word holds to the end and on into the next start
  const curve = { keys: [{ t: 0, v: 1, interp: 'hold' }, { t: 0.18, v: 0, interp: 'linear' }, { t: 0.82, v: 1, interp: 'hold' }, { t: 1, v: 1, interp: 'hold' }] };
  return build(
    'Hand-drawn title',
    [
      { id: 'bg', type: 'gradient', label: 'Background', at: [0, 0], params: { kind: 'radial', scale: 1.5, colors: [[0.13, 0.35, 0.4], [0.07, 0.16, 0.27], [0.04, 0.06, 0.15]] } },
      { id: 'timing', type: 'keyframes', label: 'Writing speed', at: [0, 320], params: { curve } },
      { id: 'word', type: 'draw', label: 'The word', at: [300, 200], params: { items: helloDrawing() } },
      { id: 'comp', type: 'stack', label: 'Word on background', at: [600, 0] },
      { id: 'grain', type: 'grain', at: [860, 0], params: { amount: 0.07 } },
      { id: 'out', type: 'image-out', at: [1120, 0] },
    ],
    ['bg>word.reference', 'timing.value>word.drawn', 'bg>comp.images', 'word>comp.images', 'comp>grain', 'grain>out'],
    { duration: 5 },
  );
}

/* --------------------------------------------------------- Sticker sheet --------------------------------------------------------- */

function stickerDrawing(): Item[] {
  const ink = rgb(50, 36, 66);
  const red = rgb(240, 82, 94);
  const yellow = rgb(255, 201, 60);
  const orange = rgb(255, 140, 56);
  const blue = rgb(108, 180, 238);
  const green = rgb(72, 184, 132);
  const pink = rgb(246, 140, 184);
  const cream = rgb(255, 238, 208);
  const white = rgb(255, 255, 255);
  const line = { stroke: ink, width: 0.011 };
  const eye = (x: number, y: number): Omit<Item, 'id'> => makeEllipse({ x0: x - 0.012, y0: y - 0.017, x1: x + 0.012, y1: y + 0.017 }, { id: '', fill: ink });
  const smile = (x: number, y: number, k = 1): Omit<Item, 'id'> => ({ smooth: true, ...line, subs: [penLine([[x - 0.028 * k, y], [x, y + 0.018 * k], [x + 0.028 * k, y]], false)] });
  const face = (x: number, y: number) => [eye(x - 0.04, y), eye(x + 0.04, y), smile(x, y + 0.03)];
  const [L, M, R, T, B] = [-0.42, 0, 0.42, -0.23, 0.23];
  return drawing([
    // heart
    { smooth: true, fill: red, ...line, subs: [round(48, (a) => [L + 0.0096 * 16 * Math.sin(a) ** 3, T - 0.008 - 0.0096 * (13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a))])] },
    { smooth: true, stroke: white, width: 0.018, subs: [penLine([[L - 0.115, T - 0.035], [L - 0.095, T - 0.08], [L - 0.055, T - 0.095]])] },
    ...face(L, T - 0.01),
    // star
    { fill: yellow, ...line, subs: [closed(Array.from({ length: 10 }, (_, i) => [M + Math.sin((i * Math.PI) / 5) * (i % 2 ? 0.088 : 0.175), T + 0.012 - Math.cos((i * Math.PI) / 5) * (i % 2 ? 0.088 : 0.175)]))] },
    ...face(M, T + 0.004),
    // flower
    { fill: pink, subs: Array.from({ length: 6 }, (_, i) => disc(R + Math.cos((i * Math.PI) / 3) * 0.092, T + Math.sin((i * Math.PI) / 3) * 0.092, 0.068)) },
    { fill: yellow, ...line, subs: [disc(R, T, 0.074)] },
    ...face(R, T - 0.008),
    // cloud with rain
    { fill: blue, subs: [disc(L - 0.085, B - 0.005, 0.07), disc(L - 0.005, B - 0.055, 0.095), disc(L + 0.085, B - 0.01, 0.075), disc(L, B + 0.015, 0.14, 0.055)] },
    ...face(L, B - 0.035),
    ...[[-0.08, 0.1], [0, 0.125], [0.08, 0.1]].map(([x, y]) => ({ stroke: blue, width: 0.022, subs: [penLine([[L + x + 0.012, B + y], [L + x - 0.008, B + y + 0.048]], false)] })),
    // lightning
    { fill: orange, ...line, subs: [closed([[M + 0.02, B - 0.18], [M - 0.105, B + 0.03], [M - 0.012, B + 0.022], [M - 0.052, B + 0.185], [M + 0.11, B - 0.045], [M + 0.014, B - 0.038], [M + 0.085, B - 0.18]])] },
    // mushroom
    { smooth: true, fill: cream, ...line, subs: [closed([[R - 0.06, B + 0.01], [R + 0.06, B + 0.01], [R + 0.078, B + 0.12], [R + 0.05, B + 0.16], [R - 0.05, B + 0.16], [R - 0.078, B + 0.12]])] },
    { fill: green, ...line, subs: [closed([...Array.from({ length: 25 }, (_, i) => [R - Math.cos((i / 24) * Math.PI) * 0.17, B + 0.022 - Math.sin((i / 24) * Math.PI) * 0.185]), [R + 0.09, B + 0.045], [R - 0.09, B + 0.045]])] },
    { fill: white, subs: [disc(R - 0.082, B - 0.055, 0.031), disc(R + 0.018, B - 0.112, 0.035), disc(R + 0.092, B - 0.036, 0.027)] },
    eye(R - 0.028, B + 0.082),
    eye(R + 0.028, B + 0.082),
    smile(R, B + 0.108, 0.8),
  ]);
}

export function stickerSheetGraph(): GraphDoc {
  return build(
    'Sticker sheet',
    [
      { id: 'page', type: 'solid', label: 'Page', at: [0, 0], params: { color: [0.86, 0.83, 0.93, 1] } },
      { id: 'art', type: 'draw', label: 'Six stickers', at: [0, 300], params: { items: stickerDrawing() } },
      { id: 'rim', type: 'outline', label: 'White rim', at: [300, 300], params: { thickness: 22, color: [1, 1, 1, 1] } },
      { id: 'shadow', type: 'sprite-shadow', label: 'Shadow', at: [600, 300], params: { offset: [7, 11], opacity: 0.22, color: [0.16, 0.08, 0.3, 1] } },
      { id: 'sheet', type: 'stack', label: 'Stickers on the page', at: [900, 0] },
      { id: 'out', type: 'image-out', at: [1160, 0] },
    ],
    ['page>art.reference', 'art>rim', 'rim>shadow', 'page>sheet.images', 'shadow>sheet.images', 'sheet>out'],
    { width: 1280, height: 960 },
  );
}
