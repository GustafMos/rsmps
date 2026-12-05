/** A noise offset for a Seed value: far apart for neighbouring seeds, so Seed 1 and Seed 2 look unrelated. */
export const seedOffset = (seed: unknown): [number, number] => {
  const s = Math.round(Number(seed) || 0);
  return [((s * 127.1) % 997) + 13.7, ((s * 311.7) % 991) + 47.3];
};
