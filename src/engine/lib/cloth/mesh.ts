/** Turn a cloth's particles into a ParsedModel (the 3D Model wire): a NEW mesh object every frame, with `liveKey` so the renderer reuses one GPU buffer. */
import type { ModelMaterial, ParsedModel } from '../gen-model';

interface GridStatic {
  uvs: Float32Array;
  colors: Uint8Array;
  indices: Uint32Array;
  groups: ParsedModel['groups'];
}
const statics = new Map<string, GridStatic>();

function gridStatic(nx: number, ny: number): GridStatic {
  const key = `${nx}x${ny}`;
  let s = statics.get(key);
  if (s) return s;
  const n = nx * ny;
  const uvs = new Float32Array(n * 2);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      uvs[(j * nx + i) * 2] = i / (nx - 1);
      uvs[(j * nx + i) * 2 + 1] = j / (ny - 1); // v = 0 is the top row of the picture
    }
  }
  const indices = new Uint32Array((nx - 1) * (ny - 1) * 6);
  let t = 0;
  for (let j = 0; j + 1 < ny; j++) {
    for (let i = 0; i + 1 < nx; i++) {
      const a = j * nx + i, b = a + 1, c = a + nx, d = c + 1;
      // counter-clockwise as seen from the front (the side facing -z when the sheet lies in the x-y plane with row 0 on top)
      indices[t++] = a; indices[t++] = c; indices[t++] = b;
      indices[t++] = b; indices[t++] = c; indices[t++] = d;
    }
  }
  s = { uvs, colors: new Uint8Array(n * 4).fill(255), indices, groups: [{ start: 0, count: indices.length, material: 0 }] };
  statics.set(key, s);
  if (statics.size > 12) statics.delete(statics.keys().next().value as string);
  return s;
}

/** Smooth normals of a grid of particles (central differences along the rows and columns): fast, and no welding needed. Front = u x v. */
export function gridNormals(nx: number, ny: number, p: ArrayLike<number>, out: Float32Array): Float32Array {
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const i0 = Math.max(0, i - 1), i1 = Math.min(nx - 1, i + 1), j0 = Math.max(0, j - 1), j1 = Math.min(ny - 1, j + 1);
      const a = (j * nx + i0) * 3, b = (j * nx + i1) * 3, c = (j0 * nx + i) * 3, d = (j1 * nx + i) * 3;
      const ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      const vx = p[d] - p[c], vy = p[d + 1] - p[c + 1], vz = p[d + 2] - p[c + 2];
      let x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
      const l = Math.hypot(x, y, z);
      if (l > 1e-20) { x /= l; y /= l; z /= l; } else { x = 0; y = 0; z = -1; }
      const o = (j * nx + i) * 3;
      out[o] = x; out[o + 1] = y; out[o + 2] = z;
    }
  }
  return out;
}

export interface ClothMeshOptions {
  /** Node path: the renderer keeps ONE GPU buffer under it and rewrites it every frame. */
  liveKey: string;
  /** The (one) material. Cloth is seen from both sides, so it is always double sided. */
  material: ModelMaterial;
  /** Fixed box the model is said to fill (so a scene's camera does not shake with the flapping). Default: the box of this frame. */
  bounds?: ParsedModel['bounds'];
}

/**
 * The mesh of one frame. `positions` are the particles' places in the model's own space (3 numbers each, copied). Uvs, colours and
 * triangles are shared by every frame of the same grid; positions and normals are new arrays.
 */
export function clothGridMesh(nx: number, ny: number, positions: ArrayLike<number>, o: ClothMeshOptions): ParsedModel {
  const st = gridStatic(nx, ny);
  const n = nx * ny;
  const pos = new Float32Array(n * 3);
  for (let k = 0; k < n * 3; k++) pos[k] = positions[k];
  const normals = gridNormals(nx, ny, pos, new Float32Array(n * 3));
  let bounds = o.bounds;
  if (!bounds) {
    const min: [number, number, number] = [Infinity, Infinity, Infinity], max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
    for (let k = 0; k < n * 3; k++) {
      const c = k % 3;
      if (pos[k] < min[c]) min[c] = pos[k];
      if (pos[k] > max[c]) max[c] = pos[k];
    }
    bounds = { min, max };
  }
  return {
    positions: pos,
    normals,
    uvs: st.uvs,
    colors: st.colors,
    indices: st.indices,
    groups: st.groups,
    materials: [{ ...o.material, doubleSided: true }],
    bounds,
    vertexCount: n,
    triangleCount: st.indices.length / 3,
    hasUVs: true,
    hasColors: false,
    notes: [],
    liveKey: o.liveKey,
  };
}
