/**
 * The symbols of Inflated Text: a word such as `:heart:` is one inflated shape. Each is a short list of strokes, filled outlines,
 * discs and cut-outs in a 200 x 200 box, rasterised here without any canvas (so it is the same in Node, the browser and a web page)
 * and turned into a distance field like a letter's.
 */
import { flattenPath } from './balloon-font';
import { coverageField, type Field } from './inflate';

type Op = { hole?: boolean } & (
  | { k: 'line'; d: string; w: number }
  | { k: 'fill'; d: string }
  | { k: 'ring'; x: number; y: number; r: number; w: number }
  | { k: 'disc'; x: number; y: number; r: number }
  | { k: 'box'; x: number; y: number; w: number; h: number; r: number }
);

const line = (d: string, w: number): Op => ({ k: 'line', d, w });
const fill = (d: string): Op => ({ k: 'fill', d });
const ring = (x: number, y: number, r: number, w: number): Op => ({ k: 'ring', x, y, r, w });
const disc = (x: number, y: number, r: number): Op => ({ k: 'disc', x, y, r });
const box = (x: number, y: number, w: number, h: number, r: number): Op => ({ k: 'box', x, y, w, h, r });
const cut = (...ops: Op[]): Op[] => ops.map((o) => ({ ...o, hole: true }));

/** name: [tube radius in box units, drawing]. */
const SYMBOLS: Record<string, [number, Op[]]> = {
  fang: [13, [
    line('M40 45 C75 22 125 22 160 45', 30),
    fill('M36 46 C28 98 48 150 88 180 C74 134 78 96 80 52 Z'),
    fill('M164 46 C172 98 152 150 112 180 C126 134 122 96 120 52 Z'),
    line('M40 46 C38 100 52 140 78 164', 10),
    line('M160 46 C162 100 148 140 122 164', 10),
  ]],
  apple: [17, [
    fill('M100 66 C74 44 28 52 30 108 C32 156 66 192 100 172 C134 192 168 156 170 108 C172 52 126 44 100 66 Z'),
    ...cut(disc(182, 96, 30)),
    line('M100 62 C98 40 104 26 116 16', 17),
    fill('M96 40 C74 14 46 18 36 30 C52 54 80 54 96 40 Z'),
  ]],
  wheel: [14, [ring(100, 100, 74, 30), line('M36 100 L164 100 M100 100 L100 170', 25), disc(100, 100, 30)]],
  car: [15, [
    fill('M18 140 L18 112 C18 98 30 96 46 94 L68 62 C72 54 80 50 92 50 L136 50 C148 50 154 56 162 70 L174 94 C186 98 188 104 188 116 L188 140 Z'),
    ...cut(fill('M76 66 L98 66 L98 90 L60 90 Z'), fill('M118 66 L140 66 L154 90 L118 90 Z'), disc(56, 142, 27), disc(150, 142, 27)),
    disc(56, 144, 21),
    disc(150, 144, 21),
  ]],
  glasses: [10, [
    ring(54, 104, 34, 20),
    ring(146, 104, 34, 20),
    line('M87 96 C94 86 106 86 113 96', 18),
    line('M22 98 C14 80 14 64 24 56 M178 98 C186 80 186 64 176 56', 17),
  ]],
  orbit: [12, [
    disc(100, 100, 48),
    ...cut(line('M14 140 C40 168 180 100 188 58', 42)),
    line('M52 90 C22 108 8 126 16 138 C30 162 90 138 126 118 C166 96 196 66 184 56 C178 50 164 50 148 56', 20),
    disc(40, 42, 14),
    disc(164, 162, 11),
  ]],
  flame: [18, [
    fill('M108 12 C112 52 160 70 162 122 C164 166 134 190 100 190 C64 190 36 164 38 124 C40 98 52 84 64 72 C66 92 72 100 82 106 C74 68 84 34 108 12 Z'),
    ...cut(fill('M102 112 C106 130 126 138 124 156 C122 178 78 178 78 154 C78 138 96 132 102 112 Z')),
  ]],
  helmet: [17, [
    disc(100, 96, 68),
    disc(31, 96, 21),
    disc(169, 96, 21),
    line('M128 36 L150 10', 11),
    disc(154, 9, 12),
    fill('M52 172 C78 150 122 150 148 172 L150 188 L50 188 Z'),
    ...cut(fill('M76 58 C90 54 110 54 124 58 C146 64 150 78 148 98 C146 122 132 132 100 132 C68 132 54 122 52 98 C50 78 54 64 76 58 Z')),
    fill('M80 74 C92 69 108 69 120 74 C134 80 134 114 116 117 C106 119 94 119 84 117 C66 114 66 80 80 74 Z'),
  ]],
  goose: [14, [
    fill('M58 128 C70 104 108 112 126 116 C150 118 166 112 184 100 C186 146 156 176 112 176 C74 176 52 156 58 128 Z'),
    line('M84 132 C64 110 62 90 72 68 C78 54 80 46 76 42', 27),
    disc(74, 40, 27),
    fill('M54 36 L14 50 L56 60 Z'),
    ...cut(fill('M74 50 C52 36 58 22 66 24 C71 24 74 28 74 30 C74 28 77 24 82 24 C90 22 96 36 74 50 Z')),
    line('M96 172 L96 190 L80 190 M130 172 L130 190 L114 190', 11),
  ]],
  target: [11, [ring(100, 100, 64, 24), line('M100 10 L100 52 M100 148 L100 190 M10 100 L52 100 M148 100 L190 100', 20), disc(100, 100, 22)]],
  note: [15, [line('M72 154 L72 48 L160 26 L160 134', 22), line('M72 70 L160 48', 20), disc(54, 156, 30), disc(142, 136, 30)]],
  heart: [34, [fill('M100 178 C58 148 16 114 16 72 C16 42 38 24 62 24 C80 24 94 34 100 50 C106 34 120 24 138 24 C162 24 184 42 184 72 C184 114 142 148 100 178 Z')]],
  nodes: [13, [box(14, 30, 66, 46, 14), box(120, 76, 66, 46, 14), box(20, 132, 66, 46, 14), line('M76 53 C106 53 92 92 122 92 M82 155 C112 155 92 108 122 108', 15)]],
  scorpion: [9, [
    fill('M100 92 C122 92 128 116 124 134 C120 156 80 156 76 134 C72 116 78 92 100 92 Z'),
    line('M100 148 C100 172 130 188 154 172 C178 154 176 124 156 116', 20),
    fill('M164 122 L134 98 L166 102 Z'),
    disc(156, 116, 13),
    line('M82 104 C56 100 48 84 52 62 M118 104 C144 100 152 84 148 62', 17),
    disc(50, 48, 23),
    disc(150, 48, 23),
    ...cut(fill('M50 52 L36 16 L66 16 Z'), fill('M150 52 L134 16 L164 16 Z')),
    line('M80 120 L50 116 L36 132 M82 134 L56 142 L48 164 M120 120 L150 116 L166 130 M118 136 L134 148 L132 164', 10),
  ]],
};

export const SYMBOL_NAMES: readonly string[] = Object.keys(SYMBOLS);

/** The symbol a word names (`:heart:`), or null when the word is not one. */
export function symbolName(word: string): string | null {
  const m = /^:([a-z]+):$/i.exec(word.trim());
  const name = m?.[1].toLowerCase();
  return name && Object.hasOwn(SYMBOLS, name) ? name : null;
}

/** Box units across one tile: the 200 box with a margin of 12. */
const SPAN = 224;
const MARGIN = 12;

/** Which of `n` x `n` texels (texel centres) are inside the drawing. */
function coverage(ops: Op[], n: number, thick: number): Uint8Array {
  const out = new Uint8Array(n * n);
  const unit = SPAN / n;
  const at = (i: number) => (i + 0.5) * unit - MARGIN;
  const span = (a: number, b: number): [number, number] => [Math.max(0, Math.floor((a + MARGIN) / unit - 0.5)), Math.min(n - 1, Math.ceil((b + MARGIN) / unit - 0.5))];
  const paint = (x0: number, x1: number, y0: number, y1: number, value: number, inside: (x: number, y: number) => boolean) => {
    const [i0, i1] = span(x0, x1);
    const [j0, j1] = span(y0, y1);
    for (let j = j0; j <= j1; j++) for (let i = i0; i <= i1; i++) if (inside(at(i), at(j))) out[j * n + i] = value;
  };
  for (const op of ops) {
    const value = op.hole ? 0 : 1;
    if (op.k === 'line') {
      const half = (op.w * thick) / 2;
      for (const [ax, ay, bx, by] of flattenPath(op.d)) {
        const dx = bx - ax, dy = by - ay, len = dx * dx + dy * dy;
        paint(Math.min(ax, bx) - half, Math.max(ax, bx) + half, Math.min(ay, by) - half, Math.max(ay, by) + half, value, (x, y) => {
          const h = len > 0 ? Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / len)) : 0;
          return Math.hypot(x - ax - dx * h, y - ay - dy * h) <= half;
        });
      }
    } else if (op.k === 'ring') {
      const half = (op.w * thick) / 2;
      const o = op.r + half;
      paint(op.x - o, op.x + o, op.y - o, op.y + o, value, (x, y) => Math.abs(Math.hypot(x - op.x, y - op.y) - op.r) <= half);
    } else if (op.k === 'disc') {
      paint(op.x - op.r, op.x + op.r, op.y - op.r, op.y + op.r, value, (x, y) => Math.hypot(x - op.x, y - op.y) <= op.r);
    } else if (op.k === 'box') {
      paint(op.x, op.x + op.w, op.y, op.y + op.h, value, (x, y) => Math.hypot(Math.max(op.x + op.r - x, 0, x - op.x - op.w + op.r), Math.max(op.y + op.r - y, 0, y - op.y - op.h + op.r)) <= op.r);
    } else {
      // scanline fill, nonzero winding (every outline ends closed)
      const segs = flattenPath(op.d);
      const [j0, j1] = span(Math.min(...segs.map((s) => Math.min(s[1], s[3]))), Math.max(...segs.map((s) => Math.max(s[1], s[3]))));
      for (let j = j0; j <= j1; j++) {
        const y = at(j);
        const hits: [number, number][] = [];
        for (const [ax, ay, bx, by] of segs) if (ay <= y !== by <= y) hits.push([ax + ((y - ay) / (by - ay)) * (bx - ax), by > ay ? 1 : -1]);
        hits.sort((a, b) => a[0] - b[0]);
        let wind = 0;
        for (let h = 0; h + 1 < hits.length; h++) {
          wind += hits[h][1];
          if (wind === 0) continue;
          const [i0, i1] = span(hits[h][0], hits[h + 1][0]);
          for (let i = i0; i <= i1; i++) if (at(i) >= hits[h][0] && at(i) <= hits[h + 1][0]) out[j * n + i] = value;
        }
      }
    }
  }
  return out;
}

/** The distance field of a symbol, its drawing centred in the tile; null for an unknown name. */
export function symbolField(name: string, thick: number): Field | null {
  if (!Object.hasOwn(SYMBOLS, name)) return null;
  const [rad, ops] = SYMBOLS[name];
  return coverageField(`y|${name}|${thick.toFixed(3)}`, (n) => coverage(ops, n, thick), (rad / SPAN) * thick);
}
