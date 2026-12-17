import { describe, expect, it } from 'vitest';
import type { WallScreen } from '../engine/lib/wall-layout';
import { WALL_COUNT } from '../engine/lib/wall-code';
import { matrixCss } from '../../crowd-relay/shared/wall';
import { DOT_TEXT, addWiredScreen, applyJoin, applySize, wiredView, bitrateFor, dotOf, liveSummary, lowestFreeCode, notInPhoto, placeFor, placeNote, showFor, unplacedLine, throttleWait, type ScreenState } from './wall-compose';

const scr = (id: string, code: number, extra: Partial<WallScreen> = {}): WallScreen => ({ id, name: id, code, quad: [[0, 0], [0.5, 0], [0.5, 1], [0, 1]], w: 400, h: 800, on: true, ...extra });
const C = (n: number) => n.toString(16).padStart(16, '0');
const st = (o: Partial<ScreenState> = {}): ScreenState => ({ here: true, rtc: true, camera: false, ...o });

describe('codes for joining screens', () => {
  it('gives the lowest free code', () => {
    expect(lowestFreeCode([])).toBe(0);
    expect(lowestFreeCode([0, 1, 3])).toBe(2);
    expect(lowestFreeCode(Array.from({ length: WALL_COUNT }, (_, i) => i))).toBe(-1);
  });
  it('a new device is added with its code, no place yet, and a number in its name', () => {
    const r = applyJoin([], { client: C(1), name: 'Phone', w: 390, h: 844 });
    expect(r.isNew).toBe(true);
    expect(r.list).toHaveLength(1);
    expect(r.screen).toMatchObject({ id: C(1), code: 0, w: 390, h: 844, on: true, found: false, name: 'Phone 1' });
    const r2 = applyJoin(r.list, { client: C(2), name: 'Tablet', w: 820, h: 1180 });
    expect(r2.screen?.code).toBe(1);
  });
  it('a code freed by a removed screen is reused', () => {
    const list = [scr(C(1), 0), scr(C(3), 2)];
    expect(applyJoin(list, { client: C(9), name: 'x', w: 1, h: 1 }).screen?.code).toBe(1);
  });
  it('the same device again keeps code, place, name and switch; a changed size makes the place unknown', () => {
    const list = [scr(C(1), 5, { name: 'Left', on: false })];
    const same = applyJoin(list, { client: C(1), name: 'Phone', w: 400, h: 800 });
    expect(same.changed).toBe(false);
    expect(same.list[0]).toEqual(list[0]);
    const turned = applyJoin(list, { client: C(1), name: 'Phone', w: 800, h: 400 });
    expect(turned.changed).toBe(true);
    expect(turned.list[0]).toMatchObject({ code: 5, name: 'Left', on: false, w: 800, h: 400, found: false });
    expect(turned.list[0].quad).toEqual(list[0].quad);
  });
  it('the 49th device is refused', () => {
    const full = Array.from({ length: WALL_COUNT }, (_, i) => scr(C(i + 1), i));
    const r = applyJoin(full, { client: C(99), name: 'x', w: 1, h: 1 });
    expect(r.refused).toBe(true);
    expect(r.list).toHaveLength(WALL_COUNT);
  });
  it('a hostile name is cleaned', () => {
    const r = applyJoin([], { client: C(1), name: '<img src=x onerror=alert(1)>'.padEnd(60, 'a'), w: 10, h: 10 });
    expect(r.screen?.name).not.toMatch(/[<>]/);
    expect(r.screen!.name.length).toBeLessThanOrEqual(40);
  });
});

describe('what a screen is told', () => {
  it('shows the picture only for screens found in the photo and switched on', () => {
    expect(showFor(scr('a', 3), 1, 'picture')).toEqual({ what: 'picture', code: 3, n: 1 });
    expect(showFor(scr('a', 3, { found: false }), 2, 'picture')).toEqual({ what: 'code', code: 3, n: 2 });
    expect(showFor(scr('a', 3, { on: false }), 2, 'picture')).toEqual({ what: 'blank', code: 3, n: 2 });
    expect(showFor(scr('a', 3), 1, 'codes').what).toBe('code');
    expect(showFor(scr('a', 3, { on: false }), 1, 'codes').what).toBe('code');
  });
  it('place: a matrix for found screens, null otherwise', () => {
    const p = placeFor(scr('a', 0), 2, 1920, 960);
    expect(p.pw).toBe(1920);
    expect(p.m).toHaveLength(16);
    expect(p.m!.every(Number.isFinite)).toBe(true);
    expect(placeFor(scr('a', 0, { found: false }), 2, 1920, 960).m).toBeNull();
    expect(placeFor(scr('a', 0, { on: false }), 2, 1920, 960).m).toBeNull();
  });
  it('the matrix puts the left half of the picture on the whole of a screen that covers the left half', () => {
    // screen quad = left half of the wall, aspect 2 (wall 2:1), screen page 400 x 800 (the same 1:2 shape as the left half of a 2:1 wall)
    const m = placeFor(scr('a', 0), 2, 1000, 500).m!;
    // matrix3d column-major: x' = (m0 x + m4 y + m12) / w, w = m3 x + m7 y + m15
    const at = (x: number, y: number) => {
      const w = m[3] * x + m[7] * y + m[15];
      return [(m[0] * x + m[4] * y + m[12]) / w, (m[1] * x + m[5] * y + m[13]) / w];
    };
    const tl = at(0, 0), br = at(500, 500); // picture px (0,0) and the middle-bottom
    expect(tl[0]).toBeCloseTo(0, 3);
    expect(tl[1]).toBeCloseTo(0, 3);
    expect(br[0]).toBeCloseTo(400, 2);
    expect(br[1]).toBeCloseTo(800, 2);
  });
});

describe('status and words', () => {
  it('dot per screen', () => {
    const a = scr('a', 0, { found: undefined });
    expect(dotOf(a, undefined, 'picture')).toBe('lost');
    expect(dotOf(a, st(), 'picture')).toBe('picture');
    expect(dotOf(a, st({ rtc: false }), 'picture')).toBe('connecting');
    expect(dotOf(a, st(), 'codes')).toBe('code');
    expect(dotOf(scr('b', 1, { found: false }), st(), 'picture')).toBe('code');
    expect(dotOf(a, st({ camera: true }), 'picture')).toBe('camera');
    for (const k of Object.keys(DOT_TEXT)) expect(DOT_TEXT[k as keyof typeof DOT_TEXT]).toBeTruthy();
  });
  it('the node line', () => {
    const list = [scr('a', 0), scr('b', 1), scr('c', 2), scr('d', 3), scr('e', 4, { found: false })];
    const states = new Map(list.map((s) => [s.id, st()]));
    expect(liveSummary(list, states, 'picture', { made: true })).toBe('5 screens · 4 showing the picture');
    expect(liveSummary([], new Map(), 'picture', { made: true })).toBe('No screens yet: scan the QR code on each device');
    expect(liveSummary([], new Map(), 'picture', { made: false, norelay: true })).toMatch(/Needs your relay/);
    expect(liveSummary([], new Map(), 'picture', { made: false })).toMatch(/making the room/);
    expect(liveSummary(list, states, 'picture', { made: true, offline: true })).toBe('reconnecting…');
    const fresh = [scr('a', 0, { found: false }), scr('b', 1, { found: false })];
    expect(liveSummary(fresh, new Map(fresh.map((s) => [s.id, st()])), 'picture', { made: true })).toBe('2 screens · take a photo of them');
  });
  it('says which screens were not in the photo', () => {
    expect(notInPhoto([scr('a', 0), scr('b', 1), scr('c', 2), scr('d', 3, { found: false })])).toEqual(['Screen 4 was not in the photo']);
  });
  it('bitrate follows the quality; place messages go out 10 a second', () => {
    expect(bitrateFor('1280')).toBe(4_000_000);
    expect(bitrateFor('1920')).toBe(8_000_000);
    expect(bitrateFor('2560')).toBe(12_000_000);
    expect(bitrateFor('3840')).toBe(20_000_000);
    expect(throttleWait(1000, 1030)).toBe(70);
    expect(throttleWait(1000, 1100)).toBe(0);
    expect(throttleWait(0, 5000)).toBe(0);
  });
});

describe('wired displays', () => {
  const wired = (id: string, extra: Partial<WallScreen> = {}) => scr(id, 0, { wired: true, w: 1280, h: 720, ...extra });
  it('addWiredScreen names Display 2, 3 ..., takes the next free code, a monitor shape, no place', () => {
    const one = addWiredScreen([]);
    expect(one[0]).toMatchObject({ name: 'Display 2', code: 0, w: 1280, h: 720, wired: true, found: false, on: true });
    const two = addWiredScreen([...one, scr('s9', 1)]);
    expect(two[2]).toMatchObject({ name: 'Display 3', code: 2, wired: true });
    expect(new Set(two.map((x) => x.id)).size).toBe(3);
    const full = Array.from({ length: WALL_COUNT }, (_, i) => scr(`q${i}`, i));
    expect(addWiredScreen(full)).toHaveLength(WALL_COUNT);
  });
  it('shows the code until the screen has a place, then the picture with the same matrix a phone gets', () => {
    const mode = 'picture' as const;
    const size = { w: 1280, h: 720 };
    const lost = wiredView([wired('a', { found: false })], 'a', 16 / 9, 1920, 1080, mode, size)!;
    expect(lost).toMatchObject({ what: 'code', code: 0, n: 1, pic: null });
    const list = [wired('a')];
    const v = wiredView(list, 'a', 16 / 9, 1920, 1080, mode, size)!;
    const p = placeFor(list[0], 16 / 9, 1920, 1080);
    expect(v.what).toBe('picture');
    expect(v.pic).toEqual({ width: '1920px', height: '1080px', transform: matrixCss(p.m!) });
    // the code asked for again (Show codes), a switched-off screen, an unknown id
    expect(wiredView(list, 'a', 16 / 9, 1920, 1080, 'codes', size)!.what).toBe('code');
    expect(wiredView([wired('a', { on: false })], 'a', 16 / 9, 1920, 1080, mode, size)!.what).toBe('blank');
    expect(wiredView(list, 'zz', 16 / 9, 1920, 1080, mode, size)).toBeNull();
  });
  it('a window reports its size: a screen with a place keeps it (same quad, new w / h, marked resized), the same size changes nothing', () => {
    const list = [wired('a')];
    expect(applySize(list, 'a', 1280, 720)).toBeNull();
    expect(applySize(list, 'zz', 100, 100)).toBeNull();
    expect(applySize(list, 'a', 0, 5)).toBeNull();
    const big = applySize(list, 'a', 1920, 1080)![0];
    expect(big).toMatchObject({ w: 1920, h: 1080, resized: true });
    expect(big.found).toBeUndefined();
    expect(big.quad).toEqual(list[0].quad);
    // a screen with no place just takes the size
    const open = applySize([wired('a', { found: false })], 'a', 1920, 1080)![0];
    expect(open).toMatchObject({ w: 1920, h: 1080, found: false });
    expect(open.resized).toBeUndefined();
  });
  it('a resized window keeps showing the picture: the matrix maps the same wall quad to the new size', () => {
    const list = [wired('a')];
    const mode = 'picture' as const;
    const v = wiredView(list, 'a', 16 / 9, 1920, 1080, mode, { w: 1920, h: 1080 })!;
    expect(v.what).toBe('picture');
    const want = placeFor({ ...list[0], w: 1920, h: 1080 }, 16 / 9, 1920, 1080);
    expect(v.pic!.transform).toBe(matrixCss(want.m!));
    expect(v.pic!.transform).not.toBe(matrixCss(placeFor(list[0], 16 / 9, 1920, 1080).m!));
    // and without a place it still shows its code
    expect(wiredView([wired('a', { found: false })], 'a', 16 / 9, 1920, 1080, mode, { w: 1920, h: 1080 })!.what).toBe('code');
  });
  it('the lines under a screen: first photo still to come, size changed, check its place', () => {
    const fresh = [wired('a', { found: false })];
    expect(unplacedLine(fresh, fresh[0], { shotBy: false, here: true })).toBe('Showing its code: take the photo');
    expect(unplacedLine(fresh, fresh[0], { shotBy: false, here: false })).toBe('Start it to show its code, then take the photo');
    const phone = [scr('p', 0, { found: false })];
    expect(unplacedLine(phone, phone[0], { shotBy: false, here: true })).toBe('Showing its code: take the photo');
    const some = [scr('x', 1), scr('p', 0, { found: false })];
    expect(unplacedLine(some, some[1], { shotBy: false, here: false })).toBe('Not in the photo');
    expect(unplacedLine(some, some[1], { shotBy: false, here: true })).toMatch(/^Not in the photo\. Take the photo again/);
    expect(unplacedLine(some, some[1], { shotBy: true, here: true })).toMatch(/^Took the photo/);
    expect(placeNote(wired('a', { resized: true }))).toBe('Its size changed since the photo: take the photo again if it looks off');
    expect(placeNote(scr('h', 0, { placed: 'hand', check: true }))).toBe('Check its place');
    expect(placeNote(scr('h', 0))).toBe('');
    expect(placeNote(wired('a', { resized: true, found: false }))).toBe('');
  });
  it('the node line counts wired screens and needs no relay when all are wired', () => {
    const l = [wired('a', { found: false }), wired('b', { found: false, code: 1 })];
    const none = { made: false, norelay: true };
    expect(liveSummary(l, new Map(), 'picture', none)).toBe('2 screens · 2 wired · take a photo of them');
    expect(liveSummary([...l, scr('p', 2)], new Map(), 'picture', none)).toBe('Needs your relay: one-time setup in the inspector');
    expect(liveSummary([wired('a'), l[1]], new Map([['a', st()]]), 'picture', { made: false })).toBe('2 screens · 2 wired · 1 showing the picture');
  });
});
