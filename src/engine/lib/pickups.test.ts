import { describe, expect, it } from 'vitest';
import { buildTrack } from './track';
import { formatScore, pickupSpots, shapeTriangles, stepPickups } from './pickups';

describe('pickups', () => {
  const track = buildTrack('oval', 1, 18, 6);
  const spots = pickupSpots(track, 5, 0.5, 1);
  it('places the asked number, on the road, the same every time', () => {
    expect(spots).toHaveLength(5);
    expect(pickupSpots(track, 5, 0.5, 1)).toEqual(spots);
    expect(pickupSpots(track, 5, 0.5, 2)).not.toEqual(spots);
    expect(pickupSpots(track, 12, 1, 3).length).toBe(12);
  });
  it('spread 0 keeps them on the centre line', () => {
    for (const [x, z] of pickupSpots(track, 8, 0, 4)) {
      const d = Math.min(...track.points.map(([px, pz]) => Math.hypot(px - x, pz - z)));
      expect(d).toBeLessThan(track.length / track.points.length);
    }
  });
  it('collects one when close, not when far', () => {
    const far = stepPickups(null, 5, [spots[0][0] + 50, spots[0][1]], spots, 1.5, 1, 5);
    expect(far.collected).toBe(0);
    expect(far.just).toBe(0);
    const near = stepPickups(far, 5, [spots[2][0] + 0.5, spots[2][1]], spots, 1.5, 2, 5);
    expect(near.collected).toBe(1);
    expect(near.just).toBe(1);
    expect(near.takenAt[2]).toBe(2);
    // staying on it does not count again, and just goes back to 0
    const stay = stepPickups(near, 5, [spots[2][0], spots[2][1]], spots, 1.5, 2.1, 5);
    expect(stay.collected).toBe(1);
    expect(stay.just).toBe(0);
  });
  it('comes back after the wait and can be taken again; 0 = never', () => {
    const car: [number, number] = [spots[1][0], spots[1][1]];
    let st = stepPickups(null, 5, car, spots, 1.5, 0, 5);
    expect(st.collected).toBe(1);
    st = stepPickups(st, 5, null, spots, 1.5, 4.9, 5);
    expect(st.takenAt[1]).toBe(0);
    st = stepPickups(st, 5, null, spots, 1.5, 5.1, 5);
    expect(st.takenAt[1]).toBe(-1);
    st = stepPickups(st, 5, car, spots, 1.5, 5.2, 5);
    expect(st.collected).toBe(2);
    let never = stepPickups(null, 5, car, spots, 1.5, 0, 0);
    never = stepPickups(never, 5, car, spots, 1.5, 1000, 0);
    expect(never.collected).toBe(1);
    expect(never.takenAt[1]).toBe(0);
  });
  it('starts over when the count changes', () => {
    const st = stepPickups(null, 5, [spots[0][0], spots[0][1]], spots, 1.5, 0, 5);
    const more = stepPickups(st, 6, null, pickupSpots(track, 6, 0.5, 1), 1.5, 1, 5);
    expect(more.collected).toBe(0);
    expect(more.takenAt).toHaveLength(6);
  });
  it('every shape has triangles', () => {
    for (const s of ['gem', 'star', 'ring', 'orb']) expect(shapeTriangles(s).length).toBeGreaterThan(6);
  });
});

describe('score text placeholders', () => {
  it('replaces a, b and c', () => {
    expect(formatScore('Lap {a} / {b}   Stars {c}', { a: 2, b: 3, c: 7 })).toBe('Lap 2 / 3   Stars 7');
  });
  it('shows decimals only when there are some, and tolerates upper case and unknown braces', () => {
    expect(formatScore('{A} {b} {d}', { a: 1.25, b: 4.0000001, c: 0 })).toBe('1.3 4 {d}');
  });
});
