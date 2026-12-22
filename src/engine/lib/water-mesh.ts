/**
 * The water of the Water Surface node as a real mesh (its `3D Model` output): the same waves (lib/water.ts `waveAt`) on a grid that is fine
 * near a focus point and coarse at the rim, so a 3D Scene draws it, mirrors the sky and the models in it and lets it hide what is under it.
 * Triangles and uvs never change; positions, normals and colours are new arrays each frame (the part's `liveKey`).
 */
import type { ModelMaterial, ParsedModel } from './gen-model';
import { waveAt, type Rgb, type WaveParams } from './water';
import type { MaterialValue, ModelPart, SeaDetail } from '../types';

/** Cells along one side: 240 x 240 x 2 = 115200 triangles. */
export const SEA_CELLS = 240;
/** How even the spacing is: the finest cells are this share of an even grid's. */
const FINE = 0.22;

export interface SeaOptions {
  level: number;
  waves: WaveParams;
  phase: number;
  /** The square it covers: middle and half side. */
  center: [number, number];
  half: number;
  /** Where the triangles are smallest (scene x, z). */
  focus: [number, number];
  /** Where it is seen from (scene units): far water gives up its own colour to what it mirrors. */
  eye?: readonly [number, number, number];
  deep: Rgb;
  shallow: Rgb;
  sky: { top: Rgb; horizon: Rgb };
  clarity: number;
  foam: number;
  liveKey: string;
  /** Fine ripples drawn as normals, 0..1 (left out = none). */
  ripples?: number;
  speed?: number;
  free?: boolean;
}

/** The ripples of a sea with these waves: a sixth of the wave length (kept between 4 cm and half a unit), moving faster as shorter waves do. */
export function seaDetail(o: Pick<SeaOptions, 'ripples' | 'speed' | 'free' | 'waves' | 'phase'>): SeaDetail {
  const size = Math.min(0.5, Math.max(0.04, o.waves.size * 0.16));
  const cycles = (o.speed ?? 0) * Math.sqrt(o.waves.size / size);
  return { ripples: o.ripples ?? 0, size, windDeg: o.waves.windDeg, phase: o.phase, cycles: o.free || !cycles ? cycles : Math.max(1, Math.round(cycles)), ...(o.free ? { free: true } : {}) };
}

/** The places of the grid lines along one axis: from `lo` to `hi`, closest together at `focus`. */
export function seaAxis(lo: number, hi: number, focus: number, cells = SEA_CELLS): Float64Array {
  const f = Math.min(hi, Math.max(lo, focus));
  const out = new Float64Array(cells + 1);
  // the two sides share the cells by their length, so the spacing is the same on both at the focus
  const split = Math.min(cells - 8, Math.max(8, Math.round((cells * (f - lo)) / (hi - lo))));
  const g = (s: number) => FINE * s + (1 - FINE) * s * s * s;
  for (let i = 0; i <= cells; i++) out[i] = i < split ? f - (f - lo) * g((split - i) / split) : f + (hi - f) * g((i - split) / (cells - split));
  return out;
}

let topology: { indices: Uint32Array; uvs: Float32Array } | null = null;
function grid(): { indices: Uint32Array; uvs: Float32Array } {
  if (topology) return topology;
  const n = SEA_CELLS + 1;
  const indices = new Uint32Array(SEA_CELLS * SEA_CELLS * 6);
  const uvs = new Float32Array(n * n * 2);
  let t = 0;
  // vertex = x line * n + z line (the front of a triangle then looks up, as in lib/cloth/mesh.ts)
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      uvs[(j * n + i) * 2] = j / SEA_CELLS;
      uvs[(j * n + i) * 2 + 1] = 1 - i / SEA_CELLS;
      if (i < SEA_CELLS && j < SEA_CELLS) {
        const a = j * n + i, b = a + 1, c = a + n, d = c + 1;
        indices[t++] = a; indices[t++] = c; indices[t++] = b;
        indices[t++] = b; indices[t++] = c; indices[t++] = d;
      }
    }
  }
  return (topology = { indices, uvs });
}

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** The mesh of one frame. */
export function seaMesh(o: SeaOptions): ParsedModel {
  const n = SEA_CELLS + 1;
  const xs = seaAxis(o.center[0] - o.half, o.center[0] + o.half, o.focus[0]);
  const zs = seaAxis(o.center[1] - o.half, o.center[1] + o.half, o.focus[1]);
  const gap = (a: Float64Array, i: number) => (a[Math.min(SEA_CELLS, i + 1)] - a[Math.max(0, i - 1)]) / (i > 0 && i < SEA_CELLS ? 2 : 1);
  const positions = new Float32Array(n * n * 3);
  const normals = new Float32Array(n * n * 3);
  const colors = new Uint8Array(n * n * 4);
  const H = o.waves.height;
  const thr = 1.2 - o.foam * 0.65;
  const ph = 2 * Math.PI * ((o.phase * 2) % 1);
  for (let j = 0; j < n; j++) {
    for (let i = 0; i < n; i++) {
      const x = xs[j], z = zs[i];
      // waves too short for the triangles here are faded out, so the far water goes calm instead of jagged
      const [h, dx, dz] = waveAt(x, z, o.phase, o.waves, Math.max(gap(xs, j), gap(zs, i)) * 0.7);
      const k = (j * n + i) * 3;
      positions[k] = x;
      positions[k + 1] = o.level + h;
      positions[k + 2] = z;
      const l = Math.hypot(dx, 1, dz);
      normals[k] = -dx / l;
      normals[k + 1] = 1 / l;
      normals[k + 2] = -dz / l;
      // the body colour of the picture: deep in the troughs, lighter on the wave tops; foam on the sharpest crests
      const hN = H > 1e-4 ? Math.min(1, Math.max(0, (h / H) * 0.6 + 0.5)) : 0.5;
      const mix = o.clarity * (0.2 + 0.8 * hN) * 0.7;
      let foam = 0;
      if (o.foam > 0.001 && H > 1e-4) {
        const nz = 0.5 + 0.5 * (Math.sin(x * 9.1 + Math.sin(z * 6.3 + ph)) * Math.sin(z * 8.7 + Math.sin(x * 5.9 - ph)) * 0.55 + Math.sin(x * 17.1 + z * 12.3 + ph) * 0.45);
        foam = smooth(thr, thr + 0.3, h / (H * 0.72) + (nz - 0.5) * 0.7) * 0.8;
      }
      const c = (j * n + i) * 4;
      // seen at a low angle water mirrors nearly everything: without this the body colour adds to the reflection and the horizon glows
      let own = 1;
      if (o.eye) {
        const up = Math.max(0, o.eye[1] - o.level) / (Math.hypot(o.eye[0] - x, o.eye[1] - o.level, o.eye[2] - z) || 1);
        own = 1 - (0.02 + 0.98 * (1 - up) ** 5);
      }
      for (let q = 0; q < 3; q++) {
        const body = (o.deep[q] + (o.shallow[q] - o.deep[q]) * mix) * own;
        colors[c + q] = Math.round(255 * (body + ([0.93, 0.96, 0.98][q] - body) * foam * own));
      }
      colors[c + 3] = 255;
    }
  }
  const t = grid();
  const material: ModelMaterial = { baseColor: [1, 1, 1, 1], doubleSided: true, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null };
  return {
    positions,
    normals,
    uvs: t.uvs,
    colors,
    indices: t.indices,
    groups: [{ start: 0, count: t.indices.length, material: 0 }],
    materials: [material],
    bounds: { min: [o.center[0] - o.half, o.level - H, o.center[1] - o.half], max: [o.center[0] + o.half, o.level + H, o.center[1] + o.half] },
    vertexCount: n * n,
    triangleCount: t.indices.length / 3,
    hasUVs: true,
    hasColors: true,
    liveColors: true,
    notes: [],
    liveKey: o.liveKey,
  };
}

/** A glossy, mirroring surface: its colour comes from the mesh, its sky (with no Sky wired into the scene) from the water's look. */
function seaMaterial(sky: { top: Rgb; horizon: Rgb }): MaterialValue {
  return {
    kind: 'material',
    model: 'pbr',
    flags: { clay: false, triplanar: false, emission: false, rim: false, sky: true, envAmbient: false },
    base: [1, 1, 1],
    a: [0.05, 0, 1, 1],
    b: [0, 0, 0, 0],
    c: [0, 0, 0, 0],
    d: [0.5, 0, 0, 0],
    e: [3, 0.25, 10, 0],
    f: [3, 0.12, 1, 0],
    skyTop: [...sky.top],
    skyHorizon: [...sky.horizon],
    skyBottom: [sky.horizon[0] * 0.35, sky.horizon[1] * 0.4, sky.horizon[2] * 0.45],
    maps: { colorMap: null, normalMap: null, roughnessMap: null, emissionMap: null, matcap: null, environment: null, background: null },
  };
}

/** The sea as one part of a 3D Model wire. */
export function seaPart(o: SeaOptions): ModelPart {
  return { name: 'Water', sea: seaDetail(o), mesh: seaMesh(o), matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], material: seaMaterial(o.sky), shading: 'smooth' };
}
