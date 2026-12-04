/**
 * Body pose helpers (pure): the 33 point names, the bones for a stick figure, the conversion from the pose model's own axes to the
 * `body` contract (src/engine/types.ts `BodyPerson`), and a jitter smoother (One Euro filter) that follows each person over time.
 */
import type { BodyPerson } from '../types';

/** The 33 points, in the model's order (BlazePose). */
export const BODY_POINTS = [
  'nose', 'left eye inner', 'left eye', 'left eye outer', 'right eye inner', 'right eye', 'right eye outer', 'left ear', 'right ear',
  'mouth left', 'mouth right', 'left shoulder', 'right shoulder', 'left elbow', 'right elbow', 'left wrist', 'right wrist',
  'left pinky', 'right pinky', 'left index', 'right index', 'left thumb', 'right thumb', 'left hip', 'right hip', 'left knee', 'right knee',
  'left ankle', 'right ankle', 'left heel', 'right heel', 'left foot index', 'right foot index',
] as const;

export const BODY_POINT_COUNT = BODY_POINTS.length;

export const POINT = Object.fromEntries(BODY_POINTS.map((n, i) => [n.replace(/ (\w)/g, (_, c: string) => c.toUpperCase()), i])) as Record<string, number>;

/** Pairs of point indices to join when drawing a stick figure. */
export const BODY_BONES: readonly (readonly [number, number])[] = [
  [0, 1], [1, 2], [2, 3], [3, 7], [0, 4], [4, 5], [5, 6], [6, 8], [9, 10],
  [11, 12], [11, 13], [13, 15], [15, 17], [15, 19], [15, 21], [17, 19],
  [12, 14], [14, 16], [16, 18], [16, 20], [16, 22], [18, 20],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
];

export interface RawLandmark {
  x: number;
  y: number;
  z: number;
  visibility?: number;
}

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

/**
 * One person from the pose model's output to the contract.
 * The model's world points are metres from the middle of the hips with +x toward the picture's right, +y DOWN, and z smaller = closer
 * to the camera. The contract has +y UP and +z toward the camera, so y and z flip sign. Picture points are normalised, y down, as is.
 */
export function convertPerson(image: RawLandmark[], world: RawLandmark[]): BodyPerson {
  const n = BODY_POINT_COUNT;
  const out: BodyPerson = { world: [], image: [], visibility: [], score: 0 };
  let sum = 0;
  for (let i = 0; i < n; i++) {
    const w = world[i] ?? { x: 0, y: 0, z: 0 };
    const im = image[i] ?? { x: 0, y: 0, z: 0 };
    out.world.push([w.x, 0 - w.y, 0 - w.z]); // `0 -`, not a minus sign: a zero must stay +0
    out.image.push([clamp01(im.x), clamp01(im.y)]);
    const v = Math.max(0, Math.min(1, image[i]?.visibility ?? world[i]?.visibility ?? 0));
    out.visibility.push(v);
    sum += v;
  }
  out.score = sum / n;
  return out;
}

/** Centre of the hips in the picture (0..1), the key for telling people apart from frame to frame. */
export function hipCentre(p: BodyPerson): [number, number] {
  const a = p.image[23];
  const b = p.image[24];
  return [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
}

// ---------------------------------------------------------------------------------------------------------------------------------
// One Euro filter (Casiez, Roussel, Vogel 2012): smooths hard when a point is still, lets go when it moves fast.

export interface OneEuroParams {
  /** Lowest cutoff in Hz: lower is smoother and laggier. */
  minCutoff: number;
  /** How quickly the cutoff opens with speed: higher follows fast moves with less lag. */
  beta: number;
}

const alphaFor = (cutoff: number, dt: number) => {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
};

export class OneEuro {
  private x: number | null = null;
  private dx = 0;
  filter(value: number, dt: number, p: OneEuroParams): number {
    if (this.x === null || !(dt > 0)) {
      this.x = value;
      this.dx = 0;
      return value;
    }
    const rawD = (value - this.x) / dt;
    const ad = alphaFor(1, dt);
    this.dx += ad * (rawD - this.dx);
    const cutoff = p.minCutoff + p.beta * Math.abs(this.dx);
    this.x += alphaFor(cutoff, dt) * (value - this.x);
    return this.x;
  }
}

/** The 0..1 Smoothing slider as filter settings. 0 = off. */
export function smoothingParams(smoothing: number): OneEuroParams | null {
  const s = Math.max(0, Math.min(1, smoothing));
  if (s <= 0) return null;
  // 0.5 -> about 3 Hz, 1 -> 0.3 Hz, small -> 30 Hz
  return { minCutoff: 30 * Math.pow(0.01, s), beta: 1.5 };
}

interface Track {
  id: number;
  centre: [number, number];
  lastSeen: number;
  filters: OneEuro[]; // 33 * (3 world + 2 image)
}

/**
 * Keeps one filter set per person. People are matched from frame to frame by the nearest hip centre, so the first person stays the first.
 * `apply` is called with each new frame's people and the frame time in seconds; a time that goes back (or leaps ahead) starts fresh.
 */
export function createPoseSmoother() {
  let tracks: Track[] = [];
  let lastT = -Infinity;
  let nextId = 0;
  const reset = () => {
    tracks = [];
    lastT = -Infinity;
  };
  const apply = (people: BodyPerson[], tSeconds: number, smoothing: number): BodyPerson[] => {
    const params = smoothingParams(smoothing);
    const dt = tSeconds - lastT;
    if (!(dt > 0) || dt > 1) tracks = [];
    lastT = tSeconds;
    if (!params) {
      tracks = [];
      return people;
    }
    const used = new Set<Track>();
    const out: { track: Track; person: BodyPerson }[] = [];
    for (const person of people) {
      const c = hipCentre(person);
      let best: Track | null = null;
      let bd = 0.3;
      for (const t of tracks) {
        if (used.has(t)) continue;
        const d = Math.hypot(t.centre[0] - c[0], t.centre[1] - c[1]);
        if (d < bd) {
          bd = d;
          best = t;
        }
      }
      const track = best ?? { id: nextId++, centre: c, lastSeen: tSeconds, filters: Array.from({ length: BODY_POINT_COUNT * 5 }, () => new OneEuro()) };
      if (!best) tracks.push(track);
      used.add(track);
      track.centre = c;
      track.lastSeen = tSeconds;
      const step = best ? dt : 0;
      const f = track.filters;
      const world: [number, number, number][] = [];
      const image: [number, number][] = [];
      for (let i = 0; i < BODY_POINT_COUNT; i++) {
        const w = person.world[i];
        const m = person.image[i];
        world.push([f[i * 5].filter(w[0], step, params), f[i * 5 + 1].filter(w[1], step, params), f[i * 5 + 2].filter(w[2], step, params)]);
        image.push([f[i * 5 + 3].filter(m[0], step, params), f[i * 5 + 4].filter(m[1], step, params)]);
      }
      out.push({ track, person: { ...person, world, image } });
    }
    tracks = tracks.filter((t) => tSeconds - t.lastSeen < 0.5);
    out.sort((a, b) => a.track.id - b.track.id);
    return out.map((o) => o.person);
  };
  return { apply, reset };
}

export type PoseSmoother = ReturnType<typeof createPoseSmoother>;
