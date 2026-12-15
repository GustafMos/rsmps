/**
 * Point Expression, step 3: run a compiled formula on every point. Works on straight arrays; no allocation per point.
 * The points value that comes in is never changed: what the formula changes is copied.
 */
import type { PointAttr, PointsValue } from '../../types';
import { defaultPointSize, pointsBounds } from '../points';
import type { Program } from './compile';
import { isPointWord, isReadOnlyWord } from './parse';

/** The most points one formula runs on (it runs on the processor). More than this and the points pass through unchanged. */
export const FORMULA_MAX_POINTS = 1_000_000;

export interface FormulaClock { time: number; frame: number; phase: number }

const numberOr0 = (v: number): number => (Number.isFinite(v) ? v : 0);

interface Source { slot: number; data: ArrayLike<number>; size: number; comp: number; fill: number }
interface Sink { slot: number; data: Float32Array; size: number; comp: number }

export function runFormula(pv: PointsValue, prog: Program, clock: FormulaClock): PointsValue {
  const n = pv.count;
  if (!n || !prog.steps.length) return pv;
  const slots = prog.slots;
  const R = new Float64Array(Math.max(1, slots.size));
  const slot = (w: string): number => slots.get(w) ?? -1;
  const box = pointsBounds(pv);
  const dflt = defaultPointSize(pv, box);

  // constants for the whole cloud
  for (const [w, v] of [['count', n], ['time', clock.time], ['frame', clock.frame], ['phase', clock.phase], ['pi', Math.PI], ['tau', Math.PI * 2]] as const) {
    const s = slot(w);
    if (s >= 0) R[s] = v;
  }
  const sIndex = slot('index'), sId = slot('id'), sH = slot('height01'), sW = slot('width01'), sD = slot('depth01');
  const idAttr = pv.attrs.id;
  const span = (lo: number, hi: number): number => (hi - lo > 1e-12 ? 1 / (hi - lo) : 0);
  const inv = [span(box.min[0], box.max[0]), span(box.min[1], box.max[1]), span(box.min[2], box.max[2])];

  // what to load into the slots for each point, and what to store back
  const sources: Source[] = [];
  const addSource = (word: string, data: ArrayLike<number> | undefined, size: number, comp: number, fill: number) => {
    const s = slot(word);
    if (s < 0) return;
    sources.push(data ? { slot: s, data, size, comp, fill } : { slot: s, data: [], size: 0, comp: 0, fill });
  };
  const A = pv.attrs;
  const comps: [string, string, number, number, number][] = [
    ['r', 'Cd', 4, 0, 1], ['g', 'Cd', 4, 1, 1], ['b', 'Cd', 4, 2, 1], ['a', 'Cd', 4, 3, 1],
    ['nx', 'N', 3, 0, 0], ['ny', 'N', 3, 1, 0], ['nz', 'N', 3, 2, 0],
  ];
  addSource('x', pv.P, 3, 0, 0);
  addSource('y', pv.P, 3, 1, 0);
  addSource('z', pv.P, 3, 2, 0);
  for (const [w, name, size, comp, fill] of comps) {
    const a = A[name];
    addSource(w, a && a.size === size ? a.data : undefined, size, comp, fill);
  }
  addSource('size', A.size && A.size.size === 1 ? A.size.data : undefined, 1, 0, dflt);
  addSource('age', A.age && A.age.size === 1 ? A.age.data : undefined, 1, 0, 0);
  for (const w of prog.reads) {
    if (w === 'selected' || (!isPointWord(w) && !isReadOnlyWord(w))) {
      const a = A[w];
      addSource(w, a ? a.data : undefined, a ? a.size : 0, 0, 0);
    }
  }

  const outP = ['x', 'y', 'z'].some((w) => prog.changes.includes(w)) ? new Float32Array(pv.P) : null;
  const attrs: Record<string, PointAttr> = { ...pv.attrs };
  const sinks: Sink[] = [];
  const makeSink = (word: string, name: string, size: 1 | 2 | 3 | 4, comp: number, init: () => Float32Array) => {
    const s = slot(word);
    if (s < 0 || !prog.changes.includes(word) && !prog.values.includes(word)) return;
    let at = attrs[name];
    if (!at || at.size !== size || at.data.length !== n * size) at = attrs[name] = { size, data: init() };
    else if (at === pv.attrs[name]) at = attrs[name] = { size, data: new Float32Array(at.data) };
    sinks.push({ slot: s, data: at.data as Float32Array, size, comp });
  };
  if (outP) for (const [w, c] of [['x', 0], ['y', 1], ['z', 2]] as const) { const s = slot(w); if (s >= 0 && prog.changes.includes(w)) sinks.push({ slot: s, data: outP, size: 3, comp: c }); }
  const filled = (size: number, v: number) => () => new Float32Array(n * size).fill(v);
  const cdInit = () => filled(4, 1)();
  for (const [w, , , comp] of comps.slice(0, 4)) makeSink(w, 'Cd', 4, comp, cdInit);
  for (const [w, , , comp] of comps.slice(4)) makeSink(w, 'N', 3, comp, filled(3, 0));
  makeSink('size', 'size', 1, 0, filled(1, dflt));
  makeSink('age', 'age', 1, 0, filled(1, 0));
  for (const w of prog.values) {
    const existing = A[w];
    const size: 1 | 2 | 3 | 4 = existing && existing.data.length === n * existing.size ? existing.size : 1;
    makeSink(w, w, size, 0, filled(size, 0));
  }

  const steps = prog.steps;
  const nSteps = steps.length;
  const P = pv.P;
  const temps: number[] = [];
  for (const [w, s] of slots) if (w.startsWith('_')) temps.push(s);

  for (let i = 0; i < n; i++) {
    for (let k = 0; k < sources.length; k++) {
      const s = sources[k];
      R[s.slot] = s.size ? s.data[i * s.size + s.comp] : s.fill;
    }
    for (let k = 0; k < temps.length; k++) R[temps[k]] = 0;
    if (sIndex >= 0) R[sIndex] = i;
    if (sId >= 0) R[sId] = idAttr && idAttr.size === 1 ? idAttr.data[i] : i;
    if (sH >= 0) R[sH] = (P[i * 3 + 1] - box.min[1]) * inv[1];
    if (sW >= 0) R[sW] = (P[i * 3] - box.min[0]) * inv[0];
    if (sD >= 0) R[sD] = (P[i * 3 + 2] - box.min[2]) * inv[2];
    for (let k = 0; k < nSteps; k++) R[steps[k].slot] = steps[k].run(R);
    for (let k = 0; k < sinks.length; k++) {
      const s = sinks[k];
      s.data[i * s.size + s.comp] = numberOr0(R[s.slot]);
    }
  }

  const out: PointsValue = { kind: 'points', count: n, P: outP ?? pv.P, attrs };
  if (pv.tris) out.tris = pv.tris;
  if (pv.from) out.from = pv.from;
  return out;
}
