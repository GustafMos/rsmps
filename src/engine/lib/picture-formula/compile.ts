/**
 * Image Expression, step 2: check the tree and write the shader FROM THE TREE. The user's text is never pasted into the shader:
 * numbers become float literals, every name becomes a fixed local (`w_<name>`), every function a fixed helper (`pf_*`).
 * A text from a stranger can therefore only ever draw.
 */
import { describeError, parseFormula, suggest, type Expr, type ParseError } from '../point-formula/parse';
import {
  ALL_WORDS, PICTURE_FUNCTIONS, PICTURES, PIXEL_WORDS, TIME_WORDS, isCustomName, isPixelWord, isReadOnlyWord, isTempName, readerOf, type Picture,
} from './language';

export interface PictureProgram {
  /** The body of `fn fx` (everything between its braces). */
  body: string;
  /** Pictures the formula reads with a reader word (A is always bound when wired: it gives r, g, b, a). */
  readers: Picture[];
  usesTime: boolean;
  lines: number;
  /** Words it changes, in order of first use. */
  changes: string[];
}
export type PictureCompiled = { ok: true; program: PictureProgram } | ParseError;

/** Which of the four pictures have a wire. */
export type WiredPictures = Readonly<Record<Picture, boolean>>;

const TEMP_NAME = /^_[A-Za-z0-9][A-Za-z0-9_]{0,30}$/;
const fail = (line: number, message: string): ParseError => ({ ok: false, line, message });

/** A number as a float literal the shader accepts. */
export function lit(v: number): string {
  if (!Number.isFinite(v)) return '0.0';
  const c = Math.max(-3e38, Math.min(3e38, v));
  const s = String(c);
  return /[.eE]/.test(s) ? s : `${s}.0`;
}

const IMG: Record<Picture, string> = { A: 'img', B: 'imgB', C: 'imgC', D: 'imgD' };

/** Shader helper functions (fixed text). `fin` makes a number finite: anything not a number or too big becomes 0. */
export const MATH_HELPERS = /* wgsl */ `
fn pf_fin(v: f32) -> f32 {
  if ((bitcast<u32>(v) & 0x7f800000u) == 0x7f800000u) { return 0.0; }
  return clamp(v, -1.0e30, 1.0e30);
}
fn pf_b(c: bool) -> f32 { return select(0.0, 1.0, c); }
fn pf_div(a: f32, b: f32) -> f32 { if (b == 0.0) { return 0.0; } return a / b; }
fn pf_mod(a: f32, b: f32) -> f32 { if (b == 0.0) { return 0.0; } return a - b * floor(a / b); }
fn pf_pow(a: f32, b: f32) -> f32 {
  if (b == 0.0) { return 1.0; }
  if (a > 0.0) { return pow(a, clamp(b, -80.0, 80.0)); }
  if (a == 0.0) { return select(0.0, 1.0e30, b < 0.0); }
  let bi = round(clamp(b, -64.0, 64.0));
  if (abs(b - bi) > 0.000001) { return 0.0; }
  let m = pow(-a, bi);
  return select(m, -m, (i32(bi) & 1) != 0);
}
fn pf_sqrt(v: f32) -> f32 { return sqrt(max(v, 0.0)); }
fn pf_log(v: f32) -> f32 { if (v > 0.0) { return log(v); } return 0.0; }
fn pf_exp(v: f32) -> f32 { return exp(min(v, 80.0)); }
fn pf_round(v: f32) -> f32 { return floor(v + 0.5); }
fn pf_atan2(a: f32, b: f32) -> f32 { if (a == 0.0 && b == 0.0) { return 0.0; } return atan2(a, b); }
fn pf_clamp(v: f32, lo: f32, hi: f32) -> f32 { if (v < lo) { return lo; } if (v > hi) { return hi; } return v; }
fn pf_mix(a: f32, b: f32, t: f32) -> f32 { return a + (b - a) * t; }
fn pf_smooth(e0: f32, e1: f32, v: f32) -> f32 {
  let d = e1 - e0;
  var t = select(clamp((v - e0) / d, 0.0, 1.0), select(0.0, 1.0, v >= e1), d == 0.0);
  t = clamp(t, 0.0, 1.0);
  return t * t * (3.0 - 2.0 * t);
}
`;

/** MATH_HELPERS plus the picture language's own random and noise. */
export const HELPERS = /* wgsl */ `${MATH_HELPERS}fn pf_pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}
// the same number in, the same number out: a whole part and a fraction part feed an integer hash
fn pf_rand(v: f32) -> f32 {
  let c = clamp(v, -2.0e9, 2.0e9);
  let fl = floor(c);
  let i = bitcast<u32>(i32(fl));
  let fr = u32((c - fl) * 65535.0);
  return f32(pf_pcg(pf_pcg(i) ^ (fr * 2654435761u + 12345u))) / 4294967295.0;
}
fn pf_noise(x: f32, y: f32, z: f32) -> f32 { return vnoise3(vec3f(clamp(x, -1.0e6, 1.0e6), clamp(y, -1.0e6, 1.0e6), clamp(z, -1.0e6, 1.0e6))) * 2.0 - 1.0; }
`;

const reader = (pic: Picture, channel: string): string => {
  const ch = channel === 'red' ? 'r' : channel === 'green' ? 'g' : channel === 'blue' ? 'b' : channel === 'alpha' ? 'a' : 'l';
  return `pf_read_${ch}${pic}`;
};

/** The fixed reader functions for the pictures that are wired. */
export function readerHelpers(pics: readonly Picture[]): string {
  return pics.map((pic) => {
    const s = `pf_samp${pic}`;
    return [
      `fn ${s}(p: vec2f) -> vec4f { return unpremul(textureSampleLevel(${IMG[pic]}, smp, vec2f(clamp(pf_fin(p.x), -4.0, 5.0), clamp(pf_fin(p.y), -4.0, 5.0)), 0.0)); }`,
      `fn ${reader(pic, 'red')}(x: f32, y: f32) -> f32 { return ${s}(vec2f(x, y)).r; }`,
      `fn ${reader(pic, 'green')}(x: f32, y: f32) -> f32 { return ${s}(vec2f(x, y)).g; }`,
      `fn ${reader(pic, 'blue')}(x: f32, y: f32) -> f32 { return ${s}(vec2f(x, y)).b; }`,
      `fn ${reader(pic, 'alpha')}(x: f32, y: f32) -> f32 { return ${s}(vec2f(x, y)).a; }`,
      `fn ${reader(pic, 'bright')}(x: f32, y: f32) -> f32 { return luma(${s}(vec2f(x, y)).rgb); }`,
    ].join('\n');
  }).join('\n');
}

const SIMPLE: Record<string, string> = {
  sin: 'sin', cos: 'cos', tan: 'tan', abs: 'abs', floor: 'floor', ceil: 'ceil', fract: 'fract', sign: 'sign', min: 'min', max: 'max', step: 'step',
  round: 'pf_round', sqrt: 'pf_sqrt', exp: 'pf_exp', log: 'pf_log', rand: 'pf_rand', pow: 'pf_pow', atan2: 'pf_atan2', clamp: 'pf_clamp', mix: 'pf_mix', smoothstep: 'pf_smooth',
};

const CMP: Record<string, string> = { '<': '<', '>': '>', '<=': '<=', '>=': '>=', '==': '==', '!=': '!=' };

/** Check names and write the shader body. Never throws. `wired` says which pictures have a wire. */
export function compilePicture(text: string, wired: WiredPictures): PictureCompiled {
  const parsed = parseFormula(text, PICTURE_FUNCTIONS);
  if (!parsed.ok) return parsed;
  const assigned = new Set<string>();
  const readers = new Set<Picture>();
  const changes: string[] = [];
  let usesTime = false;
  let problem: ParseError | null = null;
  const wordPool: readonly string[] = ALL_WORDS;

  const nameOf = (w: string): string => `w_${w}`;

  const readWord = (name: string, line: number): string => {
    if (isPixelWord(name) || assigned.has(name)) return nameOf(name);
    if (isReadOnlyWord(name)) {
      if (TIME_WORDS.includes(name)) usesTime = true;
      return `k_${name}`;
    }
    if (isTempName(name)) {
      problem ??= TEMP_NAME.test(name)
        ? fail(line, `'${name}' is used before it has a value. Give it one on an earlier line, like  ${name} = 1`)
        : fail(line, `I don't know the word '${name}'.`);
      return '0.0';
    }
    const sug = suggest(name, wordPool);
    if (isCustomName(name)) {
      problem ??= fail(line, sug
        ? `I don't know the word '${name}'. Did you mean ${sug}?`
        : `'${name}' is used before it has a value. Give it one on an earlier line, like  ${name} = 1`);
    } else {
      problem ??= fail(line, `I don't know the word '${name}'.${sug ? ` Did you mean ${sug}?` : ''}`);
    }
    return '0.0';
  };

  const expr = (e: Expr, line: number): string => {
    switch (e.k) {
      case 'num': return lit(e.v);
      case 'var': return readWord(e.name, e.line);
      case 'un': return e.op === '-' ? `(-${expr(e.a, line)})` : `pf_b(${expr(e.a, line)} == 0.0)`;
      case 'cond': return `select(${expr(e.b, line)}, ${expr(e.a, line)}, ${expr(e.c, line)} != 0.0)`;
      case 'bin': {
        const a = expr(e.a, line), b = expr(e.b, line);
        if (e.op in CMP) return `pf_b(${a} ${CMP[e.op]} ${b})`;
        switch (e.op) {
          case '+': case '-': case '*': return `(${a} ${e.op} ${b})`;
          case '/': return `pf_div(${a}, ${b})`;
          case '%': return `pf_mod(${a}, ${b})`;
          case '^': return `pf_pow(${a}, ${b})`;
          case '&&': return `pf_b(${a} != 0.0 && ${b} != 0.0)`;
          case '||': return `pf_b(${a} != 0.0 || ${b} != 0.0)`;
          default: return '0.0';
        }
      }
      case 'call': {
        const rd = readerOf(e.fn);
        if (rd) {
          const args = e.args.map((x) => expr(x, line));
          if (!wired[rd.pic]) {
            problem ??= fail(line, rd.pic === 'A'
              ? `Wire a picture into Image (A) to use ${e.fn}.`
              : `Wire a picture into ${rd.pic} to use ${e.fn}. (It shows when you tap Show all inputs.)`);
            return '0.0';
          }
          readers.add(rd.pic);
          return `${reader(rd.pic, rd.channel)}(${args.join(', ')})`;
        }
        const a = e.args.map((x) => expr(x, line));
        const simple = SIMPLE[e.fn];
        if (simple) return `${simple}(${a.join(', ')})`;
        switch (e.fn) {
          case 'length': return a.length === 1 ? `abs(${a[0]})` : a.length === 2 ? `sqrt(${a[0]} * ${a[0]} + ${a[1]} * ${a[1]})` : `sqrt(${a[0]} * ${a[0]} + ${a[1]} * ${a[1]} + ${a[2]} * ${a[2]})`;
          case 'dist':
            return a.length === 4
              ? `sqrt((${a[0]} - ${a[2]}) * (${a[0]} - ${a[2]}) + (${a[1]} - ${a[3]}) * (${a[1]} - ${a[3]}))`
              : `sqrt((${a[0]} - ${a[3]}) * (${a[0]} - ${a[3]}) + (${a[1]} - ${a[4]}) * (${a[1]} - ${a[4]}) + (${a[2]} - ${a[5]}) * (${a[2]} - ${a[5]}))`;
          case 'noise': return `pf_noise(${a[0]}, ${a[1] ?? '0.0'}, ${a[2] ?? '0.0'})`;
          default: return '0.0';
        }
      }
    }
  };

  const out: string[] = [];
  const declared = new Set<string>(PIXEL_WORDS);
  for (const st of parsed.statements) {
    const name = st.target;
    if (isReadOnlyWord(name)) {
      return fail(st.line, /^v[1-4]$/.test(name) ? `'${name}' is a slider: change it with the slider on the node, not in the lines.` : `'${name}' can be read but not changed. Change r, g, b, a or a name of your own.`);
    }
    const isPixel = isPixelWord(name), isTemp = isTempName(name);
    if (!isPixel && !isTemp && !isCustomName(name)) {
      if (name in Object.prototype) return fail(st.line, `'${name}' is not a name you can use. Pick another name for your value.`);
      const sug = suggest(name, wordPool);
      return fail(st.line, `I don't know the word '${name}'.${sug ? ` Did you mean ${sug}?` : " Names for your own values use small letters and numbers, like 'wobble'."}`);
    }
    if (isTemp && !TEMP_NAME.test(name)) return fail(st.line, `'${name}' is not a good name for a temporary value.`);
    let rhs = expr(st.expr, st.line);
    if (problem) return problem;
    const me = nameOf(name);
    if (st.op !== '=') {
      const old = readWord(name, st.line);
      if (problem) return problem;
      rhs = st.op === '+=' ? `(${old} + ${rhs})` : st.op === '-=' ? `(${old} - ${rhs})` : st.op === '*=' ? `(${old} * ${rhs})` : `pf_div(${old}, ${rhs})`;
    }
    if (declared.has(name)) out.push(`  ${me} = pf_fin(${rhs});`);
    else { declared.add(name); out.push(`  var ${me}: f32 = pf_fin(${rhs});`); }
    assigned.add(name);
    if (isPixel && !changes.includes(name)) changes.push(name);
  }
  if (problem) return problem;
  return { ok: true, program: { body: out.join('\n'), readers: PICTURES.filter((p) => readers.has(p)), usesTime, lines: parsed.statements.length, changes } };
}

/**
 * The whole shader (helpers + `fn fx`) for a compiled formula. The wired pictures decide which `img*` textures exist; picture A, when
 * wired, gives the starting r, g, b, a and `bright`.
 */
export function pictureShader(program: PictureProgram, wired: WiredPictures): string {
  const pics = PICTURES.filter((p) => wired[p] && (p === 'A' ? true : program.readers.includes(p)));
  const head = [
    wired.A ? 'let c0 = unpremul(textureSampleLevel(img, smp, uv, 0.0));' : 'let c0 = vec4f(0.0);',
    'let k_x = uv.x; let k_y = uv.y; let k_px = pxy.x; let k_py = pxy.y; let k_width = u.size.x; let k_height = u.size.y;',
    'let k_time = u.time; let k_frame = u.frame; let k_phase = u.phase; let k_bright = luma(c0.rgb);',
    'let k_v1 = u.v1; let k_v2 = u.v2; let k_v3 = u.v3; let k_v4 = u.v4; let k_pi = 3.14159265; let k_tau = 6.2831853;',
    'var w_r: f32 = c0.r; var w_g: f32 = c0.g; var w_b: f32 = c0.b; var w_a: f32 = c0.a;',
  ].join('\n  ');
  const tail = [
    'let o = clamp(vec4f(pf_fin(w_r), pf_fin(w_g), pf_fin(w_b), pf_fin(w_a)), vec4f(0.0), vec4f(1.0));',
    'return vec4f(o.rgb * o.a, o.a);',
  ].join('\n  ');
  return `${HELPERS}\n${readerHelpers(pics.filter((p) => program.readers.includes(p)))}\nfn fx(uv: vec2f, pxy: vec2f) -> vec4f {\n  ${head}\n${program.body}\n  ${tail}\n}`;
}

/** Which textures the shader reads: `img` for A, `imgB`... for the readers in use. */
export function textureNames(program: PictureProgram, wired: WiredPictures): Picture[] {
  return PICTURES.filter((p) => wired[p] && (p === 'A' || program.readers.includes(p)));
}

export const wiredKey = (w: WiredPictures): string => PICTURES.map((p) => (w[p] ? p : '-')).join('');

const cache = new Map<string, PictureCompiled>();
/** Same text and wiring, same answer: kept for the last few so a frame does not parse again. */
export function compileCachedPicture(text: string, wired: WiredPictures): PictureCompiled {
  const key = `${wiredKey(wired)}|${text}`;
  const hit = cache.get(key);
  if (hit) { cache.delete(key); cache.set(key, hit); return hit; }
  const c = compilePicture(text, wired);
  cache.set(key, c);
  if (cache.size > 48) cache.delete(cache.keys().next().value as string);
  return c;
}

/** `Line 2: ...` for a formula that does not read, or null when it is fine. */
export function pictureProblem(text: string, wiredPorts?: ReadonlySet<string>): string | null {
  const has = (p: Picture): boolean => !wiredPorts || wiredPorts.has(PORT[p]);
  const w: WiredPictures = { A: has('A'), B: has('B'), C: has('C'), D: has('D') };
  const c = compileCachedPicture(text, w);
  return c.ok ? null : describeError(c);
}

export const PORT: Record<Picture, string> = { A: 'image', B: 'imageB', C: 'imageC', D: 'imageD' };
