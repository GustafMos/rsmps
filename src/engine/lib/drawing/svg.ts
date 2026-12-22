/**
 * Draw node: SVG in and out. Pure (no DOM, runs in Node).
 *
 * A file read here is untrusted: it goes through the small tokenizer below, never through the browser's parser; nothing in it is run
 * or fetched (scripts, event attributes, links to elsewhere, DOCTYPE and its entities are ignored), and its size, nesting, `use`
 * copies, items and points are capped.
 */
import { MAX_ITEMS, MAX_POINTS, readItems, roundItem, simplify, type Item, type Matrix, type RGBA, type Sub } from './model';
import { curveControls, flatten, type Line } from './outline';

export const MAX_SVG_CHARS = 10 * 1024 * 1024;
const MAX_DEPTH = 3000;
const MAX_ELEMENTS = 200_000;
/** Elements drawn, `use` copies included. */
const MAX_VISITS = 100_000;
/** Characters of attributes read, `use` copies included. */
const MAX_WORK = 40_000_000;
const MAX_USE_DEPTH = 8;
const MAX_RULES = 2000;
/** Largest distance between a curve and its straight pieces, in drawing units. */
const TOLERANCE = 0.0003;

/* ---------- XML ---------- */

interface XNode {
  tag: string;
  attrs: Record<string, string>;
  kids: XNode[];
  text: string;
}

const ENTITY: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
function decode(s: string): string {
  if (!s.includes('&')) return s;
  return s.replace(/&(#x[0-9a-fA-F]{1,8}|#[0-9]{1,8}|amp|lt|gt|quot|apos);/g, (all, e: string) => {
    if (e[0] !== '#') return ENTITY[e];
    const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });
}

const isSpace = (c: string) => c === ' ' || c === '\n' || c === '\t' || c === '\r';
const ends = (c: string) => isSpace(c) || c === '/' || c === '>' || c === '<' || c === '=';
const local = (name: string) => (name.startsWith('svg:') ? name.slice(4) : name);

/** The element tree. Unclosed tags close at the end; a stray closing tag is ignored. */
function parseXml(s: string): XNode | null {
  const n = s.length;
  const top: XNode = { tag: '', attrs: {}, kids: [], text: '' };
  const stack = [top];
  const open = new Map<string, number>();
  let count = 0;
  let i = 0;
  const after = (mark: string, from: number) => {
    const at = s.indexOf(mark, from);
    return at < 0 ? n : at + mark.length;
  };
  const addText = (from: number, to: number) => {
    const here = stack[stack.length - 1];
    if (here.tag === 'style' && to > from) here.text += decode(s.slice(from, to));
  };
  const name = () => {
    const from = i;
    while (i < n && !ends(s[i])) i++;
    return s.slice(from, i);
  };
  const space = () => {
    while (i < n && isSpace(s[i])) i++;
  };
  while (i < n) {
    const lt = s.indexOf('<', i);
    if (lt < 0) break;
    addText(i, lt);
    i = lt + 1;
    if (s.startsWith('!--', i)) i = after('-->', i + 3);
    else if (s.startsWith('![CDATA[', i)) {
      const end = s.indexOf(']]>', i + 8);
      const here = stack[stack.length - 1];
      if (here.tag === 'style') here.text += s.slice(i + 8, end < 0 ? n : end);
      i = end < 0 ? n : end + 3;
    } else if (s[i] === '!') {
      // DOCTYPE: skipped whole, its inner [ ] part included; nothing it declares is used
      let brackets = 0;
      let quote = '';
      for (; i < n; i++) {
        const c = s[i];
        if (quote) quote = c === quote ? '' : quote;
        else if (c === '"' || c === "'") quote = c;
        else if (c === '[') brackets++;
        else if (c === ']') brackets--;
        else if (c === '>' && brackets <= 0) break;
      }
      i++;
    } else if (s[i] === '?') i = after('?>', i);
    else if (s[i] === '/') {
      i++;
      const tag = local(name());
      i = after('>', i);
      if (!open.get(tag)) continue;
      while (stack.length > 1) {
        const done = stack.pop()!;
        open.set(done.tag, open.get(done.tag)! - 1);
        if (done.tag === tag) break;
      }
    } else {
      const tag = local(name());
      if (!tag) continue; // a lone "<"
      const node: XNode = { tag, attrs: Object.create(null) as Record<string, string>, kids: [], text: '' };
      let empty = false;
      while (i < n) {
        space();
        const c = s[i];
        if (c === '>') {
          i++;
          break;
        }
        if (c === '<') break;
        if (c === '/' || c === '=') {
          if (c === '/' && s[i + 1] === '>') {
            empty = true;
            i += 2;
            break;
          }
          i++;
          continue;
        }
        const key = name();
        space();
        let value = '';
        if (s[i] === '=') {
          i++;
          space();
          const q = s[i];
          if (q === '"' || q === "'") {
            const end = s.indexOf(q, i + 1);
            value = s.slice(i + 1, end < 0 ? n : end);
            i = end < 0 ? n : end + 1;
          } else value = name();
        }
        node.attrs[key] ??= decode(value);
      }
      if (++count > MAX_ELEMENTS) throw new Error('This SVG has too many parts to import.');
      stack[stack.length - 1].kids.push(node);
      if (!empty) {
        if (stack.length > MAX_DEPTH) throw new Error('This SVG is nested too deeply to import.');
        stack.push(node);
        open.set(tag, (open.get(tag) ?? 0) + 1);
      }
    }
  }
  return top.kids.find((k) => k.tag === 'svg') ?? null;
}

/* ---------- numbers, colours, transforms, styles ---------- */

const NUMBER = /[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/y;

/** Reads numbers one after another, over spaces and commas. */
class Scan {
  i = 0;
  constructor(readonly s: string) {}
  skip() {
    while (this.i < this.s.length && (isSpace(this.s[this.i]) || this.s[this.i] === ',')) this.i++;
  }
  number(): number | null {
    this.skip();
    NUMBER.lastIndex = this.i;
    const m = NUMBER.exec(this.s);
    if (!m) return null;
    this.i = NUMBER.lastIndex;
    return Number(m[0]);
  }
  /** An arc flag: a single 0 or 1, which may touch what follows. */
  flag(): number | null {
    this.skip();
    const c = this.s[this.i];
    if (c !== '0' && c !== '1') return null;
    this.i++;
    return Number(c);
  }
}

function numbers(s: string | undefined, max = Infinity): number[] {
  const out: number[] = [];
  const scan = new Scan(s ?? '');
  for (let v = scan.number(); v !== null && out.length < max; v = scan.number()) out.push(v);
  return out;
}

const UNITS: Record<string, number> = { px: 1, pt: 4 / 3, pc: 16, mm: 96 / 25.4, cm: 96 / 2.54, in: 96, em: 16, ex: 8, '': 1 };
/** A length in user units; `full` is what 100% means. */
function length(s: string | undefined, full: number, fallback = 0): number {
  if (s === undefined) return fallback;
  const scan = new Scan(s);
  const v = scan.number();
  if (v === null) return fallback;
  const unit = s.slice(scan.i, scan.i + 8).trim().toLowerCase();
  const out = unit === '%' ? (v / 100) * full : v * (UNITS[unit] ?? 1);
  return Number.isFinite(out) ? out : fallback;
}

const NAMES =
  'aliceblue:f0f8ff,antiquewhite:faebd7,aqua:00ffff,aquamarine:7fffd4,azure:f0ffff,beige:f5f5dc,bisque:ffe4c4,black:000000,blanchedalmond:ffebcd,blue:0000ff,blueviolet:8a2be2,brown:a52a2a,burlywood:deb887,cadetblue:5f9ea0,chartreuse:7fff00,chocolate:d2691e,coral:ff7f50,cornflowerblue:6495ed,cornsilk:fff8dc,crimson:dc143c,cyan:00ffff,darkblue:00008b,darkcyan:008b8b,darkgoldenrod:b8860b,darkgray:a9a9a9,darkgreen:006400,darkgrey:a9a9a9,darkkhaki:bdb76b,darkmagenta:8b008b,darkolivegreen:556b2f,darkorange:ff8c00,darkorchid:9932cc,darkred:8b0000,darksalmon:e9967a,darkseagreen:8fbc8f,darkslateblue:483d8b,darkslategray:2f4f4f,darkslategrey:2f4f4f,darkturquoise:00ced1,darkviolet:9400d3,deeppink:ff1493,deepskyblue:00bfff,dimgray:696969,dimgrey:696969,dodgerblue:1e90ff,firebrick:b22222,floralwhite:fffaf0,forestgreen:228b22,fuchsia:ff00ff,gainsboro:dcdcdc,ghostwhite:f8f8ff,gold:ffd700,goldenrod:daa520,gray:808080,green:008000,greenyellow:adff2f,grey:808080,honeydew:f0fff0,hotpink:ff69b4,indianred:cd5c5c,indigo:4b0082,ivory:fffff0,khaki:f0e68c,lavender:e6e6fa,lavenderblush:fff0f5,lawngreen:7cfc00,lemonchiffon:fffacd,lightblue:add8e6,lightcoral:f08080,lightcyan:e0ffff,lightgoldenrodyellow:fafad2,lightgray:d3d3d3,lightgreen:90ee90,lightgrey:d3d3d3,lightpink:ffb6c1,lightsalmon:ffa07a,lightseagreen:20b2aa,lightskyblue:87cefa,lightslategray:778899,lightslategrey:778899,lightsteelblue:b0c4de,lightyellow:ffffe0,lime:00ff00,limegreen:32cd32,linen:faf0e6,magenta:ff00ff,maroon:800000,mediumaquamarine:66cdaa,mediumblue:0000cd,mediumorchid:ba55d3,mediumpurple:9370db,mediumseagreen:3cb371,mediumslateblue:7b68ee,mediumspringgreen:00fa9a,mediumturquoise:48d1cc,mediumvioletred:c71585,midnightblue:191970,mintcream:f5fffa,mistyrose:ffe4e1,moccasin:ffe4b5,navajowhite:ffdead,navy:000080,oldlace:fdf5e6,olive:808000,olivedrab:6b8e23,orange:ffa500,orangered:ff4500,orchid:da70d6,palegoldenrod:eee8aa,palegreen:98fb98,paleturquoise:afeeee,palevioletred:db7093,papayawhip:ffefd5,peachpuff:ffdab9,peru:cd853f,pink:ffc0cb,plum:dda0dd,powderblue:b0e0e6,purple:800080,rebeccapurple:663399,red:ff0000,rosybrown:bc8f8f,royalblue:4169e1,saddlebrown:8b4513,salmon:fa8072,sandybrown:f4a460,seagreen:2e8b57,seashell:fff5ee,sienna:a0522d,silver:c0c0c0,skyblue:87ceeb,slateblue:6a5acd,slategray:708090,slategrey:708090,snow:fffafa,springgreen:00ff7f,steelblue:4682b4,tan:d2b48c,teal:008080,thistle:d8bfd8,tomato:ff6347,turquoise:40e0d0,violet:ee82ee,wheat:f5deb3,white:ffffff,whitesmoke:f5f5f5,yellow:ffff00,yellowgreen:9acd32';
const NAMED = new Map(NAMES.split(',').map((x) => x.split(':') as [string, string]));

const unit = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);
/** "0.5" or "50%" of 1. */
const amount = (s: string | undefined, fallback = 1) => (s === undefined || !Number.isFinite(parseFloat(s)) ? fallback : unit(parseFloat(s) / (s.trim().endsWith('%') ? 100 : 1)));

export function parseColor(raw: string): RGBA | null {
  if (raw.length > 100) return null;
  const s = raw.trim().toLowerCase();
  if (s === 'transparent') return [0, 0, 0, 0];
  if (s === 'currentcolor') return [0, 0, 0, 1];
  const named = NAMED.get(s);
  const hex = named ?? (s[0] === '#' && /^#[0-9a-f]+$/.test(s) ? s.slice(1) : null);
  if (hex !== null) {
    const six = hex.length === 3 || hex.length === 4 ? [...hex].map((c) => c + c).join('') : hex;
    if (six.length !== 6 && six.length !== 8) return null;
    return [0, 2, 4, 6].map((i) => (i < six.length ? parseInt(six.slice(i, i + 2), 16) / 255 : 1)) as RGBA;
  }
  const open = s.indexOf('(');
  const fn = s.slice(0, open);
  if (open < 0 || !s.endsWith(')') || !/^(rgb|hsl)a?$/.test(fn)) return null;
  const parts = s.slice(open + 1, -1).split(/[\s,/]+/).filter(Boolean);
  if (parts.length < 3 || parts.slice(0, 3).some((x) => !Number.isFinite(parseFloat(x)))) return null;
  const a = amount(parts[3]);
  if (fn.startsWith('rgb')) return [...parts.slice(0, 3).map((x) => unit(parseFloat(x) / (x.endsWith('%') ? 100 : 255))), a] as RGBA;
  const h = (((parseFloat(parts[0]) % 360) + 360) % 360) / 30;
  const sat = amount(parts[1]);
  const light = amount(parts[2]);
  const f = (n: number) => light - sat * Math.min(light, 1 - light) * Math.max(-1, Math.min((n + h) % 12 - 3, 9 - ((n + h) % 12), 1));
  return [f(0), f(8), f(4), a];
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const mul = (m: Matrix, n: Matrix): Matrix => [
  m[0] * n[0] + m[2] * n[1],
  m[1] * n[0] + m[3] * n[1],
  m[0] * n[2] + m[2] * n[3],
  m[1] * n[2] + m[3] * n[3],
  m[0] * n[4] + m[2] * n[5] + m[4],
  m[1] * n[4] + m[3] * n[5] + m[5],
];
const move = (x: number, y: number): Matrix => [1, 0, 0, 1, x, y];

function parseTransform(s: string | undefined): Matrix {
  let m = IDENTITY;
  if (!s) return m;
  let at = 0;
  for (let steps = 0; steps < 1000; steps++) {
    const open = s.indexOf('(', at);
    const close = open < 0 ? -1 : s.indexOf(')', open);
    if (close < 0) break;
    const fn = s.slice(at, open).replace(/[\s,]/g, '');
    const v = numbers(s.slice(open + 1, close), 6);
    at = close + 1;
    const rad = ((v[0] ?? 0) * Math.PI) / 180;
    if (fn === 'matrix' && v.length === 6) m = mul(m, v as Matrix);
    else if (fn === 'translate' && v.length) m = mul(m, move(v[0], v[1] ?? 0));
    else if (fn === 'scale' && v.length) m = mul(m, [v[0], 0, 0, v[1] ?? v[0], 0, 0]);
    else if (fn === 'rotate' && v.length) {
      const [cx, cy] = [v[1] ?? 0, v[2] ?? 0];
      m = mul(mul(mul(m, move(cx, cy)), [Math.cos(rad), Math.sin(rad), -Math.sin(rad), Math.cos(rad), 0, 0]), move(-cx, -cy));
    } else if (fn === 'skewX' && v.length) m = mul(m, [1, 0, Math.tan(rad), 1, 0, 0]);
    else if (fn === 'skewY' && v.length) m = mul(m, [1, Math.tan(rad), 0, 1, 0, 0]);
  }
  return m;
}

const PROPS = new Set(['fill', 'stroke', 'stroke-width', 'fill-rule', 'opacity', 'fill-opacity', 'stroke-opacity', 'display', 'visibility', 'stroke-dasharray', 'marker', 'marker-start', 'marker-mid', 'marker-end', 'filter', 'mask', 'clip-path', 'stop-color', 'stop-opacity']);
type Decls = Record<string, string>;

function declarations(s: string, into: Decls): Decls {
  for (const part of s.split(';')) {
    const colon = part.indexOf(':');
    if (colon < 0) continue;
    const key = part.slice(0, colon).trim().toLowerCase();
    if (!PROPS.has(key)) continue;
    const bang = part.indexOf('!', colon);
    into[key] = part.slice(colon + 1, bang < 0 ? undefined : bang).trim();
  }
  return into;
}

interface Rule {
  tag: string;
  id: string;
  classes: string[];
  rank: number;
  decls: Decls;
}

/** `.class`, `#id` and `tag` rules of the style sheets, filed under the most telling part of their selector. */
function parseCss(css: string, skipped: Set<string>): Map<string, Rule[]> {
  let text = '';
  for (let at = 0; at < css.length; ) {
    const open = css.indexOf('/*', at);
    text += css.slice(at, open < 0 ? css.length : open) + ' ';
    if (open < 0) break;
    const close = css.indexOf('*/', open + 2);
    at = close < 0 ? css.length : close + 2;
  }
  const all = new Map<string, Rule>();
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf('{', at);
    if (open < 0) break;
    let depth = 1;
    let close = open + 1;
    for (; close < text.length; close++) {
      if (text[close] === '{') depth++;
      else if (text[close] === '}' && !--depth) break;
    }
    const head = text.slice(at, open);
    const selectors = head.slice(head.lastIndexOf(';') + 1);
    const body = text.slice(open + 1, close);
    at = close + 1;
    if (selectors.trim().startsWith('@')) continue;
    const decls = declarations(body, {});
    if (!Object.keys(decls).length) continue;
    for (const one of selectors.split(',')) {
      const sel = one.trim();
      const m = sel.length <= 200 ? /^(\*|[A-Za-z_][\w-]*)?((?:[.#][\w-]+)*)$/.exec(sel) : null;
      if (!sel || !m) continue;
      const old = all.get(sel);
      if (old) {
        Object.assign(old.decls, decls);
        continue;
      }
      if (all.size >= MAX_RULES) {
        skipped.add('some styles');
        break;
      }
      const parts = m[2].match(/[.#][\w-]+/g) ?? [];
      const classes = parts.filter((p) => p[0] === '.').map((p) => p.slice(1));
      const ids = parts.filter((p) => p[0] === '#').map((p) => p.slice(1));
      const tag = m[1] && m[1] !== '*' ? m[1] : '';
      all.set(sel, { tag, id: ids[0] ?? '', classes, rank: ids.length * 10000 + classes.length * 100 + (tag ? 1 : 0), decls: { ...decls } });
    }
  }
  const filed = new Map<string, Rule[]>();
  for (const rule of all.values()) {
    const key = rule.id ? `#${rule.id}` : rule.classes.length ? `.${rule.classes[0]}` : rule.tag || '*';
    const list = filed.get(key);
    if (list) list.push(rule);
    else filed.set(key, [rule]);
  }
  return filed;
}

/** The id of "url(#id)", with what follows it (the fallback paint). */
function urlRef(s: string): { id: string; rest: string } | null {
  if (s.length > 300 || !s.startsWith('url(')) return null;
  const close = s.indexOf(')');
  if (close < 0) return null;
  const inner = s.slice(4, close).trim().replace(/^["']|["']$/g, '');
  return { id: inner.startsWith('#') ? inner.slice(1) : '', rest: s.slice(close + 1).trim() };
}

const hrefOf = (node: XNode) => {
  const h = node.attrs.href ?? node.attrs['xlink:href'] ?? '';
  return h.startsWith('#') ? h.slice(1) : '';
};

/* ---------- reading ---------- */

interface Paint {
  color: RGBA | null;
  /** A gradient or pattern to look up; `color` is then the fallback. */
  ref?: string;
}
interface Inherited {
  fill: Paint;
  stroke: Paint;
  width: string;
  rule: string;
  fillOpacity: number;
  strokeOpacity: number;
  hidden: boolean;
  dashed: boolean;
  marked: boolean;
}

function paint(s: string | undefined, old: Paint): Paint {
  if (s === undefined) return old;
  if (s === 'none') return { color: null };
  const ref = urlRef(s);
  if (ref) return { color: ref.rest ? parseColor(ref.rest) : null, ref: ref.id };
  const color = parseColor(s);
  return color ? { color } : old;
}

/** Collects the points of one shape in drawing units, from calls in the shape's own coordinates. */
class Pen {
  subs: Sub[] = [];
  private p: number[] = [];
  private drawn = false;
  /** Current point and the start of the sub path, own coordinates. */
  x = 0;
  y = 0;
  private x0 = 0;
  private y0 = 0;

  constructor(
    private m: Matrix,
    private budget: { points: number; full: boolean },
  ) {}

  private put(x: number, y: number) {
    const [a, b, c, d, e, f] = this.m;
    const u = a * x + c * y + e;
    const v = b * x + d * y + f;
    if (!Number.isFinite(u) || !Number.isFinite(v)) return;
    const n = this.p.length;
    if (n && Math.abs(u - this.p[n - 2]) < 5e-5 && Math.abs(v - this.p[n - 1]) < 5e-5) return;
    if (this.budget.points <= 0) {
      this.budget.full = true;
      return;
    }
    this.budget.points--;
    this.p.push(u, v);
  }

  private begin() {
    if (!this.p.length) this.put(this.x, this.y);
    this.drawn = true;
  }

  /** Ends the running sub path. */
  end(closed = false) {
    const p = this.p;
    if (this.drawn && p.length) {
      const n = p.length;
      if (closed && n > 4 && Math.abs(p[0] - p[n - 2]) < 1e-4 && Math.abs(p[1] - p[n - 1]) < 1e-4) p.length -= 2;
      // nothing but one place: a dot
      if (p.length === 2) p.push(p[0], p[1]);
      this.subs.push({ p, ...(closed ? { closed: true as const } : {}) });
    }
    this.p = [];
    this.drawn = false;
  }

  moveTo(x: number, y: number) {
    this.end();
    this.x = this.x0 = x;
    this.y = this.y0 = y;
  }
  lineTo(x: number, y: number) {
    this.begin();
    this.put(x, y);
    this.x = x;
    this.y = y;
  }
  close() {
    this.begin();
    this.end(true);
    this.x = this.x0;
    this.y = this.y0;
  }
  cubic(x1: number, y1: number, x2: number, y2: number, x: number, y: number) {
    this.begin();
    const [a, b, c, d] = this.m;
    const bend = (px: number, py: number) => Math.hypot(a * px + c * py, b * px + d * py);
    const x0 = this.x;
    const y0 = this.y;
    // Wang's formula: how many straight pieces keep the curve within the tolerance
    const most = Math.max(bend(x0 - 2 * x1 + x2, y0 - 2 * y1 + y2), bend(x1 - 2 * x2 + x, y1 - 2 * y2 + y));
    const steps = Math.min(1024, Math.max(1, Math.ceil(Math.sqrt((0.75 * most) / TOLERANCE)))) || 1;
    for (let j = 1; j <= steps; j++) {
      const t = j / steps;
      const s = 1 - t;
      const q0 = s * s * s;
      const q1 = 3 * s * s * t;
      const q2 = 3 * s * t * t;
      const q3 = t * t * t;
      this.put(q0 * x0 + q1 * x1 + q2 * x2 + q3 * x, q0 * y0 + q1 * y1 + q2 * y2 + q3 * y);
    }
    this.x = x;
    this.y = y;
  }
  /** Round (or oval) round a centre, turned by `phi`, from angle `from` by `sweep`. */
  turn(cx: number, cy: number, rx: number, ry: number, phi: number, from: number, sweep: number) {
    this.begin();
    const [a, b, c, d] = this.m;
    const r = Math.max(rx, ry) * Math.hypot(a, b, c, d);
    const step = 2 * Math.acos(Math.max(0, 1 - TOLERANCE / Math.max(r, TOLERANCE)));
    const k = Math.min(2048, Math.max(4, Math.ceil(Math.abs(sweep) / step))) || 4;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    for (let i = 1; i <= k; i++) {
      const t = from + (sweep * i) / k;
      const u = rx * Math.cos(t);
      const v = ry * Math.sin(t);
      this.x = cx + cos * u - sin * v;
      this.y = cy + sin * u + cos * v;
      this.put(this.x, this.y);
    }
  }
  /** The arc of a path's "A": from the current point to (x, y). */
  arc(rx: number, ry: number, deg: number, large: number, sweep: number, x: number, y: number) {
    rx = Math.abs(rx);
    ry = Math.abs(ry);
    if (x === this.x && y === this.y) return;
    if (!rx || !ry) return this.lineTo(x, y);
    const phi = ((deg % 360) * Math.PI) / 180;
    const cos = Math.cos(phi);
    const sin = Math.sin(phi);
    const dx = (this.x - x) / 2;
    const dy = (this.y - y) / 2;
    const u = cos * dx + sin * dy;
    const v = -sin * dx + cos * dy;
    const over = (u / rx) ** 2 + (v / ry) ** 2;
    if (over > 1) {
      rx *= Math.sqrt(over);
      ry *= Math.sqrt(over);
    }
    const q = (u / rx) ** 2 + (v / ry) ** 2;
    const k = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (1 - q) / (q || 1)));
    const cu = (k * rx * v) / ry;
    const cv = (-k * ry * u) / rx;
    const cx = cos * cu - sin * cv + (this.x + x) / 2;
    const cy = sin * cu + cos * cv + (this.y + y) / 2;
    const from = Math.atan2((v - cv) / ry, (u - cu) / rx);
    let by = Math.atan2((-v - cv) / ry, (-u - cu) / rx) - from;
    if (sweep && by < 0) by += Math.PI * 2;
    else if (!sweep && by > 0) by -= Math.PI * 2;
    this.turn(cx, cy, rx, ry, phi, from, by);
    this.x = x;
    this.y = y;
  }
}

const ARGS: Record<string, number> = { m: 2, l: 2, h: 1, v: 1, c: 6, s: 4, q: 4, t: 2, a: 7, z: 0 };

/** A path's `d`. A mistake ends the path there, as browsers do. */
function readPath(d: string, pen: Pen): void {
  const scan = new Scan(d);
  let cmd = '';
  let last = '';
  /** The last curve's second control point, for S and T. */
  let hx = 0;
  let hy = 0;
  for (;;) {
    scan.skip();
    if (scan.i >= d.length) break;
    const c = d[scan.i];
    if (ARGS[c.toLowerCase()] !== undefined) {
      cmd = c;
      scan.i++;
    } else if (!cmd || cmd === 'z' || cmd === 'Z') break;
    const k = cmd.toLowerCase();
    if (!last && k !== 'm') break;
    const v: number[] = [];
    for (let i = 0; i < ARGS[k]; i++) {
      const n = k === 'a' && (i === 3 || i === 4) ? scan.flag() : scan.number();
      if (n === null || !Number.isFinite(n)) return;
      v.push(n);
    }
    const rel = cmd !== cmd.toUpperCase();
    const ox = rel ? pen.x : 0;
    const oy = rel ? pen.y : 0;
    const x = pen.x;
    const y = pen.y;
    if (k === 'm') {
      pen.moveTo(ox + v[0], oy + v[1]);
      cmd = rel ? 'l' : 'L';
    } else if (k === 'l') pen.lineTo(ox + v[0], oy + v[1]);
    else if (k === 'h') pen.lineTo(ox + v[0], y);
    else if (k === 'v') pen.lineTo(x, oy + v[0]);
    else if (k === 'z') pen.close();
    else if (k === 'a') pen.arc(v[0], v[1], v[2], v[3], v[4], ox + v[5], oy + v[6]);
    else if (k === 'c' || k === 's') {
      const smooth = last === 'c' || last === 's';
      const [x1, y1] = k === 'c' ? [ox + v[0], oy + v[1]] : [smooth ? 2 * x - hx : x, smooth ? 2 * y - hy : y];
      const o = k === 'c' ? 2 : 0;
      hx = ox + v[o];
      hy = oy + v[o + 1];
      pen.cubic(x1, y1, hx, hy, ox + v[o + 2], oy + v[o + 3]);
    } else {
      const smooth = last === 'q' || last === 't';
      hx = k === 'q' ? ox + v[0] : smooth ? 2 * x - hx : x;
      hy = k === 'q' ? oy + v[1] : smooth ? 2 * y - hy : y;
      const [ex, ey] = k === 'q' ? [ox + v[2], oy + v[3]] : [ox + v[0], oy + v[1]];
      pen.cubic(x + (2 / 3) * (hx - x), y + (2 / 3) * (hy - y), ex + (2 / 3) * (hx - ex), ey + (2 / 3) * (hy - ey), ex, ey);
    }
    last = k;
  }
}

interface View {
  x: number;
  y: number;
  w: number;
  h: number;
}

function viewBoxOf(node: XNode): View | null {
  const v = numbers(node.attrs.viewBox, 4);
  return v.length === 4 && v.every(Number.isFinite) && v[2] > 0 && v[3] > 0 ? { x: v[0], y: v[1], w: v[2], h: v[3] } : null;
}

/** Draws the tree into items, the given box of user units fitted into the frame. */
function walk(root: XNode, view: View, ids: Map<string, XNode>, css: Map<string, Rule[]>, skipped: Set<string>): Item[] {
  const items: Item[] = [];
  const budget = { points: MAX_POINTS, full: false };
  let visits = 0;
  let work = 0;
  const active = new Set<XNode>();
  const moves = new Map<XNode, Matrix>();

  const cache = new Map<XNode, Decls>();
  const declsOf = (node: XNode): Decls => {
    let out = cache.get(node);
    if (out) return out;
    out = {};
    for (const key in node.attrs) if (PROPS.has(key)) out[key] = node.attrs[key].trim();
    if (css.size) {
      const classes = (node.attrs.class ?? '').split(/\s+/, 32).filter(Boolean);
      const found: Rule[] = [];
      for (const key of new Set(['*', node.tag, ...classes.map((c) => `.${c}`), `#${node.attrs.id ?? ''}`])) {
        for (const r of css.get(key) ?? []) {
          if ((!r.tag || r.tag === node.tag) && (!r.id || r.id === node.attrs.id) && r.classes.every((c) => classes.includes(c))) found.push(r);
        }
      }
      // (a stable sort: rules of one rank keep the sheet's order)
      for (const r of found.sort((a, b) => a.rank - b.rank)) Object.assign(out, r.decls);
    }
    if (node.attrs.style) declarations(node.attrs.style, out);
    cache.set(node, out);
    return out;
  };

  const sizes = new Map<XNode, number>();
  /** How much text an element's attributes are: what each copy of it costs to read. */
  const sizeOf = (node: XNode) => {
    let n = sizes.get(node);
    if (n === undefined) {
      n = 0;
      for (const key in node.attrs) n += node.attrs[key].length;
      sizes.set(node, n);
    }
    return n;
  };

  const gradients = new Map<XNode, RGBA | null>();
  /** The average colour of a gradient's own stops; null when it has none. */
  const ownAverage = (node: XNode): RGBA | null => {
    let out = gradients.get(node);
    if (out !== undefined) return out;
    const stops = node.kids
      .filter((k) => k.tag === 'stop')
      .map((k) => {
        const d = declsOf(k);
        const c = parseColor(d['stop-color'] ?? 'black') ?? [0, 0, 0, 1];
        return [c[0], c[1], c[2], c[3] * amount(d['stop-opacity'])] as RGBA;
      });
    out = stops.length ? ([0, 1, 2, 3].map((i) => stops.reduce((sum, c) => sum + c[i], 0) / stops.length) as RGBA) : null;
    gradients.set(node, out);
    return out;
  };
  /** A gradient's colour: its own stops, or those of the one it points to. */
  const average = (node: XNode): RGBA | null => {
    let from: XNode | undefined = node;
    for (let i = 0; i < 8 && from; i++, from = ids.get(hrefOf(from))) {
      const c = ownAverage(from);
      if (c) return c;
    }
    return null;
  };

  const resolve = (p: Paint): RGBA | null => {
    const node = p.ref === undefined ? undefined : ids.get(p.ref);
    if (node?.tag === 'linearGradient' || node?.tag === 'radialGradient') {
      skipped.add('gradients');
      return average(node) ?? p.color;
    }
    if (node?.tag === 'pattern') skipped.add('patterns');
    return p.color;
  };

  const shape = (node: XNode, m: Matrix, style: Inherited, opacity: number, vw: number, vh: number, eraser: boolean) => {
    if (style.hidden) return;
    const fill = resolve(style.fill);
    const stroke = resolve(style.stroke);
    const diagonal = Math.hypot(vw, vh) / Math.SQRT2;
    const width = Math.min(10, length(style.width, diagonal, 1) * Math.sqrt(Math.abs(m[0] * m[3] - m[1] * m[2])));
    const filled = fill && fill[3] * style.fillOpacity * opacity > 0 && node.tag !== 'line';
    const stroked = stroke && width > 0 && stroke[3] * style.strokeOpacity * opacity > 0;
    if (!filled && !stroked) return;
    const a = node.attrs;
    const X = (key: string) => length(a[key], vw);
    const Y = (key: string) => length(a[key], vh);
    const pen = new Pen(m, budget);
    if (node.tag === 'path') {
      readPath(a.d ?? '', pen);
    } else if (node.tag === 'rect') {
      const [x, y, w, h] = [X('x'), Y('y'), X('width'), Y('height')];
      if (w <= 0 || h <= 0) return;
      let rx = a.rx === undefined || a.rx === 'auto' ? null : X('rx');
      let ry = a.ry === undefined || a.ry === 'auto' ? null : Y('ry');
      rx = Math.min(w / 2, Math.max(0, rx ?? ry ?? 0));
      ry = Math.min(h / 2, Math.max(0, ry ?? rx));
      if (!rx || !ry) {
        pen.moveTo(x, y);
        pen.lineTo(x + w, y);
        pen.lineTo(x + w, y + h);
        pen.lineTo(x, y + h);
      } else {
        const q = Math.PI / 2;
        pen.moveTo(x + rx, y);
        pen.lineTo(x + w - rx, y);
        pen.turn(x + w - rx, y + ry, rx, ry, 0, -q, q);
        pen.lineTo(x + w, y + h - ry);
        pen.turn(x + w - rx, y + h - ry, rx, ry, 0, 0, q);
        pen.lineTo(x + rx, y + h);
        pen.turn(x + rx, y + h - ry, rx, ry, 0, q, q);
        pen.lineTo(x, y + ry);
        pen.turn(x + rx, y + ry, rx, ry, 0, q * 2, q);
      }
      pen.close();
    } else if (node.tag === 'circle' || node.tag === 'ellipse') {
      const r = node.tag === 'circle' ? length(a.r, diagonal) : null;
      const rx = r ?? (a.rx === undefined || a.rx === 'auto' ? Y('ry') : X('rx'));
      const ry = r ?? (a.ry === undefined || a.ry === 'auto' ? X('rx') : Y('ry'));
      if (rx <= 0 || ry <= 0) return;
      const cx = X('cx');
      const cy = Y('cy');
      pen.moveTo(cx + rx, cy);
      pen.turn(cx, cy, rx, ry, 0, 0, Math.PI * 2);
      pen.close();
    } else if (node.tag === 'line') {
      pen.moveTo(X('x1'), Y('y1'));
      pen.lineTo(X('x2'), Y('y2'));
    } else {
      const scan = new Scan(a.points ?? '');
      let first = true;
      for (;;) {
        const x = scan.number();
        const y = scan.number();
        if (x === null || y === null || budget.full) break;
        if (first) pen.moveTo(x, y);
        else pen.lineTo(x, y);
        first = false;
      }
      if (node.tag === 'polygon' && !first) pen.close();
    }
    pen.end();
    const subs = pen.subs;
    const solid = filled && subs.some((s) => s.p.length >= 6);
    if (!subs.length || (!solid && !stroked)) return;
    if (items.length >= MAX_ITEMS) {
      budget.full = true;
      return;
    }
    const item: Item = { id: `s${items.length + 1}`, subs };
    if (solid) {
      item.fill = [fill[0], fill[1], fill[2], fill[3] * style.fillOpacity * opacity];
      if (style.rule === 'evenodd') item.rule = 'evenodd';
    }
    if (stroked) {
      item.stroke = [stroke[0], stroke[1], stroke[2], stroke[3] * style.strokeOpacity * opacity];
      item.width = width;
      if (style.dashed) skipped.add('dashes');
    }
    if (style.marked && node.tag !== 'rect' && node.tag !== 'circle' && node.tag !== 'ellipse') skipped.add('arrowheads');
    if (eraser) item.erase = true;
    items.push(roundItem(item));
  };

  const visit = (node: XNode, m: Matrix, parent: Inherited, alpha: number, vw: number, vh: number, uses: number, eraser: boolean) => {
    if (budget.full || visits >= MAX_VISITS || work > MAX_WORK) {
      budget.full = true;
      return;
    }
    visits++;
    work += sizeOf(node);
    const d = declsOf(node);
    if (d.display === 'none') return;
    const has = (key: string) => d[key] !== undefined && d[key] !== 'none';
    const style: Inherited = {
      fill: paint(d.fill, parent.fill),
      stroke: paint(d.stroke, parent.stroke),
      width: d['stroke-width'] ?? parent.width,
      rule: d['fill-rule'] ?? parent.rule,
      fillOpacity: amount(d['fill-opacity'], parent.fillOpacity),
      strokeOpacity: amount(d['stroke-opacity'], parent.strokeOpacity),
      hidden: d.visibility === undefined ? parent.hidden : d.visibility === 'hidden' || d.visibility === 'collapse',
      dashed: d['stroke-dasharray'] === undefined ? parent.dashed : has('stroke-dasharray'),
      marked: parent.marked || has('marker') || has('marker-start') || has('marker-mid') || has('marker-end'),
    };
    // (a group's opacity is applied to each of its shapes)
    const opacity = alpha * amount(d.opacity);
    let at = m;
    if (node.attrs.transform) {
      let own = moves.get(node);
      if (!own) moves.set(node, (own = parseTransform(node.attrs.transform)));
      at = mul(m, own);
    }
    if (has('filter')) skipped.add('filters');
    if (has('clip-path')) skipped.add('clips');
    let erasers: XNode | undefined;
    if (has('mask')) {
      // the masks written by writeSvg are erasers; any other mask is left out
      const mask = ids.get(urlRef(d.mask)?.id ?? '');
      if (mask?.tag === 'mask' && mask.attrs['data-rsmps'] === 'eraser' && !eraser) erasers = mask;
      else skipped.add('masks');
    }
    const outer = at;
    const children = (list: XNode[], w = vw, h = vh) => {
      for (const k of list) visit(k, at, style, opacity, w, h, uses, eraser);
    };
    /** A viewBox inside a box of its own (nested svg, symbol). */
    const inside = (from: XNode, x: number, y: number, w: number, h: number) => {
      const box = viewBoxOf(from);
      at = mul(at, move(x, y));
      if (box) {
        const k = Math.min(w / box.w, h / box.h);
        at = mul(at, [k, 0, 0, k, (w - box.w * k) / 2 - box.x * k, (h - box.h * k) / 2 - box.y * k]);
      }
      children(from.kids, box?.w ?? w, box?.h ?? h);
    };
    active.add(node);
    const a = node.attrs;
    switch (node.tag) {
      case 'g':
      case 'a':
      case 'switch':
        children(node.kids);
        break;
      case 'svg':
        if (node === root) children(node.kids);
        else inside(node, length(a.x, vw), length(a.y, vh), length(a.width, vw, vw), length(a.height, vh, vh));
        break;
      case 'use': {
        const target = ids.get(hrefOf(node));
        if (!target || uses >= MAX_USE_DEPTH || active.has(target)) break;
        uses++;
        at = mul(at, move(length(a.x, vw), length(a.y, vh)));
        if (target.tag === 'symbol' || target.tag === 'svg') {
          active.add(target);
          inside(target, 0, 0, length(a.width ?? target.attrs.width, vw, vw), length(a.height ?? target.attrs.height, vh, vh));
          active.delete(target);
        } else visit(target, at, style, opacity, vw, vh, uses, eraser);
        uses--;
        break;
      }
      case 'path':
      case 'rect':
      case 'circle':
      case 'ellipse':
      case 'line':
      case 'polyline':
      case 'polygon':
        shape(node, at, style, opacity, vw, vh, eraser);
        break;
      case 'text':
        skipped.add('text');
        break;
      case 'image':
        skipped.add('pictures');
        break;
      case 'foreignObject':
        skipped.add('foreign content');
        break;
    }
    if (erasers) {
      work += erasers.kids.length;
      for (const k of erasers.kids) if (k.tag === 'path') visit(k, outer, parent, 1, vw, vh, uses, true);
    }
    active.delete(node);
  };

  // a file written by writeSvg is the whole frame: it comes back where it was, at the size it was
  const k = root.attrs['data-rsmps'] === 'drawing' ? 1 / Math.min(view.w, view.h) : 0.9 / Math.max(view.w, view.h);
  const fit: Matrix = [k, 0, 0, k, -k * (view.x + view.w / 2), -k * (view.y + view.h / 2)];
  const black: Paint = { color: [0, 0, 0, 1] };
  const start: Inherited = { fill: black, stroke: { color: null }, width: '1', rule: 'nonzero', fillOpacity: 1, strokeOpacity: 1, hidden: false, dashed: false, marked: false };
  visit(root, fit, start, 1, view.w, view.h, 0, false);
  if (budget.full) skipped.add('shapes over the limit');
  return items;
}

/**
 * The shapes of an SVG file as drawing items, its viewBox centred in the frame with the longer side 0.9 of the frame's short side
 * (a file from writeSvg: exactly as it was).
 * `skipped` names in plain words what could not be taken over.
 */
export function readSvg(text: string): { items: Item[]; skipped: string[] } {
  if (text.length > MAX_SVG_CHARS) throw new Error('This SVG is over 10 MB, too large to import.');
  const root = parseXml(text);
  if (!root) throw new Error('This is not an SVG file.');

  const ids = new Map<string, XNode>();
  let sheet = '';
  const todo = [root];
  while (todo.length) {
    const node = todo.pop()!;
    if (node.attrs.id !== undefined && !ids.has(node.attrs.id)) ids.set(node.attrs.id, node);
    if (node.tag === 'style') sheet += `${node.text}\n`;
    for (let i = node.kids.length - 1; i >= 0; i--) todo.push(node.kids[i]);
  }

  const skipped = new Set<string>();
  const css = parseCss(sheet, skipped);
  let view = viewBoxOf(root);
  if (!view) {
    const w = root.attrs.width?.trim().endsWith('%') ? 0 : length(root.attrs.width, 0);
    const h = root.attrs.height?.trim().endsWith('%') ? 0 : length(root.attrs.height, 0);
    if (w > 0 && h > 0) view = { x: 0, y: 0, w, h };
  }
  if (!view) {
    // no size at all: fit what is drawn, found by a first pass over a guessed box
    const guess: View = { x: 0, y: 0, w: 1000, h: 1000 };
    let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const item of walk(root, guess, ids, css, new Set())) {
      for (const { p } of item.subs) {
        for (let i = 0; i < p.length; i += 2) {
          const x = (p[i] / 0.9) * 1000 + 500;
          const y = (p[i + 1] / 0.9) * 1000 + 500;
          x0 = Math.min(x0, x);
          y0 = Math.min(y0, y);
          x1 = Math.max(x1, x);
          y1 = Math.max(y1, y);
        }
      }
    }
    view = x1 > x0 || y1 > y0 ? { x: x0, y: y0, w: Math.max(x1 - x0, 1e-3), h: Math.max(y1 - y0, 1e-3) } : guess;
  }
  return { items: readItems(walk(root, view, ids, css, skipped)), skipped: [...skipped] };
}

/* ---------- writing ---------- */

const f = (v: number) => String(Math.round(v * 1000) / 1000 + 0);
const hex = (c: RGBA) => `#${[0, 1, 2].map((i) => Math.round(c[i] * 255).toString(16).padStart(2, '0')).join('')}`;
const opacity = (name: string, a: number) => (a < 1 ? ` ${name}="${f(a)}"` : '');

/** One sub path: the points as they are, or the same smooth curve the renderer draws, as cubic Beziers. */
function pathData({ p, closed }: Line, smooth: boolean): string {
  const n = p.length / 2;
  if (!n) return '';
  let d = `M${f(p[0])} ${f(p[1])}`;
  if (n === 1) return `${d}h0`;
  if (!smooth || n < 3) {
    for (let i = 1; i < n; i++) d += `L${f(p[i * 2])} ${f(p[i * 2 + 1])}`;
  } else {
    const xs: number[] = [];
    const ys: number[] = [];
    for (let i = 0; i < n; i++) xs.push(p[i * 2]), ys.push(p[i * 2 + 1]);
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n;
      d += `C${curveControls(xs, ys, i, closed).map(f).join(' ')} ${f(xs[j])} ${f(ys[j])}`;
    }
  }
  return closed ? `${d}Z` : d;
}

/** The area of a line whose width changes (pen pressure): one rounded piece per segment, all wound the same way so they merge. */
function capsules(line: Line, half: number): string {
  // fewer pieces where the line is straight and its width even
  const lean = simplify({ p: line.p, w: line.r.map((r) => r / half), ...(line.closed ? { closed: true as const } : {}) }, 0.15);
  const { p } = lean;
  const r = lean.w!.map((w) => w * half);
  const n = r.length;
  const at = (x: number, y: number) => `${f(x)} ${f(y)}`;
  if (n === 1) {
    const arc = (x: number) => `A${f(r[0])} ${f(r[0])} 0 0 0 ${at(x, p[1])}`;
    return `M${at(p[0] - r[0], p[1])}${arc(p[0] + r[0])}${arc(p[0] - r[0])}Z`;
  }
  let d = '';
  for (let i = 0; i < (line.closed ? n : n - 1); i++) {
    const j = (i + 1) % n;
    const x0 = p[i * 2];
    const y0 = p[i * 2 + 1];
    const x1 = p[j * 2];
    const y1 = p[j * 2 + 1];
    const len = Math.hypot(x1 - x0, y1 - y0) || 1;
    const nx = -(y1 - y0) / len;
    const ny = (x1 - x0) / len;
    const cap = (rr: number, x: number, y: number) => `A${f(rr)} ${f(rr)} 0 0 0 ${at(x, y)}`;
    d += `M${at(x0 + nx * r[i], y0 + ny * r[i])}L${at(x1 + nx * r[j], y1 + ny * r[j])}${cap(r[j], x1 - nx * r[j], y1 - ny * r[j])}`;
    d += `L${at(x0 - nx * r[i], y0 - ny * r[i])}${cap(r[i], x0 + nx * r[i], y0 + ny * r[i])}Z`;
  }
  return d;
}

/** One item as `<path>` elements; an eraser is painted black, for a mask. Nothing from the drawing's text goes into the file. */
function itemSvg(item: Item, m: Matrix, k: number): string {
  const erase = !!item.erase;
  const half = ((item.width ?? 0) * k) / 2;
  const fill = item.fill;
  const stroke = item.stroke ?? (erase && !fill ? ([0, 0, 0, 1] as RGBA) : undefined);
  const color = (c: RGBA) => (erase ? '#000000' : hex(c));
  const smooth = !!item.smooth;
  const d = item.subs.map((s) => pathData(flatten(s, false, m), smooth)).join('');
  const pressed = !!stroke && half > 0 && item.subs.some((s) => s.w);
  const lined = !!stroke && half > 0 && !pressed;
  let out = '';
  if (fill || lined) {
    out += `<path d="${d}" fill="${fill ? color(fill) : 'none'}"`;
    if (fill) out += opacity('fill-opacity', fill[3]) + (item.rule === 'evenodd' ? ' fill-rule="evenodd"' : '');
    if (lined) out += ` stroke="${color(stroke)}" stroke-width="${f(half * 2)}"${opacity('stroke-opacity', stroke[3])}`;
    out += '/>\n';
  }
  if (pressed) {
    const area = item.subs.map((s) => capsules(flatten(s, smooth, m, half), half)).join('');
    out += `<path d="${area}" fill="${color(stroke)}"${opacity('fill-opacity', stroke[3])}/>\n`;
  }
  return out;
}

/** The drawing as an SVG file of `width` x `height` pixels; `matrix` maps drawing units to those pixels (Position, Size, Rotation). */
export function writeSvg(items: Item[], { width, height }: { width: number; height: number }, matrix: Matrix): string {
  const k = Math.sqrt(Math.abs(matrix[0] * matrix[3] - matrix[1] * matrix[2]));
  const size = `width="${f(width)}" height="${f(height)}"`;
  let body = '';
  let erasing = '';
  let masks = 0;
  // an eraser takes from everything before it: that goes into a group, masked by the erasers
  const flush = () => {
    if (erasing && body) {
      const id = `rsmps-eraser-${++masks}`;
      body = `<mask id="${id}" data-rsmps="eraser" maskUnits="userSpaceOnUse" x="0" y="0" ${size}>\n<rect ${size} fill="#ffffff"/>\n${erasing}</mask>\n<g mask="url(#${id})">\n${body}</g>\n`;
    }
    erasing = '';
  };
  for (const item of items) {
    if (item.erase) erasing += itemSvg(item, matrix, k);
    else {
      if (erasing) flush();
      body += itemSvg(item, matrix, k);
    }
  }
  flush();
  return `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg" data-rsmps="drawing" ${size} viewBox="0 0 ${f(width)} ${f(height)}" stroke-linecap="round" stroke-linejoin="round">\n${body}</svg>\n`;
}
