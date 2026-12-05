import { orbitPosition } from './gen-camera';
import { DEFAULT_MATERIAL, type ParsedModel } from './gen-model';
import { renderModel, type LiveModel, type ModelRenderCtx, type ModelRenderParams } from './model-render';
import { trackMesh } from './track';
import type { CameraValue, ImageValue, TrackValue } from '../types';

/** The floor of the default 3D Object / the game graphs. */
export const FLOOR_Y = -1;

const DEFAULT_LOOK = { road: [0.13, 0.05, 0.3, 1], curbA: [1, 0.12, 0.6, 1], curbB: [0.1, 1, 0.9, 1], line: [1, 0.95, 0.55, 1], startLine: true };

/** The last few roads drawn (a road is a pure function of its settings; this only saves rebuilding it every frame and keeps one GPU buffer per road). */
const built = new Map<string, LiveModel>();

function liveFor(track: TrackValue): LiveModel {
  const look = track.look ?? DEFAULT_LOOK;
  const key = track.key ?? `${track.length}|${track.width}|${track.points.length}|${track.points[0]}|${JSON.stringify(look)}`;
  let b = built.get(key);
  if (b) {
    built.delete(key);
    built.set(key, b);
    return b;
  }
  const mesh = trackMesh(track, { road: look.road, curbA: look.curbA, curbB: look.curbB, line: look.line }, look.startLine, FLOOR_Y);
  const normals = new Float32Array(mesh.vertexCount * 3);
  for (let i = 0; i < mesh.vertexCount; i++) normals[i * 3 + 1] = 1;
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < mesh.vertexCount; i++) {
    for (let k = 0; k < 3; k++) {
      lo[k] = Math.min(lo[k], mesh.positions[i * 3 + k]);
      hi[k] = Math.max(hi[k], mesh.positions[i * 3 + k]);
    }
  }
  const model: ParsedModel = {
    positions: mesh.positions,
    normals,
    uvs: new Float32Array(mesh.vertexCount * 2),
    colors: mesh.colors,
    indices: mesh.indices,
    groups: [{ start: 0, count: mesh.indices.length, material: 0 }],
    materials: [{ ...DEFAULT_MATERIAL, doubleSided: true }],
    bounds: { min: [lo[0], lo[1], lo[2]], max: [hi[0], hi[1], hi[2]] },
    vertexCount: mesh.vertexCount,
    triangleCount: mesh.indices.length / 3,
    hasUVs: false,
    hasColors: true,
    notes: [],
  };
  b = { key: {}, model, prepare() {} };
  built.set(key, b);
  while (built.size > 6) built.delete(built.keys().next().value as string);
  return b;
}

/** Look down at the whole road from the front, a little tilted (the view when no camera is wired). */
export function overheadCamera(track: TrackValue, width: number, height: number): CameraValue {
  let x0 = Infinity, x1 = -Infinity, z0 = Infinity, z1 = -Infinity;
  for (const [x, z] of track.points) {
    x0 = Math.min(x0, x); x1 = Math.max(x1, x);
    z0 = Math.min(z0, z); z1 = Math.max(z1, z);
  }
  const cx = (x0 + x1) / 2;
  const cz = (z0 + z1) / 2;
  const aspect = width / Math.max(1, height);
  const tan = Math.tan((40 * Math.PI) / 360);
  const reachX = (x1 - x0) / 2 + track.width;
  const reachZ = (z1 - z0) / 2 + track.width;
  const dist = Math.max(reachX / (tan * aspect), (reachZ * 0.95) / tan) * 1.1;
  return { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 2, position: orbitPosition([cx, FLOOR_Y, cz], dist, 0, 62), target: [cx, FLOOR_Y, cz], roll: 0, shift: [0, 0] };
}

/** Draw the road as a picture, see-through where there is no road. No camera: the overhead view. */
export function drawTrack(ctx: ModelRenderCtx & { canvas: { width: number; height: number; unit?: number } }, track: TrackValue, camera: CameraValue | null): Promise<ImageValue> {
  const size = ctx.canvas;
  return drawLiveMesh(ctx, liveFor(track), camera ?? overheadCamera(track, size.width, size.height));
}

/** Draw a vertex-colored mesh unlit, from a camera, see-through where nothing is. */
export function drawLiveMesh(ctx: ModelRenderCtx & { canvas: { width: number; height: number; unit?: number } }, live: LiveModel, cam: CameraValue): Promise<ImageValue> {
  const size = ctx.canvas;
  const base: ModelRenderParams = {
    model: [],
    autoFit: false,
    posX: 0, posY: 0, posZ: 0,
    objectScale: 1,
    rotX: 0, rotY: 0, rotZ: 0,
    spinX: 0, spinY: 0, spinZ: 0,
    shading: 'unlit',
    colorMode: 'model',
    baseColor: [1, 1, 1, 1],
    nearestTexture: false,
    backFaces: true,
    wireframe: false,
    wireColor: [0, 0, 0, 0.6],
    cameraType: 'perspective',
    fov: 40, x: 0.5, y: 0.5, scale: 0.6,
    lightAzimuth: -35, lightElevation: 40, ambient: 1,
    specular: 0, gloss: 32,
    cel: false, celSteps: 3,
  };
  return renderModel(ctx, base, size, cam, null, null, null, false, live);
}
