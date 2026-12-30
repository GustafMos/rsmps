/**
 * Hands as the Hand Tracking node sees them: 21 points per hand in MediaPipe order (0 wrist; thumb 1-4, index 5-8, middle 9-12,
 * ring 13-16, little 17-20; the last of each is the tip), and the four-cornered frame made from fingertips.
 */
import { OneEuro, smoothingParams } from './body-pose';

export const HAND_POINT_COUNT = 21;
export const THUMB_TIP = 4;
export const INDEX_TIP = 8;
export const MIDDLE_TIP = 12;
export const LITTLE_TIP = 20;

/** Point pairs joined by a line in the drawing. */
export const HAND_BONES: [number, number][] = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [0, 17], [17, 18], [18, 19], [19, 20],
];

export type Pt = [number, number];

export interface Hand {
  /** The points in the picture, normalised 0..1 (x right, y DOWN). Length 21. */
  image: Pt[];
}

export function convertHand(points: { x: number; y: number }[]): Hand {
  const clamp = (v: number) => Math.max(0, Math.min(1, v));
  return { image: Array.from({ length: HAND_POINT_COUNT }, (_, i): Pt => [clamp(points[i]?.x ?? 0), clamp(points[i]?.y ?? 0)]) };
}

export type FrameFrom = 'two' | 'one';

/**
 * The four corners of the finger frame, or null when the hands it needs are not there. Sorted by angle around their middle, so the outline
 * never crosses itself however the hands are turned.
 */
export function fingerFrame(hands: Hand[], from: FrameFrom): Pt[] | null {
  let pts: Pt[];
  if (from === 'two') {
    if (hands.length < 2) return null;
    pts = [hands[0].image[THUMB_TIP], hands[0].image[INDEX_TIP], hands[1].image[THUMB_TIP], hands[1].image[INDEX_TIP]];
  } else {
    if (!hands.length) return null;
    pts = [THUMB_TIP, INDEX_TIP, MIDDLE_TIP, LITTLE_TIP].map((i) => hands[0].image[i]);
  }
  const cx = pts.reduce((s, p) => s + p[0], 0) / 4;
  const cy = pts.reduce((s, p) => s + p[1], 0) / 4;
  return [...pts].sort((a, b) => Math.atan2(a[1] - cy, a[0] - cx) - Math.atan2(b[1] - cy, b[0] - cx));
}

interface Track {
  id: number;
  hand: Hand;
  lastSeen: number;
  filters: OneEuro[];
}

/** A hand the finder misses for up to this long stays where it was, so the frame does not blink. */
export const HAND_HOLD_SECONDS = 0.25;

/**
 * One filter set per hand, matched frame to frame by the nearest wrist, so the first hand stays the first. A time that goes back or leaps
 * ahead starts fresh.
 */
export function createHandSmoother() {
  let tracks: Track[] = [];
  let lastT = -Infinity;
  let nextId = 0;
  return {
    apply(hands: Hand[], tSeconds: number, smoothing: number, max: number): Hand[] {
      const dt = tSeconds - lastT;
      if (!(dt >= 0) || dt > 1) tracks = [];
      lastT = tSeconds;
      const params = smoothingParams(smoothing);
      const used = new Set<Track>();
      for (const hand of hands) {
        const w = hand.image[0];
        let best: Track | null = null;
        let bd = 0.25;
        for (const t of tracks) {
          if (used.has(t)) continue;
          const d = Math.hypot(t.hand.image[0][0] - w[0], t.hand.image[0][1] - w[1]);
          if (d < bd) {
            bd = d;
            best = t;
          }
        }
        const track: Track = best ?? { id: nextId++, hand, lastSeen: tSeconds, filters: Array.from({ length: HAND_POINT_COUNT * 2 }, () => new OneEuro()) };
        if (!best) tracks.push(track);
        used.add(track);
        // the same frame rendered again (a paused picture) keeps what it had
        if (best && dt === 0) continue;
        const step = best ? tSeconds - track.lastSeen : 0;
        const f = track.filters;
        track.hand = params ? { image: hand.image.map((p, i): Pt => [f[i * 2].filter(p[0], step, params), f[i * 2 + 1].filter(p[1], step, params)]) } : hand;
        track.lastSeen = tSeconds;
      }
      tracks = tracks.filter((t) => used.has(t) || tSeconds - t.lastSeen <= HAND_HOLD_SECONDS);
      // hands seen now come before held ones, so a held ghost never pushes out a real hand
      const kept = [...tracks].sort((a, b) => Number(used.has(b)) - Number(used.has(a)) || a.id - b.id).slice(0, max);
      return kept.sort((a, b) => a.id - b.id).map((t) => t.hand);
    },
  };
}

export type HandSmoother = ReturnType<typeof createHandSmoother>;
