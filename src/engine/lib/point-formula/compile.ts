/**
 * Point Expression, step 2: check the tree (names, read-only words) and turn it into small closures that work on one point's numbers.
 * Nothing here builds code from text: every function the user can call is one of the closures below.
 */
import { noise3 } from '../cloth/noise';
import { hash01 } from '../points-ops';
import {
  ALL_VARIABLES, describeError, isCustomName, isPointWord, isReadOnlyWord, isTempName, parseFormula, suggest,
  type Expr, type ParseError,
} from './parse';

/** One point's numbers: a slot for every word the formula uses. */
export type Regs = Float64Array;
type Fn = (r: Regs) => number;

export interface Step { slot: number; op: string; run: Fn }

export interface Program {
  steps: Step[];
  /** word -> slot */
  slots: Map<string, number>;
  /** Words the formula reads from the point itself (position, colour, a custom value...). */
  reads: string[];
  /** Point words (x, y, size...) the formula changes, in order of first use. */
  changes: string[];
  /** Custom values the formula makes or changes. */
  values: string[];
  usesTime: boolean;
  lines: number;
}

export type Compiled = { ok: true; program: Program } | ParseError;

const TIME_WORDS = new Set(['time', 'frame', 'phase']);

const fail = (line: number, message: string): ParseError => ({ ok: false, line, message });

const clamp01 = (v: number): number => (v < 0 ? 0 : v > 1 ? 1 : v);

/** Smallest meaningful function table: each takes already-evaluated numbers. */
function callFn(fn: string, a: Fn[]): Fn {
  const [f0, f1, f2, f3, f4, f5] = a;
  switch (fn) {
    case 'sin': return (r) => Math.sin(f0(r));
    case 'cos': return (r) => Math.cos(f0(r));
    case 'tan': return (r) => Math.tan(f0(r));
    case 'abs': return (r) => Math.abs(f0(r));
    case 'floor': return (r) => Math.floor(f0(r));
    case 'ceil': return (r) => Math.ceil(f0(r));
    case 'round': return (r) => Math.round(f0(r));
    case 'sqrt': return (r) => { const v = f0(r); return v > 0 ? Math.sqrt(v) : 0; };
    case 'exp': return (r) => Math.exp(Math.min(80, f0(r)));
    case 'log': return (r) => { const v = f0(r); return v > 0 ? Math.log(v) : 0; };
    case 'fract': return (r) => { const v = f0(r); return v - Math.floor(v); };
    case 'sign': return (r) => Math.sign(f0(r));
    case 'rand': return (r) => { const v = f0(r); const fl = Math.floor(v); return hash01(fl | 0, Math.floor((v - fl) * 65536) + 12345); };
    case 'min': return (r) => Math.min(f0(r), f1(r));
    case 'max': return (r) => Math.max(f0(r), f1(r));
    case 'pow': return (r) => Math.pow(f0(r), f1(r));
    case 'atan2': return (r) => Math.atan2(f0(r), f1(r));
    case 'step': return (r) => (f1(r) >= f0(r) ? 1 : 0);
    case 'clamp': return (r) => { const v = f0(r), lo = f1(r), hi = f2(r); return v < lo ? lo : v > hi ? hi : v; };
    case 'mix': return (r) => { const x = f0(r); return x + (f1(r) - x) * f2(r); };
    case 'smoothstep': return (r) => {
      const e0 = f0(r), e1 = f1(r), d = e1 - e0;
      const t = clamp01(d === 0 ? (f2(r) >= e1 ? 1 : 0) : (f2(r) - e0) / d);
      return t * t * (3 - 2 * t);
    };
    case 'length': return a.length === 1 ? (r) => Math.abs(f0(r)) : a.length === 2 ? (r) => Math.hypot(f0(r), f1(r)) : (r) => Math.hypot(f0(r), f1(r), f2(r));
    case 'dist': return a.length === 4 ? (r) => Math.hypot(f0(r) - f2(r), f1(r) - f3(r)) : (r) => Math.hypot(f0(r) - f3(r), f1(r) - f4(r), f2(r) - f5(r));
    case 'noise': return (r) => noise3(f0(r), f1 ? f1(r) : 0, f2 ? f2(r) : 0, 0);
    default: return () => 0; // unreachable: the parser only lets known functions through
  }
}

function binFn(op: string, a: Fn, b: Fn): Fn {
  switch (op) {
    case '+': return (r) => a(r) + b(r);
    case '-': return (r) => a(r) - b(r);
    case '*': return (r) => a(r) * b(r);
    case '/': return (r) => { const d = b(r); return d === 0 ? 0 : a(r) / d; };
    case '%': return (r) => { const x = a(r), d = b(r); return d === 0 ? 0 : x - d * Math.floor(x / d); };
    case '^': return (r) => Math.pow(a(r), b(r));
    case '<': return (r) => (a(r) < b(r) ? 1 : 0);
    case '>': return (r) => (a(r) > b(r) ? 1 : 0);
    case '<=': return (r) => (a(r) <= b(r) ? 1 : 0);
    case '>=': return (r) => (a(r) >= b(r) ? 1 : 0);
    case '==': return (r) => (a(r) === b(r) ? 1 : 0);
    case '!=': return (r) => (a(r) !== b(r) ? 1 : 0);
    case '&&': return (r) => (a(r) !== 0 && b(r) !== 0 ? 1 : 0);
    case '||': return (r) => (a(r) !== 0 || b(r) !== 0 ? 1 : 0);
    default: return () => 0;
  }
}

const TEMP_NAME = /^_[A-Za-z0-9][A-Za-z0-9_]{0,30}$/;

/** Check and compile. Never throws. */
export function compileFormula(text: string): Compiled {
  const parsed = parseFormula(text);
  if (!parsed.ok) return parsed;
  const slots = new Map<string, number>();
  const slotOf = (name: string): number => {
    let s = slots.get(name);
    if (s === undefined) { s = slots.size; slots.set(name, s); }
    return s;
  };
  const assigned = new Set<string>();
  const reads = new Set<string>();
  const changes: string[] = [];
  const values: string[] = [];
  let usesTime = false;
  let problem: ParseError | null = null;

  const readWord = (name: string, line: number): number | null => {
    if (isPointWord(name) || isReadOnlyWord(name)) {
      if (TIME_WORDS.has(name)) usesTime = true;
      reads.add(name);
    } else if (isTempName(name)) {
      if (!TEMP_NAME.test(name)) { problem ??= fail(line, `I don't know the word '${name}'.`); return null; }
      if (!assigned.has(name)) { problem ??= fail(line, `'${name}' is used before it has a value. Give it one on an earlier line, like  ${name} = 1`); return null; }
    } else if (assigned.has(name)) {
      /* a value made earlier in this formula */
    } else if (isCustomName(name)) {
      const sug = suggest(name, ALL_VARIABLES);
      if (sug) { problem ??= fail(line, `I don't know the word '${name}'. Did you mean ${sug}?`); return null; }
      reads.add(name); // a value of your own that the points may carry (0 when they do not)
    } else {
      const sug = suggest(name, ALL_VARIABLES);
      problem ??= fail(line, `I don't know the word '${name}'.${sug ? ` Did you mean ${sug}?` : ''}`);
      return null;
    }
    return slotOf(name);
  };

  const build = (e: Expr): Fn => {
    switch (e.k) {
      case 'num': { const v = e.v; return () => v; }
      case 'var': {
        const s = readWord(e.name, e.line);
        return s === null ? () => 0 : (r) => r[s];
      }
      case 'un': { const a = build(e.a); return e.op === '-' ? (r) => -a(r) : (r) => (a(r) === 0 ? 1 : 0); }
      case 'bin': return binFn(e.op, build(e.a), build(e.b));
      case 'cond': { const c = build(e.c), a = build(e.a), b = build(e.b); return (r) => (c(r) !== 0 ? a(r) : b(r)); }
      case 'call': return callFn(e.fn, e.args.map(build));
    }
  };

  const steps: Step[] = [];
  for (const st of parsed.statements) {
    const name = st.target;
    if (isReadOnlyWord(name)) return fail(st.line, name === 'selected' ? "'selected' can be read but not changed here. Use Select Points to pick points." : `'${name}' can be read but not changed.`);
    const isPoint = isPointWord(name), isTemp = isTempName(name);
    if (!isPoint && !isTemp && !isCustomName(name)) {
      if (name in Object.prototype) return fail(st.line, `'${name}' is not a name you can use. Pick another name for your value.`);
      const sug = suggest(name, ALL_VARIABLES);
      return fail(st.line, `I don't know the word '${name}'.${sug ? ` Did you mean ${sug}?` : " Names for your own values use small letters and numbers, like 'wobble'."}`);
    }
    if (isTemp && !TEMP_NAME.test(name)) return fail(st.line, `'${name}' is not a good name for a temporary value.`);
    let run = build(st.expr);
    if (problem) return problem;
    if (st.op !== '=') {
      // a += b: the old value first
      const old = readWord(name, st.line);
      if (problem) return problem;
      const o = old as number;
      const rhs = run;
      const f: Fn = st.op === '+=' ? (r) => r[o] + rhs(r) : st.op === '-=' ? (r) => r[o] - rhs(r) : st.op === '*=' ? (r) => r[o] * rhs(r) : (r) => { const d = rhs(r); return d === 0 ? 0 : r[o] / d; };
      run = f;
    }
    assigned.add(name);
    if (isPoint && !changes.includes(name)) changes.push(name);
    else if (!isPoint && !isTemp && !values.includes(name)) values.push(name);
    steps.push({ slot: slotOf(name), op: st.op, run });
  }
  if (problem) return problem;
  return { ok: true, program: { steps, slots, reads: [...reads], changes, values, usesTime, lines: parsed.statements.length } };
}

const cache = new Map<string, Compiled>();

/** Same text, same answer: kept for the last few formulas so a frame does not parse again. */
export function compileCached(text: string): Compiled {
  const hit = cache.get(text);
  if (hit) { cache.delete(text); cache.set(text, hit); return hit; }
  const c = compileFormula(text);
  cache.set(text, c);
  if (cache.size > 24) cache.delete(cache.keys().next().value as string);
  return c;
}

/** `Line 2: ...` for a formula that does not read, or null when it is fine. */
export function formulaProblem(text: string): string | null {
  const c = compileCached(text);
  return c.ok ? null : describeError(c);
}
