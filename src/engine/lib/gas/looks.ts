/**
 * Settings of the two Gas nodes (Smoke & Fire 3D, Explosion 3D): box and grid, the looks, and the conversion of node settings to the
 * solver's `GasSpec` and the renderer's `GasLook`. Everything the solver needs is a pure function of the node settings and the frame rate,
 * so a live run, a cache job and the tests build the identical spec.
 *
 * Numbers are written for a REFERENCE grid of 40 cells across and scaled by `q = n / 40` (lengths, speeds and accelerations in cells), so a
 * look stays the same at every Quality and only gets finer. World units: scene units, y up; the floor is at y = -1 by default.
 */
import { simpleCamera } from '../gen-camera';
import type { CameraValue } from '../../types';
import { GAS_DMAX, GAS_TMAX, type GasBurst, type GasSpec } from './sim';
import { flameRamp, type GasLook, type GasSpark, type Rgb } from './render';
import { clamp } from '../num';

export type GasQuality = 'phone' | 'normal' | 'high';
export const GAS_QUALITY: Record<GasQuality, { n: number; iters: number; name: string }> = {
  phone: { n: 40, iters: 10, name: 'Phone-friendly' },
  normal: { n: 64, iters: 22, name: 'Normal' },
  high: { n: 96, iters: 28, name: 'High' },
};
export const qualityOf = (v: unknown): GasQuality => (v === 'normal' || v === 'high' ? v : 'phone');

export interface GasGeo {
  nx: number;
  ny: number;
  nz: number;
  q: number;
  /** World size of one cell. */
  cell: number;
  lo: [number, number, number];
  hi: [number, number, number];
}

/** The box: `width` across (x and z, centred on x = z = 0), `height` up from `floor`. */
export function gasGeo(quality: GasQuality, width: number, height: number, floor: number): GasGeo {
  const n = GAS_QUALITY[quality].n;
  const cell = width / n;
  const ny = Math.max(12, Math.min(Math.round(n * 2.6), Math.round(height / cell)));
  return { nx: n, ny, nz: n, q: n / 40, cell, lo: [-width / 2, floor, -width / 2], hi: [width / 2, floor + ny * cell, width / 2] };
}

const r3 = (v: number) => Math.round(v * 1000) / 1000;
const rgb3 = (c: unknown): Rgb => [(c as number[])[0], (c as number[])[1], (c as number[])[2]];

/** The camera used when none is wired: the same framing as Liquid 3D. */
export const defaultGasCamera = (w: number, h: number): CameraValue => simpleCamera({ ortho: false, fovDeg: 30, frameSize: 0.6, x: 0.5, y: 0.5, width: w, height: h });

/* ============================================================ Smoke & Fire ============================================================ */

export type FireLookId = 'campfire' | 'torch' | 'column' | 'steam' | 'chimney' | 'custom';
export const FIRE_LOOK_NAMES: Record<FireLookId, string> = { campfire: 'Campfire', torch: 'Torch', column: 'Smoke column', steam: 'Steam', chimney: 'Chimney smoke', custom: 'Custom' };

/** A look at the reference grid (n = 40, box 2 wide). */
interface FireLookDef {
  fuel: number; // fuel per second at the source
  smoke: number; // smoke per second at the source
  temp: number; // temperature of the source
  radius: number; // source radius (cells)
  up: number; // upward push at the source (cells/s)
  burn: number;
  heatYield: number;
  smokeYield: number;
  cooling: number;
  dissipation: number;
  buoyancy: number;
  turbulence: number;
  vorticity: number;
  smokeColor: Rgb;
  sigma: number; // smoke opacity
  ambient: number;
  flameGain: number;
}

const FIRE_LOOKS: Record<Exclude<FireLookId, 'custom'>, FireLookDef> = {
  campfire: { fuel: 12, smoke: 0, temp: 0.85, radius: 5, up: 0, burn: 5, heatYield: 0.65, smokeYield: 0.3, cooling: 3.0, dissipation: 0.5, buoyancy: 45, turbulence: 45, vorticity: 4, smokeColor: [0.2, 0.19, 0.18], sigma: 3, ambient: 0.4, flameGain: 20 },
  torch: { fuel: 16, smoke: 0, temp: 0.85, radius: 3.4, up: 0, burn: 4, heatYield: 0.7, smokeYield: 0.2, cooling: 2.4, dissipation: 0.6, buoyancy: 55, turbulence: 55, vorticity: 4, smokeColor: [0.2, 0.19, 0.18], sigma: 3, ambient: 0.4, flameGain: 24 },
  column: { fuel: 0, smoke: 16, temp: 0.22, radius: 4.2, up: 45, burn: 5, heatYield: 0.8, smokeYield: 0.3, cooling: 0.5, dissipation: 0.18, buoyancy: 80, turbulence: 40, vorticity: 5, smokeColor: [0.14, 0.135, 0.13], sigma: 3.4, ambient: 0.4, flameGain: 20 },
  steam: { fuel: 0, smoke: 12, temp: 0.22, radius: 4, up: 38, burn: 5, heatYield: 0.8, smokeYield: 0.3, cooling: 0.8, dissipation: 0.5, buoyancy: 70, turbulence: 45, vorticity: 4, smokeColor: [0.92, 0.93, 0.95], sigma: 2.2, ambient: 0.6, flameGain: 20 },
  chimney: { fuel: 0, smoke: 12, temp: 0.22, radius: 2.8, up: 40, burn: 5, heatYield: 0.8, smokeYield: 0.3, cooling: 0.6, dissipation: 0.25, buoyancy: 75, turbulence: 38, vorticity: 4, smokeColor: [0.42, 0.41, 0.4], sigma: 2.8, ambient: 0.45, flameGain: 20 },
};

/** The numbers a node's settings give for the Smoke & Fire solver. `fps` is the project frame rate. */
export interface FireParams {
  /** True when points are wired in: they are the source (the fixed one is off). */
  fromPoints?: boolean;
  look: string;
  size: number;
  amount: number;
  windStrength: number;
  windDirection: number;
  sourceX: number;
  sourceZ: number;
  quality: string;
  rise: number;
  swirl: number;
  coolDown: number;
  smokeDarkness: number;
  flameColor: string;
  flameInner?: unknown;
  flameOuter?: unknown;
  boxHeight: number;
  alreadyBurning: boolean;
  customFlame: number;
  customSmoke: number;
  customSourceSize: number;
  customSmokeColor: unknown;
}

export function fireGeo(p: Pick<FireParams, 'quality' | 'size' | 'boxHeight'>, floor: number): GasGeo {
  return gasGeo(qualityOf(p.quality), 2 * p.size, p.boxHeight * p.size, floor);
}

export function fireDef(p: FireParams): FireLookDef {
  if (p.look !== 'custom') return FIRE_LOOKS[(p.look as Exclude<FireLookId, 'custom'>) in FIRE_LOOKS ? (p.look as Exclude<FireLookId, 'custom'>) : 'campfire'];
  const flame = p.customFlame;
  const smoke = p.customSmoke;
  const base = FIRE_LOOKS.campfire;
  const hot = flame > 0.02;
  return {
    ...base,
    fuel: base.fuel * flame,
    smoke: smoke * 5,
    temp: hot ? 0.85 : 0.22,
    radius: Math.max(1.2, (p.customSourceSize / 0.05) * 1.0 * 0.5 * 1.0),
    up: hot ? 0 : 20,
    smokeYield: 0.3 + smoke * 0.3,
    cooling: hot ? base.cooling : 0.9,
    dissipation: 0.3,
    smokeColor: rgb3(p.customSmokeColor),
    buoyancy: hot ? base.buoyancy : 60,
  };
}

export function fireSpec(p: FireParams, geo: GasGeo, fps: number): GasSpec {
  const d = fireDef(p);
  const q = geo.q;
  const wind = (p.windStrength * 0.5) / geo.cell;
  const az = (p.windDirection * Math.PI) / 180;
  const sx = (p.sourceX - geo.lo[0]) / geo.cell;
  const sz = (p.sourceZ - geo.lo[2]) / geo.cell;
  const amount = p.amount;
  return {
    nx: geo.nx,
    ny: geo.ny,
    nz: geo.nz,
    fps,
    warmup: p.alreadyBurning ? Math.round(fps * 1.25) : 0,
    src: [r3(clamp(sx, 3, geo.nx - 4)), r3(2.2 * q), r3(clamp(sz, 3, geo.nz - 4))],
    srcRadius: r3(d.radius * q * (0.8 + 0.2 * p.amount)),
    fuelRate: r3(d.fuel * amount),
    srcTemp: d.temp,
    smokeRate: r3(d.smoke * amount),
    srcUp: r3(d.up * q * (0.7 + 0.3 * p.rise)),
    burnRate: d.burn,
    heatYield: d.heatYield,
    smokeYield: d.smokeYield,
    cooling: r3(d.cooling * p.coolDown),
    dissipation: d.dissipation,
    buoyancy: r3(d.buoyancy * q * p.rise),
    weight: 0,
    vorticity: r3(d.vorticity * p.swirl),
    expansion: 1,
    turbulence: r3(d.turbulence * q * p.swirl),
    windX: r3(Math.cos(az) * wind),
    windZ: r3(Math.sin(az) * wind),
    windCoupling: 0.6,
    burst: null,
    ...(p.fromPoints ? { pts: true } : {}),
    iterations: GAS_QUALITY[qualityOf(p.quality)].iters,
  };
}

export function fireLook(p: FireParams, light: { ambient?: number } = {}): GasLook {
  const d = fireDef(p);
  const dark = p.smokeDarkness;
  return {
    smoke: d.smokeColor.map((c) => clamp(c * (1.6 - 0.6 * dark), 0, 1)) as Rgb,
    sigma: d.sigma * (0.4 + 0.6 * dark),
    flameGain: d.flameGain,
    fireSigma: 3,
    detail: 0.6,
    ambient: light.ambient ?? d.ambient,
    exposure: 1.1,
    flame: flameRamp(p.flameColor, p.flameInner, p.flameOuter),
  };
}

/* ============================================================ Explosion ============================================================ */

export type BlastLookId = 'fireball' | 'smoky' | 'dust' | 'custom';
export const BLAST_LOOK_NAMES: Record<BlastLookId, string> = { fireball: 'Fireball', smoky: 'Smoky blast', dust: 'Dust burst', custom: 'Custom' };

interface BlastDef {
  fuel: number; // fuel per second inside the burst
  temp: number;
  smoke: number; // smoke per second inside the burst
  kick: number; // outward acceleration (cells/s^2)
  radius: number; // start radius (cells)
  grow: number; // cells per step
  burn: number;
  heatYield: number;
  smokeYield: number;
  cooling: number;
  dissipation: number;
  buoyancy: number;
  weight: number;
  expansion: number;
  turbulence: number;
  vorticity: number;
  smokeColor: Rgb;
  sigma: number;
  ambient: number;
  flameGain: number;
}

const BLAST_LOOKS: Record<Exclude<BlastLookId, 'custom'>, BlastDef> = {
  fireball: { fuel: 70, temp: 1.5, smoke: 30, kick: 170, radius: 2.3, grow: 0.3, burn: 5, heatYield: 0.7, smokeYield: 1.1, cooling: 2.6, dissipation: 0.1, buoyancy: 30, weight: 0, expansion: 3, turbulence: 38, vorticity: 5, smokeColor: [0.16, 0.15, 0.14], sigma: 1.7, ambient: 0.4, flameGain: 12 },
  smoky: { fuel: 90, temp: 1.3, smoke: 45, kick: 200, radius: 2.4, grow: 0.4, burn: 6, heatYield: 0.9, smokeYield: 1.2, cooling: 3.4, dissipation: 0.14, buoyancy: 32, weight: 0, expansion: 3, turbulence: 40, vorticity: 6, smokeColor: [0.12, 0.11, 0.105], sigma: 1.7, ambient: 0.4, flameGain: 10 },
  dust: { fuel: 0, temp: 0.2, smoke: 120, kick: 220, radius: 2.8, grow: 0.5, burn: 6, heatYield: 0.5, smokeYield: 0.2, cooling: 1.5, dissipation: 0.3, buoyancy: 10, weight: 8, expansion: 0, turbulence: 75, vorticity: 9, smokeColor: [0.55, 0.46, 0.36], sigma: 2.4, ambient: 0.55, flameGain: 10 },
};

export interface BlastParams {
  look: string;
  size: number;
  power: number;
  goOffAt: number;
  positionX: number;
  positionY: number;
  positionZ: number;
  quality: string;
  smokeLinger: number;
  rise: number;
  swirl: number;
  flash: number;
  sparks: number;
  customFire: number;
  customSmoke: number;
  customSmokeColor: unknown;
  flameColor?: string;
  flameInner?: unknown;
  flameOuter?: unknown;
}

export function blastGeo(p: Pick<BlastParams, 'quality' | 'size'>, floor: number): GasGeo {
  return gasGeo(qualityOf(p.quality), 3.6 * p.size, 4.4 * p.size, floor);
}

export function blastDef(p: BlastParams): BlastDef {
  if (p.look !== 'custom') return BLAST_LOOKS[(p.look as Exclude<BlastLookId, 'custom'>) in BLAST_LOOKS ? (p.look as Exclude<BlastLookId, 'custom'>) : 'fireball'];
  const b = BLAST_LOOKS.fireball;
  const fire = p.customFire;
  return { ...b, fuel: b.fuel * fire, temp: fire > 0.02 ? b.temp : 0.2, smoke: b.smoke * p.customSmoke * 2, smokeYield: 0.2 + 0.8 * p.customSmoke, smokeColor: rgb3(p.customSmokeColor) };
}

export function blastSpec(p: BlastParams, geo: GasGeo, fps: number): GasSpec {
  const d = blastDef(p);
  const q = geo.q;
  const pw = p.power;
  const burst: GasBurst = {
    frame: Math.max(0, Math.round(p.goOffAt * fps)),
    frames: Math.max(2, Math.round(fps * 0.17)),
    pos: [r3((p.positionX - geo.lo[0]) / geo.cell), r3((p.positionY - geo.lo[1]) / geo.cell), r3((p.positionZ - geo.lo[2]) / geo.cell)],
    radius: r3(d.radius * q * (0.7 + 0.3 * pw)),
    grow: r3(d.grow * q * (0.6 + 0.4 * pw) * (30 / fps)),
    fuel: r3(d.fuel * pw),
    temp: r3(Math.min(1.95, d.temp * (0.75 + 0.25 * pw))),
    smoke: r3(d.smoke * pw),
    kick: r3(d.kick * q * pw * (30 / fps)),
  };
  return {
    nx: geo.nx,
    ny: geo.ny,
    nz: geo.nz,
    fps,
    warmup: 0,
    src: [0, 0, 0],
    srcRadius: 1,
    fuelRate: 0,
    srcTemp: 0,
    smokeRate: 0,
    srcUp: 0,
    burnRate: d.burn,
    heatYield: d.heatYield,
    smokeYield: d.smokeYield,
    cooling: r3(d.cooling),
    dissipation: r3(d.dissipation / Math.max(0.2, p.smokeLinger)),
    buoyancy: r3(d.buoyancy * q * p.rise),
    weight: r3(d.weight * q),
    vorticity: r3(d.vorticity * p.swirl),
    expansion: d.expansion * (0.6 + 0.4 * pw),
    turbulence: r3(d.turbulence * q * p.swirl),
    windX: 0,
    windZ: 0,
    windCoupling: 0.05,
    burst,
    iterations: GAS_QUALITY[qualityOf(p.quality)].iters,
  };
}

export function blastLook(p: BlastParams, frame: number, fps: number): GasLook {
  const d = blastDef(p);
  const since = frame / fps - p.goOffAt;
  // a short bright flash right after it goes off
  const flash = since >= 0 ? 1 + p.flash * 1.5 * Math.exp(-since / 0.14) : 1;
  return {
    smoke: d.smokeColor,
    sigma: d.sigma,
    flameGain: d.flameGain * flash,
    fireSigma: 3,
    detail: p.look === 'dust' ? 1.0 : 0.65,
    ambient: d.ambient,
    exposure: 1.1,
    flame: flameRamp(p.flameColor ?? 'natural', p.flameInner, p.flameOuter),
  };
}

/** Hot specks thrown out by the burst: pure functions of the frame (ballistic, with a little drag), so every frame is repeatable. */
export function blastSparks(p: BlastParams, frame: number, fps: number, floor: number): GasSpark[] {
  const count = Math.round(40 * Math.min(1.2, p.sparks));
  const since = frame / fps - p.goOffAt;
  if (count <= 0 || since < 0 || p.look === 'dust') return [];
  const out: GasSpark[] = [];
  const hash = (i: number, k: number) => {
    let h = (i * 374761393 + k * 668265263) >>> 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0;
    return ((h ^ (h >>> 16)) & 0xffffff) / 0x1000000;
  };
  for (let i = 0; i < count; i++) {
    const az = hash(i, 1) * Math.PI * 2;
    const el = (hash(i, 2) * 0.9 - 0.15) * Math.PI * 0.5 + 0.2;
    const speed = (3 + hash(i, 3) * 6) * p.size * (0.5 + 0.5 * p.power);
    const life = 0.5 + hash(i, 4) * 1.1;
    if (since > life) continue;
    const k = 1.6;
    const travel = (1 - Math.exp(-k * since)) / k;
    const dirx = Math.cos(el) * Math.cos(az);
    const dirz = Math.cos(el) * Math.sin(az);
    const diry = Math.sin(el);
    const y = Math.max(floor + 0.02, p.positionY + diry * speed * travel - 4.9 * since * since * p.size);
    const fade = 1 - since / life;
    out.push({ x: p.positionX + dirx * speed * travel, y, z: p.positionZ + dirz * speed * travel, r: 0.03 * p.size, b: fade * fade });
  }
  return out;
}

/* ============================================================ the cache (8 bit per cell) ============================================================ */

/** Most bytes one cache may take (all frames). */
export const GAS_CACHE_MAX_BYTES = 640 * 1024 * 1024;
/** Bytes of one stored piece (a run of frames). */
const CHUNK_BYTES = 24 * 1024 * 1024;

export interface GasCacheMeta {
  /** Identity of the spec (with the frame rate) this cache was made from. */
  sig: string;
  nx: number;
  ny: number;
  nz: number;
  frames: number;
  perChunk: number;
  chunks: number;
}

export const cacheLayout = (cells: number, frames: number) => {
  const frameBytes = cells * 2;
  const perChunk = Math.max(1, Math.floor(CHUNK_BYTES / frameBytes));
  return { frameBytes, perChunk, chunks: Math.ceil(frames / perChunk), total: frameBytes * frames };
};

/** Expand one stored frame (2 bytes per cell) to the solver's float layout (density, temperature, 0, 0 per cell). */
export function dequantize(src: Uint8Array, offset: number, cells: number, out: Float32Array): Float32Array {
  for (let i = 0; i < cells; i++) {
    out[i * 4] = (src[offset + i * 2] / 255) * GAS_DMAX;
    out[i * 4 + 1] = (src[offset + i * 2 + 1] / 255) * GAS_TMAX;
    out[i * 4 + 2] = 0;
    out[i * 4 + 3] = 0;
  }
  return out;
}
