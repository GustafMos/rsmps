import { blockAt, isSolid } from './block-world';
import type { BlocksValue } from '../types';

/**
 * Platformer: a character that walks, falls and jumps on a block world. Pure: the node keeps the state between frames.
 * World units are cells, x to the right, y UP. (x, y) is the middle of the feet; the body is HALF_W either side and BODY_H tall, so it
 * fits through a gap two blocks high (not one).
 */

export const HALF_W = 0.3;
export const BODY_H = 1.6;
const EPS = 1e-6;
const MAX_DT = 0.05;
const MAX_FALL = 32;

export interface PlayerState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  ground: boolean;
  /** Seconds left in which a jump still works after walking off an edge. */
  coyote: number;
  /** Seconds left in which a jump pressed a moment too early still counts. */
  buffer: number;
  prevJump: boolean;
  facing: 1 | -1;
}

export interface PlayerSettings {
  speed: number;
  jumpHeight: number;
  gravity: number;
}

export interface PlayerInput {
  move: number;
  jump: number;
  look: number;
}

type Grid = Pick<BlocksValue, 'w' | 'h' | 'cells'>;

const hits = (g: Grid, x: number, y: number): boolean => {
  const x0 = Math.floor(x - HALF_W + EPS);
  const x1 = Math.floor(x + HALF_W - EPS);
  const y0 = Math.floor(y + EPS);
  const y1 = Math.floor(y + BODY_H - EPS);
  for (let cy = y0; cy <= y1; cy++) for (let cx = x0; cx <= x1; cx++) if (isSolid(g, cx, cy)) return true;
  return false;
}

/** Where the character stands at the start: on top of the highest block in this column. */
export function spawnState(g: Grid, column: number): PlayerState {
  const cx = Math.max(1, Math.min(g.w - 2, Math.round(column)));
  let y = g.h - 1;
  while (y > 0 && !isSolid(g, cx, y)) y--;
  return { x: cx + 0.5, y: y + 1, vx: 0, vy: 0, ground: true, coyote: 0, buffer: 0, prevJump: false, facing: 1 };
}

const approach = (v: number, target: number, step: number): number => (v < target ? Math.min(target, v + step) : Math.max(target, v - step));

/** One step of `rawDt` seconds (capped at 0.05, and cut into smaller steps when fast). */
export function stepPlayer(c: PlayerState, inp: PlayerInput, s: PlayerSettings, g: Grid, rawDt: number): PlayerState {
  const dt = Math.max(0, Math.min(MAX_DT, rawDt));
  const move = Math.max(-1, Math.min(1, inp.move));
  const jumpHeld = inp.jump > 0.5;
  const jv = Math.sqrt(2 * Math.max(0.1, s.gravity) * Math.max(0.1, s.jumpHeight));
  let { x, y, vx, vy, ground, coyote, buffer, facing } = c;
  if (jumpHeld && !c.prevJump) buffer = 0.12;
  if (Math.abs(move) > 0.2) facing = move > 0 ? 1 : -1;
  // when the stick points straight down the character slides to the middle of its block, so a hole dug under it fits
  if (ground && inp.look < -0.5 && Math.abs(move) < 0.2) x = x + (Math.floor(x) + 0.5 - x) * Math.min(1, 10 * dt);
  const n = Math.max(1, Math.ceil((Math.max(Math.abs(vy), Math.abs(vx), jv) * dt) / 0.3));
  const h = dt / n;
  for (let i = 0; i < n; i++) {
    const accel = ground ? 80 : 50;
    vx = approach(vx, move * s.speed, accel * h);
    if (buffer > 0 && coyote > 0) {
      vy = jv;
      buffer = 0;
      coyote = 0;
      ground = false;
    }
    vy -= s.gravity * h;
    if (!jumpHeld && vy > 0) vy -= s.gravity * 1.5 * h; // let go of jump early: a smaller hop
    vy = Math.max(-MAX_FALL, vy);
    // sideways
    if (vx !== 0) {
      const nx = x + vx * h;
      if (!hits(g, nx, y)) x = nx;
      else if (ground && !hits(g, nx, y + 1)) {
        x = nx; // a one-block step is walked up
        y += 1;
      } else {
        x = vx > 0 ? Math.floor(nx + HALF_W - EPS) - HALF_W : Math.floor(nx - HALF_W + EPS) + 1 + HALF_W;
        vx = 0;
      }
    }
    // up and down
    const ny = y + vy * h;
    if (hits(g, x, ny)) {
      if (vy < 0) y = Math.floor(ny + EPS) + 1;
      else y = Math.floor(ny + BODY_H - EPS) - BODY_H;
      vy = 0;
    } else y = ny;
    ground = vy <= 0 && hits(g, x, y - 0.01);
    if (ground) {
      y = Math.round(y * 1e4) / 1e4;
      coyote = 0.1;
    } else coyote = Math.max(0, coyote - h);
    buffer = Math.max(0, buffer - h);
  }
  x = Math.max(HALF_W, Math.min(g.w - HALF_W, x));
  return { x, y, vx, vy, ground, coyote, buffer, prevJump: jumpHeld, facing };
}

/**
 * The block a dig or a build would hit. Always a block that does not overlap the character:
 * stick down (and not walking) is the block under the feet, stick up the block above the head, otherwise the block in front, at foot
 * height, or at head height when that one is solid and the foot one is empty (so walking into a wall and digging clears a doorway).
 */
export function aimCell(c: PlayerState, look: number, move: number, g: Grid): [number, number] {
  const row = Math.floor(c.y + 1e-4);
  if (look < -0.5 && Math.abs(move) < 0.5) return [Math.floor(c.x), row - 1];
  if (look > 0.5 && Math.abs(move) < 0.5) return [Math.floor(c.x), Math.floor(c.y + BODY_H - 1e-4) + 1];
  const col = c.facing > 0 ? Math.floor(c.x + HALF_W - 1e-4) + 1 : Math.floor(c.x - HALF_W + 1e-4) - 1;
  if (isSolid(g, col, row)) return [col, row];
  if (blockAt(g, col, row + 1) !== 0) return [col, row + 1];
  return [col, row];
}

/** True when a block at this cell would overlap the character's body. */
export function overlapsBody(c: PlayerState, cx: number, cy: number): boolean {
  return cx + 1 > c.x - HALF_W + EPS && cx < c.x + HALF_W - EPS && cy + 1 > c.y + EPS && cy < c.y + BODY_H - EPS;
}
