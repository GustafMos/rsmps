import { describe, expect, it } from 'vitest';
import { numberEngine } from './no-gpu';
import { swarmNightGraph } from '../../io/templates';
import {
  KINDS,
  PLAYER_R,
  makeCrowd,
  emptyCrowd,
  enemiesOf,
  startHorde,
  stepAttack,
  stepGems,
  stepHealth,
  stepHorde,
  stepWalker,
  waveAt,
  wantedAt,
  type AttackSettings,
  type HordeSettings,
  type HordeState,
  type WalkerState,
} from '../lib/horde';

const HS: HordeSettings = { start: 16, growth: 8, waveLength: 14, speed: 2.6, toughness: 1, seed: 1, cap: 300, spawnDistance: 17 };
const DT = 1 / 60;
const run = (st: HordeState | null, seconds: number, target: [number, number] = [0, 0], s = HS, hits: Parameters<typeof stepHorde>[3] = null): ReturnType<typeof stepHorde> => {
  let r = { state: st as HordeState, touching: 0, wave: 1, fallen: { x: [], y: [], k: [], id: [] } } as ReturnType<typeof stepHorde>;
  for (let i = 0; i < Math.round(seconds * 60); i++) r = stepHorde(r.state ?? null, target[0], target[1], hits, false, s, DT);
  return r;
};

describe('walker', () => {
  const S = { speed: 6, arena: 30 };
  const go = (c: WalkerState | null, ix: number, iy: number, sec: number, slow = 0): WalkerState => {
    for (let i = 0; i < Math.round(sec * 60); i++) c = stepWalker(c, ix, iy, slow, S, DT);
    return c!;
  };
  it('walks where the stick points at about its speed, and diagonals are not faster', () => {
    const a = go(null, 1, 0, 1);
    expect(a.x).toBeGreaterThan(5);
    expect(a.x).toBeLessThan(6.1);
    expect(Math.abs(a.y)).toBeLessThan(1e-6);
    const d = go(null, 1, 1, 1);
    expect(Math.hypot(d.x, d.y)).toBeLessThan(6.1);
    expect(d.face).toBeCloseTo(45, 0);
  });
  it('eases in and out instead of jumping', () => {
    const one = stepWalker(null, 1, 0, 0, S, DT);
    expect(one.vx).toBeGreaterThan(0);
    expect(one.vx).toBeLessThan(3);
    const stopped = go(go(null, 1, 0, 1), 0, 0, 0.6);
    expect(Math.abs(stopped.vx)).toBeLessThan(0.05);
  });
  it('stays inside the arena and slides along the wall', () => {
    const w = go(null, 1, 0, 10);
    expect(Math.hypot(w.x, w.y)).toBeLessThanOrEqual(S.arena - PLAYER_R + 1e-6);
    expect(w.x).toBeGreaterThan(S.arena - 1.5);
  });
  it('slow stops it', () => {
    const w = go(null, 1, 0, 1, 1);
    expect(Math.abs(w.x)).toBeLessThan(0.01);
  });
});

describe('horde', () => {
  it('starts with the opening group, outside the screen, and is the same for the same seed', () => {
    const a = run(null, 0.02);
    expect(a.state.x.length).toBeGreaterThanOrEqual(HS.start);
    const nearest = Math.min(...a.state.x.map((x, i) => Math.hypot(x, a.state.y[i])));
    expect(nearest).toBeGreaterThan(12);
    const b = run(null, 0.02);
    expect(b.state.x).toEqual(a.state.x);
    expect(run(null, 0.02, [0, 0], { ...HS, seed: 2 }).state.x).not.toEqual(a.state.x);
  });
  it('walks toward the target and stops at its edge', () => {
    const r = run(null, 12);
    const ds = r.state.x.map((x, i) => Math.hypot(x, r.state.y[i]));
    expect(Math.min(...ds)).toBeGreaterThan(0.3); // nobody sits inside the hero
    expect(ds.filter((d) => d < 3).length).toBeGreaterThan(5);
    expect(r.touching).toBeGreaterThan(0);
  });
  it('pushes enemies apart so they do not stack', () => {
    const r = run(null, 15);
    let overlapping = 0;
    const n = r.state.x.length;
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) if (Math.hypot(r.state.x[i] - r.state.x[j], r.state.y[i] - r.state.y[j]) < 0.2) overlapping++;
    expect(overlapping).toBe(0);
  });
  it('waves grow over time, tougher kinds join, and the cap holds', () => {
    expect(waveAt(0, 14)).toBe(1);
    expect(waveAt(14.1, 14)).toBe(2);
    const w = (n: number) => wantedAt(n, HS);
    expect(w(2)).toBeGreaterThan(w(1));
    expect(w(6)).toBeGreaterThan(w(3));
    expect(w(60)).toBe(300);
    const r = run(null, 100, [0, 0], { ...HS, growth: 60, waveLength: 5 });
    expect(r.state.x.length).toBeLessThanOrEqual(300);
    expect(r.state.x.length).toBeGreaterThan(250);
    expect(new Set(r.state.k).size).toBe(3);
    expect(r.wave).toBeGreaterThan(10);
  });
  it('hits hurt the enemy with that id and a defeated one is gone, counted and listed as fallen', () => {
    const a = run(null, 0.5);
    const id = a.state.id[0];
    const hp = a.state.hp[0];
    const hurt = stepHorde(a.state, 0, 0, makeCrowd([0], [0], [3], [0], [id]), false, HS, DT);
    expect(hurt.state.hp[hurt.state.id.indexOf(id)]).toBeCloseTo(hp - 3, 5);
    const killed = stepHorde(hurt.state, 0, 0, makeCrowd([0], [0], [1000], [0], [id]), false, HS, DT);
    expect(killed.state.id.includes(id)).toBe(false);
    expect(killed.state.defeated).toBe(1);
    expect(killed.fallen.id).toEqual([id]);
    // a hit on someone who is already gone does nothing
    const again = stepHorde(killed.state, 0, 0, makeCrowd([0], [0], [1000], [0], [id]), false, HS, DT);
    expect(again.state.defeated).toBe(1);
  });
  it('pause freezes it', () => {
    const a = run(null, 1);
    const b = stepHorde(a.state, 0, 0, null, true, HS, DT);
    expect(b.state.x).toEqual(a.state.x);
    expect(b.touching).toBe(0);
  });
  it('enemies report the share of health they have left', () => {
    const a = run(null, 0.1);
    expect(enemiesOf(a.state).v.every((v) => v > 0.99 && v <= 1)).toBe(true);
  });
});

describe('auto attack', () => {
  const AS: AttackSettings = { style: 'blades', damage: 8, rate: 2.5, range: 6, count: 3, power: 0 };
  const near = (id: number, x: number, y: number, k = 0) => ({ x, y, k, id });
  const crowd = (...e: { id: number; x: number; y: number; k: number }[]) => makeCrowd(e.map((a) => a.x), e.map((a) => a.y), e.map(() => 1), e.map((a) => a.k), e.map((a) => a.id));
  it('blades hurt enemies on their circle and leave far ones alone', () => {
    const reachR = 6 * 0.3;
    let total = 0;
    let st = null as ReturnType<typeof stepAttack>['state'] | null;
    const field = crowd(near(1, reachR, 0), near(2, -reachR, 0), near(3, 0, 15));
    const dmg = new Map<number, number>();
    for (let i = 0; i < 120; i++) {
      const r = stepAttack(st, 0, 0, field, AS, DT);
      st = r.state;
      for (let j = 0; j < r.hits.n; j++) dmg.set(r.hits.id[j], (dmg.get(r.hits.id[j]) ?? 0) + r.hits.v[j]);
      total += r.hits.n;
      expect(r.shots.k.every((k) => k === 0)).toBe(true);
      expect(r.shots.n).toBe(3);
    }
    expect(total).toBeGreaterThan(0);
    expect(dmg.get(1)).toBeGreaterThan(0);
    expect(dmg.get(2)).toBeGreaterThan(0);
    expect(dmg.has(3)).toBe(false);
  });
  it('shots hit the nearest enemies first, within reach, and draw a short-lived tracer', () => {
    const s: AttackSettings = { ...AS, style: 'shots', count: 2, rate: 2 };
    const field = crowd(near(1, 5, 0), near(2, 2, 0), near(3, 0, 3), near(4, 40, 0));
    let st = null as ReturnType<typeof stepAttack>['state'] | null;
    let first: ReturnType<typeof stepAttack> | null = null;
    for (let i = 0; i < 60 && !first; i++) {
      const r = stepAttack(st, 0, 0, field, s, DT);
      st = r.state;
      if (r.hits.n) first = r;
    }
    expect(first!.hits.id.slice().sort()).toEqual([2, 3]);
    expect(first!.shots.k).toEqual([1, 1]);
    // the tracer fades away
    let r = first!;
    for (let i = 0; i < 20; i++) r = stepAttack(r.state, 0, 0, emptyCrowd(), s, DT);
    expect(r.shots.n).toBeLessThanOrEqual(1);
  });
  it('a pulse ring hits each enemy once as it passes', () => {
    const s: AttackSettings = { ...AS, style: 'pulse', rate: 1, range: 6 };
    const field = crowd(near(1, 2, 0), near(2, 3.5, 0), near(3, 30, 0));
    let st = null as ReturnType<typeof stepAttack>['state'] | null;
    const count = new Map<number, number>();
    let sawRing = false;
    for (let i = 0; i < 150; i++) {
      const r = stepAttack(st, 0, 0, field, s, DT);
      st = r.state;
      if (r.shots.k.includes(2)) sawRing = true;
      for (const id of r.hits.id) count.set(id, (count.get(id) ?? 0) + 1);
    }
    expect(sawRing).toBe(true);
    expect(count.get(1)).toBe(2); // one pulse in the first second, a second one after
    expect(count.get(2)).toBe(2);
    expect(count.has(3)).toBe(false);
  });
  it('power makes it hit harder', () => {
    const s: AttackSettings = { ...AS, style: 'shots', rate: 5 };
    const field = crowd(near(1, 2, 0));
    const hit = (power: number) => {
      let st = null as ReturnType<typeof stepAttack>['state'] | null;
      for (let i = 0; i < 60; i++) {
        const r = stepAttack(st, 0, 0, field, { ...s, power }, DT);
        st = r.state;
        if (r.hits.n) return r.hits.v[0];
      }
      return 0;
    };
    expect(hit(16)).toBeCloseTo(hit(0) * 2, 5);
  });
});

describe('health', () => {
  const S = { max: 100, perSecond: 7 };
  const tick = (c: ReturnType<typeof stepHealth> | null, dmg: number, heal: number, sec: number) => {
    for (let i = 0; i < Math.round(sec * 60); i++) c = stepHealth(c, dmg, heal, S, DT);
    return c!;
  };
  it('drains with damage, heals, never passes the most, and stays dead', () => {
    expect(tick(null, 0, 0, 3).hp).toBe(100);
    expect(tick(null, 2, 0, 1).hp).toBeCloseTo(86, 0);
    const low = tick(null, 2, 0, 2);
    expect(tick(low, 0, 5, 1).hp).toBeCloseTo(low.hp + 5, 0);
    expect(tick(null, 0, 50, 5).hp).toBe(100);
    const dead = tick(null, 5, 0, 5);
    expect(dead.dead).toBe(true);
    expect(dead.hp).toBe(0);
    expect(tick(dead, 0, 50, 2).dead).toBe(true);
  });
});

describe('gem drops', () => {
  it('a fallen enemy leaves a gem, the gem flies to a near hero and counts once', () => {
    const fallen = makeCrowd([3], [0], [0], [1], [9]); // a brute: worth 3
    let g = stepGems(null, 0, 0, fallen, { pull: 4.5, max: 150 }, DT);
    expect(g.x.length).toBe(1);
    expect(g.total).toBe(0);
    for (let i = 0; i < 120; i++) g = stepGems(g, 0, 0, null, { pull: 4.5, max: 150 }, DT);
    expect(g.x.length).toBe(0);
    expect(g.total).toBe(3);
  });
  it('a far gem stays put and the ground holds no more than the most', () => {
    let g = stepGems(null, 0, 0, makeCrowd([30], [0], [0], [0], [1]), { pull: 4.5, max: 5 }, DT);
    for (let i = 0; i < 30; i++) g = stepGems(g, 0, 0, null, { pull: 4.5, max: 5 }, DT);
    expect(g.x).toEqual([30]);
    const many = makeCrowd(Array.from({ length: 12 }, (_, i) => 20 + i), Array(12).fill(0), Array(12).fill(0), Array(12).fill(0), Array.from({ length: 12 }, (_, i) => i + 1));
    expect(stepGems(null, 0, 0, many, { pull: 4.5, max: 5 }, DT).x.length).toBe(5);
  });
});

describe('Swarm Night graph runs as a loop', () => {
  type World = { f: number; pos: number[]; en: { n: number; x: number[]; y: number[] } | null };
  /** A simple player: walks away from whatever is close, drifts back to the middle. */
  const flee = (w: World): [number, number] => {
    if (!w.en) return [0, 0];
    let sx = 0;
    let sy = 0;
    for (let i = 0; i < w.en.n; i++) {
      const dx = w.pos[0] - w.en.x[i];
      const dy = w.pos[1] - w.en.y[i];
      const d = Math.hypot(dx, dy);
      if (d < 9 && d > 0.01) {
        sx += dx / (d * d);
        sy += dy / (d * d);
      }
    }
    const home = Math.hypot(w.pos[0], w.pos[1]);
    sx -= (w.pos[0] / 60) * (home > 30 ? 2 : 0.1);
    sy -= (w.pos[1] / 60) * (home > 30 ? 2 : 0.1);
    const m = Math.hypot(sx, sy);
    return m > 0.01 ? [sx / m, sy / m] : [0, 0];
  };
  const play = async (steer: (w: World) => [number, number], seconds: number) => {
    const ctl: Record<string, number> = {};
    const t = numberEngine([], { assetInfo: () => null, assetFrame: async () => null, signal: (_n: string, k: string) => ctl[k] ?? 0 } as never);
    const graph = swarmNightGraph();
    const FPS = graph.project.fps;
    const at = async (node: string, port: string, frame: number) => {
      const r = await t.engine.evaluate({ graph, node, port, seconds: frame / FPS });
      if (r.errors.size) throw new Error([...r.errors.values()].join());
      return r.value as never;
    };
    let diedAt = -1;
    let frame = 0;
    let world: World = { f: 0, pos: [0, 0], en: null };
    const log: Record<string, unknown> = {};
    for (; frame < seconds * FPS; frame++) {
      const [sx, sy] = steer(world);
      ctl.steer = sx;
      ctl.gas = sy;
      const pos = (await at('hero', 'position', frame)) as number[];
      await at('health', 'dead', frame);
      await at('gems', 'collected', frame);
      const dead = (await at('health', 'dead', frame)) as number;
      await at('timer', 'seconds', frame);
      world = { f: frame, pos, en: (await at('horde', 'enemies', frame)) as World['en'] };
      if (dead && diedAt < 0) diedAt = frame / FPS;
      if (frame % 600 === 0 || frame === seconds * FPS - 1) {
        const en = (await at('horde', 'enemies', frame)) as { n: number };
        log[`t${Math.round(frame / FPS)}`] = en.n;
      }
    }
    const last = frame - 1;
    return {
      diedAt,
      log,
      defeated: (await at('horde', 'defeated', last)) as number,
      wave: (await at('horde', 'wave', last)) as number,
      gems: (await at('gems', 'collected', last)) as number,
      timer: (await at('timer', 'seconds', last)) as number,
      pos: (await at('hero', 'position', last)) as number[],
      health: (await at('health', 'health', last)) as number,
    };
  };
  it('standing still eventually dies, and the clock, hero and swarm stop', async () => {
    const r = await play(() => [0, 0], 150);
    console.log('still', JSON.stringify(r));
    expect(r.diedAt).toBeGreaterThan(5);
    expect(r.diedAt).toBeLessThan(140);
    expect(r.defeated).toBeGreaterThan(5);
    expect(r.timer).toBeCloseTo(r.diedAt, 0);
    expect(r.health).toBe(0);
  }, 300000);
  it('walking circles lasts longer than standing still and collects gems', async () => {
    const still = await play(() => [0, 0], 150);
    const moving = await play(flee, 150);
    console.log('moving', JSON.stringify(moving));
    const stillT = still.diedAt < 0 ? 150 : still.diedAt;
    const movT = moving.diedAt < 0 ? 150 : moving.diedAt;
    expect(movT).toBeGreaterThan(stillT * 1.3);
    expect(moving.gems).toBeGreaterThan(5);
    expect(Math.hypot(moving.pos[0], moving.pos[1])).toBeLessThanOrEqual(60);
  }, 600000);
});
