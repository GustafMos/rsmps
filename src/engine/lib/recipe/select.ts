/** Which faces, edges or points of a shape a selector word means. PURE. */
import { edgeKey, faceCenter, faceNormal, type EditMesh, type Sel, type V3 } from '../mesh-edit';
import { dot, edgeFaces, endsOf, len, mul, add, pt, sub } from '../mesh-tools-util';

/** Faces within 30 degrees of a direction. Engine space: x right, y up, z AWAY from the camera, so the front (towards you) is -Z. */
export const SIDE_NORMALS: Record<string, V3> = { top: [0, 1, 0], bottom: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0], front: [0, 0, -1], back: [0, 0, 1] };
export const SELECTOR_WORDS = ['all', ...Object.keys(SIDE_NORMALS), 'sharp', 'rim', 'last', 'near', 'edges'];
const COS30 = Math.cos(Math.PI / 6);

export function sideFaces(m: EditMesh, side: string): number[] {
  const want = SIDE_NORMALS[side];
  return m.f.map((_, i) => i).filter((i) => dot(faceNormal(m, i), want) >= COS30 - 1e-9);
}

/** Edges with more than 30 degrees between their two faces. */
export function sharpEdges(m: EditMesh): string[] {
  const out: string[] = [];
  for (const [k, fs] of edgeFaces(m)) if (fs.length === 2 && dot(faceNormal(m, fs[0]), faceNormal(m, fs[1])) < COS30 - 1e-9) out.push(k);
  return out;
}

export const rimEdges = (m: EditMesh): string[] => [...edgeFaces(m)].filter(([, fs]) => fs.length === 1).map(([k]) => k);

export function edgesAround(m: EditMesh, faces: number[]): string[] {
  const out = new Set<string>();
  for (const fi of faces) m.f[fi].forEach((a, i) => out.add(edgeKey(a, m.f[fi][(i + 1) % m.f[fi].length])));
  return [...out];
}

/** Elements of one kind whose centre is inside the ball. */
export function near(m: EditMesh, mode: Sel['mode'], c: V3, r: number): Sel {
  const inside = (p: V3) => len(sub(p, c)) <= r + 1e-9;
  if (mode === 'face') return { mode, ids: m.f.map((_, i) => i).filter((i) => inside(faceCenter(m, i))) };
  if (mode === 'point') return { mode, ids: Array.from({ length: m.v.length / 3 }, (_, i) => i).filter((i) => inside(pt(m, i))) };
  return { mode, ids: [...edgeFaces(m).keys()].filter((k) => inside(mul(add(pt(m, endsOf(k)[0]), pt(m, endsOf(k)[1])), 0.5))) };
}
