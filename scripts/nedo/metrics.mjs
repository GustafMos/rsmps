// Look numbers of a cloth run, the ones the gate is judged on: folds sharper than 45 degrees, the sharpest fold, worst stretch and
// self-crossings (an edge going through a triangle it does not belong to). `model` is a NeuralModel (edges, hinges, faces, pinned);
// it serves the Fast cloth too, which has the same grid.

const sub = (p, a, b) => [p[a * 3] - p[b * 3], p[a * 3 + 1] - p[b * 3 + 1], p[a * 3 + 2] - p[b * 3 + 2]];
const cross = (u, v) => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
const dot = (u, v) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];

/** Fold angle in degrees of every hinge (0 = flat). */
export function foldAngles(model, p) {
  const H = model.hinges, out = [];
  for (let h = 0; h < H.length; h += 4) {
    const x0 = H[h], x1 = H[h + 1], x2 = H[h + 2], x3 = H[h + 3];
    const n1 = cross(sub(p, x2, x0), sub(p, x3, x0)), n2 = cross(sub(p, x3, x1), sub(p, x2, x1));
    const l = Math.hypot(...n1) * Math.hypot(...n2);
    if (l < 1e-20) continue;
    out.push((Math.acos(Math.max(-1, Math.min(1, dot(n1, n2) / l))) * 180) / Math.PI);
  }
  return out;
}

/** Longest edge over rest length among the edges that touch no pinned point. */
export function worstStretch(model, p) {
  let worst = 0;
  const E = model.edges;
  for (let e = 0; e < E.length / 2; e++) {
    const a = E[e * 2], b = E[e * 2 + 1];
    if (model.pinned[a] || model.pinned[b]) continue;
    worst = Math.max(worst, Math.hypot(...sub(p, a, b)) / model.restEdgeLength[e]);
  }
  return worst;
}

/** Number of (edge, triangle) pairs that pass through each other. */
export function selfCrossings(model, p) {
  const F = model.faces, E = model.edges, nf = F.length / 3;
  const box = new Float64Array(nf * 6);
  for (let f = 0; f < nf; f++) for (let c = 0; c < 3; c++) {
    const a = p[F[f * 3] * 3 + c], b = p[F[f * 3 + 1] * 3 + c], d = p[F[f * 3 + 2] * 3 + c];
    box[f * 6 + c] = Math.min(a, b, d);
    box[f * 6 + 3 + c] = Math.max(a, b, d);
  }
  let hits = 0;
  for (let e = 0; e < E.length / 2; e++) {
    const a = E[e * 2], b = E[e * 2 + 1];
    const lo = [0, 1, 2].map((c) => Math.min(p[a * 3 + c], p[b * 3 + c])), hi = [0, 1, 2].map((c) => Math.max(p[a * 3 + c], p[b * 3 + c]));
    for (let f = 0; f < nf; f++) {
      if (box[f * 6] > hi[0] || box[f * 6 + 3] < lo[0] || box[f * 6 + 1] > hi[1] || box[f * 6 + 4] < lo[1] || box[f * 6 + 2] > hi[2] || box[f * 6 + 5] < lo[2]) continue;
      const i = F[f * 3], j = F[f * 3 + 1], k = F[f * 3 + 2];
      if (i === a || i === b || j === a || j === b || k === a || k === b) continue;
      const d = sub(p, b, a), e1 = sub(p, j, i), e2 = sub(p, k, i), pv = cross(d, e2), det = dot(e1, pv);
      if (Math.abs(det) < 1e-14) continue;
      const tv = sub(p, a, i), u = dot(tv, pv) / det;
      if (u < 0 || u > 1) continue;
      const qv = cross(tv, e1), v = dot(d, qv) / det;
      if (v < 0 || u + v > 1) continue;
      const t = dot(e2, qv) / det;
      if (t > 0 && t < 1) hits++;
    }
  }
  return hits;
}

const r = (v, k = 1000) => Math.round(v * k) / k;

/**
 * Over a run: `sharpPct` share of hinges folded past 45 degrees (mean of all frames), `maxFold` the sharpest fold of a frame (mean over the
 * last third, when the start-up is over), `peakFold` the sharpest anywhere, `stretch` the worst interior edge of any frame, `crossMax` /
 * `crossMean` self-crossings (every `every`-th frame).
 */
export function summarize(model, frames, every = 5) {
  let sharp = 0, peak = 0, late = 0, lateN = 0, stretch = 0;
  const cross = [];
  frames.forEach((p, f) => {
    const a = foldAngles(model, p);
    const mx = a.reduce((m, x) => Math.max(m, x), 0);
    sharp += a.filter((x) => x > 45).length / Math.max(1, a.length);
    peak = Math.max(peak, mx);
    if (f >= (frames.length * 2) / 3) { late += mx; lateN++; }
    stretch = Math.max(stretch, worstStretch(model, p));
    if (f % every === every - 1) cross.push(selfCrossings(model, p));
  });
  return {
    sharpPct: r((100 * sharp) / Math.max(1, frames.length), 10), maxFold: Math.round(late / Math.max(1, lateN)), peakFold: Math.round(peak),
    stretch: r(stretch), crossMax: Math.max(0, ...cross), crossMean: r(cross.reduce((x, y) => x + y, 0) / Math.max(1, cross.length), 10),
  };
}
