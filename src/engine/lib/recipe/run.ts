/**
 * Runs a parsed recipe: checks every word and number against the tables (SHAPES, OUTLINE_OPS, SOLID_OPS below and MESH_OPS) and
 * builds the mesh. PURE and deterministic; booleans need `loadBooleans()` first. A recipe is data: it can only name these words,
 * and its cost is bounded (faces per solid, total work, text size, nesting).
 */
import { compact, mapCreases, withCreases, smoothMesh, subdivideFaces, transformVerts, validMesh, type EditMesh, type Sel, type SelMode, type V3 } from '../mesh-edit';
import { MESH_OPS, MeshOpError, type MeshOp, type MeshOpArg } from '../mesh-tools';
import { mirror } from '../mesh-shapes';
import { booleanMesh, booleansReady, extrudeUnion, type BooleanOp } from './booleans';
import { HEAD_WORDS, LATER_WORDS, MAX_DEPTH, RecipeError, isCall, parse, type Call, type Expr, type Pipe, type Pos, type Statement } from './parse';
import { SELECTOR_WORDS, SIDE_NORMALS, edgesAround, near, rimEdges, sharpEdges, sideFaces } from './select';
import * as S from './shapes';
import * as K from './kit';
import { creaseByAngle, meshOfPoly, polyOf, supportLoops } from '../subdivide';
import type { P2 } from './shapes';
import * as F from './surfaces';
import { softenSeam } from './soft';
import { MAX_TEXT_CHARS, TEXT_CHARS, textOutlines } from './text';
import { closest } from './words';

export const MAX_SOLID_FACES = 100_000;
/** Faces built or walked over by all steps together. */
export const MAX_WORK = 1_500_000;
export const MAX_BOOLEAN_FACES = 40_000;
export const MAX_POINTS = 512;
const MAX_SIZE = 100_000;

export interface RecipeResult {
  mesh: EditMesh;
  /** 'soft' after `soft` or `smooth`, else 'flat'. */
  shading: 'flat' | 'soft';
}

/** The recipe has a boolean and manifold-3d is not loaded yet: await loadBooleans() and run again. */
export class NeedsBooleans extends Error {
  constructor() {
    super('This recipe uses cut, join or common, which are still loading.');
    this.name = 'NeedsBooleans';
  }
}

type Value =
  | { kind: 'number'; n: number }
  | { kind: 'outline'; pts: P2[] }
  | { kind: 'path'; pts: V3[]; round: number | null; steps?: number }
  | { kind: 'solid'; mesh: EditMesh; shading: 'flat' | 'soft'; last: number[] | null; cut?: boolean };

const WHAT: Record<Value['kind'], string> = { number: 'a number', outline: 'a 2D outline', path: 'a path', solid: 'a solid' };

// ---- the tables ------------------------------------------------------------------------------------------------------------

export interface Param {
  name: string;
  /** size: above 0; num: any; int: whole; outline / path: a value; points: every remaining argument. */
  type: 'size' | 'num' | 'int' | 'outline' | 'path' | 'points' | 'text' | 'rest';
  default?: number;
  min?: number;
  max?: number;
}
export interface Shape {
  word: string;
  group: 'solid' | 'kit' | 'outline' | 'path';
  params: Param[];
  /** Named arguments only (`round=2`). */
  named?: Param[];
  note: string;
}

const size = (name: string): Param => ({ name, type: 'size' });
const int = (name: string, def: number, min: number, max: number): Param => ({ name, type: 'int', default: def, min, max });
const num = (name: string): Param => ({ name, type: 'num' });

const opt = (name: string, def: number, min: number, max: number): Param => ({ name, type: 'num', default: def, min, max });

export const SHAPES: Shape[] = [
  { word: 'box', group: 'solid', params: [size('w'), size('h'), size('d')], note: '' },
  { word: 'cyl', group: 'solid', params: [size('r'), size('h'), int('sides', 32, 3, 256)], note: 'along Y' },
  { word: 'cone', group: 'solid', params: [{ name: 'r1', type: 'num', min: 0 }, { name: 'r2', type: 'num', min: 0 }, size('h'), int('sides', 32, 3, 256)], note: 'r1 bottom, r2 top' },
  { word: 'sphere', group: 'solid', params: [size('r'), int('segs', 16, 4, 128)], note: '' },
  { word: 'torus', group: 'solid', params: [size('R'), size('r'), int('segs', 32, 3, 256), int('sides', 12, 3, 64)], note: 'ring round Y' },
  { word: 'tube', group: 'solid', params: [size('r'), size('wall'), size('h'), int('sides', 32, 3, 256)], note: 'hollow, r outer' },
  { word: 'slab', group: 'solid', params: [{ name: 'outline', type: 'outline' }, size('depth')], note: 'outline pushed along Z' },
  { word: 'lathe', group: 'solid', params: [{ name: 'outline', type: 'outline' }, int('steps', 32, 3, 256)], note: 'turned round Y, x>=0' },
  { word: 'pipe', group: 'solid', params: [size('r'), { name: 'path', type: 'path' }, int('sides', 12, 3, 64)], named: [{ name: 'smooth', type: 'int', default: 0, min: 0, max: 1 }, { name: 'bends', type: 'int', default: 6, min: 1, max: 32 }], note: 'round tube; path ending at its start = loop; smooth=1 = one flowing curve through the points' },
  { word: 'sheet', group: 'solid', params: [{ name: 'outline', type: 'outline' }, size('thickness'), int('detail', 24, 4, 128)], note: 'flat in XZ, finely divided so it can bend' },
  { word: 'sweep', group: 'solid', params: [{ name: 'outline', type: 'outline' }, { name: 'path', type: 'path' }, { name: 'twist', type: 'num', default: 0 }, { name: 'end', type: 'num', default: 1, min: 0.01, max: 100 }], note: 'outline along path, y up; end = size at the end' },
  { word: 'loft', group: 'solid', params: [{ name: 'outline y outline y ...', type: 'rest' }], note: 'through outlines lying in XZ at rising heights' },
  { word: 'blob', group: 'solid', params: [{ name: 'r x,y,z r x,y,z ...', type: 'rest' }], named: [{ name: 'blend', type: 'num', default: 0.3, min: 0, max: 2 }, { name: 'detail', type: 'int', default: 24, min: 6, max: 64 }], note: 'balls melted into one soft solid' },
  {
    word: 'ground',
    group: 'solid',
    params: [size('w'), size('d'), int('detail', 64, 8, 256), { name: 'height', type: 'num', default: 1, min: 0, max: 20 }, { name: 'scale', type: 'num', default: 1, min: 0.05, max: 20 }, int('seed', 1, 0, 9999), { name: 'cliff', type: 'num', default: 0, min: 0, max: 1 }, { name: 'edge', type: 'num', default: 0, min: 0, max: 1 }],
    note: 'landscape block with hills; edge sinks the rim into a coast with sea level y=0; cliff = sheer ledged rock',
  },
  // the building kit (kit.ts): front toward -z; names after "=" are numbers, 1 = yes
  { word: 'window', group: 'kit', params: [{ name: 'w h', type: 'rest' }], named: [opt('d', 0, 0, 100), opt('cols', 2, 1, 8), opt('rows', 3, 1, 8), opt('sill', 1, 0, 1), opt('arch', 0, 0, 1), opt('shutters', 0, 0, 2), opt('glass', 0, 0, 1)], note: 'glass=1 only the pane, shutters=2 only those' },
  { word: 'door', group: 'kit', params: [{ name: 'w h', type: 'rest' }], named: [opt('d', 0, 0, 100), opt('arch', 0, 0, 1), opt('panels', 2, 0, 6), opt('only', 0, 0, 2)], note: 'only=1 leaf 2 frame' },
  { word: 'wall', group: 'kit', params: [{ name: 'w h d x,y holew,holeh ...', type: 'rest' }], note: 'openings: middle then size' },
  { word: 'roof', group: 'kit', params: [{ name: 'gable|hip|flat w d h', type: 'rest' }], named: [opt('overhang', 0, 0, 100)], note: 'ridge along x' },
  { word: 'stairs', group: 'kit', params: [{ name: 'n w h d', type: 'rest' }], note: 'climb away' },
  { word: 'awning', group: 'kit', params: [{ name: 'w d h', type: 'rest' }], named: [opt('stripes', 8, 1, 64), opt('odd', 0, 0, 2)], note: 'from z=0 out; odd=1|2 one colour of stripes' },
  { word: 'railing', group: 'kit', params: [{ name: 'w h', type: 'rest' }], named: [opt('posts', 9, 2, 200)], note: '' },
  { word: 'bricks', group: 'kit', params: [{ name: 'w h', type: 'rest' }], named: [opt('d', 0, 0, 100), opt('rows', 12, 1, 60), opt('cols', 0, 0, 60)], note: 'relief' },
  { word: 'text', group: 'solid', params: [{ name: '"words"', type: 'text' }, size('size'), size('depth')], named: [{ name: 'bold', type: 'num', default: 0.16, min: 0.02, max: 0.4 }], note: 'round letters standing in XY, size = capital height' },
  { word: 'rect', group: 'outline', params: [size('w'), size('h')], note: '' },
  { word: 'rrect', group: 'outline', params: [size('w'), size('h'), { name: 'r', type: 'num', min: 0 }], named: [{ name: 'steps', type: 'int', default: 6, min: 1, max: 48 }], note: 'steps = pieces per corner' },
  { word: 'ellipse', group: 'outline', params: [size('w'), size('h'), int('n', 32, 3, 256)], note: '' },
  { word: 'poly', group: 'outline', params: [{ name: 'x,y x,y x,y...', type: 'points' }], note: '' },
  { word: 'arc', group: 'outline', params: [size('r'), num('a0'), num('a1'), int('n', 16, 2, 256)], note: 'degrees, closed by its chord' },
  { word: 'path', group: 'path', params: [{ name: 'x,y,z x,y,z...', type: 'points' }], named: [{ name: 'round', type: 'num', min: 0 }, { name: 'steps', type: 'int', default: 6, min: 1, max: 32 }], note: 'round = bend radius, steps = pieces per bend' },
];

export interface SolidOp {
  word: string;
  params: string;
  /** Also works on outlines (2D numbers) and paths. */
  note: string;
}
/** The ops that are not from MESH_OPS. `mirror` is the table's Mirror tool with its axis first. */
export const SOLID_OPS: SolidOp[] = [
  { word: 'at', params: 'x y z', note: 'move' },
  { word: 'rot', params: 'rx ry rz', note: 'degrees about the origin, X then Y then Z' },
  { word: 'scale', params: 's | sx sy sz', note: 'about the origin' },
  { word: 'mirror', params: 'x|y|z', note: 'add the mirrored copy, welded on the plane' },
  { word: 'ring', params: 'n [axis=y]', note: 'n copies turned evenly round that axis' },
  { word: 'add', params: '(solid)', note: 'put another solid beside this one, both kept as they are' },
  { word: 'bend', params: 'deg [from=] [to=] [axis=x]', note: 'curve upwards; only past from, straight after to; needs a finely divided shape: sheet, or subdivide all first' },
  { word: 'curl', params: 'amount [axis=x]', note: 'concave across the width, edges rise by amount' },
  { word: 'taper', params: 's', note: 'top is s times as wide' },
  { word: 'twist', params: 'deg', note: 'turn the top against the bottom' },
  { word: 'bump', params: 'amount scale [seed=1] [ridge=0]', note: 'noise lumps, ridge=1 sharp rock; subdivide all first' },
  { word: 'array', params: 'n dx dy dz', note: 'n copies, each moved on' },
  { word: 'cut', params: '(solid) [soft=r]', note: 'subtract; soft=r rounds the seam with radius r' },
  { word: 'join', params: '(solid) [soft=r]', note: 'union; soft=r fills the seam with a rounded joint' },
  { word: 'common', params: '(solid) [soft=r]', note: 'intersection' },
  { word: 'subd', params: 'levels [crease=40] [sharp=0]', note: 'subdivision surface 1-4 for clean cages (before cut/join): edges over crease deg get support loops, so rims round tightly; sharp 0-5 keeps them crisper' },
  { word: 'crease', params: '[sel] amount [angle=]', note: 'keep edges crisp in subd / smooth (amount 0-1): picked edges, or those over angle deg' },
  { word: 'smooth', params: 'levels', note: 'Catmull-Clark 1-3, soft shading' },
  { word: 'flat', params: '', note: 'crisp shading' },
  { word: 'soft', params: '', note: 'rounded shading' },
];
export const BOOLEAN_WORDS: string[] = ['cut', 'join', 'common'];

/** Tools that only change what is picked have nothing to do in a recipe. */
export const recipeMeshOps = (): MeshOp[] => MESH_OPS.filter((o) => o.group !== 'select' && !SOLID_OPS.some((s) => s.word === o.id));
export const hyphenWords = (): Set<string> => new Set(MESH_OPS.map((o) => o.id).filter((id) => id.includes('-')));

const RESERVED = new Set([...HEAD_WORDS.filter((w) => !LATER_WORDS.includes(w)), ...SELECTOR_WORDS, 'true', 'false']);

// ---- running ---------------------------------------------------------------------------------------------------------------

const fail = (message: string, p: Pos): never => {
  throw new RecipeError(message, p.line, p.column);
};

const unknown = (what: string, name: string, choices: string[], p: Pos): never => {
  const c = closest(name, choices);
  return fail(`unknown ${what} "${name}"${c.length ? `; did you mean ${c.map((x) => `"${x}"`).join(' or ')}?` : ''}`, p);
};

/** A round shape written without its count: which word and setting, how big its round part is, and where the word stands. */
export interface Round {
  line: number;
  column: number;
  word: string;
  name: string;
  radius: number;
  /** The language's own number, and the most it takes. */
  normal: number;
  max: number;
}

interface Env {
  auto?: (r: Round) => void;
  vars: Map<string, Value>;
  work: number;
  depth: number;
}

function spend(env: Env, faces: number, p: Pos): void {
  if (faces > MAX_SOLID_FACES) fail(`this makes more than ${MAX_SOLID_FACES} faces`, p);
  env.work += faces;
  if (env.work > MAX_WORK) fail('this recipe takes too much work; use fewer sides, copies or steps', p);
}

/** Time spent that does not show as faces (grids walked over). */
function labour(env: Env, amount: number, p: Pos): void {
  env.work += amount;
  if (env.work > MAX_WORK) fail('this recipe takes too much work; use less detail', p);
}

const lookup = (env: Env, name: string, p: Pos): Value => env.vars.get(name) ?? unknown('name', name, [...env.vars.keys()], p);

function value(env: Env, e: Expr): Value {
  if (e.t === 'pipe') {
    if (++env.depth > MAX_DEPTH) fail(`shapes are nested more than ${MAX_DEPTH} deep`, e);
    const v = pipe(env, e.pipe);
    env.depth--;
    return v;
  }
  if (e.t === 'ref') return lookup(env, e.name, e);
  if (e.t === 'tuple') return fail('a point (x,y) is only used in poly and path', e);
  if (e.t === 'edges') return fail('"edges:" picks edges; it is not a value', e);
  if (e.t === 'str') return fail('text in quotes is only used by text', e);
  return { kind: 'number', n: number(env, e) };
}

function number(env: Env, e: Expr): number {
  let n: number;
  if (e.t === 'num') n = e.value;
  else if (e.t === 'neg') n = -number(env, e.a);
  else if (e.t === 'bin') {
    const a = number(env, e.a);
    const b = number(env, e.b);
    if (e.op === '/' && b === 0) fail('division by zero', e);
    n = e.op === '+' ? a + b : e.op === '-' ? a - b : e.op === '*' ? a * b : a / b;
  } else {
    const v = value(env, e);
    if (v.kind !== 'number') return fail(`expected a number, not ${WHAT[v.kind]}`, e);
    n = v.n;
  }
  if (!Number.isFinite(n) || Math.abs(n) > MAX_SIZE) fail(`numbers must stay within ${MAX_SIZE}`, e);
  return n;
}

function checked(env: Env, p: Param, e: Expr): number {
  let n = number(env, e);
  if (p.type === 'size' && !(n > 0)) fail(`${p.name} must be more than 0`, e);
  if (p.type === 'int') {
    if (!Number.isInteger(n)) fail(`${p.name} must be a whole number`, e);
    n = Math.round(n);
  }
  if ((p.min !== undefined && n < p.min) || (p.max !== undefined && n > p.max)) fail(`${p.name} must be ${p.max === undefined ? `at least ${p.min}` : `from ${p.min} to ${p.max}`}`, e);
  return n;
}

const usage = (s: Shape): string => `${s.word} ${s.params.map((p) => (p.default === undefined ? p.name : `[${p.name}=${p.default}]`)).join(' ')}${(s.named ?? []).map((p) => ` [${p.name}=]`).join('')}`;

function makeShape(env: Env, c: Call): Value {
  const s = SHAPES.find((x) => x.word === c.word)!;
  const named: Record<string, number> = {};
  for (const n of c.named) {
    const byPlace = s.params.find((x) => x.name === n.key && x.default === undefined);
    if (byPlace) fail(`${s.word} takes "${n.key}" by its place, not by name (write the value alone, in order): ${usage(s)}`, n);
    const p = s.named?.find((x) => x.name === n.key) ?? s.params.find((x) => x.name === n.key && x.default !== undefined) ?? fail(`${s.word} has no "${n.key}="; use: ${usage(s)}`, n);
    named[n.key] = checked(env, p, n.value);
  }
  if (s.params[0].type === 'points') {
    const dims = s.group === 'path' ? 3 : 2;
    const pts = c.args.map((a) => {
      if (a.t !== 'tuple' || a.items.length !== dims) return fail(`${s.word} takes points written ${dims === 3 ? 'x,y,z' : 'x,y'}`, a);
      return a.items.map((x) => number(env, x));
    });
    if (pts.length < (dims === 3 ? 2 : 3)) fail(`${s.word} needs at least ${dims === 3 ? 2 : 3} points`, c);
    if (pts.length > MAX_POINTS) fail(`${s.word} can have at most ${MAX_POINTS} points`, c);
    if (dims !== 3) return outline(pts as P2[], c);
    const path = pts as V3[];
    if ((named.round ?? 0) > 0 && named.steps === undefined) env.auto?.({ line: c.line, column: c.column, word: c.word, name: 'steps', radius: named.round, normal: 6, max: 32 });
    return { kind: 'path', pts: path, round: named.round ?? null, steps: named.steps };
  }
  const made = (mesh: EditMesh, shading: 'flat' | 'soft' = 'flat'): Value => {
    spend(env, mesh.f.length, c);
    return { kind: 'solid', mesh, shading, last: null };
  };
  if (c.word === 'loft') return made(F.loft(layers(env, c)));
  if (c.word === 'blob') {
    const all = balls(env, c);
    const detail = named.detail ?? 24;
    labour(env, (detail ** 3 * all.length) / 100, c);
    return made(F.blob(all, named.blend ?? 0.3, detail), 'soft');
  }
  if (KIT.includes(c.word)) return made(kit(env, c, s, named));
  const required = s.params.filter((p) => p.default === undefined).length;
  if (c.args.length < required || c.args.length > s.params.length) {
    const byName = c.args.length > s.params.length ? s.named?.[0] : undefined;
    fail(`${s.word} takes: ${usage(s)}${byName ? ` ("${byName.name}" is written by name, like ${byName.name}=${byName.default ?? byName.min ?? 1})` : ''}`, c);
  }
  const got: (number | Value)[] = s.params.map((p, i) => {
    if (i >= c.args.length) return named[p.name] ?? p.default!;
    if (named[p.name] !== undefined) fail(`"${p.name}" is given twice`, c);
    if (p.type === 'text') return 0;
    if (p.type !== 'outline' && p.type !== 'path') return checked(env, p, c.args[i]);
    const v = value(env, c.args[i]);
    return v.kind === p.type ? v : fail(`${s.word} needs ${WHAT[p.type]} here, not ${WHAT[v.kind]}`, c.args[i]);
  });
  const n = got as number[];
  /** Tell the caller about a count left out, with the radius it goes round. */
  const ask = (name: string, radius: number) => {
    const i = s.params.findIndex((p) => p.name === name);
    const p = [...s.params, ...(s.named ?? [])].find((x) => x.name === name)!;
    if ((i < 0 || i >= c.args.length) && named[name] === undefined && radius > 0) env.auto?.({ line: c.line, column: c.column, word: c.word, name, radius, normal: p.default!, max: p.max! });
  };
  if (s.word === 'cyl' || s.word === 'tube') ask('sides', n[0]);
  if (s.word === 'cone') ask('sides', Math.max(n[0], n[1]));
  if (s.word === 'sphere') ask('segs', n[0]);
  if (s.word === 'torus') {
    ask('segs', n[0] + n[1]);
    ask('sides', n[1]);
  }
  if (s.word === 'lathe') ask('steps', Math.max(0, ...(got[0] as { pts: P2[] }).pts.map((q) => q[0])));
  if (s.word === 'pipe') ask('sides', n[0]);
  if (s.word === 'ellipse') ask('n', Math.max(n[0], n[1]) / 2);
  if (s.word === 'rrect') ask('steps', Math.min(n[2], n[0] / 2, n[1] / 2));
  const solid = (mesh: EditMesh): Value => {
    spend(env, mesh.f.length, c);
    return { kind: 'solid', mesh, shading: 'flat', last: null };
  };
  /** Refuse before building something far over the limit. */
  const faces = (count: number) => count > MAX_SOLID_FACES && spend(env, count, c);
  switch (s.word) {
    case 'sheet':
      return made(F.sheet((got[0] as { pts: P2[] }).pts, n[1], n[2]));
    case 'ground':
      labour(env, n[2] * n[2] * 4, c);
      return made(F.ground(n[0], n[1], { detail: n[2], height: n[3], scale: n[4], seed: n[5], cliff: n[6], edge: n[7] }));
    case 'sweep': {
      const path = got[1] as { pts: V3[]; round: number | null };
      const shape = (got[0] as { pts: P2[] }).pts;
      const { pts, closed } = pathPoints(path.pts, c);
      const [turn, end] = [n[2], n[3]];
      if (closed && end !== 1) fail('end= needs an open path', c);
      let line = S.roundPath(pts, path.round ?? Math.max(...shape.map(([x, y]) => Math.hypot(x, y))) * 2, closed);
      if (turn !== 0 || end !== 1) line = S.divide(closed ? [...line, line[0]] : line, Math.max(24, Math.ceil(Math.abs(turn) / 6))).slice(0, closed ? -1 : undefined);
      faces(line.length * shape.length);
      return made(S.sweep(shape, line, closed, turn, end) ?? fail('the path doubles back on itself', c));
    }
    case 'text': {
      const e = c.args[0];
      if (e.t !== 'str') return fail('text takes words in quotes first: text "HELLO" 10 2', e);
      if (!e.value.trim()) fail('this text is empty', e);
      if (e.value.length > MAX_TEXT_CHARS) fail(`text can have at most ${MAX_TEXT_CHARS} letters`, e);
      const bad = [...e.value].find((ch) => !TEXT_CHARS.includes(ch));
      if (bad) fail(`text has no letter "${bad}"; it knows A-Z a-z 0-9 . , : ! ? & ' - + / # and space`, e);
      if (!booleansReady()) throw new NeedsBooleans();
      return solid(extrudeUnion(textOutlines(e.value, n[1], named.bold ?? 0.16), n[2]) ?? fail('this text makes nothing', c));
    }
    case 'box':
      return solid(S.box(n[0], n[1], n[2]));
    case 'cyl':
      return solid(S.cone(n[0], n[0], n[1], n[2]));
    case 'cone':
      if (n[0] === 0 && n[1] === 0) fail('one of r1 and r2 must be more than 0', c);
      return solid(S.cone(n[0], n[1], n[2], n[3]));
    case 'sphere':
      return solid(S.sphere(n[0], n[1]));
    case 'torus':
      if (n[1] >= n[0]) fail('r (the tube) must be smaller than R (the ring)', c);
      faces(n[2] * n[3]);
      return solid(S.torus(n[0], n[1], n[2], n[3]));
    case 'tube':
      if (n[1] >= n[0]) fail('wall must be smaller than r', c);
      return solid(S.tube(n[0], n[1], n[2], n[3]));
    case 'slab':
      return solid(S.slab((got[0] as { pts: P2[] }).pts, n[1]));
    case 'lathe': {
      const pts = (got[0] as { pts: P2[] }).pts;
      if (pts.some(([x]) => x < -1e-9)) fail('a lathe outline must stay right of the axis (x >= 0); move it with "| at x y"', c);
      faces(pts.length * n[1]);
      return solid(S.lathe(pts, n[1]));
    }
    case 'pipe': {
      const path = got[1] as { pts: V3[]; round: number | null; steps?: number };
      const { pts, closed } = pathPoints(path.pts, c);
      const flow = (named.smooth ?? 0) === 1;
      const bend = path.round ?? n[0] * 2;
      if (!flow && path.steps === undefined && path.round === null && named.bends === undefined) env.auto?.({ line: c.line, column: c.column, word: c.word, name: 'bends', radius: bend, normal: 6, max: 32 });
      const bent = flow ? S.splinePath(pts, (path.steps ?? named.bends ?? 6) * 2, closed) : S.roundPath(pts, bend, closed, path.steps ?? named.bends);
      faces(bent.length * n[2]);
      return solid(S.pipe(n[0], bent, n[2], closed) ?? fail('the path doubles back on itself', c));
    }
    case 'rect':
      return { kind: 'outline', pts: S.rect(n[0], n[1]) };
    case 'rrect':
      return { kind: 'outline', pts: S.rrect(n[0], n[1], n[2], named.steps) };
    case 'ellipse':
      return { kind: 'outline', pts: S.ellipse(n[0], n[1], n[2]) };
    default:
      if (Math.abs(n[2] - n[1]) < 1e-6 || Math.abs(n[2] - n[1]) > 360) fail('an arc must cover more than 0 and at most 360 degrees', c);
      return outline(S.arc(n[0], n[1], n[2], n[3]), c);
  }
}

const KIT = ['window', 'door', 'wall', 'roof', 'stairs', 'awning', 'railing', 'bricks'];

function kit(env: Env, c: Call, s: Shape, named: Record<string, number>): EditMesh {
  const use = `${s.word} ${s.params[0].name}${(s.named ?? []).map((p) => ` [${p.name}=${p.default}]`).join('')}`;
  const opt = (name: string) => named[name] ?? s.named!.find((p) => p.name === name)!.default!;
  const whole = (name: string) => Math.round(opt(name));
  const sizes = (from: number, count: number): number[] => {
    if (c.args.length < from + count) fail(`${s.word} takes: ${use}`, c);
    return c.args.slice(from, from + count).map((e) => checked(env, { name: s.word, type: 'size' }, e));
  };
  const only = (count: number) => c.args.length === count || fail(`${s.word} takes: ${use}`, c);
  if (c.word === 'window') {
    only(2);
    const [w, h] = sizes(0, 2);
    const arch = whole('arch') === 1;
    if (arch && h <= w / 2) fail('an arched window must be higher than half its width', c);
    return K.window_(w, h, { d: opt('d') || Math.min(w, h) * 0.14, cols: whole('cols'), rows: whole('rows'), sill: whole('sill') === 1, arch, shutters: whole('shutters'), glass: whole('glass') === 1 });
  }
  if (c.word === 'door') {
    only(2);
    const [w, h] = sizes(0, 2);
    const arch = whole('arch') === 1;
    if (arch && h <= w / 2) fail('an arched door must be higher than half its width', c);
    return K.door(w, h, { d: opt('d') || w * 0.16, arch, panels: whole('panels'), only: whole('only') });
  }
  if (c.word === 'wall') {
    const [w, h, d] = sizes(0, 3);
    const rest = c.args.slice(3);
    if (rest.length % 2 || rest.length > 64) fail(`${use}: openings come in pairs, at most 32`, c);
    const pair = (e: Expr) => (e.t === 'tuple' && e.items.length === 2 ? e.items.map((x) => number(env, x)) : fail('an opening is written x,y w,h', e));
    const holes = Array.from({ length: rest.length / 2 }, (_, i) => {
      const [x, y] = pair(rest[i * 2]);
      const [hw, hh] = pair(rest[i * 2 + 1]);
      return { x, y, w: hw, h: hh };
    });
    return K.wall(w, h, d, holes);
  }
  if (c.word === 'roof') {
    only(4);
    const k = c.args[0];
    const kind = k.t === 'ref' && ['gable', 'hip', 'flat'].includes(k.name) ? (k.name as 'gable' | 'hip' | 'flat') : fail(`${s.word} takes: ${use}`, k);
    const [w, d, h] = sizes(1, 3);
    return K.roof(kind, w, d, h, opt('overhang'));
  }
  if (c.word === 'stairs') {
    only(4);
    const n = Math.round(sizes(0, 1)[0]);
    if (n < 1 || n > 200) fail('stairs takes 1 to 200 steps', c);
    const [w, h, d] = sizes(1, 3);
    return K.stairs(n, w, h, d);
  }
  if (c.word === 'awning') {
    only(3);
    const [w, d, h] = sizes(0, 3);
    return K.awning(w, d, h, whole('stripes'), whole('odd'));
  }
  only(2);
  const [w, h] = sizes(0, 2);
  if (c.word === 'railing') return K.railing(w, h, whole('posts'));
  const rows = whole('rows');
  const cols = whole('cols') || Math.min(60, Math.max(1, Math.round(w / ((h / rows) * 2.6))));
  return K.bricks(w, h, opt('d') || h * 0.02, rows, cols);
}

/** A path without repeated points; one that ends at its start is a loop. */
function pathPoints(all: V3[], c: Call): { pts: V3[]; closed: boolean } {
  const same = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]) <= 1e-6;
  const pts = all.filter((p, i) => i === 0 || !same(p, all[i - 1]));
  const closed = pts.length > 3 && same(pts[0], pts[pts.length - 1]);
  if (closed) pts.pop();
  if (pts.length < 2) fail(`a ${c.word} needs two different points`, c);
  return { pts, closed };
}

/** `loft o1 y1 o2 y2 ...` */
function layers(env: Env, c: Call): { outline: P2[]; y: number }[] {
  if (c.args.length < 4 || c.args.length % 2 || c.args.length > 64) fail('loft takes 2 to 32 pairs: outline height', c);
  return Array.from({ length: c.args.length / 2 }, (_, i) => {
    const o = value(env, c.args[i * 2]);
    if (o.kind !== 'outline') return fail(`loft needs a 2D outline here, not ${WHAT[o.kind]}`, c.args[i * 2]);
    return { outline: o.pts, y: number(env, c.args[i * 2 + 1]) };
  }).map((l, i, all) => {
    if (i && !(l.y > all[i - 1].y)) fail('loft heights must rise', c.args[i * 2 + 1]);
    return l;
  });
}

/** `blob r x,y,z ...` or `blob x,y,z,r ...` */
function balls(env: Env, c: Call): F.Ball[] {
  const out: F.Ball[] = [];
  const nums = (e: Expr, n: number) => (e.t === 'tuple' && e.items.length === n ? e.items.map((x) => number(env, x)) : null);
  for (let i = 0; i < c.args.length; i++) {
    const four = nums(c.args[i], 4);
    const three = !four && i + 1 < c.args.length ? nums(c.args[i + 1], 3) : null;
    if (!four && !three) fail('blob takes balls written "r x,y,z" or "x,y,z,r"', c.args[i]);
    const ball: F.Ball = four ? { c: [four[0], four[1], four[2]], r: four[3] } : { c: three as V3, r: number(env, c.args[i]) };
    if (!(ball.r > 0)) fail('a ball radius must be more than 0', c.args[i]);
    out.push(ball);
    if (!four) i++;
  }
  if (!out.length || out.length > 64) fail('blob takes 1 to 64 balls', c);
  return out;
}

/** Outlines are stored counter-clockwise; ones that cross themselves or have no area are refused. */
function outline(pts: P2[], p: Pos): Value {
  const clean = pts.filter((q, i) => Math.hypot(q[0] - pts[(i + pts.length - 1) % pts.length][0], q[1] - pts[(i + pts.length - 1) % pts.length][1]) > 1e-7);
  const a = clean.length >= 3 ? S.area2(clean) : 0;
  if (Math.abs(a) < 1e-9) fail('this outline has no area', p);
  const cross = S.selfCrossing(clean);
  if (cross) {
    const at = (q: P2) => `${Number(q[0].toFixed(3))},${Number(q[1].toFixed(3))}`;
    const edge = (i: number) => `edge ${i + 1} (${at(clean[i])} to ${at(clean[(i + 1) % clean.length])})`;
    fail(`this outline crosses itself: ${edge(cross[0])} crosses ${edge(cross[1])}`, p);
  }
  return { kind: 'outline', pts: a < 0 ? clean.reverse() : clean };
}

function pipe(env: Env, p: Pipe): Value {
  const h = p.head;
  let v: Value = isCall(h) ? makeShape(env, h) : value(env, h);
  for (const op of p.ops) v = apply(env, v, op);
  return v;
}

const rotation = (deg: V3) => {
  const turn = (q: V3, i: number, j: number, a: number): V3 => {
    const out = q.slice() as V3;
    // exact for quarter turns, so shapes stay flat on the axes
    const c = a % 90 === 0 ? [1, 0, -1, 0][(((a / 90) % 4) + 4) % 4] : Math.cos((a * Math.PI) / 180);
    const s = a % 90 === 0 ? [0, 1, 0, -1][(((a / 90) % 4) + 4) % 4] : Math.sin((a * Math.PI) / 180);
    out[i] = q[i] * c - q[j] * s;
    out[j] = q[i] * s + q[j] * c;
    return out;
  };
  return (q: V3): V3 => turn(turn(turn(q, 1, 2, deg[0]), 2, 0, deg[1]), 0, 1, deg[2]);
};

/** The numbers an `at` / `rot` / `scale` takes on a thing with `dims` dimensions, as a point function on 3D points. */
function placement(env: Env, c: Call, flat: boolean): (q: V3) => V3 {
  const n = c.args.map((a) => number(env, a));
  if (c.word === 'at') {
    if (n.length !== (flat ? 2 : 3)) fail(flat ? 'at takes x y here' : 'at takes x y z', c);
    return (q) => [q[0] + n[0], q[1] + n[1], q[2] + (n[2] ?? 0)];
  }
  if (c.word === 'rot') {
    if (n.length !== (flat ? 1 : 3)) fail(flat ? 'rot takes one angle on an outline' : 'rot takes rx ry rz', c);
    return rotation(flat ? [0, 0, n[0]] : (n as V3));
  }
  if (n.length !== 1 && n.length !== (flat ? 2 : 3)) fail(flat ? 'scale takes s, or sx sy' : 'scale takes s, or sx sy sz', c);
  if (n.some((x) => x === 0)) fail('scale must not be 0', c);
  const s: V3 = n.length === 1 ? [n[0], n[0], n[0]] : [n[0], n[1], n[2] ?? 1];
  return (q) => [q[0] * s[0], q[1] * s[1], q[2] * s[2]];
}

function apply(env: Env, v: Value, c: Call): Value {
  const isPlace = c.word === 'at' || c.word === 'rot' || c.word === 'scale';
  if (isPlace && c.named.length) fail(`${c.word} takes no "name="; write the numbers in order: ${opForm(c.word)}`, c);
  if (v.kind === 'number') return fail('a number has no steps after "|"', c);
  if (v.kind === 'outline' && isPlace) {
    const move = placement(env, c, true);
    return outline(v.pts.map(([x, y]) => move([x, y, 0]).slice(0, 2) as P2), c);
  }
  if (v.kind === 'path' && isPlace) return { ...v, pts: v.pts.map(placement(env, c, false)) };
  if (v.kind !== 'solid') {
    if (!SOLID_OPS.some((o) => o.word === c.word) && !MESH_OPS.some((o) => o.id === c.word)) unknown('word', c.word, opWords(), c);
    return fail(`"${c.word}" works on solids; this is ${WHAT[v.kind]}`, c);
  }
  return solidStep(env, v, c);
}

/** How an op is written, for a hint. */
const opForm = (word: string): string => `${word} ${SOLID_OPS.find((o) => o.word === word)?.params ?? ''}`.trim();

export const opWords = (): string[] => [...SOLID_OPS.map((o) => o.word), ...recipeMeshOps().map((o) => o.id)];

type Solid = Extract<Value, { kind: 'solid' }>;

function solidStep(env: Env, v: Solid, c: Call): Solid {
  const m = v.mesh;
  const done = (mesh: EditMesh, more: Partial<Solid> = {}): Solid => {
    spend(env, mesh.f.length, c);
    return { ...v, mesh, ...more };
  };
  const noNamed = () => c.named.length && fail(`${c.word} takes no "name="; write the values in order: ${opForm(c.word)}`, c);
  if (c.word === 'at' || c.word === 'rot' || c.word === 'scale') {
    const move = placement(env, c, false);
    let out = transformVerts(m, Array.from({ length: m.v.length / 3 }, (_, i) => i), move);
    // a negative size mirrors the shape, which turns it inside out
    if (c.word === 'scale' && c.args.map((a) => number(env, a)).reduce((s, x, _, all) => (all.length === 1 ? Math.sign(x) : s * Math.sign(x)), 1) < 0) out = { ...out, f: out.f.map((f) => f.slice().reverse()) };
    return done(out);
  }
  if (c.word === 'mirror') {
    const axis = c.args.length === 1 && c.args[0].t === 'ref' ? ['x', 'y', 'z'].indexOf(c.args[0].name) : -1;
    if (axis < 0) fail('mirror takes x, y or z', c.args[0] ?? c);
    const flags: Record<string, boolean> = {};
    for (const n of c.named) {
      if (n.key !== 'cut' && n.key !== 'merge') fail(`mirror has no "${n.key}="; write: ${opForm('mirror')}`, n);
      flags[n.key] = bool(n.value);
    }
    // only a shape that reaches over the plane is cut first; one that sits to one side just gets its twin
    const at = m.v.filter((_, i) => i % 3 === axis);
    const both = at.some((x) => x > 1e-6) && at.some((x) => x < -1e-6);
    return done(tool(c, () => mirror(m, axis, flags.merge ?? true, flags.cut ?? both)).mesh, { last: null });
  }
  if (c.word === 'ring') return ring(env, v, c);
  if (c.word === 'add') {
    noNamed();
    if (c.args.length !== 1) fail('add takes one solid in brackets', c);
    const other = value(env, c.args[0]);
    if (other.kind !== 'solid') return fail(`add needs a solid, not ${WHAT[other.kind]}`, c.args[0]);
    const points = m.v.length / 3;
    return done(withCreases({ v: [...m.v, ...other.mesh.v], f: [...m.f, ...other.mesh.f.map((f) => f.map((i) => i + points))] }, mapCreases(other.mesh.c, (i) => i + points, m.c && { ...m.c })), { last: null });
  }
  if (c.word === 'bend' || c.word === 'curl' || c.word === 'taper' || c.word === 'twist' || c.word === 'bump') return done(deform(env, m, c), c.word === 'bump' ? { last: null } : {});
  if (c.word === 'array') {
    noNamed();
    if (c.args.length !== 4) fail('array takes n dx dy dz', c);
    const n = checked(env, int('n', 1, 1, 1000), c.args[0]);
    const d = c.args.slice(1).map((a) => number(env, a));
    spend(env, n * m.f.length, c);
    const points = m.v.length / 3;
    const out: EditMesh = { v: [], f: [] };
    for (let k = 0; k < n; k++) {
      for (let i = 0; i < m.v.length; i++) out.v.push(m.v[i] + d[i % 3] * k);
      for (const f of m.f) out.f.push(f.map((i) => i + k * points));
      out.c = mapCreases(m.c, (i) => i + k * points, out.c);
    }
    return { ...v, mesh: withCreases(out, out.c), last: null };
  }
  if (BOOLEAN_WORDS.includes(c.word)) {
    let soft = 0;
    for (const n of c.named) {
      if (n.key !== 'soft') fail(`${c.word} has no "${n.key}="; use: ${c.word} (solid) [soft=r]`, n);
      soft = checked(env, { name: 'soft', type: 'num', min: 0 }, n.value);
    }
    if (c.args.length !== 1) fail(`${c.word} takes one solid in brackets`, c);
    const other = value(env, c.args[0]);
    if (other.kind !== 'solid') return fail(`${c.word} needs a solid, not ${WHAT[other.kind]}`, c.args[0]);
    if (m.f.length > MAX_BOOLEAN_FACES || other.mesh.f.length > MAX_BOOLEAN_FACES) fail(`${c.word} works on solids of up to ${MAX_BOOLEAN_FACES} faces`, c);
    if (!booleansReady()) throw new NeedsBooleans();
    const r = booleanMesh(c.word as BooleanOp, m, other.mesh);
    if (r === 'open') return fail(`${c.word} needs closed solids; one of these has open borders or faces meeting badly`, c);
    if (r === 'empty') return fail(`${c.word} leaves nothing`, c);
    return done(soft > 0 ? softenSeam(c.word as BooleanOp, r, m, other.mesh, soft) : r, { last: null, cut: true });
  }
  if (c.word === 'subd') return subd(env, v, c);
  if (c.word === 'crease') return creaseStep(env, v, c);
  if (c.word === 'smooth') {
    noNamed();
    if (c.args.length !== 1) fail('smooth takes the number of levels', c);
    const n = checked(env, int('levels', 1, 1, 3), c.args[0]);
    spend(env, m.f.reduce((s, f) => s + f.length, 0) * 4 ** (n - 1), c);
    return { ...v, mesh: smoothMesh(m, n), shading: 'soft', last: null };
  }
  if (c.word === 'flat' || c.word === 'soft') {
    noNamed();
    if (c.args.length) fail(`${c.word} takes nothing`, c);
    return { ...v, shading: c.word };
  }
  const op = recipeMeshOps().find((o) => o.id === c.word);
  if (!op) {
    if (MESH_OPS.some((o) => o.id === c.word)) fail(`${c.word} only changes what is picked; give the next step a selector instead`, c);
    return unknown('word', c.word, opWords(), c);
  }
  return meshStep(env, v, op, c);
}

/** The edges where the faces turn by more than `angle` degrees. */
const edgesOver = (m: EditMesh, angle: number): string[] => {
  const p = creaseByAngle(polyOf(m), angle, 1);
  return Object.keys(meshOfPoly(p).c ?? {});
};

/** `subd levels [crease=deg] [sharp=0..5]`: support loops beside the creased rims, then Catmull-Clark. */
function subd(env: Env, v: Solid, c: Call): Solid {
  const named: Record<string, number> = { crease: 40, sharp: 0 };
  for (const n of c.named) {
    const p: Param = n.key === 'crease' ? { name: 'crease', type: 'num', min: 0, max: 180 } : { name: 'sharp', type: 'num', min: 0, max: 5 };
    if (n.key !== p.name) fail(`subd has no "${n.key}="; use: subd levels [crease=40] [sharp=0]`, n);
    named[n.key] = checked(env, p, n.value);
  }
  if (c.args.length !== 1) fail('subd takes the number of levels', c);
  const levels = checked(env, int('levels', 2, 1, 4), c.args[0]);
  if (v.cut) fail('subd needs a clean cage, and cut / join / common leave triangles: subdivide each solid before joining them (and use join ... soft=r for a soft seam)', c);
  const m = v.mesh;
  const creased = new Set([...edgesOver(m, named.crease), ...Object.keys(m.c ?? {})]);
  const span = [0, 1, 2].map((a) => m.v.reduce(([lo, hi], x, i) => (i % 3 === a ? [Math.min(lo, x), Math.max(hi, x)] : [lo, hi]), [Infinity, -Infinity])).map(([lo, hi]) => hi - lo);
  // fully sharp edges need no help: only edges that are allowed to round get loops
  const looped = named.sharp >= levels ? m : supportLoops(m, creased, Math.max(...span) * 0.025);
  spend(env, looped.f.reduce((s, f) => s + f.length, 0) * 4 ** (levels - 1), c);
  return { ...v, mesh: smoothMesh(looped, levels, named.sharp > 0 ? { angle: named.crease, sharp: named.sharp } : undefined), shading: 'soft', last: null };
}

/** `crease [selector] amount [angle=deg]`. */
function creaseStep(env: Env, v: Solid, c: Call): Solid {
  const op = MESH_OPS.find((o) => o.id === 'crease')!;
  let angle: number | undefined;
  for (const n of c.named) {
    if (n.key !== 'angle') fail(`crease has no "${n.key}="; use: crease [sel] amount [angle=]`, n);
    angle = checked(env, { name: 'angle', type: 'num', min: 0, max: 180 }, n.value);
  }
  let sel: Sel | null = null;
  let rest = c.args;
  if (isSelector(c.args[0])) {
    const r = select(env, v, op, c.args[0], c.args.slice(1));
    sel = r.sel;
    rest = c.args.slice(1 + r.used);
  }
  if (rest.length !== 1) fail('crease takes: crease [sel] amount [angle=]', c);
  const amount = checked(env, { name: 'amount', type: 'num', min: 0, max: 1 }, rest[0]);
  sel ??= { mode: 'edge', ids: edgesOver(v.mesh, angle ?? 40) };
  if (!sel.ids.length) return v;
  return { ...v, mesh: tool(c, () => op.run(v.mesh, sel!, { amount })).mesh };
}

const AXES = ['x', 'y', 'z'];

/** The named and positional arguments of a step, checked against its list; missing optional ones stay undefined. */
function stepArgs(env: Env, c: Call, params: Param[], required: number, axisName: boolean): { values: (number | undefined)[]; axis: number } {
  const given = new Map<string, Expr>();
  if (c.args.length > params.length + (axisName ? 1 : 0)) fail(`too many arguments for ${c.word}`, c);
  c.args.forEach((a, i) => given.set(params[i]?.name ?? 'axis', a));
  for (const n of c.named) {
    if ((!params.some((p) => p.name === n.key) && !(axisName && n.key === 'axis')) || given.has(n.key)) fail(given.has(n.key) ? `"${n.key}" is given twice` : `${c.word} has no "${n.key}="; write: ${opForm(c.word)}`, n);
    given.set(n.key, n.value);
  }
  const values = params.map((p, i) => {
    const e = given.get(p.name);
    if (!e && i < required) fail(`${c.word} takes: ${c.word} ${SOLID_OPS.find((o) => o.word === c.word)!.params}`, c);
    return e ? checked(env, p, e) : p.default;
  });
  const a = given.get('axis');
  const axis = a ? (a.t === 'ref' ? AXES.indexOf(a.name) : -1) : -2;
  if (axis === -1) fail('axis must be x, y or z', a!);
  return { values, axis };
}

function ring(env: Env, v: Solid, c: Call): Solid {
  const got = stepArgs(env, c, [int('n', 1, 1, 360)], 1, true);
  const n = got.values[0]!;
  const axis = got.axis < 0 ? 1 : got.axis;
  const m = v.mesh;
  spend(env, n * m.f.length, c);
  const points = m.v.length / 3;
  const out: EditMesh = { v: [], f: [] };
  for (let k = 0; k < n; k++) {
    const deg: V3 = [0, 0, 0];
    deg[axis] = (360 * k) / n;
    const turn = rotation(deg);
    for (let i = 0; i < points; i++) out.v.push(...turn([m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]]));
    for (const f of m.f) out.f.push(f.map((i) => i + k * points));
    out.c = mapCreases(m.c, (i) => i + k * points, out.c);
  }
  return { ...v, mesh: withCreases(out, out.c), last: null };
}

function deform(env: Env, m: EditMesh, c: Call): EditMesh {
  const opt = (name: string): Param => ({ name, type: 'num' });
  if (c.word === 'bend') {
    const { values, axis } = stepArgs(env, c, [num('deg'), opt('from'), opt('to')], 1, true);
    if (Math.abs(values[0]!) > 360) fail('bend takes -360 to 360 degrees', c);
    return F.bend(m, axis < 0 ? 0 : axis, values[0]!, values[1], values[2]);
  }
  if (c.word === 'curl') {
    const { values, axis } = stepArgs(env, c, [num('amount')], 1, true);
    return F.curl(m, axis < 0 ? 0 : axis, values[0]!);
  }
  if (c.word === 'taper') return F.taper(m, stepArgs(env, c, [{ name: 's', type: 'num', min: 0.001, max: 100 }], 1, false).values[0]!);
  if (c.word === 'twist') return F.twist(m, stepArgs(env, c, [num('deg')], 1, false).values[0]!);
  const [amount, scale, seed, ridge] = stepArgs(env, c, [num('amount'), size('scale'), int('seed', 1, 0, 9999), int('ridge', 0, 0, 1)], 2, false).values;
  return F.bump(m, amount!, scale!, seed!, ridge === 1);
}

/** Run a mesh tool, turning its plain sentence into an error at this word. */
function tool<T>(c: Call, run: () => T): T {
  try {
    return run();
  } catch (e) {
    if (e instanceof MeshOpError) return fail(`${c.word}: ${e.message}`, c);
    throw e;
  }
}

const bool = (e: Expr): boolean => (e.t === 'ref' && (e.name === 'true' || e.name === 'false') ? e.name === 'true' : fail('expected true or false', e));

const isSelector = (e: Expr | undefined): boolean => !!e && (e.t === 'edges' || (e.t === 'ref' && SELECTOR_WORDS.includes(e.name)) || (e.t === 'bin' && e.op === '+' && isSelector(e.a)));

/** The unit a selector picks for a tool: merge works on points, edge tools on edges, the rest on faces. */
const unitFor = (op: MeshOp): SelMode => (op.id === 'merge' ? 'point' : op.needs === 'edges' ? 'edge' : 'face');

function select(env: Env, v: Solid, op: MeshOp, atoms: Expr, rest: Expr[]): { sel: Sel; used: number } {
  const m = v.mesh;
  const mode = unitFor(op);
  let used = 0;
  const one = (e: Expr, want: SelMode): Sel => {
    if (e.t === 'edges') return { mode: 'edge', ids: edgesAround(m, one(e.of, 'face').ids as number[]) };
    if (e.t === 'bin' && e.op === '+') {
      const a = one(e.a, want);
      const b = one(e.b, want);
      if (a.mode === b.mode) return { mode: a.mode, ids: [...new Set([...a.ids, ...b.ids])] };
      const edges = (s: Sel) => (s.mode === 'edge' ? (s.ids as string[]) : edgesAround(m, s.ids as number[]));
      return { mode: 'edge', ids: [...new Set([...edges(a), ...edges(b)])] };
    }
    if (e.t !== 'ref') return fail('expected a selector', e);
    if (e.name === 'all') return { mode: 'face', ids: m.f.map((_, i) => i) };
    if (e.name in SIDE_NORMALS) return { mode: 'face', ids: sideFaces(m, e.name) };
    if (e.name === 'sharp') return { mode: 'edge', ids: sharpEdges(m) };
    if (e.name === 'rim') return { mode: 'edge', ids: rimEdges(m) };
    if (e.name === 'last') return { mode: 'face', ids: v.last ?? fail('"last" means what the step before made; there is no such step here', e) };
    if (e.name === 'near') {
      if (rest.length < used + 4) fail('near takes x y z r', e);
      const n = rest.slice(used, used + 4).map((a) => number(env, a));
      used += 4;
      return near(m, want, [n[0], n[1], n[2]], n[3]);
    }
    return unknown('selector', e.name, SELECTOR_WORDS, e);
  };
  const sel = one(atoms, mode);
  if (!sel.ids.length) fail(`${op.id}: the selector picks nothing on this shape`, atoms);
  if (op.needs === 'faces' && sel.mode === 'edge') fail(`${op.id} needs faces (top, bottom, near ... or last), not edges`, atoms);
  if (mode === 'point' && sel.mode !== 'point') {
    const ids = sel.mode === 'face' ? (sel.ids as number[]).flatMap((i) => m.f[i]) : (sel.ids as string[]).flatMap((k) => k.split('-').map(Number));
    return { sel: { mode: 'point', ids: [...new Set(ids)] }, used };
  }
  return { sel, used };
}

export const argRange = (a: MeshOpArg): { min?: number; max?: number; above?: number } => {
  // a length is in the recipe's own units, so the editor's slider limits (for a shape about 1 wide) do not apply
  if (a.unit === 'length') return a.min !== undefined && a.min >= 0 ? (a.min > 0 ? { above: 0 } : { min: 0 }) : {};
  return { min: a.min, max: a.max };
};

function meshStep(env: Env, v: Solid, op: MeshOp, c: Call): Solid {
  const takes = `${op.id}${op.needs === 'none' ? ' [selector]' : ' selector'}${op.args.map((a) => ` [${a.id}=${String(a.default)}]`).join('')}`;
  let sel: Sel = { mode: 'face', ids: [] };
  let rest = c.args;
  if (isSelector(c.args[0])) {
    const r = select(env, v, op, c.args[0], c.args.slice(1));
    sel = r.sel;
    rest = c.args.slice(1 + r.used);
  } else if (op.needs !== 'none') {
    const first = c.args[0];
    if (first?.t === 'ref') unknown('selector', first.name, SELECTOR_WORDS, first);
    fail(`${op.id} needs a selector first: ${takes}`, c);
  }
  if (rest.length > op.args.length) fail(`too many arguments: ${takes}`, rest[op.args.length]);
  const given = new Map<string, Expr>(op.args.slice(0, rest.length).map((a, i) => [a.id, rest[i]]));
  for (const n of c.named) {
    if (!op.args.some((a) => a.id === n.key) || given.has(n.key)) fail(`${given.has(n.key) ? `"${n.key}" is given twice` : `${op.id} has no "${n.key}="`}: ${takes}`, n);
    given.set(n.key, n.value);
  }
  const args: Record<string, number | string | boolean> = {};
  for (const a of op.args) {
    const e = given.get(a.id);
    if (!e) args[a.id] = a.default;
    else if (a.kind === 'bool') args[a.id] = bool(e);
    else if (a.kind === 'choice') {
      const word = e.t === 'ref' ? e.name : '';
      args[a.id] = a.choices!.some((x) => x.value === word) ? word : fail(`${a.id} must be one of ${a.choices!.map((x) => x.value).join(', ')}`, e);
    } else {
      const r = argRange(a);
      const n = checked(env, { name: a.id, type: a.kind === 'int' ? 'int' : 'num', min: r.min, max: r.max }, e);
      if (r.above !== undefined && !(n > r.above)) fail(`${a.id} must be more than 0`, e);
      args[a.id] = n;
    }
  }
  // cuts and spins grow a shape fast: count before building
  if (op.id === 'subdivide') spend(env, sel.ids.length * 4, c);
  const r = tool(c, () => (op.id === 'subdivide' ? subdivideFaces(v.mesh, sel.ids as number[]) : (op.runExact ?? op.run)(v.mesh, sel, args)));
  const picked = 'sel' in r ? (r.sel.mode === 'face' && r.sel.ids.length ? (r.sel.ids as number[]) : null) : r.faces;
  spend(env, r.mesh.f.length, c);
  return { ...v, mesh: r.mesh, last: picked };
}

// ---- whole recipes ---------------------------------------------------------------------------------------------------------

const round5 = (x: number): number => Math.round(x * 1e5) / 1e5 || 0;

export function runStatements(statements: Statement[], auto?: (r: Round) => void): RecipeResult {
  const env: Env = { vars: new Map(), work: 0, depth: 0, auto };
  let main: Solid | null = null;
  for (const s of statements) {
    if (s.name !== undefined) {
      if (RESERVED.has(s.name)) fail(`"${s.name}" is a word of the language; pick another name`, s);
      if (env.vars.has(s.name)) fail(`"${s.name}" is defined twice`, s);
      env.vars.set(s.name, pipe(env, s.pipe));
      continue;
    }
    if (main) fail('a recipe has one shape line; combine shapes with "| join (...)" or name this one with "name = ..."', s);
    const v = pipe(env, s.pipe);
    if (v.kind !== 'solid') {
      const h = s.pipe.head;
      fail(`this line makes ${WHAT[v.kind]}; a recipe's shape line must make a solid${v.kind === 'outline' ? ' (slab or lathe it)' : ''}`, isCall(h) ? h : s);
    }
    main = v as Solid;
  }
  if (!main) throw new RecipeError('there is no shape line (a line without "=" that makes a solid)', statements.length ? statements[statements.length - 1].line : 1, 1);
  const rounded = compact({ ...main.mesh, v: main.mesh.v.map(round5) }).mesh;
  return { mesh: validMesh(rounded)!, shading: main.shading };
}

export const parseRecipe = (text: string): Statement[] => parse(text, hyphenWords());
export const runRecipe = (text: string): RecipeResult => runStatements(parseRecipe(text));
