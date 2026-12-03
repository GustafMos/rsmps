import { describe, expect, it } from 'vitest';
import { adjustOf, solveTrack, NO_ADJUST } from './camera-track';
import { buildGltf, gltfFileName } from './camera-track-gltf';
import { arcModel, colmapProject, SIZE } from './camera-track-testutil';
import { ARC_CAMERA_TXT, ARC_COLMAP } from './colmap-fixture';
import { parseCamerasTxt, quatToMat } from './colmap';
import type { V3 } from './gen-camera';

interface Glb {
  json: any;
  bin: Uint8Array;
}
function parseGlb(b: Uint8Array): Glb {
  const dv = new DataView(b.buffer, b.byteOffset, b.byteLength);
  expect(dv.getUint32(0, true)).toBe(0x46546c67);
  expect(dv.getUint32(4, true)).toBe(2);
  expect(dv.getUint32(8, true)).toBe(b.byteLength);
  const jl = dv.getUint32(12, true);
  expect(dv.getUint32(16, true)).toBe(0x4e4f534a);
  expect(jl % 4).toBe(0);
  const json = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + jl)));
  const bl = dv.getUint32(20 + jl, true);
  expect(dv.getUint32(24 + jl, true)).toBe(0x004e4942);
  expect(bl % 4).toBe(0);
  expect(28 + jl + bl).toBe(b.byteLength);
  return { json, bin: b.subarray(28 + jl, 28 + jl + bl) };
}
function accessor(g: Glb, i: number): Float32Array {
  const a = g.json.accessors[i];
  const v = g.json.bufferViews[a.bufferView];
  const comps = { SCALAR: 1, VEC3: 3, VEC4: 4 }[a.type as 'SCALAR'];
  const copy = g.bin.slice(v.byteOffset, v.byteOffset + a.count * comps * 4);
  return new Float32Array(copy.buffer);
}
/** glTF 2.0 rules: node matrix = T * R; the camera looks down its own -Z; projection with yfov and aspect; then the viewport. */
function gltfPixel(g: Glb, key: number, p: V3): [number, number] | null {
  const times = accessor(g, g.json.animations[0].samplers[0].input);
  expect(times.length).toBeGreaterThan(key);
  const T = accessor(g, g.json.animations[0].samplers[0].output === 1 ? 1 : 1);
  const Rq = accessor(g, 2);
  const [x, y, z, w] = [Rq[key * 4], Rq[key * 4 + 1], Rq[key * 4 + 2], Rq[key * 4 + 3]];
  const R = [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), 2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)];
  const d = [p[0] - T[key * 3], p[1] - T[key * 3 + 1], p[2] - T[key * 3 + 2]];
  // camera space = R^T d
  const c = [R[0] * d[0] + R[3] * d[1] + R[6] * d[2], R[1] * d[0] + R[4] * d[1] + R[7] * d[2], R[2] * d[0] + R[5] * d[1] + R[8] * d[2]];
  if (c[2] > -0.05) return null;
  const cam = g.json.cameras[g.json.nodes[0].camera].perspective;
  const th = Math.tan(cam.yfov / 2);
  const nx = c[0] / (-c[2] * th * cam.aspectRatio);
  const ny = c[1] / (-c[2] * th);
  return [((nx + 1) / 2) * SIZE.width, ((1 - ny) / 2) * SIZE.height];
}

describe('camera-track glb', () => {
  it('is a valid glTF 2.0 binary with the camera, the points and the floor origin', () => {
    const { model } = arcModel(24);
    const rec = solveTrack(model, { fps: 24, start: 0, end: 1, step: 1, sent: 24 }, Infinity);
    const g = parseGlb(buildGltf(rec, { fileName: 'shot.glb', clipName: 'beach.mp4', adjust: NO_ADJUST }));
    expect(g.json.asset.version).toBe('2.0');
    expect(g.json.nodes.map((n: { name: string }) => n.name)).toEqual(['Tracked camera', 'Tracked points', 'Floor origin']);
    expect(g.json.cameras[0].type).toBe('perspective');
    expect(g.json.cameras[0].perspective.aspectRatio).toBeCloseTo(SIZE.width / SIZE.height, 6);
    expect(g.json.meshes[0].name).toBe('Tracked points');
    expect(g.json.meshes[0].primitives[0].mode).toBe(0);
    expect(g.json.animations[0].samplers.every((s: { interpolation: string }) => s.interpolation === 'LINEAR')).toBe(true);
    expect(g.json.animations[0].channels.map((c: { target: { path: string } }) => c.target.path)).toEqual(['translation', 'rotation']);
    expect(g.json.asset.extras).toMatchObject({ fps: 24, fileName: 'shot.glb', clipName: 'beach.mp4', width: 640, height: 480 });
    expect(g.json.scenes[0].extras.fps).toBe(24);
    // one key per tracked frame, at clip seconds
    const times = accessor(g, 0);
    expect(times.length).toBe(24);
    expect(times[0]).toBe(0);
    expect(times[23]).toBeCloseTo(23 / 24, 5);
    expect(g.json.accessors[0].min[0]).toBe(0);
    // the rotations are unit quaternions and neighbours are on one side
    const q = accessor(g, 2);
    for (let i = 0; i < 24; i++) {
      expect(Math.hypot(q[i * 4], q[i * 4 + 1], q[i * 4 + 2], q[i * 4 + 3])).toBeCloseTo(1, 5);
      if (i) expect(q[i * 4] * q[i * 4 - 4] + q[i * 4 + 1] * q[i * 4 - 3] + q[i * 4 + 2] * q[i * 4 - 2] + q[i * 4 + 3] * q[i * 4 - 1]).toBeGreaterThan(0);
    }
  });

  it('keys start at the clip second the range starts at', () => {
    const { model } = arcModel(10);
    const rec = solveTrack(model, { fps: 25, start: 3, end: 5, step: 2, sent: 10 }, Infinity);
    const times = accessor(parseGlb(buildGltf(rec, { fileName: 'a.glb', adjust: NO_ADJUST })), 0);
    expect(times[0]).toBeCloseTo(3, 5);
    expect(times[1]).toBeCloseTo(3 + 2 / 25, 5);
  });

  it('puts the same pixels through the glTF camera as through the COLMAP camera (the mirror frame is converted correctly)', () => {
    const { model, camera } = arcModel(24);
    for (const adjust of [NO_ADJUST, adjustOf({ turn: 37, scale: 2.3, floorHeight: 0.4 })]) {
      const rec = solveTrack(model, { fps: 24, start: 0, end: 1, step: 1, sent: 24 }, Infinity);
      const g = parseGlb(buildGltf(rec, { fileName: 'a.glb', adjust }));
      const pts = accessor(g, g.json.meshes[0].primitives[0].attributes.POSITION);
      expect(pts.length / 3).toBe(model.points.length / 3);
      let compared = 0;
      let worst = 0;
      for (const key of [0, 5, 11, 17, 23]) {
        for (let i = 0; i < pts.length / 3; i++) {
          const want = colmapProject(model.images[key], camera, [model.points[i * 3], model.points[i * 3 + 1], model.points[i * 3 + 2]]);
          const got = gltfPixel(g, key, [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]]);
          if (!want || !got) continue; // behind one of the cameras (near planes differ with the scale)
          worst = Math.max(worst, Math.hypot(got![0] - want[0], got![1] - want[1]));
          compared++;
        }
      }
      expect(compared).toBeGreaterThan(1000);
      expect(worst).toBeLessThan(0.5);
    }
  });

  it('the same holds for the real COLMAP 4.2.1 cameras of the stage-0 arc', () => {
    const cam = parseCamerasTxt(ARC_CAMERA_TXT).get(1)!;
    const images = ARC_COLMAP.map(([name, qw, qx, qy, qz, tx, ty, tz]) => ({ name, q: [qw, qx, qy, qz] as [number, number, number, number], t: [tx, ty, tz] as [number, number, number], cameraId: 1 }));
    // points: a floor under the cameras in the direction the cameras say is down, plus scatter in front of the middle camera
    const pts: number[] = [];
    let s = 1;
    const rnd = () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296);
    const c0 = images[30];
    const R = quatToMat(c0.q);
    const C = [-(R[0] * c0.t[0] + R[3] * c0.t[1] + R[6] * c0.t[2]), -(R[1] * c0.t[0] + R[4] * c0.t[1] + R[7] * c0.t[2]), -(R[2] * c0.t[0] + R[5] * c0.t[1] + R[8] * c0.t[2])];
    for (let i = 0; i < 400; i++) {
      const fwd = rnd() * 4 + 1;
      const side = (rnd() - 0.5) * 4;
      // camera frame: x right, y down, z forward; the floor is 1.6 below the camera
      const cx = [side, 1.6 + (rnd() - 0.5) * 0.004, fwd];
      pts.push(R[0] * cx[0] + R[3] * cx[1] + R[6] * cx[2] + C[0], R[1] * cx[0] + R[4] * cx[1] + R[7] * cx[2] + C[1], R[2] * cx[0] + R[5] * cx[1] + R[8] * cx[2] + C[2]);
    }
    const model = { cameras: [{ id: 1, model: cam.model, width: cam.width, height: cam.height, params: cam.params }], images, points: pts, tracks: pts.map(() => 0), error: 0.3 };
    const rec = solveTrack(model, { fps: 30, start: 0, end: 2, step: 1, sent: images.length }, Infinity);
    const g = parseGlb(buildGltf(rec, { fileName: 'arc.glb', adjust: NO_ADJUST }));
    const gp = accessor(g, g.json.meshes[0].primitives[0].attributes.POSITION);
    let worst = 0;
    let compared = 0;
    for (const key of [0, 15, 30, 59]) {
      for (let i = 0; i < gp.length / 3; i++) {
        const want = colmapProject(images[key], { id: 1, model: cam.model, width: cam.width, height: cam.height, params: cam.params }, [pts[i * 3], pts[i * 3 + 1], pts[i * 3 + 2]]);
        const got = gltfPixel(g, key, [gp[i * 3], gp[i * 3 + 1], gp[i * 3 + 2]]);
        if (!want || !got) continue;
        worst = Math.max(worst, Math.hypot(got[0] - want[0], got[1] - want[1]));
        compared++;
      }
    }
    expect(compared).toBeGreaterThan(300);
    expect(worst).toBeLessThan(0.5);
  });

  it('forgetting the mirror would be wrong (guards the test itself)', () => {
    const { model, camera } = arcModel(24);
    const rec = solveTrack(model, { fps: 24, start: 0, end: 1, step: 1, sent: 24 }, Infinity);
    const g = parseGlb(buildGltf(rec, { fileName: 'a.glb', adjust: NO_ADJUST }));
    const pts = accessor(g, g.json.meshes[0].primitives[0].attributes.POSITION);
    let worst = 0;
    for (let i = 0; i < pts.length / 3; i++) {
      const want = colmapProject(model.images[11], camera, [model.points[i * 3], model.points[i * 3 + 1], model.points[i * 3 + 2]]);
      const got = gltfPixel(g, 11, [pts[i * 3], pts[i * 3 + 1], -pts[i * 3 + 2]]); // z not negated: the tool's points used as they are
      if (want && got) worst = Math.max(worst, Math.hypot(got[0] - want[0], got[1] - want[1]));
    }
    expect(worst).toBeGreaterThan(20);
  });

  it('names the file safely', () => {
    expect(gltfFileName('My shot / 1')).toBe('My-shot-1.glb');
    expect(gltfFileName('  ')).toBe('track-camera.glb');
  });
});
