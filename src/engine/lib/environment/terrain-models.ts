/**
 * 3D models standing in Terrain 3D's raymarched land. The land is not made of triangles, so a normal depth test is not possible.
 * Instead the models are drawn twice with the camera the land is drawn with (lib/model-render.ts), and the pictures are compared:
 *   1. the models alone;
 *   2. the models together with a stand-in mesh of the land (lib/environment/terrain-mesh.ts) painted pure magenta, unlit.
 * Where the second picture shows magenta, the land is in front of the model there, so the model is hidden; where it shows the model's
 * own colour, the model is in front. A last pass lays the visible part of the models over the land picture. The stand-in is lowered a
 * hair so the feet of the models, which stand on the real surface, are not cut off.
 * LIMITS: the models cast no shadow on the land and the land casts none on them (they are lit by the sun's direction only); haze does not
 * fade them.
 */
import type { CameraValue, ImageValue, ModelPart, NodeGpu } from '../../types';
import { renderModelParts, type ModelRenderCtx, type PartsDrawParams } from '../model-render';
import { buildTerrainMesh, IDENTITY_4, landOf, readTerrainGrid, type HeightGrid, type Land } from './terrain-mesh';

const MARKER: [number, number, number, number] = [1, 0, 1, 1];

const COMPOSE_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let t = textureSampleLevel(landTex, smp, uv, 0.0);
  let m = textureSampleLevel(modelsTex, smp, uv, 0.0);
  if (m.a < 0.002) { return t; }
  let o = textureSampleLevel(withLandTex, smp, uv, 0.0);
  let c = m.rgb / m.a;
  let mk = vec3f(1.0, 0.0, 1.0);
  var s = m.a;
  if (o.a > 0.99) {
    let d = c - mk;
    let dd = dot(d, d);
    // o = s * c + (1 - s) * magenta: how much of the pixel is the model
    if (dd > 0.02) { s = clamp(dot(o.rgb - mk, d) / dd, 0.0, m.a); }
  }
  return vec4f(c * s + t.rgb * (1.0 - s), s + t.a * (1.0 - s));
}`;

export interface ModelsInLandOptions {
  /** The parts to stand in the land (already placed in scene space). */
  parts: readonly ModelPart[];
  /** The land picture (what Terrain 3D drew). */
  land: ImageValue;
  /** How the land is placed (Terrain 3D's Width, Height, Move X / Y / Z). */
  place: { width: number; height: number; moveX: number; moveY: number; moveZ: number };
  /** The terrain, as Terrain 3D reads it. */
  terrain: { texture: GPUTexture; size: number };
  camera: CameraValue;
  size: { width: number; height: number; unit?: number };
  /** Level of the water (scene y) when the land is flooded: models under it are hidden. */
  waterLevel?: number | null;
  light: { lightAzimuth: number; lightElevation: number; ambient: number };
  /** Squares per side of the stand-in land. */
  detail: number;
  /** Reads the land's heights as a grid of this many points per side (the node passes a cached reader). Default: read now. */
  readGrid?: (points: number) => Promise<HeightGrid>;
}

/** Lays `parts` over a Terrain 3D picture, hidden where the land is in front. Returns the new picture (the land picture is not changed). */
export async function drawModelsInLand(ctx: ModelRenderCtx, o: ModelsInLandOptions): Promise<ImageValue> {
  const parts = o.parts.filter((q) => q.mesh.triangleCount > 0 || q.light); // lamps light what stands on the land
  if (!parts.some((q) => q.mesh.triangleCount > 0)) return o.land;
  const gpu: NodeGpu = ctx.gpu;
  const land: Land = landOf(o.place);
  const detail = Math.max(16, Math.min(o.detail, o.terrain.size - 1));
  const grid = await (o.readGrid ? o.readGrid(detail + 1) : readTerrainGrid(gpu, o.terrain, detail + 1));
  // a hair lower than the real surface, more where the land is steep (the stand-in is coarser than the raymarched land)
  const sink = Math.max(land.height * 0.004, (land.width / detail) * 0.35);
  const mesh = buildTerrainMesh(grid, land, { detail, look: 'natural', picture: true, floor: o.waterLevel ?? undefined, sink });
  const occluder: ModelPart = { mesh, matrix: IDENTITY_4, shading: 'unlit', tint: { mode: 'override', color: MARKER } };
  const draw: PartsDrawParams = {
    lightAzimuth: o.light.lightAzimuth,
    lightElevation: o.light.lightElevation,
    ambient: o.light.ambient,
    specular: 0.1,
    gloss: 16,
    cel: false,
    celSteps: 3,
    cameraType: 'perspective',
    fov: 30,
    x: 0.5,
    y: 0.5,
    scale: 1,
  };
  const alone = await renderModelParts(ctx, draw, o.size, o.camera, parts);
  const withLand = await renderModelParts(ctx, draw, o.size, o.camera, [...parts, occluder]);
  const out = gpu.pass({
    label: 'terrain-models compose',
    size: { width: o.size.width, height: o.size.height, unit: o.size.unit ?? 1 },
    textures: { landTex: o.land, modelsTex: alone, withLandTex: withLand },
    wgsl: COMPOSE_WGSL,
  });
  gpu.recycle(alone);
  gpu.recycle(withLand);
  return out;
}
