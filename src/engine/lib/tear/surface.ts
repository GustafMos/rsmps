/**
 * Tear Apart: SURFACE NETS. Turns a field of numbers on a small 3D grid (positive inside, negative outside) into one smooth triangle
 * mesh. Every grid cell the surface passes through gets one point (the mean of where the surface crosses the cell's edges), and every
 * grid edge the surface crosses gets a quad joining the four cells around it. Normals come from the field's gradient, so the shading is
 * smooth. Pure arrays, no graphics card; used by Goo to draw its slime as one gooey surface.
 */

export interface SurfaceMesh {
  /** xyz in grid units (corner (i, j, k) is at (i, j, k)). */
  positions: Float32Array;
  /** Outward unit normals (the downhill direction of the field). */
  normals: Float32Array;
  /** Triangles wound counter-clockwise seen from outside. */
  indices: Uint32Array;
}

/** The 12 edges of a cell as pairs of corner numbers (corner bit 0 = +x, bit 1 = +y, bit 2 = +z). */
const EDGES: [number, number][] = [
  [0, 1], [2, 3], [4, 5], [6, 7],
  [0, 2], [1, 3], [4, 6], [5, 7],
  [0, 4], [1, 5], [2, 6], [3, 7],
];

/**
 * `v` holds nx*ny*nz values, index = i + nx*(j + ny*k). Inside is where the value is above `iso`. Returns null when the surface is empty.
 * `withNormals` false skips the normals (the caller makes its own from the triangles).
 */
export function surfaceNets(v: Float32Array, nx: number, ny: number, nz: number, iso = 0, withNormals = true): SurfaceMesh | null {
  const cx = nx - 1, cy = ny - 1, cz = nz - 1;
  const val = new Float32Array(8);
  if (cx < 1 || cy < 1 || cz < 1) return null;
  const cellVertex = new Int32Array(cx * cy * cz).fill(-1);
  const P: number[] = [];
  const sy = nx, sz = nx * ny;
  for (let k = 0; k < cz; k++) {
    for (let j = 0; j < cy; j++) {
      const row = nx * (j + ny * k);
      // the four corners of this row at the current i, carried along so each is read once
      let v00 = v[row], v10 = v[row + sy], v01 = v[row + sz], v11 = v[row + sy + sz];
      for (let i = 0; i < cx; i++) {
        const idx = row + i;
        const w00 = v[idx + 1], w10 = v[idx + 1 + sy], w01 = v[idx + 1 + sz], w11 = v[idx + 1 + sy + sz];
        const inside = (v00 > iso ? 1 : 0) + (w00 > iso ? 1 : 0) + (v10 > iso ? 1 : 0) + (w10 > iso ? 1 : 0) + (v01 > iso ? 1 : 0) + (w01 > iso ? 1 : 0) + (v11 > iso ? 1 : 0) + (w11 > iso ? 1 : 0);
        if (inside > 0 && inside < 8) {
          // corner bit 0 = +x, bit 1 = +y, bit 2 = +z
          val[0] = v00; val[1] = w00; val[2] = v10; val[3] = w10; val[4] = v01; val[5] = w01; val[6] = v11; val[7] = w11;
          let mask = 0;
          for (let c = 0; c < 8; c++) if (val[c] > iso) mask |= 1 << c;
          let ex = 0, ey = 0, ez = 0, n = 0;
          for (let e = 0; e < 12; e++) {
            const c0 = EDGES[e][0], c1 = EDGES[e][1];
            if (((mask >> c0) & 1) === ((mask >> c1) & 1)) continue;
            const a = val[c0] - iso, b = val[c1] - iso;
            const t = a / (a - b);
            ex += (c0 & 1) + ((c1 & 1) - (c0 & 1)) * t;
            ey += ((c0 >> 1) & 1) + (((c1 >> 1) & 1) - ((c0 >> 1) & 1)) * t;
            ez += ((c0 >> 2) & 1) + (((c1 >> 2) & 1) - ((c0 >> 2) & 1)) * t;
            n++;
          }
          cellVertex[i + cx * (j + cy * k)] = P.length / 3;
          P.push(i + ex / n, j + ey / n, k + ez / n);
        }
        v00 = w00; v10 = w10; v01 = w01; v11 = w11;
      }
    }
  }
  if (!P.length) return null;
  const I: number[] = [];
  // for every grid edge the surface crosses, a quad of the four cells around it
  const quad = (here: boolean, v0: number, v1: number, v2: number, v3: number) => {
    if (v0 < 0 || v1 < 0 || v2 < 0 || v3 < 0) return;
    // (u, w) turns counter-clockwise seen from +a; that quad faces +a, and a lower corner that is inside has its outside above
    if (here) I.push(v0, v1, v2, v0, v2, v3);
    else I.push(v0, v2, v1, v0, v3, v2);
  };
  const cs = [1, cx, cx * cy];
  for (let k = 0; k < nz; k++) {
    for (let j = 0; j < ny; j++) {
      let idx = nx * (j + ny * k);
      for (let i = 0; i < nx; i++, idx++) {
        const here = v[idx] > iso;
        // along x: cells (i, j-1..j, k-1..k)
        if (i + 1 < nx && j >= 1 && j <= cy - 1 && k >= 1 && k <= cz - 1 && (v[idx + 1] > iso) !== here) {
          const c = i + cx * (j + cy * k);
          quad(here, cellVertex[c - cs[1] - cs[2]], cellVertex[c - cs[2]], cellVertex[c], cellVertex[c - cs[1]]);
        }
        // along y: u = z, w = x: cells (i-1..i, j, k-1..k)
        if (j + 1 < ny && k >= 1 && k <= cz - 1 && i >= 1 && i <= cx - 1 && (v[idx + sy] > iso) !== here) {
          const c = i + cx * (j + cy * k);
          quad(here, cellVertex[c - cs[2] - cs[0]], cellVertex[c - cs[0]], cellVertex[c], cellVertex[c - cs[2]]);
        }
        // along z: u = x, w = y: cells (i-1..i, j-1..j, k)
        if (k + 1 < nz && i >= 1 && i <= cx - 1 && j >= 1 && j <= cy - 1 && (v[idx + sz] > iso) !== here) {
          const c = i + cx * (j + cy * k);
          quad(here, cellVertex[c - cs[0] - cs[1]], cellVertex[c - cs[1]], cellVertex[c], cellVertex[c - cs[0]]);
        }
      }
    }
  }
  if (!I.length) return null;
  const at = (i: number, j: number, k: number) => v[i + nx * (j + ny * k)];
  const positions = Float32Array.from(P);
  const m = positions.length / 3;
  const normals = new Float32Array(withNormals ? m * 3 : 0);
  if (!withNormals) return { positions, normals, indices: Uint32Array.from(I) };
  const grad = (i: number, j: number, k: number, out: number[]) => {
    const ci = Math.max(0, Math.min(nx - 1, i)), cj = Math.max(0, Math.min(ny - 1, j)), ck = Math.max(0, Math.min(nz - 1, k));
    const x0 = Math.max(0, ci - 1), x1 = Math.min(nx - 1, ci + 1), y0 = Math.max(0, cj - 1), y1 = Math.min(ny - 1, cj + 1), z0 = Math.max(0, ck - 1), z1 = Math.min(nz - 1, ck + 1);
    out[0] = at(x1, cj, ck) - at(x0, cj, ck);
    out[1] = at(ci, y1, ck) - at(ci, y0, ck);
    out[2] = at(ci, cj, z1) - at(ci, cj, z0);
  };
  const g = [0, 0, 0];
  for (let q = 0; q < m; q++) {
    const px = positions[q * 3], py = positions[q * 3 + 1], pz = positions[q * 3 + 2];
    const i0 = Math.floor(px), j0 = Math.floor(py), k0 = Math.floor(pz);
    const fx = px - i0, fy = py - j0, fz = pz - k0;
    let gx = 0, gy = 0, gz = 0;
    // trilinear blend of the gradients at the cell's corners
    for (let c = 0; c < 8; c++) {
      const ox = c & 1, oy = (c >> 1) & 1, oz = (c >> 2) & 1;
      const wgt = (ox ? fx : 1 - fx) * (oy ? fy : 1 - fy) * (oz ? fz : 1 - fz);
      grad(i0 + ox, j0 + oy, k0 + oz, g);
      gx += g[0] * wgt; gy += g[1] * wgt; gz += g[2] * wgt;
    }
    const l = Math.hypot(gx, gy, gz) || 1;
    normals[q * 3] = -gx / l; normals[q * 3 + 1] = -gy / l; normals[q * 3 + 2] = -gz / l;
  }
  return { positions, normals, indices: Uint32Array.from(I) };
}

/**
 * Smooths a surface without shrinking it (Taubin: a step toward the average of the neighbours, then a slightly longer step back
 * away from it), so the bumps of the grid go and a thin strand keeps its thickness. Works on `mesh.positions` in place.
 */
export function smoothSurface(mesh: SurfaceMesh, rounds = 3, lambda = 0.5, mu = -0.53): void {
  const { positions: P, indices: I } = mesh;
  const m = P.length / 3;
  const deg = new Uint32Array(m + 1);
  for (let t = 0; t < I.length; t += 3) for (let k = 0; k < 3; k++) deg[I[t + k] + 1] += 2;
  for (let i = 0; i < m; i++) deg[i + 1] += deg[i];
  const nb = new Uint32Array(deg[m]);
  const fill = deg.slice(0, m);
  for (let t = 0; t < I.length; t += 3) {
    for (let k = 0; k < 3; k++) {
      const a = I[t + k], b = I[t + ((k + 1) % 3)], c = I[t + ((k + 2) % 3)];
      nb[fill[a]++] = b; nb[fill[a]++] = c;
    }
  }
  const Q = new Float32Array(m * 3);
  const pass = (f: number) => {
    for (let i = 0; i < m; i++) {
      const s = deg[i], e = deg[i + 1];
      if (e === s) { Q[i * 3] = P[i * 3]; Q[i * 3 + 1] = P[i * 3 + 1]; Q[i * 3 + 2] = P[i * 3 + 2]; continue; }
      let ax = 0, ay = 0, az = 0;
      for (let k = s; k < e; k++) { const j = nb[k]; ax += P[j * 3]; ay += P[j * 3 + 1]; az += P[j * 3 + 2]; }
      const inv = 1 / (e - s);
      Q[i * 3] = P[i * 3] + f * (ax * inv - P[i * 3]);
      Q[i * 3 + 1] = P[i * 3 + 1] + f * (ay * inv - P[i * 3 + 1]);
      Q[i * 3 + 2] = P[i * 3 + 2] + f * (az * inv - P[i * 3 + 2]);
    }
    P.set(Q);
  };
  for (let r = 0; r < rounds; r++) { pass(lambda); pass(mu); }
}

/** Area-weighted vertex normals of a mesh wound counter-clockwise seen from outside. */
export function meshNormals(P: ArrayLike<number>, I: ArrayLike<number>, m: number): Float32Array {
  const N = new Float32Array(m * 3);
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t], b = I[t + 1], c = I[t + 2];
    const ux = P[b * 3] - P[a * 3], uy = P[b * 3 + 1] - P[a * 3 + 1], uz = P[b * 3 + 2] - P[a * 3 + 2];
    const vx = P[c * 3] - P[a * 3], vy = P[c * 3 + 1] - P[a * 3 + 1], vz = P[c * 3 + 2] - P[a * 3 + 2];
    const nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
    for (const k of [a, b, c]) { N[k * 3] += nx; N[k * 3 + 1] += ny; N[k * 3 + 2] += nz; }
  }
  for (let i = 0; i < m; i++) {
    const l = Math.hypot(N[i * 3], N[i * 3 + 1], N[i * 3 + 2]) || 1;
    N[i * 3] /= l; N[i * 3 + 1] /= l; N[i * 3 + 2] /= l;
  }
  return N;
}
