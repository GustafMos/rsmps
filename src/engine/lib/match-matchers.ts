/**
 * The patterns Match Cut can look for. A matcher takes one small picture and answers where the pattern is (or null); another
 * pattern (say a drawn region compared with image features) plugs in as one more entry here.
 */
import { FACE_DETECT_MESSAGES, FACE_DETECT_MODEL, getFaceDetectService } from './face-detect-bridge';
import { FIND_OBJECTS_MESSAGES, getFindObjectsService, shapesReadyHint } from './find-objects-bridge';
import { parseLookFor } from './find-objects-math';
import { findCircle, findColorBlob, type Match } from './match-find';

export type MatchPattern = 'circle' | 'color' | 'face' | 'object';

export interface MatchOptions {
  color: readonly number[];
  tolerance: number;
  lookFor: string;
}

export interface Matcher {
  /** Longest side of the pictures it wants to look at. */
  side: number;
  /** `rgba` is straight sRGB RGBA. */
  find(rgba: Uint8ClampedArray, width: number, height: number): Promise<Match | null> | Match | null;
}

export const MATCHERS: Record<MatchPattern, (o: MatchOptions) => Promise<Matcher> | Matcher> = {
  circle: () => ({ side: 320, find: findCircle }),
  color: (o) => ({ side: 256, find: (rgba, w, h) => findColorBlob(rgba, w, h, o.color, o.tolerance) }),
  // Faces: the finder of Face Tracker. The clearest big face; the eyes give the tilt.
  face: async () => {
    const service = getFaceDetectService();
    if (!service) throw new Error(FACE_DETECT_MESSAGES.noRuntime);
    const engine = await service.open();
    return {
      side: FACE_DETECT_MODEL.long,
      async find(rgba, w, h) {
        const faces = await engine.detect(rgba, w, h, { threshold: 0.5, max: 8 });
        let best: Match | null = null;
        let rank = 0;
        for (const f of faces) {
          const [x0, y0, x1, y1] = f.box;
          const size = y1 - y0;
          const r = f.score * Math.sqrt(Math.max(0, size));
          if (r <= rank) continue;
          rank = r;
          const [a, b] = f.points;
          const angle = a && b ? Math.atan2((b[1] - a[1]) * h, (b[0] - a[0]) * w) : 0;
          best = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size, angle, score: f.score };
        }
        return best;
      },
    };
  },
  // Objects: the finder of Object Detection. `size` is the side of a square of the box's area, so tall and wide things compare.
  object: async (o) => {
    const service = getFindObjectsService();
    if (!service) throw new Error(FIND_OBJECTS_MESSAGES.noRuntime);
    const engine = await service.open();
    const lookFor = parseLookFor(o.lookFor);
    let time = 0;
    return {
      side: 768,
      async find(rgba, w, h) {
        time += 1000;
        const answer = await engine.detect(rgba, w, h, time, 'match-cut', { sure: 0.25, max: 10, minArea: 0.005, lookFor, shapes: shapesReadyHint() === true });
        let best: Match | null = null;
        let rank = 0;
        for (const f of answer.objects) {
          const [x0, y0, x1, y1] = f.box;
          const size = Math.sqrt(Math.max(0, (x1 - x0) * w * (y1 - y0) * h)) / h;
          const r = f.score * Math.sqrt(size);
          if (r <= rank) continue;
          rank = r;
          best = { cx: (x0 + x1) / 2, cy: (y0 + y1) / 2, size, angle: 0, score: f.score };
        }
        return best;
      },
    };
  },
};
