import { describe, expect, it } from 'vitest';
import { PROXY_LEVELS, ProxyController, proxyLevelAtLeast } from './clock';

const BUDGET = 1000 / 30;
const DT = BUDGET; // one frame per budget

/** Feed `seconds` of frames; cost(proxy, t) gives render ms. Returns the proxy history. */
function simulate(c: ProxyController, seconds: number, cost: (p: number, t: number) => number, t0 = 0): { t: number; proxy: number }[] {
  const out: { t: number; proxy: number }[] = [];
  for (let t = t0; t < t0 + seconds * 1000; t += DT) out.push({ t, proxy: c.report(cost(c.proxy, t), BUDGET, t) });
  return out;
}
const flips = (h: { proxy: number }[]) => h.filter((x, i) => i > 0 && x.proxy !== h[i - 1].proxy).length;

describe('ProxyController', () => {
  it('a slow first frame then 60% of budget stays at proxy 1', () => {
    const c = new ProxyController();
    const h = simulate(c, 20, (_p, t) => (t < DT ? BUDGET * 12 : BUDGET * 0.6));
    expect(new Set(h.map((x) => x.proxy))).toEqual(new Set([1]));
  });

  it('ignores a burst of slow frames right after warmup() (compiles, cold caches)', () => {
    const c = new ProxyController();
    c.warmup();
    const h = simulate(c, 10, (_p, t) => (t < 6 * DT ? BUDGET * 8 : BUDGET * 0.5));
    expect(h.every((x) => x.proxy === 1)).toBe(true);
  });

  it('steady 150% of budget settles one level down and stays there', () => {
    const c = new ProxyController();
    const h = simulate(c, 30, (p) => BUDGET * 1.5 * p * p);
    expect(c.proxy).toBe(0.75);
    expect(flips(h)).toBe(1);
  });

  it('steps down one level at a time and needs several consecutive slow frames', () => {
    const c = new ProxyController();
    const h = simulate(c, 1, () => BUDGET * 3);
    const firstDrop = h.findIndex((x) => x.proxy < 1);
    expect(firstDrop).toBeGreaterThanOrEqual(10); // warmup + window + consecutive count
    const levels = [...new Set(h.map((x) => x.proxy))];
    for (let i = 1; i < levels.length; i++) expect(PROXY_LEVELS.indexOf(levels[i] as 1)).toBe(PROXY_LEVELS.indexOf(levels[i - 1] as 1) + 1);
  });

  it('does not go below 0.5 unless 0.5 itself is over budget for a sustained time', () => {
    const c = new ProxyController();
    // 150% at 0.5-equivalent: cost = 3 budgets at full res -> 0.75 still over, 0.5 fits.
    simulate(c, 30, (p) => BUDGET * 3 * p * p);
    expect(c.proxy).toBe(0.5);
    const d = new ProxyController();
    const h = simulate(d, 30, (p) => BUDGET * 32 * p * p); // hopeless: twice the budget even at 0.25
    const reached = h.findIndex((x) => x.proxy < 0.5);
    expect(reached).toBeGreaterThan(0);
    expect(h[reached].t).toBeGreaterThan(2000);
  });

  it('alternating borderline load flips at most once per 10 s', () => {
    const c = new ProxyController();
    // Full resolution costs 130% of budget on even seconds and 40% on odd seconds, scaled by proxy^2.
    const h = simulate(c, 60, (p, t) => BUDGET * (Math.floor(t / 1000) % 2 === 0 ? 1.3 : 0.4) * p * p);
    for (let start = 0; start < 60_000; start += 10_000) {
      const win = h.filter((x) => x.t >= start && x.t < start + 10_000);
      expect(flips(win)).toBeLessThanOrEqual(1);
    }
  });

  it('climbs back only after a sustained comfortable stretch and not to a level abandoned < 10 s ago', () => {
    const c = new ProxyController();
    const slow = simulate(c, 3, (p) => BUDGET * 1.5 * p * p);
    expect(c.proxy).toBe(0.75);
    const tEnd = slow[slow.length - 1].t + DT;
    const easy = simulate(c, 5, () => BUDGET * 0.2, tEnd);
    expect(easy.every((x) => x.proxy === 0.75)).toBe(true); // 1.0 was abandoned moments ago
    const later = simulate(c, 6, () => BUDGET * 0.2, tEnd + 8000);
    expect(c.proxy).toBe(1);
    expect(later.length).toBeGreaterThan(0);
  });

  it('keeps its level across pause/play (warmup does not reset it)', () => {
    const c = new ProxyController();
    simulate(c, 30, (p) => BUDGET * 1.5 * p * p);
    const level = c.proxy;
    c.warmup();
    expect(c.proxy).toBe(level);
    c.reset();
    expect(c.proxy).toBe(1);
  });
});

/** Plays `seconds` at 30 fps: a frame takes its cost (the clock moves on by at least one frame). Returns the level history. */
function play(c: ProxyController, seconds: number, cost: (p: number, t: number) => number, o: { noise?: number; t0?: number } = {}) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const t0 = o.t0 ?? 0;
  const out: { t: number; proxy: number }[] = [];
  for (let t = t0; t < t0 + seconds * 1000; ) {
    const ms = cost(c.proxy, t - t0) * (1 + (o.noise ?? 0) * (rnd() * 2 - 1));
    t += Math.max(DT, ms);
    out.push({ t: t - t0, proxy: c.report(ms, BUDGET, t) });
  }
  return out;
}
const after = (h: { t: number; proxy: number }[], ms: number) => h.filter((x) => x.t >= ms);
/** When the level last changed (ms). */
const settledAt = (h: { t: number; proxy: number }[]) => h.reduce((at, x, i) => (i > 0 && x.proxy !== h[i - 1].proxy ? x.t : at), 0);

describe('ProxyController with costs that do not follow the size', () => {
  const fixed = (ms: number) => () => ms;
  const heavy = (p: number) => 200 * p * p;

  it('a fixed 20 ms stays at the ceiling', () => {
    const h = play(new ProxyController(), 120, fixed(20), { noise: 0.15 });
    expect(h.every((x) => x.proxy === 1)).toBe(true);
  });

  it('a fixed 20 ms at 25 % climbs back to the ceiling (was stuck at 25 % for good)', () => {
    const c = new ProxyController();
    const slow = play(c, 20, heavy);
    for (let i = 0; i < 4; i++) c.forceLower(20_000 - 40_000);
    expect(c.proxy).toBe(0.25);
    const h = play(c, 120, fixed(20), { t0: slow[slow.length - 1].t + 20_000, noise: 0.05 });
    expect(c.proxy).toBe(1);
    expect(settledAt(h)).toBeLessThan(18_000);
    expect(flips(h)).toBe(4);
  });

  it('after running out of memory it waits 30 s, then climbs back', () => {
    const c = new ProxyController();
    for (let i = 0; i < 4; i++) c.forceLower(0);
    const h = play(c, 60, fixed(20));
    expect(h.filter((x) => x.t < 29_000).every((x) => x.proxy <= 0.35)).toBe(true);
    expect(c.proxy).toBe(1);
    expect(settledAt(h)).toBeLessThan(40_000);
  });

  it('a fixed 30 ms (in budget, but not by much) does not stay at 25 %', () => {
    const c = new ProxyController();
    for (let i = 0; i < 4; i++) c.forceLower(-40_000);
    play(c, 40, fixed(30));
    expect(c.proxy).toBe(1);
  });

  it('over budget at every size: one trial step, then the ceiling', () => {
    const h = play(new ProxyController(), 120, fixed(40), { noise: 0.05 });
    expect(flips(h)).toBe(2); // down and straight back
    expect(h[h.length - 1].proxy).toBe(1);
    expect(settledAt(h)).toBeLessThan(2000);
  });

  it('over budget at every size, from 25 %: goes to the ceiling', () => {
    const c = new ProxyController();
    for (let i = 0; i < 4; i++) c.forceLower(-40_000);
    const h = play(c, 120, fixed(40));
    expect(c.proxy).toBe(1);
    expect(settledAt(h)).toBeLessThan(25_000);
  });

  it('10 + 60 p^2 ms settles at the finest level in budget and stays, with noise', () => {
    const c = new ProxyController();
    const h = play(c, 120, (p) => 10 + 60 * p * p, { noise: 0.15 });
    expect(c.proxy).toBe(0.5);
    expect(flips(after(h, 10_000))).toBe(0);
  });

  it('a heavy project goes down as fast as before and stays', () => {
    const h = play(new ProxyController(), 120, heavy);
    // the frame numbers the controller before the cost model stepped down at
    expect([0.75, 0.5, 0.35].map((p) => h.findIndex((x) => x.proxy === p) + 1)).toEqual([18, 36, 89]);
    expect(h[h.length - 1].proxy).toBe(0.35);
    expect(flips(h)).toBe(3);
  });

  it('climbs back to the ceiling when the cost falls', () => {
    const c = new ProxyController();
    const h = play(c, 60, (p, t) => (t < 20_000 ? heavy(p) : 8 + 4 * p * p));
    expect(c.proxy).toBe(1);
    expect(settledAt(h)).toBeLessThan(35_000);
  });

  it('a fall too small to notice at this level is found within a few minutes', () => {
    const c = new ProxyController();
    play(c, 240, (p, t) => (t < 20_000 ? heavy(p) : 20));
    expect(c.proxy).toBe(1);
  });

  it('goes down when the cost rises', () => {
    const c = new ProxyController();
    const h = play(c, 40, (p, t) => (t < 20_000 ? 10 : heavy(p)));
    expect(c.proxy).toBe(0.35);
    expect(after(h, 20_000).find((x) => x.proxy < 1)!.t).toBeLessThan(21_700); // as before: 8 slow frames
  });

  it('a 1.5 s frame every 5 s never changes the level', () => {
    let next = 5000;
    const h = play(new ProxyController(), 120, (_p, t) => (t >= next ? ((next += 5000), 1500) : 15));
    expect(h.every((x) => x.proxy === 1)).toBe(true);
  });

  it('a stall of 5 slow frames (a model loading) changes nothing', () => {
    let left = 5;
    const h = play(new ProxyController(), 30, (_p, t) => (t > 5000 && left-- > 0 ? 400 : 20));
    expect(h.every((x) => x.proxy === 1)).toBe(true);
  });

  it('a long load during playback does not leave it small', () => {
    const c = new ProxyController();
    play(c, 60, (_p, t) => (t > 2000 && t < 8000 ? 120 : 20));
    expect(c.proxy).toBe(1);
  });

  it('never goes above the ceiling; reset clears; forceLower lowers at once', () => {
    const c = new ProxyController();
    c.setCeiling(0.5);
    const h = play(c, 60, fixed(20));
    expect(h.every((x) => x.proxy === 0.5)).toBe(true);
    c.forceLower();
    expect(c.proxy).toBe(0.35);
    c.reset();
    expect(c.proxy).toBe(0.5);
    expect(play(c, 60, heavy).every((x) => x.proxy <= 0.5)).toBe(true);
    c.reset();
    expect(c.proxy).toBe(0.5);
  });

  it('a level lowered only by the viewer limit follows the limit up again; one lowered for speed does not', () => {
    const c = new ProxyController();
    c.setCeiling(0.25);
    expect(c.proxy).toBe(0.25);
    c.setCeiling(1);
    expect(c.proxy).toBe(1);
    c.setCeiling(0.5);
    c.setCeiling(0.75);
    expect(c.proxy).toBe(0.75);
    // too slow at 75%: goes lower on its own, and then a bigger viewer does not pull it up
    c.forceLower(0);
    const low = c.proxy;
    expect(low).toBeLessThan(0.75);
    c.setCeiling(1);
    expect(c.proxy).toBe(low);
  });
});

describe('what a stream asks of the preview size', () => {
  it('proxyLevelAtLeast: the coarsest level that is still fine enough, 0 for nothing', () => {
    expect([0, 0.1, 0.25, 0.3, 0.667, 0.75, 0.9, 1, 2].map(proxyLevelAtLeast)).toEqual([0, 0.25, 0.25, 0.35, 0.75, 0.75, 1, 1, 1]);
  });
  it('a floor keeps the speed governor from going below it; 0 lifts it', () => {
    const c = new ProxyController();
    c.setFloor(0.5);
    simulate(c, 60, () => BUDGET * 5 * c.proxy);
    expect(c.proxy).toBe(0.5);
    c.setFloor(0);
    simulate(c, 60, () => BUDGET * 5 * c.proxy, 60_000);
    expect(c.proxy).toBeLessThan(0.5);
    c.setFloor(0.75);
    expect(c.proxy).toBe(0.75);
  });
});
