/**
 * Walking on the ground: the pure part of the Walker node (no GPU, no engine), so it is easy to test.
 * World: y is up, heading 0 walks away from the default camera (+z), a positive heading turns toward +x (the right of the screen).
 * Degrees for angles, like the 3D nodes.
 */
import { wrapDeg } from '../nodes/input/drive.node';

/** The ground under the walker: a height at every x, z, and how far a person may walk from the middle. */
export interface Ground {
  /** Ground height (world y) at x, z. */
  height(x: number, z: number): number;
  /** The walkable square: |x - cx| and |z - cz| stay below `half`. */
  cx: number;
  cz: number;
  half: number;
}

/** A flat ground at y = 0 with no edges worth the name (the Walker without a terrain). */
export const FLAT_GROUND: Ground = { height: () => 0, cx: 0, cz: 0, half: 1e6 };

/** Where the terrain is drawn: the numbers Terrain 3D uses (its Width, Height and Move X / Y / Z). */
export interface Land {
  width: number;
  height: number;
  moveX: number;
  moveY: number;
  moveZ: number;
}

/** Terrain 3D puts the lowest ground (height 0) this far below its Move Y of 0. */
export const LAND_BASE_Y = -1.5;

/**
 * A ground out of a square height map (`.r` of each texel, row 0 = the far edge (+z), column 0 = the left (-x)), placed exactly the way Terrain 3D
 * draws it: tile centred at (moveX, moveZ), `width` wide, lowest ground at -1.5 + moveY, height 1 is `height` higher, heights clamped to -0.3..1.6.
 */
export function groundFromHeights(heights: Float32Array, size: number, land: Land): Ground {
  const width = Math.max(0.01, land.width);
  const hs = Math.max(0.001, land.height);
  const baseY = LAND_BASE_Y + land.moveY;
  const at = (ix: number, iy: number) => heights[Math.min(size - 1, Math.max(0, iy)) * size + Math.min(size - 1, Math.max(0, ix))];
  return {
    cx: land.moveX,
    cz: land.moveZ,
    half: width / 2,
    height(x, z) {
      const u = Math.min(1, Math.max(0, (x - land.moveX) / width + 0.5));
      const v = Math.min(1, Math.max(0, 0.5 - (z - land.moveZ) / width));
      // bilinear between texel centres, like the GPU sampler Terrain 3D draws with
      const fx = u * size - 0.5;
      const fy = v * size - 0.5;
      const x0 = Math.floor(fx);
      const y0 = Math.floor(fy);
      const tx = fx - x0;
      const ty = fy - y0;
      const h = (at(x0, y0) * (1 - tx) + at(x0 + 1, y0) * tx) * (1 - ty) + (at(x0, y0 + 1) * (1 - tx) + at(x0 + 1, y0 + 1) * tx) * ty;
      return baseY + Math.min(1.6, Math.max(-0.3, h)) * hs;
    },
  };
}

/** Half-float bits to a number. */
export function halfBits(h: number): number {
  const s = h & 0x8000 ? -1 : 1;
  const e = (h >> 10) & 0x1f;
  const f = h & 0x3ff;
  if (e === 0) return s * 2 ** -14 * (f / 1024);
  if (e === 31) return f ? NaN : s * Infinity;
  return s * 2 ** (e - 15) * (1 + f / 1024);
}

export interface WalkState {
  x: number;
  y: number;
  z: number;
  /** Degrees in (-180, 180]. */
  heading: number;
  vx: number;
  vy: number;
  vz: number;
  grounded: boolean;
}

export interface WalkSettings {
  /** -1 (left) .. 1 (right). */
  turn: number;
  /** -1 (backwards) .. 1 (forwards). */
  forward: number;
  /** 0 or 1: held down to run. */
  run: number;
  /** 0 or 1: a press jumps. */
  jump: number;
  walkSpeed: number;
  runSpeed: number;
  /** How high a jump goes, in scene units. */
  jumpHeight: number;
  /** Degrees per second at full turn. */
  turnSpeed: number;
}

const GRAVITY = 20;
const MAX_DT = 0.1;
/** Walking backwards is slower than forwards. */
const BACK_FACTOR = 0.5;
/** Steeper than this (rise over run) slows the walk; the slowdown is complete (a crawl) at SLOPE_STOP. */
const SLOPE_EASY = 0.7;
const SLOPE_STOP = 1.7;
/** A step down smaller than this keeps the feet on the ground; a bigger drop is a fall. */
const STEP_DOWN = 0.45;
/** How close to the edge of the land a person may come. */
const EDGE_MARGIN = 0.5;
const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

/** The person standing at (x, z), turned `heading`, on the ground. */
export function startWalker(g: Ground, x: number, z: number, heading: number): WalkState {
  const cx = clamp(x, g.cx - g.half + EDGE_MARGIN, g.cx + g.half - EDGE_MARGIN);
  const cz = clamp(z, g.cz - g.half + EDGE_MARGIN, g.cz + g.half - EDGE_MARGIN);
  return { x: cx, y: g.height(cx, cz), z: cz, heading: wrapDeg(heading), vx: 0, vy: 0, vz: 0, grounded: true };
}

/** One step of `dt` seconds (capped at 0.1). Pure. */
export function stepWalker(w: WalkState, s: WalkSettings, rawDt: number, g: Ground): WalkState {
  const dt = clamp(rawDt, 0, MAX_DT);
  const turn = clamp(s.turn, -1, 1);
  const fwd = clamp(s.forward, -1, 1);
  const heading = wrapDeg(w.heading + turn * s.turnSpeed * dt);
  const h = (heading * Math.PI) / 180;
  const fx = Math.sin(h);
  const fz = Math.cos(h);
  const top = s.run > 0.5 ? s.runSpeed : s.walkSpeed;
  let speed = fwd * top * (fwd < 0 ? BACK_FACTOR : 1);
  // On the ground the walker follows the stick at once (people do not drift); in the air it keeps the speed it had at take-off.
  let vx = w.grounded ? fx * speed : w.vx;
  let vz = w.grounded ? fz * speed : w.vz;
  let x = w.x + vx * dt;
  let z = w.z + vz * dt;
  if (w.grounded && speed !== 0) {
    // uphill slows the walk, a cliff nearly stops it
    const run = Math.hypot(x - w.x, z - w.z);
    const rise = g.height(x, z) - w.y;
    const slope = run > 1e-6 ? rise / run : 0;
    if (slope > SLOPE_EASY) {
      const k = Math.max(0.12, 1 - (slope - SLOPE_EASY) / (SLOPE_STOP - SLOPE_EASY));
      speed *= k;
      vx *= k;
      vz *= k;
      x = w.x + vx * dt;
      z = w.z + vz * dt;
    }
  }
  // the edge of the land: stay inside, and stop pushing against it
  const lx = g.cx - g.half + EDGE_MARGIN;
  const hx = g.cx + g.half - EDGE_MARGIN;
  const lz = g.cz - g.half + EDGE_MARGIN;
  const hz = g.cz + g.half - EDGE_MARGIN;
  if (x < lx || x > hx) { x = clamp(x, lx, hx); vx = 0; }
  if (z < lz || z > hz) { z = clamp(z, lz, hz); vz = 0; }
  const ground = g.height(x, z);
  let y = w.y;
  let vy = w.vy;
  let grounded = w.grounded;
  if (grounded) {
    if (s.jump > 0.5) {
      vy = Math.sqrt(2 * GRAVITY * Math.max(0, s.jumpHeight));
      grounded = false;
      y = w.y + vy * dt;
      vy -= GRAVITY * dt;
    } else if (w.y - ground <= STEP_DOWN) {
      y = ground; // up a slope, or a small step down: the feet follow the ground
      vy = 0;
    } else {
      grounded = false; // walked off a ledge
      vy = 0;
      y = w.y;
    }
  }
  if (!grounded && !(s.jump > 0.5 && w.grounded)) {
    vy -= GRAVITY * dt;
    y = w.y + vy * dt;
  }
  if (!grounded && y <= ground && vy <= 0) {
    y = ground; // landed
    vy = 0;
    grounded = true;
  }
  if (grounded) {
    vx = dt > 0 ? (x - w.x) / dt : 0;
    vz = dt > 0 ? (z - w.z) / dt : 0;
  }
  return { x, y, z, heading, vx, vy, vz, grounded };
}
