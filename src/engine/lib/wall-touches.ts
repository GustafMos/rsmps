/**
 * The fingers on a Screen Wall, read once and placed: shared by the Screen Wall's Touches output and by Screen Touch.
 *
 * Contract with the app (src/io/wall-touch.ts, answered through `Host.signal('wall.<room>', name)`): `live` 1 while the room is open here,
 * `count`, `x` / `y` (the finger that went down last; when it lifts the newest of those still down takes over; with none down, where it last
 * was), `tap` (1 for a moment), `x.i` `y.i` `id.i` `screen.i` `age.i` for finger i (oldest first), and `fit`, `pw`, `ph` (how the picture
 * lies on the wall: 0 fill / 1 stretch, the wall picture's pixels). An export has no fingers: `export` answers 1 then.
 */
import type { Host, PointsValue, WallTouches } from '../types';
import { IDENTITY_FRAME, readAspect, wallFrame, wallToFrame } from './wall-layout';

const MAX_FINGERS = 10;
/** The Touches points lie like a picture turned into points does: 4 scene units wide, centred on the origin, y up (see PointsValue). */
const POINTS_WIDTH = 4;

export const NO_TOUCHES: WallTouches = { state: 'none', pw: 0, ph: 0, fit: 'fill', fingers: [], x: 0.5, y: 0.5, tap: 0 };

/** Read the room's fingers now, in wall space. `seconds` is only asked for when there is a room. */
export function readWallTouches(host: Host, room: string, seconds: () => number): WallTouches {
  if (!room) return NO_TOUCHES;
  if (!host.signal) return { ...NO_TOUCHES, state: 'export' };
  const id = `wall.${room}`;
  const t = seconds();
  const sig = (name: string): number => {
    const v = host.signal!(id, name, t) ?? 0;
    return Number.isFinite(v) ? v : 0;
  };
  if (sig('export') === 1) return { ...NO_TOUCHES, state: 'export' };
  if (sig('live') !== 1) return { ...NO_TOUCHES, state: 'closed' };
  const pw = sig('pw');
  const ph = sig('ph');
  const fit = sig('fit') === 1 ? 'stretch' : 'fill';
  const n = Math.min(MAX_FINGERS, Math.max(0, Math.round(sig('count'))));
  const fingers: WallTouches['fingers'] = [];
  for (let i = 0; i < n; i++) fingers.push({ x: sig(`x.${i}`), y: sig(`y.${i}`), id: sig(`id.${i}`), screen: sig(`screen.${i}`), age: sig(`age.${i}`) });
  return { state: 'live', pw, ph, fit, fingers, x: sig('x'), y: sig('y'), tap: sig('tap') === 1 ? 1 : 0 };
}

export interface PlacedTouches {
  fingers: WallTouches['fingers'];
  x: number;
  y: number;
  /** width / height of the space the positions are in */
  aspect: number;
}

/**
 * Wall space to the coordinates of `picture`, the picture wired into the wall (Fill cuts it to the wall's shape, Stretch squeezes it).
 * Without a picture, wall space is used as it is (right for Stretch, and for a picture of the wall's own shape).
 */
export function placeTouches(r: WallTouches, picture?: { width: number; height: number } | null): PlacedTouches {
  const sized = r.pw > 0 && r.ph > 0;
  const frame = picture && sized ? wallFrame(r.pw, r.ph, picture.width, picture.height, r.fit) : IDENTITY_FRAME;
  const at = (x: number, y: number) => (r.state === 'live' ? wallToFrame([x, y], frame) : [x, y]);
  const fingers = r.fingers.map((f) => {
    const [x, y] = at(f.x, f.y);
    return { ...f, x, y };
  });
  const [x, y] = at(r.x, r.y);
  const aspect = r.state !== 'live' ? 16 / 9 : picture ? picture.width / Math.max(1, picture.height) : sized ? readAspect(r.pw / r.ph) : 16 / 9;
  return { fingers, x, y, aspect };
}

/** Every finger as a point with its `id`, `screen` and `age` (seconds). */
export function touchPoints(p: Pick<PlacedTouches, 'fingers' | 'aspect'>): PointsValue {
  const n = p.fingers.length;
  const P = new Float32Array(n * 3);
  const id = new Float32Array(n);
  const screen = new Float32Array(n);
  const age = new Float32Array(n);
  p.fingers.forEach((f, i) => {
    P[i * 3] = (f.x - 0.5) * POINTS_WIDTH;
    P[i * 3 + 1] = (0.5 - f.y) * (POINTS_WIDTH / p.aspect);
    id[i] = f.id;
    screen[i] = f.screen;
    age[i] = f.age;
  });
  return { kind: 'points', count: n, P, attrs: { id: { size: 1, data: id }, screen: { size: 1, data: screen }, age: { size: 1, data: age } } };
}
