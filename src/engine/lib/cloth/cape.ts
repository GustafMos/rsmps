/**
 * A cape on a 3D Character: the layout, the start pose, the pins and the colliders of the Cape node (everything except its params).
 * Everything is in SCENE units, the units of the 3D Model wire. The cape hangs from a line across the upper back (between the shoulders,
 * a little behind the chest) that follows the body every frame, and the body's capsules (`ModelPart.body`) keep it out of the body, legs
 * and arms. It knows only what is wired in: the character's body of each frame.
 */
import type { ModelBody } from '../../types';
import { clothSettings, type Fabric, type Quality } from './presets';
import { particleIndex } from './solver';
import type { ClothCollider, ClothSettings, ClothWind, V3 } from './types';
import { add, capsuleDistance, dot, mul, norm, sub } from './vec';
import { windSpeed } from './flag';

export interface CapeSpec {
  /** How wide the cape is, as a share of the shoulder width (1 = shoulder to shoulder). */
  width: number;
  /** How far down it hangs, as a share of the character's height from neck to feet (1 = to the feet). */
  length: number;
  fabric: Fabric;
  quality: Quality;
  fps: number;
}

export interface CapeLayout {
  settings: ClothSettings;
  /** Distance of each column from the middle, along the shoulder line. */
  xs: number[];
  /** Row spacing (the cloth hangs down, one row below the other). */
  cellV: number;
  /** Columns that are pinned to the back. */
  pinCols: number[];
}

/** Everything the cape needs from one frame's body: a basis at the upper back. */
interface Attach {
  /** The middle of the pin line, already moved out behind the chest. */
  origin: V3;
  /** Unit, right shoulder to left shoulder. */
  side: V3;
  /** Unit, away from the chest. */
  back: V3;
  /** How far behind the shoulder line the cloth is held, so it clears the chest. */
  gap: number;
}

const MARGIN = 0.016;
const r3 = (n: number) => Math.round(n * 1000) / 1000;

/** Distance to move `p` along `dir` until it is outside every capsule by `margin`. */
function pushOut(p: V3, dir: V3, caps: ModelBody['capsules'], margin: number): number {
  let t = 0;
  for (let n = 0; n < 160; n++) {
    const q = add(p, mul(dir, t));
    let inside = false;
    for (const c of caps) if (capsuleDistance(q, c.a, c.b, c.radius) < margin) { inside = true; break; }
    if (!inside) return t;
    t += 0.004;
  }
  return t;
}

const shoulderSpan = (b: ModelBody): number => Math.hypot(b.leftShoulder[0] - b.rightShoulder[0], b.leftShoulder[1] - b.rightShoulder[1], b.leftShoulder[2] - b.rightShoulder[2]);

export function capeLayout(body: ModelBody, spec: CapeSpec): CapeLayout {
  // rounded: the same character must always give the same cloth, whatever the float noise of the pose
  const S = Math.max(0.05, r3(shoulderSpan(body)));
  const W = Math.max(0.1, S * spec.width);
  const H = Math.max(0.15, r3(body.height) * spec.length);
  const settings = clothSettings({ width: W, height: H, fabric: spec.fabric, quality: spec.quality, fps: spec.fps, pins: [] });
  settings.thickness = 0.01;
  const { nx } = settings;
  const cellW = W / (nx - 1);
  const xs: number[] = [];
  for (let i = 0; i < nx; i++) xs.push((i - (nx - 1) / 2) * cellW);
  let pinCols = xs.map((x, i) => (Math.abs(x) <= (S / 2) * 0.96 ? i : -1)).filter((i) => i >= 0);
  if (pinCols.length < 3) pinCols = [Math.floor((nx - 1) / 2) - 1, Math.floor((nx - 1) / 2), Math.ceil((nx - 1) / 2) + 1].filter((i, k, a) => i >= 0 && i < nx && a.indexOf(i) === k);
  settings.pins = pinCols.map((i) => particleIndex(nx, i, 0));
  return { settings, xs, cellV: H / (settings.ny - 1), pinCols };
}

function attachOf(body: ModelBody, layout: CapeLayout): Attach {
  const side = norm(sub(body.leftShoulder, body.rightShoulder));
  let back = mul(body.front, -1);
  back = norm(sub(back, mul(side, dot(back, side))));
  const mid = mul(add(body.leftShoulder, body.rightShoulder), 0.5);
  // a little toward the neck: the cape rests across the top of the back, not on the arms
  const p0 = add(mid, mul(sub(body.neck, mid), 0.55));
  let gap = 0;
  for (const i of layout.pinCols) gap = Math.max(gap, pushOut(add(p0, mul(side, layout.xs[i])), back, body.capsules, MARGIN));
  return { origin: add(p0, mul(back, gap)), side, back, gap };
}

/** Where the pinned top row is held this frame (3 numbers per pin, the order of `settings.pins`). */
export function capePins(body: ModelBody, layout: CapeLayout): Float64Array {
  const a = attachOf(body, layout);
  const out = new Float64Array(layout.pinCols.length * 3);
  layout.pinCols.forEach((i, k) => {
    const p = add(a.origin, mul(a.side, layout.xs[i]));
    out.set(p, k * 3);
  });
  return out;
}

/** The cape's first pose: hanging straight down behind the back, pushed out of the body wherever the body gets in its way. */
export function capeStart(body: ModelBody, layout: CapeLayout): Float64Array {
  const a = attachOf(body, layout);
  const { nx, ny } = layout.settings;
  const out = new Float64Array(nx * ny * 3);
  for (let j = 0; j < ny; j++) {
    for (let i = 0; i < nx; i++) {
      let p = add(add(a.origin, mul(a.side, layout.xs[i])), [0, -j * layout.cellV, 0]);
      p = add(p, mul(a.back, pushOut(p, a.back, body.capsules, MARGIN)));
      out.set(p, (j * nx + i) * 3);
    }
  }
  return out;
}

/** The body as colliders: its capsules, and the floor under the soles. The same list in the same order every frame. */
export function capeColliders(body: ModelBody): ClothCollider[] {
  const out: ClothCollider[] = [];
  let floor = Infinity;
  for (const c of body.capsules.slice(0, 22)) {
    out.push({ kind: 'capsule', a: c.a, b: c.b, radius: c.radius });
    floor = Math.min(floor, c.a[1] - c.radius, c.b[1] - c.radius);
  }
  out.push({ kind: 'plane', normal: [0, 1, 0], offset: Number.isFinite(floor) ? floor : -10 });
  return out;
}

/**
 * The wind of the whole run, from the character's way of facing at frame 0. `windDir`: 0 = it blows from the front (the cape streams out
 * behind), 90 = from the character's left, 180 = from behind, -90 = from its right. `wind` 0..10.
 */
export function capeWind(first: ModelBody, wind: number, windDir: number, gusts: number): ClothWind {
  const side = norm(sub(first.leftShoulder, first.rightShoulder));
  const th = (windDir * Math.PI) / 180;
  const from = add(mul(first.front, Math.cos(th)), mul(side, Math.sin(th)));
  const flat = norm([from[0], 0, from[2]]);
  const sp = windSpeed(wind);
  const to = mul(flat, -sp);
  return { velocity: to, gust: gusts, turbulence: Math.min(1, 0.25 + 0.5 * gusts) * (sp > 0 ? 1 : 0) };
}
