/**
 * The built-in round lettering of Inflated Text: centre lines of capital letters 100 units tall (y down, 0 = cap height, 100 = baseline),
 * drawn with a fat round stroke. It needs no font file or canvas, so it looks the same on every device and in the command line.
 * Accented letters are built from the base letter plus a mark above or below (Unicode decomposition).
 */

/** Stroke width in letter units. */
export const BALLOON_STROKE = 33;
/** Width of accent marks. */
const MARK_STROKE = 22;

export interface Stroke {
  /** [x0, y0, x1, y1] segments of the centre line. A dot is a segment of length 0. */
  segs: [number, number, number, number][];
  width: number;
}

export interface BalloonGlyph {
  /** width of the centre line box (advance without the stroke) */
  w: number;
  strokes: Stroke[];
}

/** `M x y`, `L x y`, `C x1 y1 x2 y2 x y`, `Z`: the little language of the table below. */
export function flattenPath(d: string, steps = 14): [number, number, number, number][] {
  const out: [number, number, number, number][] = [];
  const tok = d.match(/[MLCZ]|-?\d*\.?\d+/g) ?? [];
  let i = 0, x = 0, y = 0, sx = 0, sy = 0, cmd = '';
  const num = () => Number(tok[i++]);
  const line = (nx: number, ny: number) => {
    out.push([x, y, nx, ny]);
    x = nx;
    y = ny;
  };
  while (i < tok.length) {
    if (/[MLCZ]/.test(tok[i])) cmd = tok[i++];
    if (cmd === 'M') {
      x = num();
      y = num();
      sx = x;
      sy = y;
      cmd = 'L';
    } else if (cmd === 'L') line(num(), num());
    else if (cmd === 'C') {
      const x1 = num(), y1 = num(), x2 = num(), y2 = num(), x3 = num(), y3 = num();
      const x0 = x, y0 = y;
      for (let k = 1; k <= steps; k++) {
        const t = k / steps, u = 1 - t;
        line(u * u * u * x0 + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, u * u * u * y0 + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3);
      }
    } else if (cmd === 'Z') {
      line(sx, sy);
      cmd = '';
    } else break;
  }
  return out;
}

const O = 'M36 0 C-12 0 -12 100 36 100 C84 100 84 0 36 0 Z';
const TABLE: Record<string, [number, string]> = {
  A: [72, 'M0 100 L36 0 L72 100 M16 68 L56 68'],
  B: [62, 'M0 0 L0 100 L32 100 C72 100 72 48 32 48 L0 48 M32 48 C66 48 66 0 30 0 L0 0'],
  C: [66, 'M66 16 C50 -6 0 -8 0 50 C0 108 50 106 66 84'],
  D: [66, 'M0 0 L0 100 L22 100 C80 100 80 0 22 0 Z'],
  E: [54, 'M54 0 L0 0 L0 100 L54 100 M0 50 L42 50'],
  F: [54, 'M54 0 L0 0 L0 100 M0 50 L42 50'],
  G: [72, 'M66 14 C48 -7 0 -5 0 50 C0 106 54 110 72 84 L72 58 L46 58'],
  H: [60, 'M0 0 L0 100 M60 0 L60 100 M0 50 L60 50'],
  I: [1, 'M0 0 L1 100'],
  J: [52, 'M52 0 L52 68 C52 110 0 110 0 72'],
  K: [62, 'M0 0 L0 100 M60 0 L2 58 M22 40 L62 100'],
  L: [52, 'M0 0 L0 100 L52 100'],
  M: [80, 'M0 100 L4 0 L40 58 L76 0 L80 100'],
  N: [62, 'M0 100 L0 0 L62 100 L62 0'],
  O: [72, O],
  P: [60, 'M0 100 L0 0 L30 0 C72 0 72 58 30 58 L0 58'],
  Q: [72, `${O} M46 70 L74 104`],
  R: [62, 'M0 100 L0 0 L32 0 C72 0 72 54 32 54 L0 54 M32 54 L62 100'],
  S: [64, 'M60 13 C44 -7 3 -3 3 25 C3 54 64 46 64 75 C64 105 18 108 0 87'],
  T: [68, 'M0 0 L68 0 M34 0 L34 100'],
  U: [64, 'M0 0 L0 66 C0 111 64 111 64 66 L64 0'],
  V: [70, 'M0 0 L35 100 L70 0'],
  W: [104, 'M0 0 L24 100 L52 30 L80 100 L104 0'],
  X: [66, 'M0 0 L66 100 M66 0 L0 100'],
  Y: [68, 'M0 0 L34 52 L68 0 M34 52 L34 100'],
  Z: [62, 'M0 0 L60 0 L0 100 L62 100'],
  0: [60, 'M30 0 C-10 0 -10 100 30 100 C70 100 70 0 30 0 Z'],
  1: [34, 'M0 22 L30 0 L30 100'],
  2: [60, 'M2 24 C10 -10 64 -8 60 28 C58 50 20 72 0 100 L60 100'],
  3: [58, 'M2 8 C30 -12 58 4 56 25 C54 44 36 48 24 48 C44 48 60 56 58 76 C56 104 18 108 0 90'],
  4: [64, 'M46 100 L46 0 L0 72 L64 72'],
  5: [58, 'M54 0 L8 0 L4 46 C24 34 58 40 58 70 C58 106 16 108 0 90'],
  6: [60, 'M50 4 C20 14 0 40 0 68 C0 112 60 110 60 70 C60 40 20 36 2 58'],
  7: [60, 'M0 0 L60 0 L22 100'],
  8: [56, 'M28 48 C-3 48 -3 0 28 0 C59 0 59 48 28 48 C-8 48 -8 100 28 100 C64 100 64 48 28 48 Z'],
  9: [60, 'M58 42 C40 64 0 60 0 30 C0 -10 60 -12 60 32 C60 60 40 86 10 96'],
  '.': [1, 'M0 100 L0.5 100'],
  ',': [8, 'M8 98 L0 118'],
  '!': [1, 'M0 0 L0 64 M0 100 L0.5 100'],
  '?': [54, 'M0 18 C8 -8 56 -8 54 24 C52 46 26 44 26 66 M26 100 L26.5 100'],
  "'": [6, 'M6 0 L2 20'],
  '-': [36, 'M0 58 L36 58'],
  '+': [52, 'M0 52 L52 52 M26 26 L26 78'],
  ':': [1, 'M0 36 L0.5 36 M0 98 L0.5 98'],
  '/': [52, 'M0 100 L52 0'],
  '&': [70, 'M66 100 L14 34 C0 16 14 0 30 0 C52 0 54 30 28 44 C-12 62 -4 100 28 100 C48 100 62 84 66 60'],
  '#': [72, 'M22 4 L12 96 M58 4 L48 96 M4 32 L72 32 M0 68 L68 68'],
  '♥': [76, 'M38 92 C10 70 0 52 0 30 C0 -2 34 -6 38 22 C42 -6 76 -2 76 30 C76 52 66 70 38 92 Z M38 40 L38 70 M24 34 L40 54 M52 34 L36 54'],
  Ł: [56, 'M6 0 L6 100 L56 100 M-6 62 L34 38'],
  Ø: [72, `${O} M8 100 L64 0`],
};

const ALIASES: Record<string, string> = { '’': "'", '‘': "'", '–': '-', '—': '-', '·': '.' };

/** The combining mark as centre lines around x = 0; `top` marks sit above the cap (y about -38), the cedilla and ogonek below. */
const MARKS: Record<string, string> = {
  '́': 'M-7 -30 L13 -46',
  '̀': 'M7 -30 L-13 -46',
  '̋': 'M-24 -30 L-9 -46 M8 -30 L23 -46',
  '̈': 'M-19 -38 L-18.5 -38 M19 -38 L19.5 -38',
  '̂': 'M-17 -30 L0 -45 L17 -30',
  '̌': 'M-17 -45 L0 -30 L17 -45',
  '̃': 'M-20 -34 C-10 -52 6 -24 20 -42',
  '̊': 'M0 -52 C-13 -52 -13 -30 0 -30 C13 -30 13 -52 0 -52 Z',
  '̄': 'M-16 -38 L16 -38',
  '̆': 'M-16 -45 C-12 -24 12 -24 16 -45',
  '̇': 'M0 -38 L0.5 -38',
  '̧': 'M4 116 C18 124 8 142 -10 136',
  '̨': 'M8 114 C-8 122 -2 138 14 134',
};

/** The glyph of one character (lower case draws as capitals). Null when this lettering has no shape for it. */
export function balloonGlyph(ch: string): BalloonGlyph | null {
  const whole = ALIASES[ch] ?? ch;
  // only the small ss has no capital form worth drawing: spell it out before upper-casing is the caller's business
  const up = whole.toUpperCase();
  const parts = Array.from(up.normalize('NFD'));
  const base = TABLE[parts[0]] ?? TABLE[up];
  if (!base) return null;
  const [w, path] = base;
  const strokes: Stroke[] = [{ segs: flattenPath(path), width: BALLOON_STROKE }];
  if (TABLE[parts[0]]) {
    for (const mark of parts.slice(1)) {
      const d = MARKS[mark];
      if (!d) continue;
      const cx = w / 2 + (parts[0] === 'L' && (mark === '́' || mark === '̌') ? -w * 0.2 : 0);
      strokes.push({ segs: flattenPath(d).map(([a, b, c, e]) => [a + cx, b, c + cx, e]), width: MARK_STROKE });
    }
  }
  return { w, strokes };
}
