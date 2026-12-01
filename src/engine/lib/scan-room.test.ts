import { describe, expect, it } from 'vitest';
import type { Quat, Vec3 } from './motion-math';
import { lookAtQuat, qualitySummary } from './scan-coverage';
import { emptyScan, normalizeScan, scanModeOf, type ScanData, type ScanShot } from './scan-data';
import {
  ROOM_AZ_WINDOW,
  ROOM_DIRECTIONS,
  ROOM_GOOD,
  ROOM_SPOT_RADIUS,
  buildRoomMesh,
  nearestSpot,
  roomCoverageOf,
  roomGuidanceFor,
  roomLine,
  roomQualitySummary,
  roomViewOf,
  roomViewState,
  roomWantsShot,
  segmentHeading,
  type RoomShot,
} from './scan-room';

/** A camera orientation looking `heading` degrees round (turning right = more) and `pitch` degrees above the horizon. */
const look = (heading: number, pitch = 0): Quat => {
  const h = (heading * Math.PI) / 180;
  const p = (pitch * Math.PI) / 180;
  const dir: Vec3 = [Math.sin(h) * Math.cos(p), Math.sin(p), -Math.cos(h) * Math.cos(p)];
  return lookAtQuat([0, 0, 0], dir);
};
const photo = (pos: Vec3, heading: number, pitch = 0): RoomShot => ({ pos, quat: look(heading, pitch) });

/** A full turn at one spot: the ring at the level of the eyes, then the ceiling and the floor. */
function fullTurn(pos: Vec3, o: { up?: boolean; down?: boolean; ring?: boolean } = {}): RoomShot[] {
  const out: RoomShot[] = [];
  if (o.ring !== false) for (let k = 0; k < 12; k++) out.push(photo(pos, segmentHeading('level', k)));
  if (o.up !== false) for (let k = 0; k < 4; k++) out.push(photo(pos, segmentHeading('up', k), 50));
  if (o.down !== false) for (let k = 0; k < 4; k++) out.push(photo(pos, segmentHeading('down', k), -50));
  return out;
}

describe('which direction a view falls in', () => {
  it('turning right increases the heading; level, up and down are told apart by how far the camera tilts', () => {
    expect(roomViewOf(look(0)).heading).toBeCloseTo(0, 3);
    expect(roomViewOf(look(90)).heading).toBeCloseTo(90, 3);
    expect(roomViewOf(look(270)).heading).toBeCloseTo(270, 3);
    expect(roomViewOf(look(10, 10)).band).toBe('level');
    expect(roomViewOf(look(10, 40)).band).toBe('up');
    expect(roomViewOf(look(10, -40)).band).toBe('down');
    expect(roomViewOf(look(95)).seg).toBe(3); // 90..120 degrees
    expect(roomViewOf(look(95, 40)).seg).toBe(1); // up and down have 4 parts of 90 degrees
    expect(roomViewOf(look(0, 85)).band).toBe('up'); // straight up has no heading but still counts
  });
});

describe('room coverage', () => {
  it('a full turn at ONE spot fills every direction there but the room score stays at a third', () => {
    const r = roomCoverageOf(fullTurn([0, 1.4, 0]));
    expect(r.spots.length).toBe(1);
    expect(r.spots[0].filled).toBe(ROOM_DIRECTIONS);
    expect(r.spots[0].fraction).toBe(1);
    expect(r.spots[0].done).toBe(true);
    expect(r.score).toBeCloseTo(1 / 3, 9);
    expect(r.spotsDone).toBe(1);
    expect(r.score).toBeLessThan(ROOM_GOOD);
  });
  it('turning on the spot only at eye level is even lower', () => {
    const r = roomCoverageOf(fullTurn([0, 1.4, 0], { up: false, down: false }));
    expect(r.spots[0].fraction).toBeCloseTo(12 / 20, 9);
    expect(r.score).toBeCloseTo(0.2, 9);
    expect(r.spots[0].done).toBe(false);
  });
  it('three spots with full turns give a high score and three spots done', () => {
    const shots = [...fullTurn([0, 1.4, 0]), ...fullTurn([1.2, 1.4, 0]), ...fullTurn([0.6, 1.4, -1.2])];
    const r = roomCoverageOf(shots);
    expect(r.spots.length).toBe(3);
    expect(r.spotsDone).toBe(3);
    expect(r.score).toBeCloseTo(1, 9);
    expect(roomLine(r)).toBe('Room 100% covered · 3 of 3 spots');
  });
  it('two spots are two thirds', () => {
    const r = roomCoverageOf([...fullTurn([0, 1.4, 0]), ...fullTurn([1.5, 1.4, 0])]);
    expect(r.score).toBeCloseTo(2 / 3, 9);
    expect(roomLine(r)).toBe('Room 67% covered · 2 of 3 spots');
  });
  it('looking up and looking down are counted, and only by the way they look', () => {
    const r = roomCoverageOf([photo([0, 1.4, 0], 10, 50), photo([0, 1.4, 0], 100, 50), photo([0, 1.4, 0], 10, -50)]);
    expect(r.spots[0].up.filter((n) => n > 0).length).toBe(2);
    expect(r.spots[0].down.filter((n) => n > 0).length).toBe(1);
    expect(r.spots[0].level.every((n) => n === 0)).toBe(true);
    expect(r.spots[0].filled).toBe(3);
  });
  it('more photos looking the same way from the same spot add nothing', () => {
    const one = roomCoverageOf([photo([0, 1.4, 0], 100)]);
    const many = roomCoverageOf([photo([0, 1.4, 0], 100), photo([0.05, 1.4, 0.02], 101), photo([0, 1.5, 0], 104), photo([0.1, 1.4, 0], 98)]);
    expect(many.spots.length).toBe(1);
    expect(many.spots[0].filled).toBe(1);
    expect(many.score).toBeCloseTo(one.score, 12);
    expect(many.spots[0].photos).toBe(4);
  });
  it('the same direction from a new spot counts again (that is the point of moving)', () => {
    const r = roomCoverageOf([photo([0, 1.4, 0], 100), photo([ROOM_SPOT_RADIUS + 0.2, 1.4, 0], 100)]);
    expect(r.spots.length).toBe(2);
    expect(r.score).toBeCloseTo((1 / 20 + 1 / 20) / 3, 9);
  });
  it('a spot is a place on the floor plan: height changes do not make a new one, a step does', () => {
    expect(nearestSpot([0.1, 2.5, 0.1], [{ pos: [0, 1.4, 0] }])).toBe(0);
    expect(nearestSpot([0.7, 1.4, 0], [{ pos: [0, 1.4, 0] }])).toBe(-1);
  });
  it('more than three spots never push the score past one', () => {
    const shots = [0, 1, 2, 3, 4].flatMap((i) => fullTurn([i * 1.5, 1.4, 0]));
    const r = roomCoverageOf(shots);
    expect(r.spots.length).toBe(5);
    expect(r.score).toBeCloseTo(1, 9);
  });
  it('no photos is zero', () => {
    const r = roomCoverageOf([]);
    expect(r.score).toBe(0);
    expect(r.spotsDone).toBe(0);
    expect(roomLine(r)).toBe('Room 0% covered · 0 of 3 spots');
  });
});

describe('automatic photos in the room mode', () => {
  const here: Vec3 = [0, 1.4, 0];
  it('shoots in the middle of a segment nobody filled, not at its edge', () => {
    expect(roomWantsShot(here, look(segmentHeading('level', 2)), [])).toBe(true);
    expect(roomWantsShot(here, look(segmentHeading('level', 2) + 14), [])).toBe(false); // 15 degrees is the segment edge
    expect(roomWantsShot(here, look(segmentHeading('level', 2) + 8), [])).toBe(true);
    expect(ROOM_AZ_WINDOW).toBeLessThan(1);
  });
  it('does not shoot again for a direction already filled from this spot, even moved a little', () => {
    const kept = [photo(here, segmentHeading('level', 2))];
    expect(roomWantsShot(here, look(segmentHeading('level', 2) + 3), kept)).toBe(false);
    expect(roomWantsShot([0.2, 1.4, 0.1], look(segmentHeading('level', 2)), kept)).toBe(false);
    expect(roomWantsShot(here, look(segmentHeading('level', 3)), kept)).toBe(true); // the next part
  });
  it('shoots the same direction again from a new spot a step away', () => {
    const kept = [photo(here, segmentHeading('level', 2))];
    expect(roomWantsShot([0.8, 1.4, 0], look(segmentHeading('level', 2)), kept)).toBe(true);
  });
  it('looking up or down is its own direction', () => {
    const kept = [photo(here, segmentHeading('level', 0))];
    expect(roomWantsShot(here, look(segmentHeading('level', 0), 50), kept)).toBe(true);
    expect(roomWantsShot(here, look(segmentHeading('level', 0), -50), kept)).toBe(true);
  });
});

describe('the advice', () => {
  const here: Vec3 = [0, 1.4, 0];
  const g = (shots: RoomShot[], quat: Quat, o: { steady?: boolean; pos?: Vec3 } = {}) => roomGuidanceFor({ steady: o.steady ?? true, report: roomCoverageOf(shots), pos: o.pos ?? here, quat });
  it('says to slow down first', () => {
    expect(g([], look(0), { steady: false }).kind).toBe('slower');
  });
  it('at the start: turn all the way round, with the spot number', () => {
    expect(g([], look(0)).text).toMatch(/Spot 1: turn slowly all the way round/);
  });
  it('points to the nearest missing part of the way round', () => {
    const ring = fullTurn(here, { up: false, down: false });
    const missing = ring.filter((_, i) => i !== 4); // the part at 135 degrees is missing
    expect(g(missing, look(90)).kind).toBe('right');
    expect(g(missing, look(180)).kind).toBe('left');
    expect(g(missing, look(segmentHeading('level', 4))).kind).toBe('hold');
  });
  it('after the ring: look up, then look down, then take a step to a new spot', () => {
    expect(g(fullTurn(here, { up: false, down: false }), look(0)).kind).toBe('up');
    expect(g(fullTurn(here, { down: false }), look(0)).kind).toBe('down');
    const done = g(fullTurn(here), look(0));
    expect(done.kind).toBe('step');
    expect(done.text).toMatch(/Spot 2 of 3: take a step sideways/);
  });
  it('tilted up while the ring is not done: bring the phone level first', () => {
    expect(g(fullTurn(here, { up: false, down: false }).slice(2), look(0, 50)).kind).toBe('level');
  });
  it('at a new spot it starts the turn again; with enough spots it is done', () => {
    const one = fullTurn(here);
    expect(g(one, look(0), { pos: [1.2, 1.4, 0] }).text).toMatch(/Spot 2: turn slowly all the way round/);
    const all = [...one, ...fullTurn([1.2, 1.4, 0]), ...fullTurn([0.6, 1.4, 1.2])];
    expect(g(all, look(0)).kind).toBe('done');
  });
  it('words carry no jargon', () => {
    const words = [g([], look(0)), g(fullTurn(here), look(0)), g(fullTurn(here, { up: false }), look(0))].map((x) => x.text).join(' ');
    expect(words).not.toMatch(/parallax|pose|frustum/i);
  });
});

describe('the view state and the guide in the room', () => {
  it('describes the spot the phone is at: which parts are done and which way to turn', () => {
    const r = roomCoverageOf([photo([0, 1.4, 0], 15), photo([0, 1.4, 0], 45)]);
    const s = roomViewState(r, [0.1, 1.4, 0], look(100));
    expect(s.spot).toBe(1);
    expect(s.fresh).toBe(false);
    expect(s.level.slice(0, 3)).toEqual([1, 1, 0]);
    expect(s.turn).toBe('right'); // the nearest missing part is the one at 105 degrees, a little to the right of where the phone looks
    expect(roomViewState(r, [0.1, 1.4, 0], look(20)).turn).toBe('left'); // from 20 the nearest missing part is at 345, 35 degrees back (the one at 75 is 55 away)
    const fresh = roomViewState(r, [3, 1.4, 0], look(100));
    expect(fresh.fresh).toBe(true);
    expect(fresh.spot).toBe(2);
    expect(fresh.level.every((v) => v === 0)).toBe(true);
  });
  it('the mesh has a patch per direction: red where missing, quiet where done', () => {
    const s = roomViewState(roomCoverageOf(fullTurn([0, 1.4, 0], { down: false })), [0, 1.4, 0], look(0));
    const m = buildRoomMesh([0, 1.4, 0], s, { band: 'level', seg: 0 });
    expect(m.tris.length / 7).toBe(ROOM_DIRECTIONS * 6);
    // the colours are premultiplied, so the alpha is the 7th number of a vertex; 6 vertices per patch, 12 level patches first, then 4 up, then 4 down
    const alphaOfPatch = (i: number) => m.tris[i * 6 * 7 + 6];
    expect(alphaOfPatch(12)).toBeCloseTo(0.06, 5);
    expect(alphaOfPatch(16)).toBeCloseTo(0.3, 5);
    expect(alphaOfPatch(0)).toBeCloseTo(0.28, 5); // the one the phone looks at, filled: brighter
  });
});

describe('room scan data', () => {
  const shotOf = (s: RoomShot, i: number): ScanShot => ({ asset: `a${i}`, t: i, pos: s.pos, quat: s.quat, w: 100, h: 100, fx: 100, fy: 100, cx: 50, cy: 50, sharp: 0.9 });
  const roomScan = (shots: RoomShot[]): ScanData => ({ ...emptyScan(), mode: 'room', shots: shots.map(shotOf) });
  it('the mode survives normalising and old scans without a mode are objects', () => {
    const s = roomScan(fullTurn([0, 1.4, 0]));
    expect(normalizeScan(s).mode).toBe('room');
    expect(scanModeOf(normalizeScan(JSON.parse(JSON.stringify(s))))).toBe('room');
    const old = JSON.parse(JSON.stringify(emptyScan()));
    expect('mode' in old).toBe(false);
    expect(normalizeScan(old).mode).toBeUndefined();
    expect(scanModeOf(normalizeScan(old))).toBe('object');
    expect(scanModeOf(normalizeScan({ ...old, mode: 'banana' }))).toBe('object');
    expect(scanModeOf(null)).toBe('object');
  });
  it('the summary of a room scan talks about spots and goes through qualitySummary', () => {
    const three = roomScan([...fullTurn([0, 1.4, 0]), ...fullTurn([1.2, 1.4, 0]), ...fullTurn([0.6, 1.4, 1.2])]);
    const good = qualitySummary(three);
    expect(good.verdict.level).toBe('good');
    expect(good.coverage).toBeCloseTo(1, 9);
    expect(good.rings).toBe(3);
    const one = roomQualitySummary(roomScan(fullTurn([0, 1.4, 0])));
    expect(one.verdict.level).toBe('few');
    const oneSpot = roomQualitySummary(roomScan([...fullTurn([0, 1.4, 0]), ...fullTurn([0.1, 1.4, 0])]));
    expect(oneSpot.notes.join(' ')).toMatch(/Everything was taken from one spot: step sideways about a metre/);
    expect(oneSpot.verdict.level).toBe('usable');
    expect(roomQualitySummary(roomScan([])).verdict.level).toBe('empty');
  });
});

describe('the ring drawn lighter when the room\'s own surfaces are tinted', () => {
  it('a scale of 0.5 halves every alpha of the patches and their edges and changes nothing else', () => {
    const state = { level: new Array(12).fill(0), up: [0, 0, 0, 0], down: [0, 0, 0, 0] };
    const full = buildRoomMesh([0, 1.4, 0], state, { band: 'level', seg: 3 });
    const half = buildRoomMesh([0, 1.4, 0], state, { band: 'level', seg: 3 }, 0.5);
    expect(half.tris.length).toBe(full.tris.length);
    for (let i = 0; i < full.tris.length; i += 7) {
      expect(half.tris[i]).toBe(full.tris[i]); // the same places
      expect(half.tris[i + 6]).toBeCloseTo(full.tris[i + 6] * 0.5, 6);
    }
    for (let i = 0; i < full.lines.length; i += 7) expect(half.lines[i + 6]).toBeCloseTo(full.lines[i + 6] * 0.5, 6);
    expect(buildRoomMesh([0, 1.4, 0], state, null, 1).tris).toEqual(buildRoomMesh([0, 1.4, 0], state, null).tris);
  });
});
