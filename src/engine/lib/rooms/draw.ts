/** From rooms and a place in them to a picture: what both room nodes call. */
import type { CanvasInfo, Host, ImageValue, NodeGpu, RoomValue } from '../../types';
import { mod, postOf, viewOf, type Look, type Place } from './camera';
import { loadRoom } from './load';
import { drawRooms, type RoomPictures } from './render';
import { screenOf, shapeOf } from './sets';

interface Ctx {
  gpu: NodeGpu;
  host: Host;
  canvas: CanvasInfo;
  time: { phase: number; seconds: number; loopSeconds: number; loopFrames: number };
}

export interface Journey extends Omit<Look, 'phase' | 'loopSeconds'> {
  glass: number;
  ripple: number;
  streaks: number;
  vignette: number;
  grain: number;
  angle: number;
  picture: number;
}

export async function drawJourney(ctx: Ctx, rooms: readonly RoomValue[], j: Journey): Promise<ImageValue> {
  const { width, height, unit } = ctx.canvas;
  const aspect = width / height;
  const shape = shapeOf(aspect, j.angle);
  const places = new Map<number, Place>();
  const place = (i: number): Place => {
    let p = places.get(i);
    if (!p) {
      const { k, ap } = screenOf(rooms[i].data, shape);
      places.set(i, (p = { k, ap, T: [ap.x, ap.y - (k * shape.H) / 2, -shape.D] }));
    }
    return p;
  };
  const look: Look = { ...j, phase: ctx.time.phase, loopSeconds: ctx.time.loopSeconds };
  const view = viewOf(look, rooms.length, place, shape, aspect, width >= 1100);
  const pictures = new Map<number, RoomPictures>();
  // this room's things first (only these are waited for on a live page), then the ones inside its screen and around it
  for (const L of [1, 2, 3, 4, 0]) {
    const room = view.levels[L].room;
    if (pictures.has(room)) continue;
    const screen = j.open > 0.01 && room === view.target ? Math.round(j.picture) : null;
    pictures.set(room, await loadRoom(ctx.gpu, ctx.host, rooms[room], shape, { seconds: ctx.time.seconds, wait: L === 1 || screen !== null, screen }));
  }
  return drawRooms(ctx.gpu, {
    width,
    height,
    unit,
    view,
    rooms,
    shape,
    pictures: (i) => pictures.get(i) ?? null,
    settings: { glass: j.glass, sway: j.sway, open: j.open, vignette: j.vignette, grain: j.grain },
    post: postOf(view, j.speed, j.ripple, j.streaks, j.open),
    phase: ctx.time.phase,
    loopSeconds: ctx.time.loopSeconds,
    grainSeed: mod(Math.floor(ctx.time.phase * ctx.time.loopFrames), 997) / 997,
  });
}

/** One room seen from the front, with itself in its screen. */
export function drawFront(ctx: Ctx, room: RoomValue): Promise<ImageValue> {
  return drawJourney(ctx, [room], { position: 0, speed: 0, pointerX: 0, pointerY: 0, open: 0, sway: 1, glass: 1, ripple: 0, streaks: 0, vignette: 1, grain: 1, angle: 0, picture: 0 });
}
