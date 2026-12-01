/**
 * How well a ROOM scan is covered (pure). An object scan walks round a thing and looks inward; a room scan stands INSIDE and looks outward,
 * then moves a little and does it again. Coverage in one sentence: "for each of about three spots you stood at, how much of the way
 * round, up and down you have photographed from there".
 *
 *  - SPOTS: places stood, from the tracked position. A photo belongs to the first earlier spot within `ROOM_SPOT_RADIUS` (0.6 m, a long
 *    step; floor plan only, height is ignored), else it makes a new spot. Spots are fixed by their first photo, so they do not drift.
 *  - DIRECTIONS per spot: the way the camera looks. A ring of `ROOM_RING` (12) segments of 30 degrees at the level of the eyes (looking
 *    within 25 degrees of the horizon), `ROOM_CAP` (4) segments looking up (more than 25 degrees above it, towards the ceiling) and 4 looking
 *    down (towards the floor). A segment counts once a photo was taken looking that way from that spot: more photos looking the same way
 *    add nothing.
 *  - SCORE: the best `ROOM_SPOTS` (3) spots, each by the share of its 20 directions that are filled, averaged over 3. One spot, however
 *    thoroughly turned on, gives at most a third (turning on the spot alone makes a poor reconstruction: the camera has to MOVE so
 *    that nearby things are seen from more than one place). Neighbouring photos overlap because the level segments are 30 degrees and a
 *    phone picture is about 50 to 65 degrees wide.
 *  - A spot is DONE when at least 11 of 12 level, 3 of 4 up and 3 of 4 down segments are filled.
 * Azimuth: 0 is straight along the reference space's -Z, and turning to the RIGHT increases it.
 */
import { rotate, qNorm, type Quat, type Vec3 } from './motion-math';
import type { QualitySummary } from './scan-coverage';
import { normalizeScan, type ScanData } from './scan-data';

export const ROOM_RING = 12;
export const ROOM_CAP = 4;
/** Looking more than this far above or below the horizon counts as up or down. */
export const ROOM_LEVEL_PITCH_DEG = 25;
export const ROOM_SPOT_RADIUS = 0.6;
export const ROOM_SPOTS = 3;
export const ROOM_GOOD = 0.85;
/** A spot is done at this many filled segments per band (level, up, down). */
export const ROOM_SPOT_DONE = { level: 11, up: 3, down: 3 } as const;
/** An automatic photo is taken when the view is within this share of a segment's width around its middle (so neighbours are a full segment apart). */
export const ROOM_AZ_WINDOW = 0.7;
export const ROOM_MIN_PHOTOS = 30;
/** The room coverage's meaning, for the hint under the percentage. */
export const ROOM_MEANING = `Room coverage: at each of about ${ROOM_SPOTS} spots you stood at, how much of the way round, up and down you have photographed from there.`;

export type RoomBand = 'level' | 'up' | 'down';
export const ROOM_BANDS: readonly RoomBand[] = ['level', 'up', 'down'];
const SEGMENTS: Record<RoomBand, number> = { level: ROOM_RING, up: ROOM_CAP, down: ROOM_CAP };
export const ROOM_DIRECTIONS = ROOM_RING + 2 * ROOM_CAP;

const DEG = Math.PI / 180;
const TAU = 2 * Math.PI;

export interface RoomView {
  /** The way the camera looks. */
  band: RoomBand;
  seg: number;
  /** 0..1 across the segment (0.5 = its middle). */
  frac: number;
  /** Degrees, 0..360, turning right increases. */
  heading: number;
  /** Degrees above the horizon (negative = below). */
  pitch: number;
}

/** The forward direction of a camera (WebXR: it looks down its own -Z). */
export const roomForward = (quat: Quat): Vec3 => rotate(qNorm(quat), [0, 0, -1]);

/** Which direction cell a camera orientation falls in. */
export function roomViewOf(quat: Quat): RoomView {
  const f = roomForward(quat);
  const pitch = Math.asin(Math.max(-1, Math.min(1, f[1]))) / DEG;
  const flat = Math.hypot(f[0], f[2]);
  let az = flat > 1e-3 ? Math.atan2(f[0], -f[2]) : 0;
  if (az < 0) az += TAU;
  const band: RoomBand = pitch >= ROOM_LEVEL_PITCH_DEG ? 'up' : pitch <= -ROOM_LEVEL_PITCH_DEG ? 'down' : 'level';
  const n = SEGMENTS[band];
  const x = (az / TAU) * n;
  const seg = Math.min(n - 1, Math.floor(x));
  return { band, seg, frac: x - seg, heading: (az / DEG) % 360, pitch };
}

/** The middle of a segment, as a heading in degrees. */
export const segmentHeading = (band: RoomBand, seg: number): number => ((seg + 0.5) / SEGMENTS[band]) * 360;

export interface RoomSpot {
  /** Where the first photo here was taken. */
  pos: Vec3;
  /** Photos per direction segment. */
  level: number[];
  up: number[];
  down: number[];
  photos: number;
  /** Filled directions, of `ROOM_DIRECTIONS`. */
  filled: number;
  /** 0..1 */
  fraction: number;
  done: boolean;
}

export interface RoomReport {
  spots: RoomSpot[];
  /** 0..1: the best `ROOM_SPOTS` spots' filled shares, averaged over `ROOM_SPOTS`. */
  score: number;
  spotsDone: number;
  spotsNeeded: number;
  photos: number;
}

const hdist = (a: Vec3, b: Vec3): number => Math.hypot(a[0] - b[0], a[2] - b[2]);

/** The nearest spot within the radius of a position (index), or -1 when this would be a new spot. */
export function nearestSpot(pos: Vec3, spots: readonly { pos: Vec3 }[]): number {
  let best = -1;
  let bd = ROOM_SPOT_RADIUS;
  spots.forEach((s, i) => {
    const d = hdist(pos, s.pos);
    if (d <= bd) {
      bd = d;
      best = i;
    }
  });
  return best;
}

const newSpot = (pos: Vec3): RoomSpot => ({ pos: [...pos] as Vec3, level: new Array(ROOM_RING).fill(0), up: new Array(ROOM_CAP).fill(0), down: new Array(ROOM_CAP).fill(0), photos: 0, filled: 0, fraction: 0, done: false });
const countOf = (a: readonly number[]): number => a.reduce((n, v) => n + (v > 0 ? 1 : 0), 0);

function finishSpot(s: RoomSpot): void {
  const l = countOf(s.level);
  const u = countOf(s.up);
  const d = countOf(s.down);
  s.filled = l + u + d;
  s.fraction = s.filled / ROOM_DIRECTIONS;
  s.done = l >= ROOM_SPOT_DONE.level && u >= ROOM_SPOT_DONE.up && d >= ROOM_SPOT_DONE.down;
}

export interface RoomShot {
  pos: Vec3;
  quat: Quat;
}

/** Room coverage, from the photos alone (in the order they were taken). */
export function roomCoverageOf(shots: readonly RoomShot[]): RoomReport {
  const spots: RoomSpot[] = [];
  for (const s of shots) {
    let i = nearestSpot(s.pos, spots);
    if (i < 0) {
      spots.push(newSpot(s.pos));
      i = spots.length - 1;
    }
    const v = roomViewOf(s.quat);
    spots[i][v.band][v.seg]++;
    spots[i].photos++;
  }
  spots.forEach(finishSpot);
  const best = spots
    .map((s) => s.fraction)
    .sort((a, b) => b - a)
    .slice(0, ROOM_SPOTS);
  return { spots, score: best.reduce((a, b) => a + b, 0) / ROOM_SPOTS, spotsDone: spots.filter((s) => s.done).length, spotsNeeded: ROOM_SPOTS, photos: shots.length };
}

/** The plain line: "Room 60% covered · 2 of 3 spots". */
export const roomLine = (r: Pick<RoomReport, 'score' | 'spotsDone' | 'spotsNeeded'>): string => `Room ${Math.round(r.score * 100)}% covered · ${Math.min(r.spotsDone, r.spotsNeeded)} of ${r.spotsNeeded} spots`;

/**
 * Is a photo of this view worth taking by itself now? Yes when the view is in the middle part of a direction segment that no photo
 * from this spot has filled yet (a spot with no photos yet, because the phone has moved a step, has none filled). `shots` = every photo
 * kept or being saved.
 */
export function roomWantsShot(pos: Vec3, quat: Quat, shots: readonly RoomShot[], window = ROOM_AZ_WINDOW): boolean {
  const v = roomViewOf(quat);
  if (Math.abs(v.frac - 0.5) > window / 2) return false;
  const r = roomCoverageOf(shots);
  const i = nearestSpot(pos, r.spots);
  return i < 0 || r.spots[i][v.band][v.seg] === 0;
}

/* ------------------------------------------------------------------ what the overlay shows */

export interface RoomViewState {
  /** The spot the phone is at (1-based), or the next new number when it stands where nothing was taken yet. */
  spot: number;
  /** The phone stands at a place where no photo was taken yet. */
  fresh: boolean;
  spotsDone: number;
  spotsNeeded: number;
  score: number;
  /** For the spot the phone is at: 1 = a photo looks that way from here. */
  level: number[];
  up: number[];
  down: number[];
  /** Where the phone looks now. */
  heading: number;
  pitch: number;
  band: RoomBand;
  /** Which way to turn to reach the nearest missing level segment (null when none is missing or the phone looks up or down). */
  turn: 'left' | 'right' | null;
}

export type RoomGuidanceKind = 'slower' | 'hold' | 'left' | 'right' | 'level' | 'up' | 'down' | 'step' | 'done' | 'start';
export interface RoomGuidance {
  kind: RoomGuidanceKind;
  text: string;
}

const turnTo = (heading: number, segs: readonly number[], band: RoomBand): { dir: 'left' | 'right'; deg: number } | null => {
  let best: { dir: 'left' | 'right'; deg: number } | null = null;
  segs.forEach((n, i) => {
    if (n > 0) return;
    let d = segmentHeading(band, i) - heading;
    d -= 360 * Math.round(d / 360);
    if (!best || Math.abs(d) < best.deg - 1e-9 || (Math.abs(Math.abs(d) - best.deg) < 1e-9 && d > 0)) best = { dir: d >= 0 ? 'right' : 'left', deg: Math.abs(d) };
  });
  return best;
};

/** The state of the spot the phone is at, for the compass and the arrows. `quat` is the phone's orientation. */
export function roomViewState(report: RoomReport, pos: Vec3, quat: Quat): RoomViewState {
  const i = nearestSpot(pos, report.spots);
  const spot = i >= 0 ? report.spots[i] : null;
  const v = roomViewOf(quat);
  const flag = (a: readonly number[]) => a.map((n) => (n > 0 ? 1 : 0));
  const level = spot ? flag(spot.level) : new Array(ROOM_RING).fill(0);
  const t = v.band === 'level' ? turnTo(v.heading, level, 'level') : null;
  return { spot: i >= 0 ? i + 1 : report.spots.length + 1, fresh: i < 0, spotsDone: report.spotsDone, spotsNeeded: report.spotsNeeded, score: report.score, level, up: spot ? flag(spot.up) : new Array(ROOM_CAP).fill(0), down: spot ? flag(spot.down) : new Array(ROOM_CAP).fill(0), heading: v.heading, pitch: v.pitch, band: v.band, turn: t ? t.dir : null };
}

/** The one line of advice, by priority: steadiness, then what is missing here, then the step to a new spot. */
export function roomGuidanceFor(g: { steady: boolean; report: RoomReport; pos: Vec3; quat: Quat }): RoomGuidance {
  if (!g.steady) return { kind: 'slower', text: 'Turn more slowly and hold the phone steady' };
  const r = g.report;
  if (r.spotsDone >= r.spotsNeeded && r.score >= ROOM_GOOD) return { kind: 'done', text: 'Good: the room is covered. Press Done.' };
  const i = nearestSpot(g.pos, r.spots);
  const spot = i >= 0 ? r.spots[i] : null;
  const v = roomViewOf(g.quat);
  const number = i >= 0 ? i + 1 : r.spots.length + 1;
  if (!spot || spot.photos === 0) return v.band === 'level' ? { kind: 'start', text: `Spot ${number}: turn slowly all the way round` } : { kind: 'level', text: `Spot ${number}: hold the phone straight ahead and turn slowly all the way round` };
  if (spot.done) {
    if (r.spotsDone < r.spotsNeeded) return { kind: 'step', text: `Spot ${r.spotsDone + 1} of ${r.spotsNeeded}: take a step sideways, about a metre, and turn all the way round again` };
    return { kind: 'step', text: 'Step to one more spot and turn round once more, or press Done' };
  }
  const levelMissing = spot.level.some((n) => n === 0);
  if (levelMissing) {
    if (v.band !== 'level') return { kind: 'level', text: 'Hold the phone straight ahead and keep turning' };
    const t = turnTo(v.heading, spot.level, 'level');
    if (t && t.deg < 12) return { kind: 'hold', text: 'Hold still for a moment' };
    return t && t.dir === 'left' ? { kind: 'left', text: 'Turn to the left: part of the room is still missing' } : { kind: 'right', text: 'Keep turning to the right: part of the room is still missing' };
  }
  if (spot.up.some((n) => n === 0)) {
    if (v.band !== 'up') return { kind: 'up', text: 'Tilt the phone up to the ceiling and turn round' };
    return { kind: 'up', text: 'Keep it tilted up and turn round' };
  }
  if (spot.down.some((n) => n === 0)) {
    if (v.band !== 'down') return { kind: 'down', text: 'Tilt the phone down to the floor and turn round' };
    return { kind: 'down', text: 'Keep it tilted down and turn round' };
  }
  return { kind: 'step', text: 'Take a step sideways, about a metre, and turn all the way round again' };
}

/* ------------------------------------------------------------------ the guide drawn in the room */

export interface RoomMesh {
  tris: Float32Array;
  lines: Float32Array;
}

const RING_R = 1.4;
/** Elevation limits (degrees) of the three rows of patches drawn round the phone. */
const ROWS: Record<RoomBand, [number, number]> = { level: [-14, 14], up: [38, 74], down: [-74, -38] };

const pv = (out: number[], p: Vec3, c: [number, number, number, number]) => out.push(p[0], p[1], p[2], c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]);

/**
 * The patches drawn round the spot's middle in the room: red where no photo looks that way yet (so the part of the room that is still
 * missing glows), almost clear and green where it is done, bright yellow for the one the phone looks at. Same vertex layout as the dome.
 */
export function buildRoomMesh(centre: Vec3, state: Pick<RoomViewState, 'level' | 'up' | 'down'>, current: { band: RoomBand; seg: number } | null, alphaScale = 1): RoomMesh {
  const tris: number[] = [];
  const lines: number[] = [];
  const at = (az: number, el: number): Vec3 => {
    const c = Math.cos(el * DEG);
    return [centre[0] + RING_R * c * Math.sin(az), centre[1] + RING_R * Math.sin(el * DEG), centre[2] - RING_R * c * Math.cos(az)];
  };
  for (const band of ROOM_BANDS) {
    const n = SEGMENTS[band];
    const [e0, e1] = ROWS[band];
    for (let k = 0; k < n; k++) {
      const a0 = (k / n) * TAU;
      const a1 = ((k + 1) / n) * TAU;
      const gap = band === 'level' ? 0 : 0.05;
      const p00 = at(a0 + gap, e0);
      const p10 = at(a1 - gap, e0);
      const p01 = at(a0 + gap, e1);
      const p11 = at(a1 - gap, e1);
      const filled = state[band][k] > 0;
      const here = !!current && current.band === band && current.seg === k;
      const base: [number, number, number, number] = here ? [1, 0.9, 0.2, filled ? 0.28 : 0.5] : filled ? [0.2, 0.9, 0.3, 0.06] : [1, 0.15, 0.15, 0.3];
      const color: [number, number, number, number] = [base[0], base[1], base[2], base[3] * alphaScale];
      for (const p of [p00, p10, p11, p00, p11, p01]) pv(tris, p, color);
      const edge: [number, number, number, number] = [1, 1, 1, (filled ? 0.12 : 0.35) * alphaScale];
      for (const [p, q] of [[p00, p10], [p10, p11], [p11, p01], [p01, p00]] as [Vec3, Vec3][]) {
        pv(lines, p, edge);
        pv(lines, q, edge);
      }
    }
  }
  return { tris: new Float32Array(tris), lines: new Float32Array(lines) };
}

/* ------------------------------------------------------------------ summary after the scan */

/** The quality summary of a saved room scan, in the same shape as an object scan's (`rings` = spots done, `coverage` = the room score). */
export function roomQualitySummary(scan: ScanData, rejected = scan.rejected ?? 0): QualitySummary {
  const kept = scan.shots.length;
  const r = roomCoverageOf(scan.shots);
  const empty = { kept, rejected, coverage: r.score, rings: r.spotsDone, maxGapDeg: 0, medianDistance: 0, weakest: [] as string[], notes: [] as string[] };
  if (!kept) return { ...empty, verdict: { level: 'empty', text: 'No photos yet.' } };
  const notes: string[] = [];
  const weakest: string[] = [];
  if (kept < ROOM_MIN_PHOTOS) notes.push(`${kept} photos is few: aim for at least ${ROOM_MIN_PHOTOS} for a room.`);
  if (r.spots.filter((s) => s.photos >= 6).length < 2) notes.push('Everything was taken from one spot: step sideways about a metre and turn round again, so nearby things are seen from more than one place.');
  else if (r.spotsDone < r.spotsNeeded) notes.push(`${r.spotsDone} of ${r.spotsNeeded} spots were turned all the way round. Do one more.`);
  const bands = ROOM_BANDS.map((b) => ({ b, total: r.spots.reduce((n, s) => n + s[b].length, 0), have: r.spots.reduce((n, s) => n + countOf(s[b]), 0) }));
  const word: Record<RoomBand, string> = { level: 'the way round', up: 'the ceiling', down: 'the floor' };
  for (const x of bands.sort((a, b) => a.have / a.total - b.have / b.total)) if (x.total && x.have / x.total < 0.5 && r.spots.length) weakest.push(word[x.b]);
  if (weakest.length) notes.push(`Thinnest: ${weakest.join(', ')}.`);
  if (rejected) notes.push(`${rejected} photo${rejected === 1 ? ' was' : 's were'} left out for being blurry.`);
  let verdict: QualitySummary['verdict'];
  if (kept < ROOM_MIN_PHOTOS) verdict = { level: 'few', text: `Too few photos: aim for at least ${ROOM_MIN_PHOTOS}` };
  else if (r.score >= ROOM_GOOD && r.spotsDone >= r.spotsNeeded) verdict = { level: 'good', text: 'Good for reconstruction' };
  else verdict = { level: 'usable', text: weakest.length ? `Usable, but ${weakest[0]} is thin` : 'Usable, but more spots would help' };
  return { ...empty, weakest, verdict, notes };
}

/** Convenience for readers that only have raw stored data. */
export const roomReportOfScan = (raw: unknown): RoomReport => roomCoverageOf(normalizeScan(raw).shots);
