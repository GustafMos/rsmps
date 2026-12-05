import { computeBounds, DEFAULT_MATERIAL, type ParsedModel } from './gen-model';

/**
 * Triangle meshes of the 3D Object primitives, for the 3D Model wire. They match what the node draws by ray marching, in the
 * node's own units (before Object scale): cube 0.55 half size, sphere 0.95, cylinder 0.7 x 0.7, cone 0.8 wide and 1.6 tall,
 * torus 0.68 / 0.28, pyramid 0.6 half base and -0.55 .. 0.65 tall, capsule 0.5 round with 0.45 straight half height,
 * octahedron 1, plane 0.95 x 0.95 (as thin as drawn).
 *
 * Edge bevel is NOT part of the mesh (corners stay sharp). Every mesh is closed, with outward normals, wound the way the
 * rasteriser expects (engine space: x right, y up, z into the screen). Meshes are cached per shape (immutable, shared).
 */

type V3 = [number, number, number];

class Builder {
  pos: number[] = [];
  nrm: number[] = [];
  idx: number[] = [];

  vert(p: V3, n: V3): number {
    this.pos.push(p[0], p[1], p[2]);
    this.nrm.push(n[0], n[1], n[2]);
    return this.pos.length / 3 - 1;
  }

  /** A triangle, wound so that it faces along its vertices' normals. Zero-area triangles (at poles) are dropped. */
  tri(a: number, b: number, c: number): void {
    const P = this.pos;
    const u: V3 = [P[b * 3] - P[a * 3], P[b * 3 + 1] - P[a * 3 + 1], P[b * 3 + 2] - P[a * 3 + 2]];
    const v: V3 = [P[c * 3] - P[a * 3], P[c * 3 + 1] - P[a * 3 + 1], P[c * 3 + 2] - P[a * 3 + 2]];
    const cr: V3 = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
    if (Math.hypot(cr[0], cr[1], cr[2]) < 1e-9) return;
    const N = this.nrm;
    const nx = N[a * 3] + N[b * 3] + N[c * 3];
    const ny = N[a * 3 + 1] + N[b * 3 + 1] + N[c * 3 + 1];
    const nz = N[a * 3 + 2] + N[b * 3 + 2] + N[c * 3 + 2];
    // In engine space (z into the screen) a triangle that faces the viewer has its cross product pointing along the normal's opposite.
    if (cr[0] * nx + cr[1] * ny + cr[2] * nz > 0) this.idx.push(a, c, b);
    else this.idx.push(a, b, c);
  }

  quad(a: number, b: number, c: number, d: number): void {
    this.tri(a, b, c);
    this.tri(a, c, d);
  }

  /** A flat polygon (convex, in order) with one normal. */
  flat(points: V3[], n: V3): void {
    const ids = points.map((p) => this.vert(p, n));
    for (let i = 1; i < ids.length - 1; i++) this.tri(ids[0], ids[i], ids[i + 1]);
  }

  finish(): ParsedModel {
    const positions = new Float32Array(this.pos);
    const vertexCount = positions.length / 3;
    const indices = Uint32Array.from(this.idx);
    return {
      positions,
      normals: new Float32Array(this.nrm),
      uvs: new Float32Array(vertexCount * 2),
      colors: new Uint8Array(vertexCount * 4).fill(255),
      indices,
      groups: [{ start: 0, count: indices.length, material: 0 }],
      materials: [{ ...DEFAULT_MATERIAL, baseColor: [1, 1, 1, 1] }],
      bounds: computeBounds(positions),
      vertexCount,
      triangleCount: indices.length / 3,
      hasUVs: false,
      hasColors: false,
      notes: [],
    };
  }
}

const SEG = 48;

function box(hx: number, hy: number, hz: number): ParsedModel {
  const b = new Builder();
  const s = [hx, hy, hz];
  for (let axis = 0; axis < 3; axis++) {
    for (const sign of [-1, 1]) {
      const u = (axis + 1) % 3;
      const v = (axis + 2) % 3;
      const corner = (du: number, dv: number): V3 => {
        const p: V3 = [0, 0, 0];
        p[axis] = sign * s[axis];
        p[u] = du * s[u];
        p[v] = dv * s[v];
        return p;
      };
      const n: V3 = [0, 0, 0];
      n[axis] = sign;
      b.flat([corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)], n);
    }
  }
  return b.finish();
}

/** A surface of revolution about y from a profile of (radius, y, normalRadius, normalY) points, top to bottom. */
function lathe(profile: [number, number, number, number][], seg = SEG): ParsedModel {
  const b = new Builder();
  const rings: number[][] = profile.map(([r, y, nr, ny]) => {
    const ids: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      ids.push(b.vert([Math.cos(a) * r, y, Math.sin(a) * r], [Math.cos(a) * nr, ny, Math.sin(a) * nr]));
    }
    return ids;
  });
  for (let k = 0; k + 1 < rings.length; k++) {
    for (let i = 0; i < seg; i++) b.quad(rings[k][i], rings[k][i + 1], rings[k + 1][i + 1], rings[k + 1][i]);
  }
  return b.finish();
}

function sphere(): ParsedModel {
  const stacks = 24;
  const prof: [number, number, number, number][] = [];
  for (let i = 0; i <= stacks; i++) {
    const t = (i / stacks) * Math.PI;
    prof.push([Math.sin(t) * 0.95, Math.cos(t) * 0.95, Math.sin(t), Math.cos(t)]);
  }
  return lathe(prof);
}

function capsule(): ParsedModel {
  const prof: [number, number, number, number][] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) {
    const t = (i / n) * (Math.PI / 2);
    prof.push([Math.sin(t) * 0.5, 0.45 + Math.cos(t) * 0.5, Math.sin(t), Math.cos(t)]);
  }
  for (let i = 0; i <= n; i++) {
    const t = Math.PI / 2 + (i / n) * (Math.PI / 2);
    prof.push([Math.sin(t) * 0.5, -0.45 + Math.cos(t) * 0.5, Math.sin(t), Math.cos(t)]);
  }
  return lathe(prof);
}

function cylinder(): ParsedModel {
  const r = 0.7;
  const h = 0.7;
  return lathe([
    [0, h, 0, 1],
    [r, h, 0, 1],
    [r, h, 1, 0],
    [r, -h, 1, 0],
    [r, -h, 0, -1],
    [0, -h, 0, -1],
  ]);
}

function cone(): ParsedModel {
  const s = Math.hypot(1.6, 0.8);
  const nr = 1.6 / s;
  const ny = 0.8 / s;
  return lathe([
    [0, 0.8, nr, ny],
    [0.8, -0.8, nr, ny],
    [0.8, -0.8, 0, -1],
    [0, -0.8, 0, -1],
  ]);
}

function torus(): ParsedModel {
  const b = new Builder();
  const R = 0.68;
  const r = 0.28;
  const nu = 64;
  const nv = 24;
  const ids: number[][] = [];
  for (let i = 0; i <= nu; i++) {
    const a = (i / nu) * Math.PI * 2;
    const row: number[] = [];
    for (let j = 0; j <= nv; j++) {
      const t = (j / nv) * Math.PI * 2;
      const nxz = Math.cos(t);
      row.push(b.vert([Math.cos(a) * (R + r * nxz), r * Math.sin(t), Math.sin(a) * (R + r * nxz)], [Math.cos(a) * nxz, Math.sin(t), Math.sin(a) * nxz]));
    }
    ids.push(row);
  }
  for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) b.quad(ids[i][j], ids[i + 1][j], ids[i + 1][j + 1], ids[i][j + 1]);
  return b.finish();
}

const unit = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

function pyramid(): ParsedModel {
  const b = new Builder();
  const h = 0.6;
  const yb = -0.55;
  const ya = 0.65;
  const apex: V3 = [0, ya, 0];
  const c: V3[] = [[-h, yb, -h], [h, yb, -h], [h, yb, h], [-h, yb, h]];
  b.flat([c[3], c[2], c[1], c[0]], [0, -1, 0]);
  for (let i = 0; i < 4; i++) {
    const p = c[i];
    const q = c[(i + 1) % 4];
    const mid: V3 = [(p[0] + q[0]) / 2, 0, (p[2] + q[2]) / 2];
    const n = unit([(mid[0] / h) * 0.8944272, 0.4472136, (mid[2] / h) * 0.8944272]);
    b.flat([p, q, apex], n);
  }
  return b.finish();
}

function octahedron(): ParsedModel {
  const b = new Builder();
  for (const sx of [-1, 1]) {
    for (const sy of [-1, 1]) {
      for (const sz of [-1, 1]) {
        b.flat([[sx, 0, 0], [0, sy, 0], [0, 0, sz]], unit([sx, sy, sz]));
      }
    }
  }
  return b.finish();
}

const BUILD: Record<string, () => ParsedModel> = {
  cube: () => box(0.55, 0.55, 0.55),
  sphere,
  cylinder,
  cone,
  torus,
  pyramid,
  capsule,
  octahedron,
  plane: () => box(0.95, 0.004, 0.95),
};

const cache = new Map<string, ParsedModel>();

/** The shapes the 3D Object can mesh. */
export const MESHABLE_SHAPES: readonly string[] = Object.keys(BUILD);

/** Triangle mesh of a 3D Object shape in the shape's own units (see the top of this file), or null for a shape that cannot be meshed. Cached: the same object every time. */
export function primitiveMesh(shape: string): ParsedModel | null {
  const make = BUILD[shape];
  if (!make) return null;
  let m = cache.get(shape);
  if (!m) cache.set(shape, (m = make()));
  return m;
}
