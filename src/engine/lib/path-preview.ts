/** Seeing a 3D path (pure): a default 3/4 camera that frames it, and the maths that puts its points on the picture. */
import type { CameraValue, Vec3 } from '../types';
import { cameraBasis, orbitPosition } from './gen-camera';

/** A perspective camera, a third of the way round and looking down a little, that fits the whole path in view. */
export function frameCamera(pts: readonly Vec3[]): CameraValue {
  let lo: Vec3 = [Infinity, Infinity, Infinity];
  let hi: Vec3 = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) {
    lo = [Math.min(lo[0], p[0]), Math.min(lo[1], p[1]), Math.min(lo[2], p[2])];
    hi = [Math.max(hi[0], p[0]), Math.max(hi[1], p[1]), Math.max(hi[2], p[2])];
  }
  if (!pts.length) {
    lo = [-1, 0, -1];
    hi = [1, 0, 1];
  }
  const c: Vec3 = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const R = Math.max(0.5, ...pts.map((p) => Math.hypot(p[0] - c[0], p[1] - c[1], p[2] - c[2])));
  const fov = 40;
  const D = (R / Math.sin(((fov / 2) * Math.PI) / 180)) * 0.95;
  return { kind: 'camera', projection: 'perspective', fov, orthoSize: 2.8, position: orbitPosition(c, D, 28, 30), target: c, roll: 0, shift: [0, 0] };
}

/** Where scene points land on the picture: u right and v down, both 0..1 across the frame, plus the depth in front of the camera. */
export function projectPoints(pts: readonly Vec3[], cam: CameraValue, width: number, height: number): { uv: [number, number][]; depth: number[] } {
  const b = cameraBasis(cam);
  const short = Math.min(width, height);
  const tanH = Math.tan(((Math.min(170, Math.max(5, cam.fov)) / 2) * Math.PI) / 180);
  const ortho = cam.projection === 'orthographic';
  const uv: [number, number][] = [];
  const depth: number[] = [];
  for (const p of pts) {
    const d = [p[0] - b.position[0], p[1] - b.position[1], p[2] - b.position[2]];
    const x = d[0] * b.right[0] + d[1] * b.right[1] + d[2] * b.right[2];
    const y = d[0] * b.up[0] + d[1] * b.up[1] + d[2] * b.up[2];
    const z = d[0] * b.forward[0] + d[1] * b.forward[1] + d[2] * b.forward[2];
    const half = ortho ? Math.max(0.01, cam.orthoSize) / 2 : Math.max(0.05, z) * tanH; // scene units from the centre to the edge of the shorter side
    const sx = (x / half) * 0.5 * short + cam.shift[0] * short;
    const sy = (y / half) * 0.5 * short + cam.shift[1] * short;
    uv.push([0.5 + sx / width, 0.5 - sy / height]);
    depth.push(z);
  }
  return { uv, depth };
}
