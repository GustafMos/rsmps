/** From rooms and a place in them to a picture: what both room nodes call. */
import type { CanvasInfo, Host, ImageValue, NodeGpu, RoomValue } from '../../types';
import { mod, postOf, viewOf, type Look, type Place } from './camera';
import { arrival, figureKey, stepRooms, type RoomState } from './live';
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
  /** "Fade in": seconds a thing takes to arrive; absent = figures pop in. */
  fade?: number;
  /** On a live page: what the page remembers, and what the visitor tapped. */
  live?: { last: RoomState | null; taps: number; tapped: number };
}

export async function drawJourney(ctx: Ctx, rooms: readonly RoomValue[], j: Journey): Promise<ImageValue & { state?: RoomState }> {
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
  // (with "Fade in" the first picture waits for those inside the screen too: the still under it has them, so they would go and come back)
  const first = j.fade !== undefined && !!j.live && !j.live.last;
  for (const L of [1, 2, 3, 4, 0]) {
    const room = view.levels[L].room;
    if (pictures.has(room)) continue;
    const screen = j.open > 0.01 && room === view.target ? Math.round(j.picture) : null;
    pictures.set(room, await loadRoom(ctx.gpu, ctx.host, rooms[room], shape, { seconds: ctx.time.seconds, wait: L === 1 || screen !== null || (first && L > 1), screen, hold: j.fade !== undefined }));
  }
  let state: RoomState | undefined;
  let post = postOf(view, j.speed, j.ripple, j.streaks, j.open);
  const live = j.live;
  // (a slow device draws one room fewer; with "Fade in" it does not, the deepest room would vanish at once)
  const far = j.fade === undefined && (ctx.host.lightness?.() ?? 1) < 0.6;
  if (live) {
    const figures = view.levels.flatMap((l) => (pictures.get(l.room)?.figures ?? []).length ? rooms[l.room].data.figures.spots.flatMap((spot, i) => (pictures.get(l.room)!.figures[spot.picture - 1]?.tex ? [figureKey(l.room, i)] : [])) : []);
    // the things whose pictures are here, in the rooms that are drawn
    const things =
      j.fade === undefined
        ? undefined
        : view.levels.slice(0, live && far ? 4 : 5).flatMap((l) => {
            const p = pictures.get(l.room);
            if (!p) return [];
            return [
              ...p.walls.flatMap((w, i) => (w ? [`${l.room}:w${i}`] : [])),
              ...rooms[l.room].data.figures.spots.flatMap((spot, i) => (p.figures[spot.picture - 1]?.tex ? [`${l.room}:f${i}`] : [])),
              ...(p.face?.tex ? [`${l.room}:a`] : []),
              ...(p.title ? [`${l.room}:t`] : []),
            ];
          });
    state = stepRooms(live.last, {
      fade: things,
      seconds: ctx.time.seconds,
      through: mod(j.position, rooms.length) - view.glassAt,
      count: rooms.length,
      speed: j.speed,
      taps: live.taps,
      tapped: live.tapped,
      picture: j.picture,
      open: j.open > 0.5,
      look: j.pointerX * 0.9,
      figures,
    });
    // the kick of going through the glass, and the lean of a turning head
    view.fov += state.fov * j.ripple * (1 - Math.min(1, j.open));
    view.roll -= state.lean * 0.006 * Math.min(1, j.sway);
    post = { ...post, rip: state.rip * j.ripple, ripAt: state.ripAge };
    // the room after the last one drawn is made ready ahead of time, one at a time, so that nothing is built in mid-flight
    const ahead = mod(view.cur + (j.speed < -0.05 ? -2 : 4), rooms.length);
    if (!pictures.has(ahead)) await loadRoom(ctx.gpu, ctx.host, rooms[ahead], shape, { seconds: ctx.time.seconds, wait: false, screen: null, hold: j.fade !== undefined });
  }
  const time = j.fade;
  const shown = state?.shown;
  const image = drawRooms(ctx.gpu, {
    // (in the editor everything is there: the picture stays a matter of position and time alone)
    fade: time === undefined ? undefined : (thing) => (shown ? arrival(shown[thing] ?? 0, thing, time) : 1),
    width,
    height,
    unit,
    view,
    rooms,
    shape,
    pictures: (i) => pictures.get(i) ?? null,
    settings: { glass: j.glass, sway: j.sway, open: j.open, vignette: j.vignette, grain: j.grain },
    post,
    live: state ? { figures: state.figs, cut: state.cut, position: mod(j.position, rooms.length),  far } : undefined,
    phase: ctx.time.phase,
    loopSeconds: ctx.time.loopSeconds,
    grainSeed: mod(Math.floor(ctx.time.phase * ctx.time.loopFrames), 997) / 997,
  });
  return state ? { ...image, state } : image;
}

/** One room seen from the front, with itself in its screen. */
export function drawFront(ctx: Ctx, room: RoomValue): Promise<ImageValue> {
  return drawJourney(ctx, [room], { position: 0, speed: 0, pointerX: 0, pointerY: 0, open: 0, sway: 1, glass: 1, ripple: 0, streaks: 0, vignette: 1, grain: 1, angle: 0, picture: 0 });
}
