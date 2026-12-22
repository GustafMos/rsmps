/** The tools that make new shape from what is there: Bridge, Mirror, Solidify and Spin. */
import { MAX_FACES, compact, edgeKey, faceArea, faceNormal, selectedFaces, type EditMesh, type Sel, type V3, mapCreases } from './mesh-edit';
import { add, dot, edgeFaces, edgesPicked, endsOf, fail, len, mul, pt, pushPoint, sub, unit } from './mesh-tools-util';

// ---- bridge --------------------------------------------------------------------------------------------------------------

/** The closed rings the picked edges form, each in the order the face beside it runs (reversed: the order a new face must run). */
export function openRings(m: EditMesh, keys: string[], message: string): number[][] {
  const uses = edgeFaces(m);
  const next = new Map<number, number>();
  for (const k of keys) {
    const faces = uses.get(k);
    if (!faces || faces.length !== 1) continue;
    let [a, b] = endsOf(k);
    const f = m.f[faces[0]];
    if (f[(f.indexOf(a) + 1) % f.length] !== b) [a, b] = [b, a];
    if (next.has(b)) fail(message);
    next.set(b, a); // the new face runs the other way
  }
  const rings: number[][] = [];
  const seen = new Set<number>();
  for (const start of next.keys()) {
    if (seen.has(start)) continue;
    const ring: number[] = [];
    let at: number | undefined = start;
    while (at !== undefined && !seen.has(at)) {
      seen.add(at);
      ring.push(at);
      at = next.get(at);
    }
    if (at !== start || ring.length < 3) fail(message);
    rings.push(ring);
  }
  return rings;
}

export function bridge(m: EditMesh, sel: Sel): { mesh: EditMesh; faces: number[] } {
  const TWO = 'Bridge needs two faces, or two open rings of edges, with the same number of points';
  const picked = selectedFaces(m, sel);
  const gone = new Set<number>();
  let rings: number[][] = []; // each in the order the tube's faces must run along it
  if (picked.length === 2) {
    rings = picked.map((fi) => m.f[fi]);
    for (const fi of picked) gone.add(fi);
  } else if (sel.mode !== 'face') {
    rings = openRings(m, edgesPicked(m, sel), TWO);
  }
  if (rings.length !== 2 || rings[0].length !== rings[1].length) fail(TWO);
  const [a, c] = rings;
  const n = a.length;
  if (a.some((i) => c.includes(i))) fail('Those two touch each other; Bridge needs two separate ones');
  // the other ring runs the opposite way round; turn it until the joins are shortest
  let best = 0;
  let bestLen = Infinity;
  for (let s = 0; s < n; s++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += len(sub(pt(m, a[i]), pt(m, c[(s - i + n) % n]))) ** 2;
    if (sum < bestLen - 1e-12) {
      best = s;
      bestLen = sum;
    }
  }
  const f = m.f.filter((_, fi) => !gone.has(fi)).map((face) => face.slice());
  const made: number[] = [];
  for (let i = 0; i < n; i++) {
    made.push(f.length);
    f.push([a[i], a[(i + 1) % n], c[(best - i - 1 + 2 * n) % n], c[(best - i + n) % n]]);
  }
  const { mesh } = compact({ v: m.v.slice(), f });
  for (const uses of edgeFaces(mesh).values()) if (uses.length > 2) fail('Those two already have walls between them');
  for (const fi of made) if (faceArea(mesh, fi) < 1e-9) fail('Those two lie flat against each other; move one away first');
  return { mesh, faces: made };
}

// ---- mirror --------------------------------------------------------------------------------------------------------------

const EPS = 1e-6;

/** Keep the part of the shape on the plus side of the plane through the origin across `axis`. */
function cutAway(m: EditMesh, axis: number): EditMesh {
  const v = m.v.slice();
  for (let i = axis; i < v.length; i += 3) if (Math.abs(v[i]) < EPS) v[i] = 0;
  const crossing = new Map<string, number>();
  const at = (i: number) => v[i * 3 + axis];
  const f: number[][] = [];
  for (const face of m.f) {
    const out: number[] = [];
    face.forEach((a, k) => {
      const b = face[(k + 1) % face.length];
      if (at(a) >= 0) out.push(a);
      if (at(a) * at(b) < 0) {
        const key = edgeKey(a, b);
        let i = crossing.get(key);
        if (i === undefined) {
          const t = at(a) / (at(a) - at(b));
          const p: V3 = [v[a * 3] + (v[b * 3] - v[a * 3]) * t, v[a * 3 + 1] + (v[b * 3 + 1] - v[a * 3 + 1]) * t, v[a * 3 + 2] + (v[b * 3 + 2] - v[a * 3 + 2]) * t];
          p[axis] = 0;
          i = pushPoint(v, p);
          crossing.set(key, i);
        }
        out.push(i);
      }
    });
    if (out.length >= 3 && out.some((i) => at(i) > 0)) f.push(out);
  }
  return { v, f };
}

export function mirror(m: EditMesh, axis: number, merge: boolean, cut: boolean): { mesh: EditMesh; faces: number[] } {
  const half = cut ? cutAway(m, axis) : m;
  if (!half.f.length) fail('Nothing is on the plus side of that axis to mirror');
  const src = compact(half).mesh;
  const n = src.v.length / 3;
  const v = src.v.slice();
  const twin: number[] = [];
  for (let i = 0; i < n; i++) {
    if (merge && Math.abs(src.v[i * 3 + axis]) < EPS) {
      v[i * 3 + axis] = 0;
      twin.push(i);
      continue;
    }
    const p = pt(src, i);
    p[axis] = -p[axis] || 0;
    twin.push(pushPoint(v, p));
  }
  // a face lying flat in the mirror plane would end up inside the shape
  const kept = src.f.filter((face) => !(merge && face.every((i) => Math.abs(src.v[i * 3 + axis]) < EPS)));
  const f = [...kept, ...kept.map((face) => face.map((i) => twin[i]).reverse())];
  const mesh = compact({ v, f, c: mapCreases(src.c, (i) => twin[i], src.c && { ...src.c }) }).mesh;
  const OVERLAP = 'The copy would overlap the shape: turn Cut on, or move the shape to one side first';
  const spots = new Set<string>();
  for (const face of mesh.f) {
    const key = face.map((i) => pt(mesh, i).map((x) => x.toFixed(5)).join(',')).sort().join(';');
    if (spots.has(key)) fail(OVERLAP);
    spots.add(key);
  }
  for (const uses of edgeFaces(mesh).values()) if (uses.length > 2) fail(OVERLAP);
  return { mesh, faces: mesh.f.map((_, i) => i) };
}

// ---- solidify ------------------------------------------------------------------------------------------------------------

/** Give a surface a wall: a second skin `thickness` further in (against the normals), joined along open borders. */
export function solidify(m: EditMesh, thickness: number): { mesh: EditMesh; faces: number[] } {
  if (Math.abs(thickness) < 1e-5) fail('Thickness must not be zero');
  const n = m.v.length / 3;
  const normals = m.f.map((_, fi) => faceNormal(m, fi));
  const sums: V3[] = Array.from({ length: n }, () => [0, 0, 0]);
  const around: number[][] = Array.from({ length: n }, () => []);
  m.f.forEach((face, fi) => {
    const w = mul(normals[fi], faceArea(m, fi));
    for (const i of face) {
      sums[i] = add(sums[i], w);
      around[i].push(fi);
    }
  });
  const v = m.v.slice();
  for (let i = 0; i < n; i++) {
    const d = unit(sums[i]);
    // further at corners, so the wall keeps its thickness measured from the faces
    const facing = around[i].reduce((s, fi) => s + dot(d, normals[fi]), 0) / (around[i].length || 1);
    pushPoint(v, sub(pt(m, i), mul(d, thickness / Math.max(0.25, facing))));
  }
  const inner = m.f.map((face) => face.map((i) => i + n).reverse());
  const rim: number[][] = [];
  const uses = edgeFaces(m);
  for (const face of m.f) {
    face.forEach((a, k) => {
      const b = face[(k + 1) % face.length];
      if (uses.get(edgeKey(a, b))!.length === 1) rim.push([b, a, a + n, b + n]);
    });
  }
  // an outward wall is the same solid seen from the other side: the two skins swap the way they face
  let f = [...m.f.map((face) => face.slice()), ...inner, ...rim];
  if (thickness < 0) f = f.map((face) => face.slice().reverse());
  const mesh = compact({ v, f }).mesh;
  const TOO_THICK = 'That thickness is more than the shape can hold';
  const flip = thickness < 0 ? -1 : 1;
  for (let fi = 0; fi < m.f.length; fi++) {
    const skin = faceNormal(mesh, m.f.length + fi);
    if (faceArea(mesh, m.f.length + fi) < 1e-9 || dot(skin, normals[fi]) * flip > 0) fail(TOO_THICK);
    // the inner skin must not have turned itself inside out
    const face = m.f[fi];
    for (let k = 0; k < face.length; k++) {
      const a = face[k];
      const b = face[(k + 1) % face.length];
      if (dot(sub(pt({ v, f: [] }, b + n), pt({ v, f: [] }, a + n)), sub(pt(m, b), pt(m, a))) <= 0) fail(TOO_THICK);
    }
  }
  return { mesh, faces: mesh.f.map((_, i) => i) };
}

// ---- spin ----------------------------------------------------------------------------------------------------------------

/** The faces joined to `face` through shared edges. */
function island(m: EditMesh, uses: Map<string, number[]>, face: number): number[] {
  const out = new Set([face]);
  for (const fi of out) m.f[fi].forEach((a, k) => uses.get(edgeKey(a, m.f[fi][(k + 1) % m.f[fi].length]))!.forEach((x) => out.add(x)));
  return [...out];
}

const isFlat = (m: EditMesh, faces: number[]): boolean => faces.every((fi) => Math.abs(dot(faceNormal(m, fi), faceNormal(m, faces[0]))) > 0.999);

/**
 * Turn a profile round the axis through the object's origin. The profile is the picked faces (their outline sweeps; the ends are
 * capped when the faces were loose) or outline edges (a flat sheet they belong to is only the drawing, so it is taken away).
 */
export function spin(m: EditMesh, sel: Sel, axis: number, degrees: number, steps: number, dropSheet: boolean): { mesh: EditMesh; faces: number[] } {
  if (Math.abs(degrees) < 0.5) fail('Angle must not be zero');
  const uses = edgeFaces(m);
  const picked = sel.mode === 'face' ? selectedFaces(m, sel) : [];
  const chosen = new Set(picked);
  const sweep: [number, number][] = []; // the way the face beside each edge runs; the new wall runs it the other way
  const gone = new Set<number>();
  let loose = picked.length > 0;
  if (picked.length) {
    for (const fi of picked) {
      gone.add(fi);
      m.f[fi].forEach((a, k) => {
        const b = m.f[fi][(k + 1) % m.f[fi].length];
        const others = uses.get(edgeKey(a, b))!.filter((x) => x !== fi);
        if (others.some((x) => chosen.has(x))) return;
        if (others.length) loose = false;
        sweep.push([b, a]); // the wall takes the picked face's place beside its neighbours
      });
    }
  } else {
    const keys = edgesPicked(m, sel).filter((k) => sel.mode !== 'point' || endsOf(k).every((i) => sel.ids.includes(i)));
    if (!keys.length) fail('Spin needs a face, or edges along an open border (two or more joined points)');
    for (const k of keys) {
      if (uses.get(k)!.length !== 1) fail('Spin needs faces, or edges with a face on one side only');
      const fi = uses.get(k)![0];
      const [a, b] = endsOf(k);
      const forward = m.f[fi][(m.f[fi].indexOf(a) + 1) % m.f[fi].length] === b;
      sweep.push(forward ? [a, b] : [b, a]);
      if (dropSheet && !gone.has(fi)) {
        const all = island(m, uses, fi);
        if (isFlat(m, all)) for (const x of all) gone.add(x);
      }
    }
  }
  const full = Math.abs(degrees) >= 359.999;
  if (sweep.length * steps + m.f.length > MAX_FACES) fail('That would make too many faces; use fewer Steps');
  const v = m.v.slice();
  const turned = new Map<string, number>();
  const [i1, i2] = [(axis + 1) % 3, (axis + 2) % 3];
  const at = (i: number, step: number): number => {
    const s = full ? step % steps : step;
    if (!s) return i;
    const p = pt(m, i);
    if (Math.hypot(p[i1], p[i2]) < EPS) return i; // a point on the axis stays one point
    const key = `${i}:${s}`;
    let id = turned.get(key);
    if (id === undefined) {
      const a = ((degrees * Math.PI) / 180) * (s / steps);
      const q = p.slice() as V3;
      q[i1] = p[i1] * Math.cos(a) - p[i2] * Math.sin(a);
      q[i2] = p[i1] * Math.sin(a) + p[i2] * Math.cos(a);
      id = pushPoint(v, q);
      turned.set(key, id);
    }
    return id;
  };
  const walls: number[][] = [];
  const dedupe = (face: number[]) => face.filter((id, k) => id !== face[(k + 1) % face.length]);
  for (let s = 0; s < steps; s++) {
    for (const [a, b] of sweep) {
      const face = dedupe([at(b, s), at(a, s), at(a, s + 1), at(b, s + 1)]);
      if (face.length >= 3) walls.push(face);
    }
  }
  const caps: number[][] = [];
  if (picked.length && !full) {
    for (const fi of picked) caps.push(m.f[fi].map((i) => at(i, steps)));
    if (loose) for (const fi of picked) caps.push(m.f[fi].slice().reverse());
  }
  const rest = m.f.filter((_, fi) => !gone.has(fi)).map((face) => face.slice());
  let { mesh } = compact({ v, f: [...rest, ...walls, ...caps] });
  const made = Array.from({ length: walls.length + caps.length }, (_, k) => rest.length + k);
  const RUNS_INTO = 'That spin would run into the shape itself; try another axis or move the profile off it';
  if (!made.length) fail(RUNS_INTO);
  for (const fi of made) if (faceArea(mesh, fi) < 1e-9) fail(RUNS_INTO);
  for (const u of edgeFaces(mesh).values()) if (u.length > 2) fail(RUNS_INTO);
  // a new piece of its own may have come out inside out: turn it so it looks away from the axis
  const joined = new Set(mesh.f.slice(0, rest.length).flat());
  if (made.every((fi) => mesh.f[fi].every((i) => !joined.has(i)))) {
    const closed = [...edgeFaces({ v: mesh.v, f: made.map((fi) => mesh.f[fi]) }).values()].every((u) => u.length === 2);
    let way = 0;
    for (const fi of made) {
      const face = mesh.f[fi];
      if (closed) {
        for (let k = 1; k + 1 < face.length; k++) {
          const [a, b, c] = [pt(mesh, face[0]), pt(mesh, face[k]), pt(mesh, face[k + 1])];
          way -= dot(a, [b[1] * c[2] - b[2] * c[1], b[2] * c[0] - b[0] * c[2], b[0] * c[1] - b[1] * c[0]]);
        }
      } else {
        const radial = face.reduce<V3>((s, i) => add(s, pt(mesh, i)), [0, 0, 0]);
        radial[axis] = 0;
        way += faceArea(mesh, fi) * dot(faceNormal(mesh, fi), unit(radial));
      }
    }
    if (way < 0) mesh = { v: mesh.v, f: mesh.f.map((face, fi) => (fi >= rest.length ? face.slice().reverse() : face)) };
  }
  return { mesh, faces: made };
}
