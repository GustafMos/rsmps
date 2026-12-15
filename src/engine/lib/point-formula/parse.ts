/**
 * Point Expression, step 1: turn the user's short lines into a tree. This is a tiny hand-written parser: the text is NEVER handed to
 * eval, `new Function` or a shader compiler. Only the words listed here exist; anything else is a plain error with a line number.
 */

export const MAX_TEXT = 2000;
export const MAX_LINES = 40;
export const MAX_STATEMENTS = 40;
export const MAX_DEPTH = 24;

/** A value of the point that can be read and changed. */
export const POINT_WORDS = ['x', 'y', 'z', 'r', 'g', 'b', 'a', 'size', 'nx', 'ny', 'nz', 'age'] as const;
/** Words that can be read but never changed. */
export const READ_ONLY_WORDS = ['index', 'id', 'count', 'time', 'frame', 'phase', 'height01', 'width01', 'depth01', 'selected', 'pi', 'tau'] as const;

/** How many numbers each function takes (min..max) and a plain description of them for the error message. */
export interface FnSpec { min: number; max: number; args: string }
export type FnTable = Readonly<Record<string, FnSpec>>;
export const FUNCTIONS: FnTable = {
  sin: { min: 1, max: 1, args: 'one number' },
  cos: { min: 1, max: 1, args: 'one number' },
  tan: { min: 1, max: 1, args: 'one number' },
  abs: { min: 1, max: 1, args: 'one number' },
  floor: { min: 1, max: 1, args: 'one number' },
  ceil: { min: 1, max: 1, args: 'one number' },
  round: { min: 1, max: 1, args: 'one number' },
  sqrt: { min: 1, max: 1, args: 'one number' },
  exp: { min: 1, max: 1, args: 'one number' },
  log: { min: 1, max: 1, args: 'one number' },
  fract: { min: 1, max: 1, args: 'one number' },
  sign: { min: 1, max: 1, args: 'one number' },
  rand: { min: 1, max: 1, args: 'one number' },
  min: { min: 2, max: 2, args: 'two numbers' },
  max: { min: 2, max: 2, args: 'two numbers' },
  pow: { min: 2, max: 2, args: 'two numbers (number, power)' },
  atan2: { min: 2, max: 2, args: 'two numbers (up, across)' },
  step: { min: 2, max: 2, args: 'two numbers (edge, value)' },
  clamp: { min: 3, max: 3, args: 'three numbers (value, lowest, highest)' },
  mix: { min: 3, max: 3, args: 'three numbers (from, to, amount 0 to 1)' },
  smoothstep: { min: 3, max: 3, args: 'three numbers (start, end, value)' },
  length: { min: 1, max: 3, args: 'one to three numbers' },
  dist: { min: 4, max: 6, args: 'four numbers (x1, y1, x2, y2) or six (x1, y1, z1, x2, y2, z2)' },
  noise: { min: 1, max: 3, args: 'one to three numbers (x, y, z)' },
};

export type Expr =
  | { k: 'num'; v: number }
  | { k: 'var'; name: string; line: number }
  | { k: 'un'; op: '-' | '!'; a: Expr }
  | { k: 'bin'; op: string; a: Expr; b: Expr }
  | { k: 'cond'; c: Expr; a: Expr; b: Expr }
  | { k: 'call'; fn: string; args: Expr[] };

export interface Statement {
  line: number;
  target: string;
  /** '=' or the compound forms '+=', '-=', '*=', '/='. */
  op: string;
  expr: Expr;
}

export interface ParseOk { ok: true; statements: Statement[] }
export interface ParseError { ok: false; line: number; message: string }

class Fail extends Error {
  constructor(public line: number, message: string) { super(message); }
}

/** Edit distance, small strings only. */
function distance(a: string, b: string): number {
  const prev = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let diag = prev[0];
    prev[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const keep = prev[j];
      prev[j] = Math.min(prev[j] + 1, prev[j - 1] + 1, diag + (a[i - 1] === b[j - 1] ? 0 : 1));
      diag = keep;
    }
  }
  return prev[b.length];
}

/** The known word closest to `word`, when it is close enough to be a typo. */
export function suggest(word: string, pool: readonly string[]): string | null {
  if (word.length < 3) return null;
  const max = word.length >= 6 ? 2 : 1;
  let best: string | null = null, bestD = max + 1;
  for (const w of pool) {
    const d = distance(word.toLowerCase(), w);
    if (d < bestD) { bestD = d; best = w; }
  }
  return best;
}

export const ALL_FUNCTIONS = Object.keys(FUNCTIONS);
export const ALL_VARIABLES: readonly string[] = [...POINT_WORDS, ...READ_ONLY_WORDS];
const KNOWN_WORDS: readonly string[] = [...ALL_VARIABLES, ...ALL_FUNCTIONS];
const hasFn = (fns: FnTable, w: string): boolean => Object.prototype.hasOwnProperty.call(fns, w);
const isFunction = (w: string): boolean => hasFn(FUNCTIONS, w);
const POINT_SET = new Set<string>(POINT_WORDS);
const READ_ONLY_SET = new Set<string>(READ_ONLY_WORDS);
export const isPointWord = (w: string): boolean => POINT_SET.has(w);
export const isReadOnlyWord = (w: string): boolean => READ_ONLY_SET.has(w);
export const isTempName = (w: string): boolean => w.startsWith('_');

/** A name a user may give to a value of their own: small letters, digits and _, starting with a small letter. Never a name every object has. */
export function isCustomName(w: string): boolean {
  return /^[a-z][a-z0-9_]{0,31}$/.test(w) && !(w in Object.prototype) && !POINT_SET.has(w) && !READ_ONLY_SET.has(w) && !isFunction(w);
}

interface Tok { t: 'num' | 'id' | 'op' | 'end'; s: string; v?: number }

const OPS3 = ['&&', '||', '<=', '>=', '==', '!=', '+=', '-=', '*=', '/='];

function lex(src: string, line: number): Tok[] {
  const out: Tok[] = [];
  let i = 0;
  while (i < src.length) {
    const c = src[i];
    if (c === ' ' || c === '\t' || c === '\r') { i++; continue; }
    if (c === '#' || (c === '/' && src[i + 1] === '/')) break; // a comment: # or // to the end of the line
    if ((c >= '0' && c <= '9') || (c === '.' && src[i + 1] >= '0' && src[i + 1] <= '9')) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(src.slice(i));
      if (!m) throw new Fail(line, `I don't understand the number at '${src.slice(i, i + 6)}'.`);
      out.push({ t: 'num', s: m[0], v: Number(m[0]) });
      i += m[0].length;
      if (/[A-Za-z_]/.test(src[i] ?? '')) throw new Fail(line, `A number and a word are stuck together: '${m[0]}${src[i]}'. Put * between them.`);
      continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let j = i + 1;
      while (j < src.length && /[A-Za-z0-9_]/.test(src[j])) j++;
      out.push({ t: 'id', s: src.slice(i, j) });
      i = j;
      continue;
    }
    const two = src.slice(i, i + 2);
    if (OPS3.includes(two)) { out.push({ t: 'op', s: two }); i += 2; continue; }
    if ('+-*/%^()?:<>=!,;'.includes(c)) { out.push({ t: 'op', s: c }); i++; continue; }
    throw new Fail(line, `I don't understand the sign '${c}'.`);
  }
  return out;
}

class Parser {
  private p = 0;
  private depth = 0;
  constructor(private toks: Tok[], private line: number, private fns: FnTable) {}
  private get cur(): Tok { return this.toks[this.p] ?? { t: 'end', s: '' }; }
  private fail(msg: string): never { throw new Fail(this.line, msg); }
  private isOp(s: string): boolean { return this.cur.t === 'op' && this.cur.s === s; }
  private eat(s: string): boolean { if (this.isOp(s)) { this.p++; return true; } return false; }
  atEnd(): boolean { return this.cur.t === 'end'; }
  atSemi(): boolean { return this.isOp(';'); }
  skipSemi(): void { this.p++; }

  statement(): Statement {
    const t = this.cur;
    if (t.t !== 'id') this.fail(this.atEnd() ? 'Each line should look like  y = y + 1' : `Each line should start with the name of a value, like  y = y + 1  (I found '${t.s}').`);
    const next = this.toks[this.p + 1];
    if (!next || next.t !== 'op' || !['=', '+=', '-=', '*=', '/='].includes(next.s)) {
      if (next && next.t === 'op' && next.s === '(') this.fail(`'${t.s}' is used like a function here. Each line should look like  y = ${t.s}(...)`);
      if (next && next.t === 'op' && next.s === '==') this.fail(`Use one = to set a value, like  ${t.s} = 1  (== is for comparing).`);
      this.fail(`Each line should look like  ${t.s} = something  (a name, then =, then a sum).`);
    }
    this.p += 2;
    if (this.atEnd() || this.atSemi()) this.fail(`Nothing after the = for '${t.s}'.`);
    const expr = this.expr();
    return { line: this.line, target: t.s, op: next.s, expr };
  }

  private expr(): Expr {
    if (++this.depth > MAX_DEPTH) this.fail('This is nested too deeply. Split it into more lines.');
    const e = this.ternary();
    this.depth--;
    return e;
  }

  private ternary(): Expr {
    const c = this.binary(0);
    if (this.eat('?')) {
      const a = this.expr();
      if (!this.eat(':')) this.fail("A ? needs a : too, like  a < 1 ? 2 : 3");
      const b = this.expr();
      return { k: 'cond', c, a, b };
    }
    return c;
  }

  private static LEVELS: string[][] = [['||'], ['&&'], ['==', '!='], ['<', '>', '<=', '>='], ['+', '-'], ['*', '/', '%']];

  private binary(level: number): Expr {
    if (level >= Parser.LEVELS.length) return this.unary();
    let a = this.binary(level + 1);
    while (this.cur.t === 'op' && Parser.LEVELS[level].includes(this.cur.s)) {
      const op = this.cur.s;
      this.p++;
      const b = this.binary(level + 1);
      a = { k: 'bin', op, a, b };
    }
    return a;
  }

  private unary(): Expr {
    if (this.eat('-')) { if (++this.depth > MAX_DEPTH) this.fail('This is nested too deeply.'); const a = this.unary(); this.depth--; return { k: 'un', op: '-', a }; }
    if (this.eat('+')) return this.unary();
    if (this.eat('!')) { if (++this.depth > MAX_DEPTH) this.fail('This is nested too deeply.'); const a = this.unary(); this.depth--; return { k: 'un', op: '!', a }; }
    return this.power();
  }

  /** `^` binds tighter than a minus in front: -2^2 is -4. It groups from the right: 2^3^2 is 2^(3^2). */
  private power(): Expr {
    const a = this.primary();
    if (this.eat('^')) {
      if (++this.depth > MAX_DEPTH) this.fail('This is nested too deeply.');
      const b = this.unary();
      this.depth--;
      return { k: 'bin', op: '^', a, b };
    }
    return a;
  }

  private primary(): Expr {
    const t = this.cur;
    if (t.t === 'num') { this.p++; return { k: 'num', v: t.v! }; }
    if (t.t === 'op' && t.s === '(') {
      this.p++;
      const e = this.expr();
      if (!this.eat(')')) this.fail('A bracket ( is never closed. Add a ) at the end.');
      return e;
    }
    if (t.t === 'id') {
      this.p++;
      if (this.isOp('(')) return this.call(t.s);
      if (hasFn(this.fns, t.s)) this.fail(`'${t.s}' is a function, it needs brackets: ${t.s}(...)`);
      return { k: 'var', name: t.s, line: this.line };
    }
    if (t.t === 'end') this.fail('The line stops too early. Something is missing at the end.');
    if (t.s === ')') this.fail("There is a ) with no ( before it.");
    this.fail(`I did not expect '${t.s}' here.`);
  }

  private call(fn: string): Expr {
    if (!hasFn(this.fns, fn)) {
      const names = Object.keys(this.fns);
      const sug = suggest(fn, names);
      this.fail(`I don't know the word '${fn}'.${sug ? ` Did you mean ${sug}?` : ' Words with brackets I know: ' + names.slice(0, 12).join(', ') + ', and more (see How to use).'}`);
    }
    this.p++; // (
    const args: Expr[] = [];
    if (!this.isOp(')')) {
      do {
        if (args.length >= 8) this.fail(`'${fn}' has too many numbers inside its brackets.`);
        args.push(this.expr());
      } while (this.eat(','));
    }
    if (!this.eat(')')) this.fail(`The bracket after '${fn}' is never closed. Add a ).`);
    const spec = this.fns[fn];
    if (args.length < spec.min || args.length > spec.max) this.fail(`'${fn}' needs ${spec.args}, but I found ${args.length}.`);
    return { k: 'call', fn, args };
  }
}

/** Reads the whole text (`fns`: the functions this language has; Point Expression and Image Expression share this parser). Never throws: a problem comes back as `{ ok: false, line, message }`. */
export function parseFormula(text: string, fns: FnTable = FUNCTIONS): ParseOk | ParseError {
  try {
    if (typeof text !== 'string') return { ok: false, line: 1, message: 'The formula is not text.' };
    if (text.length > MAX_TEXT) return { ok: false, line: 1, message: `The formula is too long (more than ${MAX_TEXT} letters). Make it shorter.` };
    const lines = text.split('\n');
    if (lines.length > MAX_LINES) return { ok: false, line: MAX_LINES + 1, message: `There are too many lines (the most is ${MAX_LINES}).` };
    const statements: Statement[] = [];
    for (let li = 0; li < lines.length; li++) {
      const toks = lex(lines[li], li + 1);
      if (!toks.length) continue;
      const ps = new Parser(toks, li + 1, fns);
      while (!ps.atEnd()) {
        if (ps.atSemi()) { ps.skipSemi(); continue; }
        const s = ps.statement();
        statements.push(s);
        if (statements.length > MAX_STATEMENTS) throw new Fail(li + 1, `There are too many steps (the most is ${MAX_STATEMENTS}).`);
        if (ps.atEnd()) break;
        if (ps.atSemi()) { ps.skipSemi(); continue; }
        throw new Fail(li + 1, 'Two things are stuck together. Put each on its own line, or separate them with ;');
      }
    }
    return { ok: true, statements };
  } catch (e) {
    if (e instanceof Fail) return { ok: false, line: e.line, message: e.message };
    return { ok: false, line: 1, message: 'I could not read this formula.' };
  }
}

/** The plain sentence for the node face. */
export const describeError = (e: ParseError): string => `Line ${e.line}: ${e.message}`;

export { KNOWN_WORDS };
