/** Small white meshes made in code, for marks and drops (their colour is the part's tint). */
import { DEFAULT_MATERIAL, type ModelMaterial, type ParsedModel } from './gen-model';
import { computeBounds, computeNormals } from './gen-model';

export function flatMesh(positions: number[], indices: number[]): ParsedModel {
  const pos = new Float32Array(positions);
  const n = pos.length / 3;
  const material: ModelMaterial = { ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1] };
  return {
    positions: pos,
    normals: computeNormals(pos, indices),
    uvs: new Float32Array(n * 2),
    colors: new Uint8Array(n * 4).fill(255),
    indices: Uint32Array.from(indices),
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [material],
    bounds: computeBounds(pos),
    vertexCount: n,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors: false,
    notes: [],
  };
}

/** A number 0..1 from two whole numbers. */
export function chance(a: number, b: number): number {
  let x = (Math.imul(a, 747796405) + Math.imul(b + 1, 2891336453)) >>> 0;
  x = Math.imul((x >>> ((x >>> 28) + 4)) ^ x, 277803737) >>> 0;
  return (((x >>> 22) ^ x) >>> 0) / 4294967296;
}

/** A ragged round disc of radius about 1 in the floor plane, facing up. */
export function blotMesh(variant: number, sides = 11): ParsedModel {
  const pos = [0, 0, 0];
  const idx: number[] = [];
  for (let i = 0; i < sides; i++) {
    const a = (i / sides) * Math.PI * 2;
    const r = 0.72 + 0.5 * chance(variant * 131 + i, 3);
    pos.push(Math.cos(a) * r, 0, Math.sin(a) * r);
    idx.push(0, 1 + ((i + 1) % sides), 1 + i);
  }
  return flatMesh(pos, idx);
}

/** A matrix (column-major) that puts a mesh of the floor plane on a surface: at `at`, up along `normal`, scaled, turned by `yaw`. */
export function onSurface(at: readonly number[], normal: readonly number[], sx: number, sz: number, yaw: number, lift: number, sy = 1): number[] {
  const n = normal;
  const want = [Math.sin(yaw), 0, Math.cos(yaw)];
  const d = want[0] * n[0] + want[1] * n[1] + want[2] * n[2];
  let f = [want[0] - n[0] * d, want[1] - n[1] * d, want[2] - n[2] * d];
  const fl = Math.hypot(f[0], f[1], f[2]) || 1;
  f = [f[0] / fl, f[1] / fl, f[2] / fl];
  const r = [n[1] * f[2] - n[2] * f[1], n[2] * f[0] - n[0] * f[2], n[0] * f[1] - n[1] * f[0]];
  return [r[0] * sx, r[1] * sx, r[2] * sx, 0, n[0] * sy, n[1] * sy, n[2] * sy, 0, f[0] * sz, f[1] * sz, f[2] * sz, 0, at[0] + n[0] * lift, at[1] + n[1] * lift, at[2] + n[2] * lift, 1];
}
