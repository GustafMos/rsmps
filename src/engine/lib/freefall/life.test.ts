import { describe, expect, it } from 'vitest';
import { flyOn, knock, lifeStep, stepFilm } from './life';
import { SKIES } from './looks';
import { fallScene, parsePlaced, type FallInput } from './scene';

const base: FallInput = { width: 360, height: 780, count: 3, skies: SKIES, frames: () => 2, aspect: () => 1.5, things: [1], thingsAt: () => null, placed: [], figureAspect: 1, position: 0, speed: 0, pointerX: 0, kick: 0, fall: false, open: 0, openItem: 0, openAt: [0.5, 0.25], openSize: [0.9, 0.3], clouds: 1, confetti: 1, phase: 0, loopSeconds: 24 };
const at = (o: Partial<FallInput>) => fallScene({ ...base, ...o });
const live = (last: ReturnType<typeof at>['life'], seconds: number, extra: Partial<NonNullable<FallInput['live']>> = {}) => ({ last, seconds, tap: 0, tapX: 0, tapY: 0, picture: 0, ...extra });

describe('Free Fall on a live page', () => {
  it('keeps nothing in the editor and is the same at the same moment', () => {
    expect(at({ position: 0.4 }).life).toBeNull();
    expect(at({ position: 0.4 }).camera.eye).toEqual(at({ position: 0.4 }).camera.eye);
  });

  it('steers with weight, past the lane and back', () => {
    let life = at({ live: live(null, 0) }).life;
    let most = 0;
    for (let i = 1; i < 240; i++) {
      life = at({ lane: 1, live: live(life, i / 60) }).life;
      most = Math.max(most, life!.x);
    }
    expect(most).toBeGreaterThan(life!.x);
    expect(life!.x).toBeGreaterThan(1.4);
  });

  it('kicks for a new tap only', () => {
    const first = at({ live: live(null, 0, { tap: 3 }) }).life;
    expect(first!.shake).toBe(0);
    const tapped = at({ live: live(first, 0.02, { tap: 4, tapX: 0.5 }) }).life;
    expect(tapped!.shake).toBeGreaterThan(0.2);
    expect(tapped!.vx).toBeLessThan(-3);
  });

  it('nearly stops the world while a picture is open', () => {
    let life = at({ live: live(null, 0) }).life;
    for (let i = 1; i < 120; i++) life = at({ open: 1, live: live(life, i / 60) }).life;
    const before = life!.time;
    life = at({ open: 1, live: live(life, 2) }).life;
    expect(life!.time - before).toBeLessThan(0.002);
  });

  it('breaks a picture over time and puts it together on the way back', () => {
    let film = stepFilm(undefined, { rel: 0.6, prevRel: 0.8, inWay: true, hit: [0, 0], dt: 0.05, sdt: 0.05 }).film;
    for (let i = 0; i < 20; i++) film = stepFilm(film, { rel: 0.5, prevRel: 0.5, inWay: true, hit: [0, 0], dt: 0.05, sdt: 0.05 }).film;
    expect(film.t).toBeCloseTo(1.05, 1);
    for (let i = 0; i < 20; i++) film = stepFilm(film, { rel: 3, prevRel: 3, inWay: false, hit: [0, 0], dt: 0.05, sdt: 0.05 }).film;
    expect(film.t).toBe(0);
  });

  it('flings a knocked thing on', () => {
    let k = knock(1, 1, 1);
    const x = flyOn(k, 0.1).ox;
    for (let i = 0; i < 10; i++) k = flyOn(k, 0.1);
    expect(k.ox).toBeGreaterThan(x * 3);
    expect(lifeStep(live(null, 5), 0, 0).dt).toBeCloseTo(1 / 60);
  });

  it('shows a huge figure and its title only at the top', () => {
    const top = at({ intro: true });
    const later = at({ intro: true, position: 1 });
    expect(top.title).not.toBeNull();
    expect(top.tag).not.toBeNull();
    expect(later.title).toBeNull();
    expect(Math.hypot(...top.figure.m.slice(0, 1), top.figure.m[4], top.figure.m[8])).toBeGreaterThan(Math.hypot(later.figure.m[0], later.figure.m[4], later.figure.m[8]));
  });

  it('reads the words after a placed thing', () => {
    expect(parsePlaced('1 0.5 2 0 4 fly=2.4,19 keep=1.6\n2 1 0 0 24 mouth spin=.1')).toEqual([
      { thing: 0, at: 0.5, x: 2, z: 0, h: 4, fly: 2.4, from: 19, keep: 1.6 },
      { thing: 1, at: 1, x: 0, z: 0, h: 24, mouth: true, spin: 0.1 },
    ]);
  });
});
