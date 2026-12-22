/**
 * Bevel: every chosen edge becomes a strip of `segments` faces, `width` away from the old edge on both sides; the corners get a
 * cap. Works round each touched point: its faces form a fan, the chosen edges split the fan into pieces, and each piece gets one
 * new point (where the two offset lines meet, or a short way along the edge that stays).
 */
import { compact, edgeKey, faceArea, faceNormal, type EditMesh, type V3 } from './mesh-edit';
import { add, cross, dot, edgeFaces, endsOf, fail, len, mul, pt, pushPoint, sub, unit } from './mesh-tools-util';

const TOO_WIDE = 'That bevel is wider than the shape allows; use a smaller Width';
const PINCHED = 'Bevel cannot work round a point where the surface pinches together';

interface Arc {
  /** Points from the side of the face that runs away along the edge to the side of the face that runs back. */
  ids: number[];
  centre: V3;
}
/** What one face's corner at a point is replaced by. */
type Corners = Map<string, number[]>;

export function bevelEdges(m: EditMesh, keys: string[], width: number, segments: number): { mesh: EditMesh; faces: number[]; note?: string } {
  try {
    return bevelOnce(m, keys, width, segments);
  } catch (e) {
    if (!(e instanceof Error) || e.message !== TOO_WIDE) throw e;
    // the largest width that still works, by halving between none and the one asked
    let low = 0;
    let high = width;
    for (let i = 0; i < 12; i++) {
      const mid = (low + high) / 2;
      try {
        bevelOnce(m, keys, mid, segments);
        low = mid;
      } catch {
        high = mid;
      }
    }
    // rounded down, so that the number given works
    const unit = 10 ** (Math.floor(Math.log10(low || 1)) - 2);
    if (low > width * 0.001) return fail(`${TOO_WIDE} (the largest that works here is about ${Number((Math.floor(low / unit) * unit).toPrecision(3))})`);
    throw e;
  }
}

function bevelOnce(m: EditMesh, keys: string[], width: number, segments: number): { mesh: EditMesh; faces: number[]; note?: string } {
  const uses = edgeFaces(m);
  const open = keys.filter((k) => uses.get(k)?.length !== 2);
  const chosen = new Set(keys.filter((k) => uses.get(k)?.length === 2));
  if (!chosen.size) fail(open.length ? 'Bevel needs edges with a face on both sides; open border edges cannot be bevelled' : 'Pick an edge first');

  const v = m.v.slice();
  const corners: Corners = new Map();
  const caps: number[][] = [];
  const arcs = new Map<string, Arc>(); // "point>other end"
  const usedUp = new Map<string, number>(); // "point>edge end": how far along that edge the new points reach
  const facesAt = new Map<number, number[]>();
  m.f.forEach((f, fi) => f.forEach((i) => (facesAt.get(i) ?? facesAt.set(i, []).get(i)!).push(fi)));

  const touched = new Set<number>();
  for (const k of chosen) for (const i of endsOf(k)) touched.add(i);

  for (const p of touched) {
    // ---- the fan of faces round the point --------------------------------------------------------------------------------
    const byPrev = new Map<number, { fi: number; prev: number; next: number }>();
    const nexts = new Set<number>();
    const around = facesAt.get(p)!;
    for (const fi of around) {
      const f = m.f[fi];
      const k = f.indexOf(p);
      const e = { fi, prev: f[(k + f.length - 1) % f.length], next: f[(k + 1) % f.length] };
      if (byPrev.has(e.prev) || nexts.has(e.next)) fail(PINCHED);
      byPrev.set(e.prev, e);
      nexts.add(e.next);
    }
    const start = [...byPrev.values()].find((e) => !nexts.has(e.prev)); // an open border, if there is one
    const fan = [start ?? byPrev.values().next().value!];
    while (fan.length < around.length) {
      const n = byPrev.get(fan[fan.length - 1].next);
      if (!n || n === fan[0]) break;
      fan.push(n);
    }
    if (fan.length !== around.length) fail(PINCHED);
    const closed = !start;
    const F = fan.length;
    const ends = fan.map((e) => e.prev); // edge i sits before face i
    if (!closed) ends.push(fan[F - 1].next);
    const E = ends.length;
    const bev = ends.map((q) => chosen.has(edgeKey(p, q)));
    const P = pt(m, p);
    const dir = ends.map((q) => unit(sub(pt(m, q), P)));
    const reach = (edge: number, amount: number) => {
      const key = `${p}>${ends[edge]}`;
      usedUp.set(key, Math.max(usedUp.get(key) ?? 0, amount));
    };
    /** Straight into the face from the edge, for corners where two edges lie on one line. */
    const inward = (face: number, edge: number): V3 => {
      const right = mul(faceNormal(m, fan[face].fi), -1); // counter-clockwise normal of the face's corner order
      const along = edge === face ? mul(dir[edge], -1) : dir[edge]; // the way the face's outline runs
      return unit(cross(right, along));
    };
    /** A point `width` from the chosen edge `from`, along the edge `on` (both part of face `face`'s piece). */
    const slide = (on: number, from: number, face: number): number => {
      const s = len(cross(dir[on], dir[from]));
      if (s < 1e-6) return pushPoint(v, add(P, mul(inward(face, from), width)));
      const t = width / s;
      reach(on, t);
      return pushPoint(v, add(P, mul(dir[on], t)));
    };
    const chosenHere = bev.flatMap((b, i) => (b ? [i] : []));
    const sideIn = new Map<number, number>(); // chosen edge -> the new point of the face after it
    const sideOut = new Map<number, number>(); // chosen edge -> the new point of the face before it
    const extra: number[][] = []; // cap edges that are not arcs

    if (closed && chosenHere.length === 1) {
      const j = chosenHere[0];
      if (E < 3) fail('Bevel needs at least three edges at each end of the picked edge');
      const q: number[] = [];
      for (let i = 1; i < E; i++) {
        const e = (j + i) % E;
        if (i === 1) q.push(slide(e, j, j));
        else if (i === E - 1) q.push(slide(e, j, (j + F - 1) % F));
        else {
          reach(e, width);
          q.push(pushPoint(v, add(P, mul(dir[e], width))));
        }
      }
      sideIn.set(j, q[0]);
      sideOut.set(j, q[q.length - 1]);
      corners.set(`${fan[j].fi}:${p}`, [q[0]]);
      corners.set(`${fan[(j + F - 1) % F].fi}:${p}`, [q[q.length - 1]]);
      for (let i = 1; i <= E - 2; i++) {
        const face = (j + i) % F;
        corners.set(`${fan[face].fi}:${p}`, [q[i - 1], q[i]]);
        if (E > 3) extra.push([q[i], q[i - 1]]);
      }
    } else {
      // pieces of the fan between chosen edges (or open borders): [first edge, number of faces]
      const pieces: [number, number][] = [];
      const cuts = closed ? chosenHere : [0, ...chosenHere.filter((i) => i > 0 && i < E - 1), E - 1];
      for (let c = 0; c < (closed ? cuts.length : cuts.length - 1); c++) {
        const from = cuts[c];
        const count = closed ? (cuts[(c + 1) % cuts.length] - from + E) % E || E : cuts[c + 1] - from;
        pieces.push([from, count]);
      }
      for (const [from, count] of pieces) {
        const to = closed ? (from + count) % E : from + count;
        let at: number;
        if (count === 1 && bev[from] && bev[to]) {
          const s = len(cross(dir[from], dir[to]));
          let q: V3;
          if (s < 1e-6) q = add(P, mul(inward(from % F, from), width));
          else {
            const right = mul(faceNormal(m, fan[from % F].fi), -1);
            const convex = dot(cross(dir[to], dir[from]), right) < 0 ? -1 : 1;
            const off = mul(add(dir[from], dir[to]), (convex * width) / s);
            q = add(P, off);
            reach(from, dot(off, dir[from]));
            reach(to, dot(off, dir[to]));
          }
          at = pushPoint(v, q);
        } else if (bev[from] && bev[to]) {
          const g = (from + Math.floor(count / 2)) % E;
          const sa = len(cross(dir[g], dir[from]));
          const sb = len(cross(dir[g], dir[to]));
          const t = width / Math.max(1e-3, (sa + sb) / 2);
          reach(g, t);
          at = pushPoint(v, add(P, mul(dir[g], t)));
        } else if (bev[from]) {
          at = slide((from + 1) % E, from, from % F);
        } else {
          at = slide((to - 1 + E) % E, to, (to - 1 + F) % F);
        }
        for (let i = 0; i < count; i++) corners.set(`${fan[(from + i) % F].fi}:${p}`, [at]);
        if (bev[from]) sideIn.set(from, at);
        if (bev[to]) sideOut.set(to, at);
      }
    }

    // ---- the rounded profile at this end of each chosen edge -------------------------------------------------------------
    const here: Arc[] = [];
    for (const j of chosenHere) {
      const a = sideOut.get(j);
      const b = sideIn.get(j);
      if (a === undefined || b === undefined) continue;
      const arc = profile(v, P, dir[j], a, b, segments);
      // two chosen edges meeting in a corner share one curve when it is the same curve
      const twin = here.find((o) => o.ids[0] === b && o.ids[o.ids.length - 1] === a && arc.ids.every((id, i) => len(sub(pt({ v, f: [] }, id), pt({ v, f: [] }, o.ids[segments - i]))) < 1e-6));
      if (twin) arc.ids = twin.ids.slice().reverse();
      here.push(arc);
      arcs.set(`${p}>${ends[j]}`, arc);
    }

    // the face at the end of a single chosen edge takes the curve itself
    if (closed && chosenHere.length === 1 && E === 3) {
      const face = (chosenHere[0] + 1) % F;
      corners.set(`${fan[face].fi}:${p}`, here[0].ids.slice().reverse());
      continue;
    }

    // ---- the cap ---------------------------------------------------------------------------------------------------------
    if (!closed && chosenHere.length < 2) continue;
    if (closed && chosenHere.length === 1 && E < 3) continue;
    const paths = [...here.map((a) => a.ids.slice().reverse()), ...extra];
    const byStart = new Map(paths.map((q) => [q[0], q]));
    const endIds = new Set(paths.map((q) => q[q.length - 1]));
    let at = (paths.find((q) => !endIds.has(q[0])) ?? paths[0])[0];
    const loop = [at];
    for (let guard = 0; guard < paths.length; guard++) {
      const q = byStart.get(at);
      if (!q) break;
      loop.push(...q.slice(1));
      at = q[q.length - 1];
    }
    if (loop[loop.length - 1] === loop[0]) loop.pop();
    // drop "there and back" spikes: a shared curve leaves nothing to fill
    for (let i = 0; i < loop.length && loop.length > 2; ) {
      const n = loop.length;
      if (loop[(i + n - 1) % n] === loop[(i + 1) % n]) {
        loop.splice(i, 1);
        loop.splice(i % loop.length, 1);
        i = 0;
      } else i++;
    }
    if (loop.length < 3) continue;
    if (segments > 1 && here.length >= 3 && loop.length > 4) {
      // a rounded corner: fan out from the middle of the ball the curves lie on
      const c = mul(here.reduce<V3>((s, a) => add(s, a.centre), [0, 0, 0]), 1 / here.length);
      const pts = loop.map((i) => pt({ v, f: [] }, i));
      const r = pts.reduce((s, q) => s + len(sub(q, c)), 0) / pts.length;
      const mean = mul(pts.reduce<V3>(add, [0, 0, 0]), 1 / pts.length);
      const mid = pushPoint(v, add(c, mul(unit(sub(mean, c)), r)));
      for (let i = 0; i < loop.length; i++) caps.push([mid, loop[i], loop[(i + 1) % loop.length]]);
    } else caps.push(loop);
  }

  // ---- did it fit? ---------------------------------------------------------------------------------------------------------
  for (const [key, amount] of usedUp) {
    const [p, q] = key.split('>').map(Number);
    const other = usedUp.get(`${q}>${p}`) ?? 0;
    if (amount + other > len(sub(pt(m, q), pt(m, p))) - 1e-6) fail(TOO_WIDE);
  }

  // ---- put it together -----------------------------------------------------------------------------------------------------
  const faces = m.f.map((f, fi) => f.flatMap((i) => corners.get(`${fi}:${i}`) ?? [i]).filter((id, k, a) => id !== a[(k + 1) % a.length]));
  const made: number[] = [];
  for (const key of chosen) {
    const [x, y] = endsOf(key);
    // a -> b is the way the first of the two faces runs along the edge
    const first = m.f[uses.get(key)![0]];
    const [a, b] = first[(first.indexOf(x) + 1) % first.length] === y ? [x, y] : [y, x];
    const P = arcs.get(`${a}>${b}`)!.ids;
    const Q = arcs.get(`${b}>${a}`)!.ids.slice().reverse();
    for (let j = 0; j < segments; j++) {
      made.push(faces.length);
      faces.push([Q[j], P[j], P[j + 1], Q[j + 1]]);
    }
  }
  faces.push(...caps);
  const { mesh } = compact({ v, f: faces });
  for (let fi = 0; fi < mesh.f.length; fi++) {
    if (faceArea(mesh, fi) < 1e-9) fail(TOO_WIDE);
    if (fi < m.f.length && dot(faceNormal(mesh, fi), faceNormal(m, fi)) <= 0) fail(TOO_WIDE);
  }
  return { mesh, faces: made, note: open.length ? 'Open border edges were left as they are' : undefined };
}

/** The curve from point `a` to point `b` round the edge that leaves `P` towards `d`: a circle arc that leaves both faces smoothly. */
function profile(v: number[], P: V3, d: V3, a: number, b: number, segments: number): Arc {
  const at = (i: number): V3 => [v[i * 3], v[i * 3 + 1], v[i * 3 + 2]];
  const A = sub(at(a), P);
  const B = sub(at(b), P);
  const sa = dot(A, d);
  const sb = dot(B, d);
  const u = sub(A, mul(d, sa));
  const w = sub(B, mul(d, sb));
  const cos = dot(unit(u), unit(w));
  const O: V3 = cos > -0.999 ? mul(add(u, w), 1 / (1 + cos)) : [0, 0, 0];
  const x = sub(u, O);
  const y = sub(w, O);
  const omega = Math.acos(Math.min(1, Math.max(-1, dot(unit(x), unit(y)))));
  const ids = [a];
  for (let k = 1; k < segments; k++) {
    const t = k / segments;
    const flat = cos <= -0.999 || cos >= 0.999 || Math.sin(omega) < 1e-6;
    const ca = flat ? 1 - t : Math.sin((1 - t) * omega) / Math.sin(omega);
    const cb = flat ? t : Math.sin(t * omega) / Math.sin(omega);
    const along = sa + (sb - sa) * (sa >= sb ? cb : 1 - ca);
    const rel = flat ? add(mul(u, ca), mul(w, cb)) : add(O, add(mul(x, ca), mul(y, cb)));
    ids.push(pushPoint(v, add(P, add(rel, mul(d, along)))));
  }
  ids.push(b);
  return { ids, centre: add(P, add(O, mul(d, Math.max(sa, sb)))) };
}
