/**
 * What Terrain to Mesh is shaded with: the wired Material (the land's own colours or the Colors picture multiply its colour), and, with
 * Crisp detail, a normal map made from the full height field, so crags stay sharp on a coarser mesh. With nothing to add it is
 * exactly `withPictureColor(null, picture)`, as before.
 */
import type { ImageValue, MaterialValue, NodeGpu, TerrainValue } from '../../types';
import { withPictureColor } from '../gen-material';
import type { Land } from './terrain-mesh';

const DETAIL_WGSL = /* wgsl */ `
fn h(uv: vec2f) -> f32 {
  let s = textureSampleLevel(src, smp, clamp(uv, vec2f(0.0), vec2f(1.0)), 0.0);
  return s.r + s.g;
}
/** Slope toward +x and toward +z (the far edge is v = 0) over the step d. */
fn slope(uv: vec2f, d: f32) -> vec2f {
  let dx = h(uv + vec2f(d, 0.0)) - h(uv - vec2f(d, 0.0));
  let dz = h(uv - vec2f(0.0, d)) - h(uv + vec2f(0.0, d));
  return vec2f(dx, dz) * u.rise / (2.0 * d);
}
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let coarse = slope(uv, u.meshStep);
  let fine = slope(uv, u.texel);
  // the tilt the mesh's own normal is missing, in the surface's tangent and bitangent
  let n = 1.0 / sqrt(1.0 + dot(coarse, coarse));
  let tilt = clamp((coarse - fine) * n, vec2f(-1.0), vec2f(1.0));
  return vec4f(tilt * 0.5 + 0.5, 1.0, 1.0);
}`;

interface Ctx {
  gpu: Pick<NodeGpu, 'pass'>;
}

export function withTerrainMaterial(ctx: Ctx, material: MaterialValue | null, picture: ImageValue | null, terrain: TerrainValue | null, land: Land, detail: number): MaterialValue | null {
  let detailMap: ImageValue | null = null;
  if (terrain) {
    const n = Math.min(2048, Math.max(4, Math.round(terrain.size)));
    detailMap = ctx.gpu.pass({
      label: 'terrain-detail-normal',
      size: { width: n, height: n, unit: 1 },
      textures: { src: { texture: terrain.texture } },
      uniforms: { texel: 1 / n, meshStep: 1 / detail, rise: land.height / land.width },
      wgsl: DETAIL_WGSL,
    });
  }
  if (!material && !detailMap) return withPictureColor(null, picture);
  const base = material ?? plainLand();
  return { ...base, maps: { ...base.maps, colorMap: base.maps.colorMap ?? picture, normalMap: base.maps.normalMap ?? detailMap } };
}

/** A matte material that changes nothing by itself: the mesh's colours show as they are. */
function plainLand(): MaterialValue {
  const m = withPictureColor(null, {} as ImageValue)!;
  return { ...m, pictureOnly: undefined, flags: { ...m.flags, triplanar: false }, maps: { ...m.maps, colorMap: null } };
}
