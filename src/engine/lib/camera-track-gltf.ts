/**
 * Track Camera -> Blender: a glTF 2.0 binary (.glb) written by hand (no dependency). Pure; tested in camera-track-gltf.test.ts, which projects
 * the exported points through the exported camera and through the original COLMAP camera and compares the pixels.
 *
 * WHAT IS IN THE FILE
 *   node "Tracked camera"   a perspective camera (yfov, aspectRatio of the clip) animated by translation + rotation, one LINEAR key per placed
 *                           frame at its CLIP time in seconds (so a clip that starts at 3 s has its first key at 3 s)
 *   node "Tracked points"   a mesh of mode POINTS (one vertex per sparse point; Blender shows them as vertices)
 *   node "Floor origin"     an empty at the origin of the floor (y = 0)
 *   extras                  fps, frame size, file and clip names, what was adjusted (in `asset.extras` and `scenes[0].extras`)
 *
 * HANDEDNESS. The tool's frame is a MIRROR of right-handed: right x up = forward (a camera looks along +z, `cameraBasis` in gen-camera.ts, with
 * the default camera on -z) while glTF is right-handed, y up, and a camera looks down its own -Z. The conversion is the mirror S = diag(1, 1, -1)
 * applied to every point and every direction, then the camera's local axes are  X = S right,  Y = S up,  Z = -S forward  (the camera looks down
 * -Z). With right x up = forward in the tool, X x Y = Z holds in glTF, so the rotation matrix [X Y Z] is a proper rotation (det +1).
 * Nothing else moves: x and y of every point are what they were, z changes sign. Lens shift and radial distortion have no glTF place: the
 * file's camera is the plain pinhole (COLMAP does not move the principal point, so the shift is 0 for a normal solve; it is reported in extras).
 */
import { matToQuat, quatToMat } from './colmap';
import { adjustDir, adjustPoint, type Adjust, type TrackRecord } from './camera-track';
import type { V3 } from './gen-camera';
import type { Mat3 } from './splat-cloud';

export interface GltfOptions {
  /** The name of the file being written (kept in the extras). */
  fileName: string;
  /** The name of the clip, when known. */
  clipName?: string;
  adjust: Adjust;
}

/** glTF world of a tool-frame point. */
export const toGltf = (p: V3): V3 => [p[0], p[1], -p[2]];

/** The rotation of the glTF camera node (x, y, z, w) from the tool frame's right / up / forward axes. */
export function gltfCameraQuat(right: V3, up: V3, forward: V3): [number, number, number, number] {
  const X = toGltf(right);
  const Y = toGltf(up);
  const Z = toGltf([-forward[0], -forward[1], -forward[2]]);
  const m: Mat3 = [X[0], Y[0], Z[0], X[1], Y[1], Z[1], X[2], Y[2], Z[2]];
  const [w, x, y, z] = matToQuat(m);
  return [x, y, z, w];
}

const pad4 = (n: number) => (n + 3) & ~3;

export function buildGltf(rec: TrackRecord, o: GltfOptions): Uint8Array {
  const a = o.adjust;
  const keys = rec.path.keys;
  if (!keys.length) throw new Error('There is no tracked camera to save.');
  const n = keys.length;
  const times = new Float32Array(n);
  const trans = new Float32Array(n * 3);
  const rots = new Float32Array(n * 4);
  let last: number[] | null = null;
  keys.forEach((k, i) => {
    const R = quatToMat(k.q);
    const right = adjustDir(a, [R[0], R[3], R[6]]);
    const up = adjustDir(a, [R[1], R[4], R[7]]);
    const fwd = adjustDir(a, [R[2], R[5], R[8]]);
    let q = gltfCameraQuat(right, up, fwd) as number[];
    // keep neighbours on the same side so a slerp never takes the long way round
    if (last && last[0] * q[0] + last[1] * q[1] + last[2] * q[2] + last[3] * q[3] < 0) q = q.map((v) => -v);
    last = q;
    times[i] = k.seconds;
    trans.set(toGltf(adjustPoint(a, k.position)), i * 3);
    rots.set(q, i * 4);
  });
  const np = Math.floor(rec.points.length / 3);
  const pos = new Float32Array(np * 3);
  const lo: V3 = [Infinity, Infinity, Infinity];
  const hi: V3 = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < np; i++) {
    const p = toGltf(adjustPoint(a, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]));
    pos.set(p, i * 3);
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], p[k]);
      hi[k] = Math.max(hi[k], p[k]);
    }
  }
  const minmax = (arr: Float32Array, comps: number) => {
    const mn = new Array(comps).fill(Infinity);
    const mx = new Array(comps).fill(-Infinity);
    for (let i = 0; i < arr.length; i++) {
      mn[i % comps] = Math.min(mn[i % comps], arr[i]);
      mx[i % comps] = Math.max(mx[i % comps], arr[i]);
    }
    return { min: mn, max: mx };
  };

  // buffer: times, translations, rotations, points (all float32, so every part is 4-byte aligned)
  const parts = [times, trans, rots, pos];
  const buffer = new Uint8Array(parts.reduce((s, p) => s + p.byteLength, 0));
  const views: { byteOffset: number; byteLength: number }[] = [];
  let off = 0;
  for (const p of parts) {
    buffer.set(new Uint8Array(p.buffer, p.byteOffset, p.byteLength), off);
    views.push({ byteOffset: off, byteLength: p.byteLength });
    off += p.byteLength;
  }
  const short = Math.min(rec.path.width, rec.path.height);
  const f = short / 2 / Math.tan((rec.path.fov * Math.PI) / 360);
  const yfov = 2 * Math.atan(rec.path.height / 2 / f);
  const extras = {
    generator: 'RSMPS Track Camera',
    fileName: o.fileName,
    ...(o.clipName ? { clipName: o.clipName } : {}),
    fps: rec.fps,
    width: rec.path.width,
    height: rec.path.height,
    firstFrameSeconds: keys[0].seconds,
    framesTracked: rec.tracked,
    framesAsked: rec.sent,
    lensShift: rec.path.shift,
    radialDistortion: rec.k,
    adjust: { floorHeight: a.floorHeight, turn: a.turn, scale: a.scale },
    handedness: 'The tool frame is a mirror of right-handed; z was negated to make this file right-handed, y up.',
  };
  const accessor = (view: number, count: number, type: string, extra: Record<string, unknown> = {}) => ({ bufferView: view, componentType: 5126, count, type, ...extra });
  const json = {
    asset: { version: '2.0', generator: 'RSMPS Track Camera', extras },
    scene: 0,
    scenes: [{ name: 'Track Camera', nodes: [0, 1, 2], extras }],
    nodes: [
      { name: 'Tracked camera', camera: 0, translation: Array.from(trans.subarray(0, 3)), rotation: Array.from(rots.subarray(0, 4)) },
      { name: 'Tracked points', mesh: 0 },
      { name: 'Floor origin', translation: [0, 0, 0] },
    ],
    cameras: [{ name: 'Tracked camera', type: 'perspective', perspective: { yfov, aspectRatio: rec.path.width / rec.path.height, znear: 0.02, zfar: 2000 } }],
    meshes: [{ name: 'Tracked points', primitives: [{ attributes: { POSITION: 3 }, mode: 0 }] }],
    animations: [
      {
        name: 'Tracked camera',
        samplers: [
          { input: 0, output: 1, interpolation: 'LINEAR' },
          { input: 0, output: 2, interpolation: 'LINEAR' },
        ],
        channels: [
          { sampler: 0, target: { node: 0, path: 'translation' } },
          { sampler: 1, target: { node: 0, path: 'rotation' } },
        ],
      },
    ],
    buffers: [{ byteLength: buffer.byteLength }],
    bufferViews: views.map((v) => ({ buffer: 0, ...v })),
    accessors: [
      accessor(0, n, 'SCALAR', minmax(times, 1)),
      accessor(1, n, 'VEC3'),
      accessor(2, n, 'VEC4'),
      accessor(3, np, 'VEC3', np ? { min: lo, max: hi } : {}),
    ],
  };
  if (!np) {
    // a mesh without points would be invalid: leave it out
    json.nodes.splice(1, 1);
    json.meshes = [];
    json.scenes[0].nodes = [0, 1];
    json.accessors.pop();
    json.bufferViews.pop();
    json.buffers[0].byteLength -= pos.byteLength;
  }
  const enc = new TextEncoder();
  const jsonBytes = enc.encode(JSON.stringify(json));
  const jsonLen = pad4(jsonBytes.length);
  const binLen = pad4(json.buffers[0].byteLength);
  const total = 12 + 8 + jsonLen + 8 + binLen;
  const out = new Uint8Array(total);
  const dv = new DataView(out.buffer);
  dv.setUint32(0, 0x46546c67, true); // 'glTF'
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // 'JSON'
  out.set(jsonBytes, 20);
  out.fill(0x20, 20 + jsonBytes.length, 20 + jsonLen); // spaces pad the JSON
  const b = 20 + jsonLen;
  dv.setUint32(b, binLen, true);
  dv.setUint32(b + 4, 0x004e4942, true); // 'BIN\0'
  out.set(buffer.subarray(0, json.buffers[0].byteLength), b + 8);
  return out;
}

/** The file name for a node: letters, digits, dots, dashes. */
export function gltfFileName(label: string): string {
  const stem = label.trim().replace(/[^\p{L}\p{N}._-]+/gu, '-').replace(/^-+|-+$/g, '');
  return `${stem || 'track-camera'}.glb`;
}
