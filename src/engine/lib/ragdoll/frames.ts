/**
 * Coordinate frames of a ragdoll. A rig lives in glTF space (right-handed, +y up, a front-facing character looks toward +z).
 * The picture, the Solid and the physics live in scene space, where the engine mirrors z and places the character like this
 * (the very same maths as the Solid output of the 3D Character node):
 *
 *     scene = pos + scale * R * (F p - centre)        F = flip z,  R = the character's own turn (row-major 3x3)
 *
 * Rotations go through the same map: a rotation Q of glTF space is `R * F Q F` in scene space (turning about z stays, turning
 * about x or y reverses). So a front-facing character looks toward -z in the scene, toward the camera, and its LEFT is +x.
 */
import { qConj, qFromAxes, qMul, type V3 } from '../character-retarget';
import type { Quat } from '../character-skin';

export interface Placement {
  /** Where the middle of the file's box ends up. */
  pos: V3;
  /** Row-major 3x3, as `spunRotation` gives it. */
  R: number[];
  scale: number;
  /** The middle of the file's box (engine space, z already mirrored). */
  centre: V3;
}

export interface Frames {
  point(p: V3): V3;
  /** A direction (no move, no scale). */
  dir(v: V3): V3;
  quat(q: Quat): Quat;
  unpoint(p: V3): V3;
  unquat(q: Quat): Quat;
  /** The rotation of R alone (scene). */
  qR: Quat;
}

const qF = (q: Quat): Quat => [-q[0], -q[1], q[2], q[3]];

export function framesOf(pl: Placement): Frames {
  const R = pl.R;
  const col = (j: number): V3 => [R[j], R[3 + j], R[6 + j]];
  const qR = qFromAxes(col(0), col(1), col(2));
  const mulR = (v: V3): V3 => [R[0] * v[0] + R[1] * v[1] + R[2] * v[2], R[3] * v[0] + R[4] * v[1] + R[5] * v[2], R[6] * v[0] + R[7] * v[1] + R[8] * v[2]];
  const mulRt = (v: V3): V3 => [R[0] * v[0] + R[3] * v[1] + R[6] * v[2], R[1] * v[0] + R[4] * v[1] + R[7] * v[2], R[2] * v[0] + R[5] * v[1] + R[8] * v[2]];
  const { pos, centre: c, scale: s } = pl;
  return {
    qR,
    point: (p) => {
      const q = mulR([p[0] - c[0], p[1] - c[1], -p[2] - c[2]]);
      return [pos[0] + s * q[0], pos[1] + s * q[1], pos[2] + s * q[2]];
    },
    dir: (v) => mulR([v[0], v[1], -v[2]]),
    quat: (q) => qMul(qR, qF(q)),
    unpoint: (p) => {
      const f = mulRt([(p[0] - pos[0]) / s, (p[1] - pos[1]) / s, (p[2] - pos[2]) / s]);
      return [f[0] + c[0], f[1] + c[1], -(f[2] + c[2])];
    },
    unquat: (q) => qF(qMul(qConj(qR), q)),
  };
}

