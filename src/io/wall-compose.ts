/**
 * Screen Wall, the live part: the pure decisions (no DOM, no network), so they can be tested. The sockets and video are in wall.ts.
 *  - who gets which code (the lowest free one), how a joined screen is written into the node's `screens` list;
 *  - what each screen is told (`show`, `place`) from the list, the mode and the wall picture size;
 *  - the words: the line on the node, the "not in the photo" notes, the relay-too-old message.
 */
import { WALL_COUNT } from '../engine/lib/wall-code';
import { MAX_WALL_SCREENS, codeQuadFromQuad, cssMatrix3d, screenMatrix, type WallScreen } from '../engine/lib/wall-layout';
import { wallPictureSize } from '../engine/lib/wall-picture';
import { MAX_NAME } from '../../crowd-relay/shared/protocol';
import { matrixCss } from '../../crowd-relay/shared/wall';

/** All screens show their code (to take a photo) or the picture. */
export type WallMode = 'codes' | 'picture';

export const WALL_RELAY_OLD = 'Your relay is from before Screen Wall. Deploy it again: same button as the first time.';

/** What a screen reports when it joins. */
export interface JoinInfo { client: string; name: string; w: number; h: number }

/** The lowest wall code not in `used`, or -1 when all are taken. */
export function lowestFreeCode(used: Iterable<number>): number {
  const taken = new Set(used);
  for (let c = 0; c < WALL_COUNT; c++) if (!taken.has(c)) return c;
  return -1;
}

const cleanName = (s: string): string => s.replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, MAX_NAME);

/**
 * A screen said hello. The list after it:
 *  - an unknown client becomes a new screen with the lowest free code (no place yet: `found: false`, until the next photo);
 *  - a known client (same id: a reconnect) keeps its code, place, name and switch; when its size changed, the place is unknown again;
 *  - a full wall (48 screens) adds nothing (`refused`).
 * `changed` is false when the list is exactly as before.
 */
export function applyJoin(list: readonly WallScreen[], join: JoinInfo): { list: WallScreen[]; screen: WallScreen | null; isNew: boolean; changed: boolean; refused: boolean } {
  const i = list.findIndex((s) => s.id === join.client);
  if (i >= 0) {
    const s = list[i];
    if (s.w === join.w && s.h === join.h) return { list: [...list], screen: s, isNew: false, changed: false, refused: false };
    const next = { ...s, w: join.w, h: join.h, found: false as const };
    return { list: list.map((x, k) => (k === i ? next : x)), screen: next, isNew: false, changed: true, refused: false };
  }
  const code = lowestFreeCode(list.map((s) => s.code));
  if (code < 0 || list.length >= MAX_WALL_SCREENS) return { list: [...list], screen: null, isNew: false, changed: false, refused: true };
  const name = cleanName(join.name) || 'Screen';
  const screen: WallScreen = { id: join.client, name: `${name} ${list.length + 1}`.slice(0, 40), code, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: join.w, h: join.h, on: true, found: false };
  return { list: [...list, screen], screen, isNew: true, changed: true, refused: false };
}

/** The wall picture's pixel size from the node's settings. */
export const pictureOf = (p: Readonly<Record<string, unknown>>, aspect: number): { width: number; height: number } => wallPictureSize(aspect, Number(p.quality));

export interface ShowMsg { what: 'code' | 'picture' | 'blank'; code: number; n: number }
export interface PlaceMsg { m: number[] | null; pw: number; ph: number }

/** In the picture: a screen that was found in the photo and is switched on. */
export const inPicture = (s: WallScreen): boolean => s.on && s.found !== false;

/** What one screen is told to show. `n` is its number in the list (1-based). */
export function showFor(s: WallScreen, n: number, mode: WallMode): ShowMsg {
  if (mode === 'picture' && !s.on) return { what: 'blank', code: s.code, n };
  return { what: mode === 'picture' && inPicture(s) ? 'picture' : 'code', code: s.code, n };
}

/** Where the wall picture goes on one screen: the CSS matrix for a picture element of `pw` x `ph`; null when the screen is not in the picture. */
export function placeFor(s: WallScreen, aspect: number, pw: number, ph: number): PlaceMsg {
  if (!inPicture(s)) return { m: null, pw, ph };
  const m = cssMatrix3d(screenMatrix(s.quad, aspect, s.w, s.h), pw, ph);
  return { m: m.every(Number.isFinite) ? m : null, pw, ph };
}

/** What a wired display's window draws, from the node's list (the same decisions a phone page makes from `show` and `place`). */
export interface WiredView {
  what: 'code' | 'picture' | 'blank';
  code: number;
  n: number;
  /** The style of the picture element when `what` is 'picture'. */
  pic: { width: string; height: string; transform: string } | null;
}

/**
 * What the window of wired screen `id` shows. `size` is the window's real size in CSS px. A wired screen that already has a place KEEPS it
 * when the window's size changes (a window that went full screen is still the same physical screen): the quad stays and the picture's
 * matrix maps it to the new size, so the picture goes on showing. A screen with no place shows its code. Null when the screen is not in the list.
 */
export function wiredView(list: readonly WallScreen[], id: string, aspect: number, pw: number, ph: number, mode: WallMode, size: { w: number; h: number }): WiredView | null {
  const i = list.findIndex((s) => s.id === id);
  if (i < 0) return null;
  const s = list[i];
  const show = showFor(s, i + 1, mode);
  const place = placeFor({ ...s, w: size.w, h: size.h }, aspect, pw, ph);
  if (show.what === 'picture' && place.m) return { ...show, what: 'picture', pic: { width: `${pw}px`, height: `${ph}px`, transform: matrixCss(place.m) } };
  return { ...show, what: show.what === 'blank' ? 'blank' : 'code', pic: null };
}

/**
 * A wired window reports its real size. The list after it, or null when nothing changes. A screen that has a place keeps it (the same
 * physical rectangle on the wall: only w / h change) and is marked `resized`, because the photo may have been taken in the other size;
 * the next photo clears the mark. A screen with no place just takes the size.
 */
export function applySize(list: readonly WallScreen[], id: string, w: number, h: number): WallScreen[] | null {
  const i = list.findIndex((s) => s.id === id);
  if (i < 0 || w < 1 || h < 1) return null;
  const s = list[i];
  if (s.w === w && s.h === h) return null;
  const placed = s.found !== false;
  const next: WallScreen = placed ? { ...s, w, h, codeQuad: codeQuadFromQuad(s.quad, w, h), resized: true } : { ...s, w, h };
  return list.map((x, k) => (k === i ? next : x));
}

/** The line under a screen that has no place yet (`found: false`): what to do next, in plain words. */
export function unplacedLine(list: readonly WallScreen[], s: WallScreen, o: { shotBy: boolean; here: boolean }): string {
  if (o.shotBy) return 'Took the photo. It is not in the photo, so place it by hand.';
  // no screen has a place yet: this is the first photo that is still to come
  if (list.every((x) => x.found === false)) return !o.here && s.wired ? 'Start it to show its code, then take the photo' : 'Showing its code: take the photo';
  return o.here ? 'Not in the photo. Take the photo again with its code showing, or place it by hand.' : 'Not in the photo';
}

/** The line under a screen that has a place but needs a look (empty when nothing). */
export function placeNote(s: WallScreen): string {
  if (s.found === false) return '';
  if (s.resized) return 'Its size changed since the photo: take the photo again if it looks off';
  if (s.check) return 'Check its place';
  return '';
}

/** A new wired display entry: "Display 2", "Display 3" ... (the main display is 1), the next free code, a monitor shape, no place yet. A full wall adds nothing. */
export function addWiredScreen(list: readonly WallScreen[]): WallScreen[] {
  const code = lowestFreeCode(list.map((s) => s.code));
  if (code < 0 || list.length >= MAX_WALL_SCREENS) return [...list];
  const names = new Set(list.map((s) => s.name));
  let n = 2;
  while (names.has(`Display ${n}`)) n++;
  const used = new Set(list.map((s) => s.id));
  let k = list.length + 1;
  while (used.has(`s${k}`)) k++;
  return [...list, { id: `s${k}`, name: `Display ${n}`, code, quad: [[0, 0], [1, 0], [1, 1], [0, 1]], w: 1280, h: 720, on: true, found: false, wired: true }];
}

export interface ScreenState {
  /** the screen is connected and has said hello */
  here: boolean;
  /** a video connection to it is up */
  rtc: boolean;
  /** this device is taking the photo */
  camera: boolean;
}
export type DotState = 'connecting' | 'code' | 'picture' | 'lost' | 'camera';

/** The status dot of one screen in the panel. */
export function dotOf(s: WallScreen, st: ScreenState | undefined, mode: WallMode): DotState {
  if (!st?.here) return 'lost';
  if (st.camera) return 'camera';
  if (showFor(s, 0, mode).what === 'picture') return st.rtc ? 'picture' : 'connecting';
  return 'code';
}

export const DOT_TEXT: Record<DotState, string> = { connecting: 'Connecting', code: 'Showing its code', picture: 'Showing the picture', lost: 'Not connected', camera: 'Taking the photo' };

/** The line on the node face. */
export function liveSummary(list: readonly WallScreen[], states: ReadonlyMap<string, ScreenState>, mode: WallMode, room: { made: boolean; norelay?: boolean; ended?: boolean; offline?: boolean; failed?: boolean }): string {
  const wired = list.filter((s) => s.wired).length;
  // wired displays need no relay: with only those, the room's state is not what the line is about
  const noRoomNeeded = !room.made && wired > 0 && wired === list.length;
  if (!noRoomNeeded && !room.made && room.failed) return 'Could not make the room: select this node';
  if (!room.made && !noRoomNeeded) return room.norelay ? 'Needs your relay: one-time setup in the inspector' : 'making the room…';
  if (!noRoomNeeded && room.ended) return 'room ended: make a new one';
  if (!noRoomNeeded && room.offline) return 'reconnecting…';
  const here = [...states.values()].filter((s) => s.here).length;
  const total = Math.max(list.length, here);
  if (total === 0) return 'No screens yet: scan the QR code on each device';
  const showing = list.filter((s) => dotOf(s, states.get(s.id), mode) === 'picture').length;
  const n = `${total} screen${total === 1 ? '' : 's'}${wired ? ` · ${wired} wired` : ''}`;
  if (showing > 0) return `${n} · ${showing} showing the picture`;
  const lost = list.filter((s) => s.found === false).length;
  return list.length && lost === list.length ? `${n} · take a photo of them` : `${n} · none showing the picture yet`;
}

/** "Screen 4 was not in the photo" notes: the screens that are here (or in the list) but have no place after the last photo. */
export function notInPhoto(list: readonly WallScreen[]): string[] {
  return list.map((s, i) => (s.found === false ? `Screen ${i + 1} was not in the photo` : '')).filter(Boolean);
}

/** The video bitrate for the quality setting (bits per second, for the one picture sent to every screen). */
export function bitrateFor(quality: unknown): number {
  const q = Number(quality);
  return q <= 1280 ? 4_000_000 : q <= 1920 ? 8_000_000 : q <= 2560 ? 12_000_000 : 20_000_000;
}

/** Frames a second of the video sent. */
export const WALL_FPS = 30;

/** Keep a place message at most `perSecond` times a second: returns how long to wait before sending (0 = now). */
export function throttleWait(lastAt: number, now: number, perSecond = 10): number {
  const gap = 1000 / perSecond;
  return Math.max(0, lastAt + gap - now);
}
