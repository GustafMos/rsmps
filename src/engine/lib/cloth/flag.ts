/**
 * A flag on a pole: the layout, the simulation setup and the meshes of the Flag node (everything except the node's params).
 * Sim space is metres with the pole standing on y = 0 at x = z = 0; the flag streams along the wind direction. The model is output
 * in a FIXED frame that depends only on the settings (never on the flapping), centred and scaled so its bounding sphere has radius
 * 0.95 like the other 3D nodes' fitted models, so the built-in camera frames it and nothing shakes.
 */
import type { ModelMaterial, ParsedModel } from '../gen-model';
import { computeBounds } from '../gen-model';
import { clothSettings, type Fabric, type Quality } from './presets';
import { clothGridMesh } from './mesh';
import { particleIndex } from './solver';
import type { ClothCollider, ClothFrame, ClothSettings, ClothWind } from './types';

export interface FlagSpec {
  /** Width / height of the picture the flag shows (1.5 when there is none). */
  aspect: number;
  /** Real width in metres. */
  width: number;
  /** 0 = still air (the flag hangs down) ... 10 = a gale. */
  wind: number;
  /** Degrees. 0 = the flag streams to the right of its pole, 90 = away from the camera, -90 = toward it, 180 = to the left. */
  windDir: number;
  /** 0..1 */
  gusts: number;
  fabric: Fabric;
  pole: boolean;
  quality: Quality;
  fps: number;
}

export interface FlagLayout {
  settings: ClothSettings;
  start: Float64Array;
  pinTargets: Float64Array;
  colliders: ClothCollider[];
  wind: ClothWind;
  warmup: number;
  height: number;
  poleHeight: number;
  poleRadius: number;
  /** Model fit: mesh = (sim - centre) * k */
  centre: [number, number, number];
  k: number;
  bounds: ParsedModel['bounds'];
}

const rad = (d: number) => (d * Math.PI) / 180;

/** Metres per second of the wind setting 0..10. */
export const windSpeed = (w: number): number => Math.max(0, w) * 1.6;

export function flagLayout(s: FlagSpec): FlagLayout {
  const W = Math.min(10, Math.max(0.2, s.width));
  const h = W / Math.min(6, Math.max(0.2, s.aspect));
  const poleHeight = h * 1.5;
  const poleRadius = Math.max(0.012, 0.018 * Math.sqrt(h));
  const top = poleHeight - 0.06 * h;
  const th = rad(s.windDir);
  const dir: [number, number, number] = [Math.cos(th), 0, Math.sin(th)];
  const side: [number, number, number] = [-Math.sin(th), 0, Math.cos(th)];
  // the hoist edge is attached at the pole's surface
  const inset = s.pole ? poleRadius * 1.3 : 0;
  const settings = clothSettings({ width: W, height: h, fabric: s.fabric, quality: s.quality, fps: s.fps, pins: [] });
  const { nx, ny } = settings;
  const pins: number[] = [];
  for (let j = 0; j < ny; j++) pins.push(particleIndex(nx, 0, j));
  settings.pins = pins;
  const start = new Float64Array(nx * ny * 3);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      const u = i / (nx - 1), v = j / (ny - 1);
      // a gentle, fixed ripple across the sheet so it never starts perfectly flat (a flat sheet in the wind's own plane has no reason to flap)
      const ripple = 0.03 * h * u * Math.sin(u * 5 + v * 2.5);
      const k = (j * nx + i) * 3;
      for (let c = 0; c < 3; c++) start[k + c] = dir[c] * (inset + u * W) + side[c] * ripple + (c === 1 ? top - v * h : 0);
    }
  }
  const pinTargets = new Float64Array(pins.length * 3);
  pins.forEach((p, i) => pinTargets.set([start[p * 3], start[p * 3 + 1], start[p * 3 + 2]], i * 3));
  const colliders: ClothCollider[] = [];
  if (s.pole) {
    colliders.push({ kind: 'capsule', a: [0, 0, 0], b: [0, poleHeight, 0], radius: poleRadius });
    colliders.push({ kind: 'plane', normal: [0, 1, 0], offset: 0 });
  }
  const sp = windSpeed(s.wind);
  const wind: ClothWind = { velocity: [dir[0] * sp, 0, dir[2] * sp], gust: s.gusts, turbulence: Math.min(1, 0.25 + 0.5 * s.gusts) * (sp > 0 ? 1 : 0) };

  // the fixed frame: the box the flag and pole can fill
  const pts: [number, number, number][] = [];
  const reach = inset + W * 1.04;
  for (const f of [0, 1]) for (const sd of [-0.2, 0.2]) for (const yy of [top, top - h]) {
    pts.push([dir[0] * reach * f + side[0] * sd * W, yy, dir[2] * reach * f + side[2] * sd * W]);
  }
  if (s.pole) pts.push([0, 0, 0], [0, poleHeight, 0]);
  else pts.push([0, top - h - 0.35 * W, 0]);
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const p of pts) for (let c = 0; c < 3; c++) { lo[c] = Math.min(lo[c], p[c]); hi[c] = Math.max(hi[c], p[c]); }
  const centre: [number, number, number] = [(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, (lo[2] + hi[2]) / 2];
  const R = 0.5 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) || 1;
  const k = 0.95 / R;
  const bounds = { min: lo.map((v, c) => (v - centre[c]) * k) as [number, number, number], max: hi.map((v, c) => (v - centre[c]) * k) as [number, number, number] };
  return { settings, start, pinTargets, colliders, wind, warmup: sp > 0 ? 40 : 140, height: h, poleHeight, poleRadius, centre, k, bounds };
}

/** The wire values of every frame of a flag (they never change: a flag has no wired inputs besides the picture). */
export const flagFrame = (l: FlagLayout): ClothFrame => ({ pins: l.pinTargets, wind: l.wind, colliders: l.colliders });

/** Flag cloth mesh of one frame, in the fixed frame of the layout. */
export function flagMesh(l: FlagLayout, simPositions: ArrayLike<number>, liveKey: string, material: ModelMaterial): ParsedModel {
  const n = simPositions.length;
  const p = new Float32Array(n);
  for (let i = 0; i < n; i += 3) {
    p[i] = (simPositions[i] - l.centre[0]) * l.k;
    p[i + 1] = (simPositions[i + 1] - l.centre[1]) * l.k;
    p[i + 2] = (simPositions[i + 2] - l.centre[2]) * l.k;
  }
  return clothGridMesh(l.settings.nx, l.settings.ny, p, { liveKey, material, bounds: l.bounds });
}

const poles = new Map<string, ParsedModel>();

/** The pole: a plain cylinder with a ball on top, in the same frame as the flag mesh. Built once per layout. */
export function poleMesh(l: FlagLayout): ParsedModel {
  const key = [l.poleHeight, l.poleRadius, ...l.centre, l.k].join(',');
  const hit = poles.get(key);
  if (hit) return hit;
  const SIDES = 14;
  const r = l.poleRadius, H = l.poleHeight, ball = r * 1.9;
  const pos: number[] = [], nrm: number[] = [], idx: number[] = [];
  const put = (x: number, y: number, z: number, nx: number, ny: number, nz: number) => {
    pos.push((x - l.centre[0]) * l.k, (y - l.centre[1]) * l.k, (z - l.centre[2]) * l.k);
    nrm.push(nx, ny, nz);
    return pos.length / 3 - 1;
  };
  // cylinder (seen from outside: counter-clockwise on screen)
  for (let i = 0; i <= SIDES; i++) {
    const a = (i / SIDES) * Math.PI * 2;
    const c = Math.cos(a), s = Math.sin(a);
    put(r * c, 0, r * s, c, 0, s);
    put(r * c, H, r * s, c, 0, s);
  }
  for (let i = 0; i < SIDES; i++) {
    const b = i * 2;
    idx.push(b, b + 2, b + 1, b + 1, b + 2, b + 3);
  }
  // ball: a small latitude / longitude sphere on the top
  const base = pos.length / 3;
  const LAT = 6;
  for (let a = 0; a <= LAT; a++) {
    const phi = (a / LAT) * Math.PI;
    for (let i = 0; i <= SIDES; i++) {
      const t = (i / SIDES) * Math.PI * 2;
      const nx = Math.sin(phi) * Math.cos(t), ny = Math.cos(phi), nz = Math.sin(phi) * Math.sin(t);
      put(ball * nx, H + ball * 0.8 + ball * ny, ball * nz, nx, ny, nz);
    }
  }
  for (let a = 0; a < LAT; a++) {
    for (let i = 0; i < SIDES; i++) {
      const p0 = base + a * (SIDES + 1) + i, p1 = p0 + 1, p2 = p0 + SIDES + 1, p3 = p2 + 1;
      idx.push(p0, p2, p1, p1, p2, p3);
    }
  }
  const positions = Float32Array.from(pos);
  const indices = Uint32Array.from(idx);
  const vc = positions.length / 3;
  const mesh: ParsedModel = {
    positions,
    normals: Float32Array.from(nrm),
    uvs: new Float32Array(vc * 2),
    colors: new Uint8Array(vc * 4).fill(255),
    indices,
    groups: [{ start: 0, count: indices.length, material: 0 }],
    materials: [{ baseColor: [0.78, 0.78, 0.8, 1], doubleSided: true, alphaMode: 'opaque', alphaCutoff: 0.5, texture: null }],
    bounds: computeBounds(positions),
    vertexCount: vc,
    triangleCount: indices.length / 3,
    hasUVs: false,
    hasColors: false,
    notes: [],
  };
  poles.set(key, mesh);
  if (poles.size > 8) poles.delete(poles.keys().next().value as string);
  return mesh;
}
