/** Small pieces shared by the mesh tools (mesh-tools.ts and the files it uses). */
import { edgeKey, edgesOf, selectedFaces, selectedVerts, type EditMesh, type Sel, type V3 } from './mesh-edit';

export class MeshOpError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'MeshOpError';
  }
}

export const fail = (message: string): never => {
  throw new MeshOpError(message);
};

export const pt = (m: EditMesh, i: number): V3 => [m.v[i * 3], m.v[i * 3 + 1], m.v[i * 3 + 2]];
export const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a: V3, k: number): V3 => [a[0] * k, a[1] * k, a[2] * k];
export const lerp = (a: V3, b: V3, t: number): V3 => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
export const dot = (a: V3, b: V3): number => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a: V3): number => Math.hypot(a[0], a[1], a[2]);
export const unit = (a: V3): V3 => {
  const l = len(a);
  return l > 1e-20 ? [a[0] / l, a[1] / l, a[2] / l] : [0, 1, 0];
};

/** Add a point and give back its number. */
export const pushPoint = (v: number[], p: V3): number => {
  v.push(p[0], p[1], p[2]);
  return v.length / 3 - 1;
};

/** Edge key -> the faces that use it. */
export function edgeFaces(m: EditMesh): Map<string, number[]> {
  const out = new Map<string, number[]>();
  m.f.forEach((f, fi) => {
    for (let k = 0; k < f.length; k++) {
      const key = edgeKey(f[k], f[(k + 1) % f.length]);
      const l = out.get(key);
      if (l) l.push(fi);
      else out.set(key, [fi]);
    }
  });
  return out;
}

export const endsOf = (key: string): [number, number] => key.split('-').map(Number) as [number, number];

/**
 * The edges a selection means: the picked edges; every edge of the picked faces; the edges between picked points, or (when no two
 * of them are joined) the edges that touch them. Only edges that exist in the mesh.
 */
export function edgesPicked(m: EditMesh, sel: Sel): string[] {
  const all = edgesOf(m).map(([a, b]) => edgeKey(a, b));
  if (sel.mode === 'edge') {
    const want = new Set(sel.ids);
    return all.filter((k) => want.has(k));
  }
  if (sel.mode === 'face') {
    const s = new Set<string>();
    for (const fi of selectedFaces(m, sel)) m.f[fi].forEach((a, i) => s.add(edgeKey(a, m.f[fi][(i + 1) % m.f[fi].length])));
    return all.filter((k) => s.has(k));
  }
  const verts = new Set(selectedVerts(m, sel));
  const both = all.filter((k) => endsOf(k).every((i) => verts.has(i)));
  return both.length ? both : all.filter((k) => endsOf(k).some((i) => verts.has(i)));
}
