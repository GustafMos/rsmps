/**
 * The text of a model recipe, turned into a small tree. PURE. The parser is generic: it knows which words START a shape, outline or
 * path (so `(box 1 1 1)` is a shape and `(w/2)` is a number) and nothing about what arguments any word takes. That is checked in
 * run.ts from the tables, so a new mesh tool needs no change here.
 */

export class RecipeError extends Error {
  constructor(
    message: string,
    readonly line: number,
    readonly column: number,
  ) {
    super(`line ${line}, column ${column}: ${message}`);
    this.name = 'RecipeError';
  }
}

export interface Pos {
  line: number;
  column: number;
}

/** Shape words added later: a recipe that already used one of them as a name of its own keeps working. */
export const LATER_WORDS = ['text', 'sweep', 'loft', 'blob', 'ground', 'sheet', 'window', 'door', 'wall', 'roof', 'stairs', 'awning', 'railing', 'bricks'];
/** Words that start a pipeline. */
export const HEAD_WORDS = ['box', 'cyl', 'cone', 'sphere', 'torus', 'tube', 'slab', 'lathe', 'pipe', 'rect', 'rrect', 'ellipse', 'poly', 'arc', 'path', ...LATER_WORDS];

export const MAX_TEXT = 20_000;
export const MAX_LINES = 200;
export const MAX_DEPTH = 8;

export type Expr =
  | (Pos & { t: 'num'; value: number })
  | (Pos & { t: 'ref'; name: string })
  /** "text in quotes" */
  | (Pos & { t: 'str'; value: string })
  | (Pos & { t: 'neg'; a: Expr })
  | (Pos & { t: 'bin'; op: '+' | '-' | '*' | '/'; a: Expr; b: Expr })
  /** `edges:top` */
  | (Pos & { t: 'edges'; of: Expr })
  /** `1,2` or `1,2,3` */
  | (Pos & { t: 'tuple'; items: Expr[] })
  | (Pos & { t: 'pipe'; pipe: Pipe });

export interface Call extends Pos {
  word: string;
  args: Expr[];
  named: (Pos & { key: string; value: Expr })[];
}
export interface Pipe extends Pos {
  head: Call | Expr;
  ops: Call[];
}
export interface Statement extends Pos {
  /** Set on `name = ...` lines. */
  name?: string;
  pipe: Pipe;
}

export const isCall = (h: Call | Expr): h is Call => 'word' in h;

interface Token extends Pos {
  t: 'num' | 'word' | 'str' | 'sym' | 'nl' | 'eof';
  text: string;
  /** Whitespace (or a line start) right before / after: `a -b` is two arguments, `a - b` and `a-b` are a subtraction. */
  spaceBefore: boolean;
  spaceAfter: boolean;
}

/** `hyphenWords` are the only words that may contain a minus sign (loop-cut...); everywhere else `a-b` is a subtraction. */
export function tokenize(text: string, hyphenWords: ReadonlySet<string>): Token[] {
  if (text.length > MAX_TEXT) throw new RecipeError(`the recipe is longer than ${MAX_TEXT} characters`, 1, 1);
  const out: Token[] = [];
  const lines = text.split('\n');
  if (lines.length > MAX_LINES) throw new RecipeError(`the recipe has more than ${MAX_LINES} lines`, MAX_LINES + 1, 1);
  lines.forEach((src, l) => {
    let i = 0;
    let space = true;
    const push = (t: Token['t'], s: string, at: number) => {
      const next = src[at + s.length];
      out.push({ t, text: s, line: l + 1, column: at + 1, spaceBefore: space, spaceAfter: next === undefined || /[\s#]/.test(next) });
      space = false;
    };
    while (i < src.length) {
      const c = src[i];
      if (c === '#') break;
      if (/\s/.test(c)) {
        space = true;
        i++;
        continue;
      }
      const num = /^(\d+(\.\d*)?|\.\d+)([eE][+-]?\d+)?/.exec(src.slice(i));
      if (num) {
        push('num', num[0], i);
        i += num[0].length;
        continue;
      }
      if (c === '"') {
        const end = src.indexOf('"', i + 1);
        if (end < 0) throw new RecipeError('this text has no closing quote', l + 1, i + 1);
        push('str', src.slice(i, end + 1), i);
        i = end + 1;
        continue;
      }
      let word = /^[A-Za-z_]\w*/.exec(src.slice(i))?.[0];
      if (word) {
        const long = /^[A-Za-z_]\w*(-[A-Za-z]\w*)+/.exec(src.slice(i))?.[0];
        if (long && hyphenWords.has(long)) word = long;
        push('word', word, i);
        i += word.length;
        continue;
      }
      if ('+-*/()|=,:'.includes(c)) {
        push('sym', c, i);
        i++;
        continue;
      }
      throw new RecipeError(`unexpected character "${c}"`, l + 1, i + 1);
    }
    out.push({ t: 'nl', text: '', line: l + 1, column: src.length + 1, spaceBefore: true, spaceAfter: true });
  });
  const last = lines.length;
  out.push({ t: 'eof', text: '', line: last, column: lines[last - 1].length + 1, spaceBefore: true, spaceAfter: true });
  return out;
}

export function parse(text: string, hyphenWords: ReadonlySet<string>): Statement[] {
  const all = tokenize(text, hyphenWords);
  // a line break ends a statement unless it is inside brackets, or a "|" is on either side of it
  const tokens: Token[] = [];
  let open = 0;
  for (let i = 0; i < all.length; i++) {
    const k = all[i];
    if (k.text === '(') open++;
    if (k.text === ')') open = Math.max(0, open - 1);
    if (k.t === 'nl') {
      let j = i + 1;
      while (all[j].t === 'nl') j++;
      if (open > 0 || all[j].text === '|' || (tokens[tokens.length - 1]?.text === '|' && all[j].t !== 'eof')) continue;
    }
    tokens.push(k);
  }
  let at = 0;
  let depth = 0;
  const names = new Set<string>();
  const isHead = (word: string) => HEAD_WORDS.includes(word) && !(LATER_WORDS.includes(word) && names.has(word));
  const peek = (n = 0) => tokens[Math.min(at + n, tokens.length - 1)];
  const next = () => tokens[Math.min(at++, tokens.length - 1)];
  const fail = (message: string, p: Pos): never => {
    throw new RecipeError(message, p.line, p.column);
  };
  const pos = (p: Pos): Pos => ({ line: p.line, column: p.column });
  const ends = (k: Token) => k.t === 'nl' || k.t === 'eof' || k.text === '|' || k.text === ')';
  const deeper = (p: Pos) => {
    if (++depth > MAX_DEPTH * 2) fail(`brackets are nested more than ${MAX_DEPTH} deep`, p);
  };

  const primary = (): Expr => {
    const k = next();
    if (k.t === 'num') return { ...pos(k), t: 'num', value: Number(k.text) };
    if (k.t === 'str') return { ...pos(k), t: 'str', value: k.text.slice(1, -1) };
    if (k.t === 'word') {
      if (peek().text === ':' && k.text === 'edges') {
        next();
        deeper(k);
        const of = sum();
        depth--;
        return { ...pos(k), t: 'edges', of };
      }
      if (isHead(k.text)) fail(`"${k.text}" makes a shape; put brackets around it: (${k.text} ...)`, k);
      return { ...pos(k), t: 'ref', name: k.text };
    }
    if (k.text === '-' || k.text === '+') {
      deeper(k);
      const a = primary();
      depth--;
      return k.text === '+' ? a : { ...pos(k), t: 'neg', a };
    }
    if (k.text === '(') {
      deeper(k);
      let inner: Expr;
      if (peek().t === 'word' && isHead(peek().text)) inner = { ...pos(k), t: 'pipe', pipe: pipeline() };
      else {
        inner = sum();
        if (peek().text === '|') inner = { ...pos(k), t: 'pipe', pipe: pipeline(inner) };
      }
      if (next().text !== ')') fail('expected ")"', tokens[at - 1]);
      depth--;
      return inner;
    }
    return fail(k.t === 'nl' || k.t === 'eof' ? 'something is missing here' : `unexpected "${k.text}"`, k);
  };

  /** `+ -` continue a sum unless written like a new signed argument ("5 -3"). */
  const continues = (k: Token) => (k.text === '+' || k.text === '-') && !(k.spaceBefore && !k.spaceAfter);
  const product = (): Expr => {
    let a = primary();
    for (let n = 0; peek().text === '*' || peek().text === '/'; n++) {
      const k = next();
      if (n > 40) fail('this calculation is too long', k);
      a = { ...pos(k), t: 'bin', op: k.text as '*', a, b: primary() };
    }
    return a;
  };
  const sum = (): Expr => {
    let a = product();
    for (let n = 0; continues(peek()); n++) {
      const k = next();
      if (n > 40) fail('this calculation is too long', k);
      a = { ...pos(k), t: 'bin', op: k.text as '+', a, b: product() };
    }
    return a;
  };
  const argument = (): Expr => {
    const first = sum();
    if (peek().text !== ',') return first;
    const items = [first];
    while (peek().text === ',') {
      next();
      items.push(sum());
    }
    return { line: first.line, column: first.column, t: 'tuple', items };
  };

  const call = (): Call => {
    const k = next();
    if (k.t !== 'word') fail(k.t === 'nl' || k.t === 'eof' ? 'something is missing after "|"' : `expected a word, not "${k.text}"`, k);
    const c: Call = { ...pos(k), word: k.text, args: [], named: [] };
    while (!ends(peek())) {
      if (c.args.length + c.named.length > 600) fail('too many arguments', peek());
      if (peek().t === 'word' && peek(1).text === '=') {
        const key = next();
        next();
        c.named.push({ ...pos(key), key: key.text, value: argument() });
      } else c.args.push(argument());
    }
    return c;
  };

  const pipeline = (head?: Expr): Pipe => {
    const k = peek();
    const h: Call | Expr = head ?? (k.t === 'word' && isHead(k.text) ? call() : argument());
    const p: Pipe = { ...pos(head ?? k), head: h, ops: [] };
    while (peek().text === '|') {
      next();
      p.ops.push(call());
    }
    return p;
  };

  const out: Statement[] = [];
  while (peek().t !== 'eof') {
    if (peek().t === 'nl') {
      next();
      continue;
    }
    const start = peek();
    let name: string | undefined;
    if (start.t === 'word' && peek(1).text === '=') {
      name = start.text;
      next();
      next();
    }
    const pipe = pipeline();
    const end = peek();
    if (end.t !== 'nl' && end.t !== 'eof') {
      // an unknown first word ("bxo 1 1 1") reads as a name followed by junk: say so about the word
      if (!isCall(pipe.head) && pipe.head.t === 'ref') fail(`unknown word "${pipe.head.name}"`, pipe.head);
      fail(`unexpected "${end.text}"`, end);
    }
    out.push({ ...pos(start), name, pipe });
    if (name !== undefined) names.add(name);
  }
  return out;
}
