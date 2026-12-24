/** The pure parts of the Nested Rooms: geometry, settings and the camera. */
import { describe, expect, it } from 'vitest';
import { glassAt, postOf, viewOf, type Look, type Place } from './camera';
import { DECOR_KINDS, parseFigureSpots, parsePictureSpots, TV_FRAMES } from './data';
import { FLOATS, PATTERNS } from './geo';
import { lookParams, LOOKS, roomData, roomValue } from './looks';
import { buildSet, screenOf, shapeOf } from './sets';

const SHAPES = [shapeOf(1440 / 900), shapeOf(390 / 844)];

describe('room geometry', () => {
  it('every decor kind, screen frame and pattern gives finite triangles on wide and tall screens', () => {
    const base = roomData(lookParams(LOOKS[0]));
    for (const shape of SHAPES) {
      for (const [kind] of DECOR_KINDS) {
        const built = buildSet({ ...base, decor: [{ kind, colors: [null, null, null], amount: 1 }] }, shape);
        expect(built.vertices.length % (FLOATS * 3), kind).toBe(0);
        expect(built.vertices.every(Number.isFinite), kind).toBe(true);
      }
      for (const [kind] of TV_FRAMES) expect(buildSet({ ...base, tv: { ...base.tv, kind } }, shape).vertices.every(Number.isFinite), kind).toBe(true);
    }
    expect(PATTERNS.length).toBe(23);
    expect(TV_FRAMES.length).toBe(12);
  });

  it('the eight looks differ and keep their key', () => {
    const keys = LOOKS.map((l) => roomValue(roomData(lookParams(l))).key);
    expect(new Set(keys).size).toBe(8);
    expect(roomValue(roomData(lookParams(LOOKS[3]))).key).toBe(keys[3]);
  });

  it('spot lines are read and bad ones dropped', () => {
    expect(parsePictureSpots('left 0.6 0.4\nnonsense\nright')).toEqual([{ side: 'left', height: 0.6, depth: 0.4, inset: 0.02 }, { side: 'right', height: 0.55, depth: 0.45, inset: 0.02 }]);
    expect(parseFigureSpots('2 0.5 0.4 0.3 0.6 flip bob\n9 0 0 1\n1 2', 2)).toEqual([{ picture: 2, x: 0.5, z: 0.4, h: 0.3, y: 0.6, flip: true, bob: true, unlit: false, pix: 0 }]);
  });
});

describe('camera', () => {
  const shape = SHAPES[0];
  const place = (): Place => {
    const { k, ap } = screenOf(roomData(lookParams(LOOKS[0])), shape);
    return { k, ap, T: [ap.x, ap.y - (k * shape.H) / 2, -shape.D] };
  };
  const look: Look = { position: 0, speed: 0, pointerX: 0, pointerY: 0, open: 0, sway: 1, phase: 0.3, loopSeconds: 12 };
  const view = (position: number) => viewOf({ ...look, position }, 3, place, shape, 1.6, true);

  it('goes round and never jumps from one room to the next', () => {
    expect(view(3)).toEqual(view(0));
    expect(view(-0.5).cur).toBe(2);
    const a = view(0.999999);
    const b = view(1.000001);
    const k = place().k;
    // the same place, seen from the next room: everything is one room size larger
    for (let i = 0; i < 3; i++) expect((a.eye[i] - a.levels[2].pos[i]) / k).toBeCloseTo(b.eye[i], 3);
  });

  it('the ripple starts from nothing just past the glass', () => {
    const at = glassAt(place(), shape.d);
    expect(at).toBeGreaterThan(0);
    expect(at).toBeLessThan(1);
    expect(postOf(view(at - 1e-6), 0, 1, 1, 0).rip).toBeLessThan(0.001);
    expect(postOf(view(at + 1e-6), 0, 1, 1, 0).rip).toBeLessThan(0.001);
    expect(postOf(view(at + 0.05), 0, 1, 1, 0).rip).toBeGreaterThan(0.3);
    expect(postOf(view(0), 3, 1, 1, 0).speed).toBe(1);
  });
});
