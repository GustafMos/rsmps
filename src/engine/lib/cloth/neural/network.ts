/**
 * The NeDO learned optimizer on the CPU (reference for the later GPU kernels). Ported from `nedo/nn/network.py` (Apache-2.0, https://github.com/zhojyu/nedo,
 * commit 7fdfb8c0): `LearnedOptimizer(width=96, depth=1)`, 113,574 numbers. Section 1.2 of the design.
 *
 * Per vertex: 9 features -> input encoder -> one graph block (neighbour mean) -> output norm -> direction head (a step direction) and,
 * pooled over the whole mesh, a scale head that moves `log_scale` (one number per axis, kept from step to step).
 * Weights come packed `[in][out]` (see `PACKED_LAYOUT`), so a layer is `y[o] = b[o] + sum_i x[i] * W[i * out + o]`.
 *
 * Plain Float32 arrays, no allocation inside the vertex loops. The erf used by GELU is the polynomial the WGSL kernels will use
 * (Abramowitz and Stegun 7.1.26, absolute error under 1.5e-7).
 */
import { PACKED_LAYOUT, PACKED_LENGTH } from './pt';

export const MIN_LOG_SCALE = -20;
/** Starting `log_scale` of every axis: ln(1e-4), upstream's `initial_scale`. */
export const INITIAL_LOG_SCALE = Math.log(1e-4);
export const WIDTH = 96;
const HIDDEN = 4 * WIDTH;
const LN_EPS = 1e-5;

/** erf by the A&S 7.1.26 polynomial (the same in the WGSL). */
export function erfPoly(x: number): number {
  const s = x < 0 ? -1 : 1;
  const a = Math.abs(x);
  const t = 1 / (1 + 0.3275911 * a);
  const y = 1 - (((((1.061405429 * t - 1.453152027) * t) + 1.421413741) * t - 0.284496736) * t + 0.254829592) * t * Math.exp(-a * a);
  return s * y;
}

const gelu = (x: number) => 0.5 * x * (1 + erfPoly(x * Math.SQRT1_2));
const silu = (x: number) => x / (1 + Math.exp(-x));
/** `10 tanh(a / 10)`: upstream's `soft_clip`. */
export const softClip = (a: number) => 10 * Math.tanh(a / 10);

/** What the network keeps from one iteration to the next (and from small step to small step). */
export interface NeuralHistory {
  /** 3 per vertex: the gradient at the start of the previous iteration (pinned rows zero). */
  lastGradient: Float32Array;
  /** 3 per vertex: the step the previous iteration took. */
  lastUpdate: Float32Array;
  /** 3 numbers, one per axis. */
  logScale: Float32Array;
}

export function initialHistory(count: number): NeuralHistory {
  return { lastGradient: new Float32Array(count * 3), lastUpdate: new Float32Array(count * 3), logScale: new Float32Array(3).fill(INITIAL_LOG_SCALE) };
}

/** The mesh the network sees: only who neighbours whom (always including the vertex itself) and who is pinned. */
export interface NeuralGraph {
  count: number;
  nbrStart: ArrayLike<number>;
  nbrIdx: ArrayLike<number>;
  pinned: ArrayLike<number>;
}

/**
 * The 9 features per vertex (`node_features` in network.py): `clip(grad / rms)`, `clip(last_grad / rms)`, `clip(last_update / exp(log_scale))`.
 * `rms = peak * sqrt(sum((grad / peak)^2) / (3 * free))` over everything. Pinned vertices get zeros for the last six (the gradient already is).
 * Returns the features and the gradient with pinned rows zeroed (what becomes `last_gradient`).
 */
export function nodeFeatures(gradient: ArrayLike<number>, history: NeuralHistory, pinned: ArrayLike<number>, out?: Float32Array): { features: Float32Array; raw: Float32Array } {
  const n = pinned.length;
  const features = out ?? new Float32Array(n * 9);
  const raw = new Float32Array(n * 3);
  let peak = 0, free = 0;
  for (let v = 0; v < n; v++) {
    if (pinned[v]) continue;
    free++;
    for (let c = 0; c < 3; c++) {
      const g = gradient[v * 3 + c];
      raw[v * 3 + c] = g;
      peak = Math.max(peak, Math.abs(g));
    }
  }
  const tiny = 1.17549435e-38; // float32 tiny, as torch.finfo(float32).tiny
  const scale = peak > 0 ? peak : 1;
  let ms = 0;
  for (let k = 0; k < raw.length; k++) {
    const s = raw[k] / scale;
    ms += s * s;
  }
  ms /= Math.max(1, free * 3);
  const rms = Math.max(peak * Math.sqrt(Math.max(ms, tiny)), tiny);
  const us = [0, 1, 2].map((c) => Math.max(Math.exp(history.logScale[c]), tiny));
  for (let v = 0; v < n; v++) {
    const f = v * 9;
    const p = !!pinned[v];
    for (let c = 0; c < 3; c++) {
      features[f + c] = softClip(raw[v * 3 + c] / rms);
      features[f + 3 + c] = p ? 0 : softClip(history.lastGradient[v * 3 + c] / rms);
      features[f + 6 + c] = p ? 0 : softClip(history.lastUpdate[v * 3 + c] / us[c]);
    }
  }
  return { features, raw };
}

export interface NeuralStepResult {
  /** 3 per vertex: `exp(log_scale) * direction`. Pinned vertices get a step too (the solver overrides them with their targets). */
  update: Float32Array;
  /** The history to use next: last gradient = the gradient given, last update = `update`, the new log scale. */
  history: NeuralHistory;
}

/** y[o] = b[o] + sum_i x[i] W[i][o] for one row. */
function linear(x: Float32Array, xo: number, nIn: number, w: Float32Array, wOff: number, nOut: number, b: Float32Array, bOff: number, y: Float32Array, yo: number): void {
  for (let o = 0; o < nOut; o++) y[yo + o] = b[bOff + o];
  for (let i = 0; i < nIn; i++) {
    const xi = x[xo + i];
    const row = wOff + i * nOut;
    for (let o = 0; o < nOut; o++) y[yo + o] += xi * w[row + o];
  }
}

function layerNorm(x: Float32Array, xo: number, g: Float32Array, go: number, b: Float32Array, bo: number, y: Float32Array, yo: number): void {
  let mean = 0;
  for (let i = 0; i < WIDTH; i++) mean += x[xo + i];
  mean /= WIDTH;
  let v = 0;
  for (let i = 0; i < WIDTH; i++) {
    const d = x[xo + i] - mean;
    v += d * d;
  }
  const inv = 1 / Math.sqrt(v / WIDTH + LN_EPS);
  for (let i = 0; i < WIDTH; i++) y[yo + i] = (x[xo + i] - mean) * inv * g[go + i] + b[bo + i];
}

export class NeuralNetwork {
  private readonly w: Float32Array;
  private readonly o: Record<string, number> = {};

  constructor(weights: Float32Array) {
    if (weights.length !== PACKED_LENGTH) throw new Error(`The NeDO weights have ${weights.length} numbers, expected ${PACKED_LENGTH}`);
    this.w = weights;
    for (const t of PACKED_LAYOUT) this.o[t.name] = t.offset;
  }

  /** The hidden state before the heads, per vertex (`normalized` in network.py), for tests. */
  encode(features: Float32Array, graph: NeuralGraph): Float32Array {
    const n = graph.count, w = this.w, o = this.o;
    const h0 = new Float32Array(n * WIDTH), tmp = new Float32Array(WIDTH), norm1 = new Float32Array(n * WIDTH);
    for (let v = 0; v < n; v++) {
      linear(features, v * 9, 9, w, o['input_encoder.0.weight'], WIDTH, w, o['input_encoder.0.bias'], tmp, 0);
      for (let i = 0; i < WIDTH; i++) tmp[i] = silu(tmp[i]);
      linear(tmp, 0, WIDTH, w, o['input_encoder.2.weight'], WIDTH, w, o['input_encoder.2.bias'], h0, v * WIDTH);
      layerNorm(h0, v * WIDTH, w, o['blocks.0.norm1.weight'], w, o['blocks.0.norm1.bias'], norm1, v * WIDTH);
    }
    const out = new Float32Array(n * WIDTH);
    const mean = new Float32Array(WIDTH), proj = new Float32Array(WIDTH), r = new Float32Array(WIDTH), ln2 = new Float32Array(WIDTH);
    const hid = new Float32Array(HIDDEN), mlp = new Float32Array(WIDTH), hh = new Float32Array(WIDTH);
    for (let v = 0; v < n; v++) {
      const a = graph.nbrStart[v], b = graph.nbrStart[v + 1];
      mean.fill(0);
      for (let k = a; k < b; k++) {
        const u = graph.nbrIdx[k] * WIDTH;
        for (let i = 0; i < WIDTH; i++) mean[i] += norm1[u + i];
      }
      const inv = 1 / Math.max(1, b - a);
      for (let i = 0; i < WIDTH; i++) mean[i] *= inv;
      linear(mean, 0, WIDTH, w, o['blocks.0.projection.weight'], WIDTH, w, o['blocks.0.projection.bias'], proj, 0);
      for (let i = 0; i < WIDTH; i++) r[i] = h0[v * WIDTH + i] + proj[i];
      layerNorm(r, 0, w, o['blocks.0.norm2.weight'], w, o['blocks.0.norm2.bias'], ln2, 0);
      linear(ln2, 0, WIDTH, w, o['blocks.0.mlp.0.weight'], HIDDEN, w, o['blocks.0.mlp.0.bias'], hid, 0);
      for (let i = 0; i < HIDDEN; i++) hid[i] = gelu(hid[i]);
      linear(hid, 0, HIDDEN, w, o['blocks.0.mlp.2.weight'], WIDTH, w, o['blocks.0.mlp.2.bias'], mlp, 0);
      for (let i = 0; i < WIDTH; i++) hh[i] = r[i] + mlp[i];
      layerNorm(hh, 0, w, o['output_norm.weight'], w, o['output_norm.bias'], out, v * WIDTH);
    }
    return out;
  }

  /** The direction (tanh of the head, 3 per vertex) from the hidden state. */
  direction(hidden: Float32Array, count: number): Float32Array {
    const w = this.w, o = this.o;
    const dir = new Float32Array(count * 3), t = new Float32Array(WIDTH), d = new Float32Array(3);
    for (let v = 0; v < count; v++) {
      linear(hidden, v * WIDTH, WIDTH, w, o['direction_head.0.weight'], WIDTH, w, o['direction_head.0.bias'], t, 0);
      for (let i = 0; i < WIDTH; i++) t[i] = silu(t[i]);
      linear(t, 0, WIDTH, w, o['direction_head.2.weight'], 3, w, o['direction_head.2.bias'], d, 0);
      for (let c = 0; c < 3; c++) dir[v * 3 + c] = Math.tanh(d[c]);
    }
    return dir;
  }

  /** The 3 numbers that move `log_scale`: `2 tanh(S2(silu(S1(pooled))) / 2) - 1`, in -3..1. */
  controller(hidden: Float32Array, count: number): Float32Array {
    const w = this.w, o = this.o;
    const pooled = new Float32Array(WIDTH), t = new Float32Array(WIDTH), c3 = new Float32Array(3);
    for (let v = 0; v < count; v++) for (let i = 0; i < WIDTH; i++) pooled[i] += hidden[v * WIDTH + i];
    for (let i = 0; i < WIDTH; i++) pooled[i] /= Math.max(1, count);
    linear(pooled, 0, WIDTH, w, o['scale_head.0.weight'], WIDTH, w, o['scale_head.0.bias'], t, 0);
    for (let i = 0; i < WIDTH; i++) t[i] = silu(t[i]);
    linear(t, 0, WIDTH, w, o['scale_head.2.weight'], 3, w, o['scale_head.2.bias'], c3, 0);
    for (let c = 0; c < 3; c++) c3[c] = 2 * Math.tanh(c3[c] / 2) - 1;
    return c3;
  }

  /** One iteration: gradient (3 per vertex, pinned rows ignored) and history in, step and new history out. */
  step(gradient: ArrayLike<number>, history: NeuralHistory, graph: NeuralGraph): NeuralStepResult {
    const { features, raw } = nodeFeatures(gradient, history, graph.pinned);
    const hidden = this.encode(features, graph);
    const dir = this.direction(hidden, graph.count);
    const c = this.controller(hidden, graph.count);
    const logScale = new Float32Array(3);
    for (let a = 0; a < 3; a++) logScale[a] = Math.max(history.logScale[a] + c[a], MIN_LOG_SCALE);
    const update = new Float32Array(graph.count * 3);
    for (let v = 0; v < graph.count; v++) for (let a = 0; a < 3; a++) update[v * 3 + a] = Math.exp(logScale[a]) * dir[v * 3 + a];
    return { update, history: { lastGradient: raw, lastUpdate: update, logScale } };
  }
}
