import { DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import type { LiveModel } from './model-render';
import { hsv, shapeTriangles } from './pickups';
import { FLOOR_Y } from './track-draw';

/** One GPU buffer per (shape, count): the shape of the mesh never changes, only where its points are and their colors. */
const keys = new Map<string, object>();
function keyFor(id: string): object {
  let k = keys.get(id);
  if (!k) {
    k = {};
    keys.set(id, k);
    while (keys.size > 8) keys.delete(keys.keys().next().value as string);
  }
  return k;
}

export interface PickupLook {
  shape: string;
  size: number;
  rainbow: boolean;
  color: number[];
  seconds: number;
  spots: [number, number][];
  /** Per pickup: seconds since it was taken (or -1 when it is there). The pickup shrinks away, and grows back in. */
  takenAgo: number[];
  /** How long a taken one stays away (0 = for good). */
  comesBack: number;
}

const LIGHT = [-0.4, 0.8, 0.45];

/** The pickups as one flat-shaded, vertex-colored mesh in the world, floating and spinning. Taken ones are shrunk to nothing. */
export function pickupsModel(look: PickupLook): LiveModel {
  const tris = shapeTriangles(look.shape);
  const n = look.spots.length;
  const vc = Math.max(1, n * tris.length * 3);
  const positions = new Float32Array(vc * 3);
  const normals = new Float32Array(vc * 3);
  const colors = new Uint8Array(vc * 4);
  const indices = new Uint32Array(vc);
  for (let i = 0; i < vc; i++) indices[i] = i;
  const model: ParsedModel = {
    positions,
    normals,
    uvs: new Float32Array(vc * 2),
    colors,
    indices,
    groups: [{ start: 0, count: vc, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, doubleSided: true }],
    bounds: { min: [-1e3, -1e3, -1e3], max: [1e3, 1e3, 1e3] },
    vertexCount: vc,
    triangleCount: vc / 3,
    hasUVs: false,
    hasColors: true,
    notes: [],
    liveColors: true,
  };
  const ll = Math.hypot(LIGHT[0], LIGHT[1], LIGHT[2]);
  let v = 0;
  for (let i = 0; i < n; i++) {
    const t = look.seconds;
    const hue = look.rainbow ? (i / Math.max(1, n) + t * 0.3) % 1 : 0;
    const base = look.rainbow ? hsv(hue, 0.85, 1) : [look.color[0], look.color[1], look.color[2]];
    const ago = look.takenAgo[i];
    // taken: shrink away in 0.25 s; coming back: grow in over the last 0.5 s of the wait
    let grow = 1;
    if (ago >= 0) {
      grow = Math.max(0, 1 - ago / 0.25);
      if (look.comesBack > 0 && ago > look.comesBack - 0.5) grow = Math.max(grow, (ago - (look.comesBack - 0.5)) / 0.5);
    }
    const sc = look.size * 0.5 * grow;
    const spin = t * 2.2 + i * 1.7;
    const cs = Math.cos(spin);
    const sn = Math.sin(spin);
    // hovers just above the road, about car height, with a gentle bob
    const y = FLOOR_Y + 0.15 + look.size * 0.3 + Math.sin(t * 2.4 + i * 0.9) * 0.08;
    const tilt = look.shape === 'ring' ? 1 : 0; // a ring stands up and spins like a coin
    for (const tri of tris) {
      const pts = tri.map(([px, py, pz]) => {
        // spin about the vertical axis; a star and a ring stand facing sideways
        let x = px, yy = py, z = pz;
        if (tilt) { const ty = yy; yy = z; z = -ty; }
        const rx = x * cs + z * sn;
        const rz = -x * sn + z * cs;
        return [look.spots[i][0] + rx * sc, y + yy * sc, look.spots[i][1] + rz * sc] as [number, number, number];
      });
      const e1 = [pts[1][0] - pts[0][0], pts[1][1] - pts[0][1], pts[1][2] - pts[0][2]];
      const e2 = [pts[2][0] - pts[0][0], pts[2][1] - pts[0][1], pts[2][2] - pts[0][2]];
      let nx = e1[1] * e2[2] - e1[2] * e2[1];
      let ny = e1[2] * e2[0] - e1[0] * e2[2];
      let nz = e1[0] * e2[1] - e1[1] * e2[0];
      const nl = Math.hypot(nx, ny, nz) || 1;
      nx /= nl; ny /= nl; nz /= nl;
      const lit = Math.abs((nx * LIGHT[0] + ny * LIGHT[1] + nz * LIGHT[2]) / ll);
      const shade = 0.72 + 0.5 * lit;
      const rgb = base.map((c) => Math.round(Math.min(1, c * shade + 0.08) * 255));
      for (const pt of pts) {
        positions.set(pt, v * 3);
        normals.set([nx, ny, nz], v * 3);
        colors.set([rgb[0], rgb[1], rgb[2], 255], v * 4);
        v++;
      }
    }
  }
  return { key: keyFor(`${look.shape}|${n}`), model, prepare() {} };
}
