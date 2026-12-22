/** Edge rings and loops: what Loop Cut and the loop selections walk. */
import { edgeKey, edgesOf, selectedFaces, selectedVerts, type EditMesh, type Sel } from './mesh-edit';
import { edgeFaces, endsOf, fail, lerp, pt, pushPoint } from './mesh-tools-util';

interface RingStep {
  /** The quad crossed, and the two ring edges on it, each as [point on one side, point on the other]. */
  face: number;
  from: [number, number];
  to: [number, number];
}

/** The quads an edge runs across: from the edge over each four-sided face to the opposite edge, both ways, until a face is not a quad. */
export function edgeRing(m: EditMesh, key: string): { steps: RingStep[]; edges: [number, number][]; closed: boolean } {
  const uses = edgeFaces(m);
  const [a0, b0] = endsOf(key);
  if (!uses.has(key)) fail('Pick an edge first');
  const edges: [number, number][] = [[a0, b0]];
  const steps: RingStep[] = [];
  const seen = new Set<number>();
  let closed = false;
  const walk = (first: number, start: [number, number]) => {
    let face = first;
    let [a, b] = start;
    while (face !== undefined && m.f[face].length === 4) {
      if (seen.has(face)) fail('This loop crosses the same face twice; it cannot be done here');
      seen.add(face);
      const f = m.f[face];
      const other = (i: number, not: number): number => {
        const k = f.indexOf(i);
        const next = f[(k + 1) % 4];
        return next === not ? f[(k + 3) % 4] : next;
      };
      const to: [number, number] = [other(a, b), other(b, a)];
      steps.push({ face, from: [a, b], to });
      const k = edgeKey(to[0], to[1]);
      if (k === key) {
        closed = true;
        return;
      }
      edges.push(to);
      face = uses.get(k)!.find((x) => x !== face)!;
      [a, b] = to;
    }
  };
  const [one, two] = uses.get(key)!;
  walk(one, [a0, b0]);
  if (!closed && two !== undefined) walk(two, [a0, b0]);
  return { steps, edges, closed };
}

/** `cuts` new edge loops across the ring of quads from `key`. `slide` (-1..1) moves them towards one end. */
export function loopCut(m: EditMesh, key: string, cuts: number, slide: number): { mesh: EditMesh; edges: string[] } {
  const ring = edgeRing(m, key);
  if (!ring.steps.length) fail('Loop Cut needs an edge between four-sided faces');
  const v = m.v.slice();
  const made = new Map<string, { from: number; ids: number[] }>();
  /** The points along a ring edge from `a` to `b`, ends included. */
  const along = (a: number, b: number): number[] => {
    const k = edgeKey(a, b);
    let line = made.get(k);
    if (!line) {
      const ids = [a];
      for (let j = 0; j < cuts; j++) {
        const t = Math.min(0.999, Math.max(0.001, (j + 1 + slide) / (cuts + 1)));
        ids.push(pushPoint(v, lerp(pt(m, a), pt(m, b), t)));
      }
      ids.push(b);
      line = { from: a, ids };
      made.set(k, line);
    }
    return line.from === a ? line.ids : line.ids.slice().reverse();
  };
  const f = m.f.map((face) => face.slice());
  const loops: string[] = [];
  const extra: number[][] = [];
  const crossed = new Set(ring.steps.map((s) => s.face));
  for (const s of ring.steps) {
    const p = along(...s.from);
    const q = along(...s.to);
    const face = m.f[s.face];
    const forward = face[(face.indexOf(s.from[0]) + 1) % 4] === s.from[1];
    for (let j = 0; j <= cuts; j++) {
      const quad = [p[j], p[j + 1], q[j + 1], q[j]];
      if (!forward) quad.reverse();
      if (j === 0) f[s.face] = quad;
      else {
        extra.push(quad);
        loops.push(edgeKey(p[j], q[j]));
      }
    }
  }
  // faces that are not crossed but share a cut edge get the new points in their outline, so no cracks open
  f.forEach((face, fi) => {
    if (crossed.has(fi)) return;
    const out: number[] = [];
    face.forEach((a, i) => {
      const b = face[(i + 1) % face.length];
      out.push(a);
      if (made.has(edgeKey(a, b))) out.push(...along(a, b).slice(1, -1));
    });
    f[fi] = out;
  });
  return { mesh: { v, f: [...f, ...extra] }, edges: [...new Set(loops)] };
}

/**
 * The edge loop through an edge: on through points where four edges meet (to the edge that shares no face); along an open border;
 * round the outline of a face with more than four corners.
 */
export function edgeLoop(m: EditMesh, key: string): string[] {
  const uses = edgeFaces(m);
  const mine = uses.get(key) ?? fail('Pick an edge first');
  const around = new Map<number, string[]>();
  for (const [a, b] of edgesOf(m)) for (const i of [a, b]) (around.get(i) ?? around.set(i, []).get(i)!).push(edgeKey(a, b));
  const open = mine.length === 1;
  if (!open) {
    const big = mine.find((fi) => m.f[fi].length > 4);
    const [a, b] = endsOf(key);
    // a rim: a face with many corners next to faces that are not
    if (big !== undefined && (around.get(a)!.length !== 4 || around.get(b)!.length !== 4)) return m.f[big].map((x, i) => edgeKey(x, m.f[big][(i + 1) % m.f[big].length]));
  }
  const loop = new Set([key]);
  for (const start of endsOf(key)) {
    let at = start;
    let edge = key;
    for (;;) {
      const next = around.get(at)!.filter((k) => {
        if (k === edge) return false;
        if (open) return uses.get(k)!.length === 1;
        return around.get(at)!.length === 4 && uses.get(k)!.length === 2 && !uses.get(k)!.some((fi) => uses.get(edge)!.includes(fi));
      });
      if (next.length !== 1 || loop.has(next[0])) break;
      edge = next[0];
      loop.add(edge);
      const [x, y] = endsOf(edge);
      at = x === at ? y : x;
    }
  }
  return [...loop];
}

/** One step more (grow) or less (shrink) around what is picked. */
export function growSelection(m: EditMesh, sel: Sel): Sel {
  const verts = new Set(selectedVerts(m, sel));
  if (sel.mode === 'point') {
    const out = new Set(verts);
    for (const [a, b] of edgesOf(m)) {
      if (verts.has(a)) out.add(b);
      if (verts.has(b)) out.add(a);
    }
    return { mode: 'point', ids: [...out].sort((a, b) => a - b) };
  }
  if (sel.mode === 'edge') return { mode: 'edge', ids: edgesOf(m).filter(([a, b]) => verts.has(a) || verts.has(b)).map(([a, b]) => edgeKey(a, b)) };
  return { mode: 'face', ids: m.f.flatMap((f, fi) => (f.some((i) => verts.has(i)) ? [fi] : [])) };
}

export function shrinkSelection(m: EditMesh, sel: Sel): Sel {
  if (sel.mode === 'face') {
    const picked = new Set(selectedFaces(m, sel));
    // points that touch a face that is not picked
    const rim = new Set(m.f.flatMap((f, fi) => (picked.has(fi) ? [] : f)));
    return { mode: 'face', ids: [...picked].filter((fi) => !m.f[fi].some((i) => rim.has(i))) };
  }
  const verts = new Set(selectedVerts(m, sel));
  const rim = new Set<number>();
  for (const [a, b] of edgesOf(m)) {
    if (!verts.has(a)) rim.add(b);
    if (!verts.has(b)) rim.add(a);
  }
  if (sel.mode === 'point') return { mode: 'point', ids: [...verts].filter((i) => !rim.has(i)) };
  const picked = new Set(sel.ids);
  return { mode: 'edge', ids: edgesOf(m).map(([a, b]) => edgeKey(a, b)).filter((k) => picked.has(k) && !endsOf(k).some((i) => rim.has(i))) };
}
