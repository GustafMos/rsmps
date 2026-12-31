/**
 * Animal faces for Match Cut: "cat face" in the Object pattern's Look for. The finder of Animal Pose gives the eyes and the nose;
 * they say where the face is, how big it is and how it is tilted.
 */
import type { AnimalFound, AnimalKind } from './animal-pose-bridge';
import type { Match } from './match-find';

/** Heatmap peak below which an eye or the nose does not count as seen. */
const SEEN = 0.2;

/** Which animals the Look for names ask faces of, or null when they ask for no animal face. */
export function animalFaceKind(lookFor: readonly string[]): AnimalKind | null {
  const kinds = new Set<AnimalKind>();
  for (const name of lookFor) {
    const m = /^(cat|dog|animal|pet)s? (?:face|head)$/.exec(name);
    if (m) kinds.add(m[1] === 'cat' || m[1] === 'dog' ? m[1] : 'all');
  }
  if (!kinds.size) return null;
  return kinds.size === 1 ? [...kinds][0] : 'all';
}

/** The face of one animal in a picture of `w x h` pixels, or null when fewer than two of eyes and nose are seen. */
export function animalFace(a: AnimalFound, w: number, h: number): Match | null {
  const seen = [0, 1, 2].filter((i) => (a.pointScores[i] ?? 0) >= SEEN);
  if (seen.length < 2) return null;
  const px = (i: number): [number, number] => [a.points[i][0] * w, a.points[i][1] * h];
  const dist = (i: number, j: number) => Math.hypot(px(i)[0] - px(j)[0], px(i)[1] - px(j)[1]);
  const [leftEye, rightEye, nose] = [0, 1, 2].map((i) => seen.includes(i));
  // a head is about two and a half eye distances across; a turned head shows the eyes close together, so the nose is measured too
  const size = Math.max(
    leftEye && rightEye ? 2.4 * dist(0, 1) : 0,
    leftEye && nose ? 3 * dist(0, 2) : 0,
    rightEye && nose ? 3 * dist(1, 2) : 0,
  ) / h;
  let angle = 0;
  if (leftEye && rightEye) {
    // the animal's right eye is on the picture's left
    angle = Math.atan2(px(0)[1] - px(1)[1], px(0)[0] - px(1)[0]);
    // if the model swapped the eyes, the nose still says which way is down
    if (nose) {
      const down = [px(2)[0] - (px(0)[0] + px(1)[0]) / 2, px(2)[1] - (px(0)[1] + px(1)[1]) / 2];
      if (-Math.sin(angle) * down[0] + Math.cos(angle) * down[1] < 0) angle += angle > 0 ? -Math.PI : Math.PI;
    }
  }
  const mean = (i: number) => seen.reduce((s, j) => s + a.points[j][i], 0) / seen.length;
  const sure = seen.reduce((s, j) => s + Math.min(1, a.pointScores[j]), 0) / seen.length;
  return { cx: mean(0), cy: mean(1), size, angle, score: a.score * (0.5 + 0.5 * sure) };
}
