/** Reading the 3D Model wire for the cloth nodes: a character's body, and the shapes a sheet can fall on. */
import type { ModelBody, ModelPart, ModelValue } from '../../types';
import type { ClothCollider, V3 } from './types';

/** The body of the first part that has one (a 3D Character's 3D Model). */
export function bodyOf(m: ModelValue | null | undefined): ModelBody | null {
  if (!m || m.kind !== 'model') return null;
  for (const p of m.parts) if (p.body) return p.body;
  return null;
}

const round = new WeakMap<object, boolean>();

/** Is this mesh clearly a ball? Every vertex (a sample of them) lies about as far from the centre as the box is wide, and the box is a cube. A cube's corners are 1.7 times too far. */
function isRound(part: ModelPart, half: V3): boolean {
  const mesh = part.mesh;
  if (mesh.liveKey) return false; // a mesh that changes every frame is not examined every frame
  const hit = round.get(mesh);
  if (hit !== undefined) return hit;
  const m = Math.max(half[0], half[1], half[2]);
  let ok = m > 0 && Math.min(half[0], half[1], half[2]) > 0.88 * m;
  if (ok) {
    const { min, max } = mesh.bounds;
    const c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    const n = mesh.vertexCount, step = Math.max(1, Math.floor(n / 3000));
    const hx = (max[0] - min[0]) / 2, hy = (max[1] - min[1]) / 2, hz = (max[2] - min[2]) / 2;
    const hm = Math.max(hx, hy, hz);
    for (let v = 0; v < n && ok; v += step) {
      const d = Math.hypot(mesh.positions[v * 3] - c[0], mesh.positions[v * 3 + 1] - c[1], mesh.positions[v * 3 + 2] - c[2]);
      if (d > hm * 1.08) ok = false;
    }
  }
  round.set(mesh, ok);
  return ok;
}

/** Quaternion [x, y, z, w] of the rotation whose columns are the unit vectors x, y, z. */
function quatOf(x: V3, y: V3, z: V3): [number, number, number, number] {
  const m00 = x[0], m10 = x[1], m20 = x[2], m01 = y[0], m11 = y[1], m21 = y[2], m02 = z[0], m12 = z[1], m22 = z[2];
  const tr = m00 + m11 + m22;
  let q: [number, number, number, number];
  if (tr > 0) {
    const s = Math.sqrt(tr + 1) * 2;
    q = [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s];
  } else if (m00 > m11 && m00 > m22) {
    const s = Math.sqrt(1 + m00 - m11 - m22) * 2;
    q = [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s];
  } else if (m11 > m22) {
    const s = Math.sqrt(1 + m11 - m00 - m22) * 2;
    q = [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s];
  } else {
    const s = Math.sqrt(1 + m22 - m00 - m11) * 2;
    q = [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
  }
  const l = Math.hypot(q[0], q[1], q[2], q[3]) || 1;
  return [q[0] / l, q[1] / l, q[2] / l, q[3] / l];
}

export interface Obstacles {
  /** The shapes the cloth cannot enter, ground not included. */
  colliders: ClothCollider[];
  /** Box of everything in scene units (min y is the ground the things stand on). */
  min: V3;
  max: V3;
}

/**
 * The shapes a sheet falls on, from the wired parts: a part with a character body gives its capsules; a clearly round part (a ball) a
 * sphere; any other part a box fitted to its bounds under its placement matrix (so it stays right when turned or scaled).
 */
export function obstaclesOf(parts: readonly ModelPart[], max = 23): Obstacles {
  const colliders: ClothCollider[] = [];
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  const grow = (p: V3) => {
    for (let c = 0; c < 3; c++) {
      if (p[c] < lo[c]) lo[c] = p[c];
      if (p[c] > hi[c]) hi[c] = p[c];
    }
  };
  for (const part of parts) {
    if (part.matrix.length !== 16) continue;
    if (part.body) {
      for (const c of part.body.capsules) {
        if (colliders.length < max) colliders.push({ kind: 'capsule', a: c.a, b: c.b, radius: c.radius });
        for (const e of [c.a, c.b]) {
          grow([e[0] - c.radius, e[1] - c.radius, e[2] - c.radius]);
          grow([e[0] + c.radius, e[1] + c.radius, e[2] + c.radius]);
        }
      }
      continue;
    }
    if (part.mesh.triangleCount <= 0) continue;
    const m = part.matrix;
    const { min, max: mx } = part.mesh.bounds;
    const ax: V3 = [m[0], m[1], m[2]], ay: V3 = [m[4], m[5], m[6]], az: V3 = [m[8], m[9], m[10]];
    const sx = Math.hypot(...ax) || 1, sy = Math.hypot(...ay) || 1, sz = Math.hypot(...az) || 1;
    const half: V3 = [((mx[0] - min[0]) / 2) * sx, ((mx[1] - min[1]) / 2) * sy, ((mx[2] - min[2]) / 2) * sz];
    const bc: V3 = [(min[0] + mx[0]) / 2, (min[1] + mx[1]) / 2, (min[2] + mx[2]) / 2];
    const centre: V3 = [m[0] * bc[0] + m[4] * bc[1] + m[8] * bc[2] + m[12], m[1] * bc[0] + m[5] * bc[1] + m[9] * bc[2] + m[13], m[2] * bc[0] + m[6] * bc[1] + m[10] * bc[2] + m[14]];
    // the world box of the eight corners, for the ground and the height of the stack
    for (const cx of [-1, 1]) for (const cy of [-1, 1]) for (const cz of [-1, 1]) {
      const l: V3 = [bc[0] + cx * ((mx[0] - min[0]) / 2), bc[1] + cy * ((mx[1] - min[1]) / 2), bc[2] + cz * ((mx[2] - min[2]) / 2)];
      grow([m[0] * l[0] + m[4] * l[1] + m[8] * l[2] + m[12], m[1] * l[0] + m[5] * l[1] + m[9] * l[2] + m[13], m[2] * l[0] + m[6] * l[1] + m[10] * l[2] + m[14]]);
    }
    if (colliders.length >= max) continue;
    const localHalf: V3 = [(mx[0] - min[0]) / 2, (mx[1] - min[1]) / 2, (mx[2] - min[2]) / 2];
    if (isRound(part, localHalf) && Math.abs(sx - sy) < 0.05 * sx && Math.abs(sx - sz) < 0.05 * sx) {
      colliders.push({ kind: 'sphere', center: centre, radius: Math.max(...half) });
    } else {
      colliders.push({ kind: 'box', center: centre, half, rot: quatOf([ax[0] / sx, ax[1] / sx, ax[2] / sx], [ay[0] / sy, ay[1] / sy, ay[2] / sy], [az[0] / sz, az[1] / sz, az[2] / sz]) });
    }
  }
  if (!Number.isFinite(lo[0])) return { colliders, min: [0, 0, 0], max: [0, 0, 0] };
  return { colliders, min: lo as unknown as V3, max: hi as unknown as V3 };
}
