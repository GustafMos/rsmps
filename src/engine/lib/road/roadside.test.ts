import { describe, expect, it } from 'vitest';
import { parseEvents } from './events';
import { lookList } from './looks';
import { dressRoad, step, sway, TUNNEL, type Figure, type PlanInput, type RoadsideState } from './roadside';
import { roadScene } from './scene';

const P = 344;
const at = (text: string, position: number, o: Partial<PlanInput> = {}) => {
  const plan: PlanInput = { count: 3, drive: false, position, phase: 0, loopSeconds: 24, ...o };
  const road = roadScene({
    width: 960, height: 600, count: plan.count, looks: lookList(''), aspects: [], stretch: P, position, speed: 0, steer: 0, drive: plan.drive,
    open: 0, openItem: 0, openAt: [0.5, 0.5], openSize: [0.5, 0.5], camera: 0, bend: 1, amount: 1, phase: plan.phase, loopSeconds: plan.loopSeconds,
  });
  return { road, scene: dressRoad(road, parseEvents(text, plan.count), plan) };
};

describe('road events', () => {
  it('puts a tunnel before its project and clears the road in it', () => {
    const { road, scene } = at('\ntunnel rings 2', 1);
    expect(scene.tunnels).toHaveLength(1);
    const [t] = scene.tunnels;
    expect(t).toMatchObject({ length: TUNNEL, rainbow: false, face: 1 });
    for (const [kind, list] of Object.entries(road.props)) {
      for (let i = 0; i < list.length; i += 12) {
        const d = -list[i + 11];
        if (kind !== 'block') expect(d > t.d && d < t.d + t.length).toBe(false);
      }
    }
    for (const sign of road.signs) expect(sign.d > t.d && sign.d < t.d + t.length).toBe(false);
  });

  it('knows the rainbow tunnel and each sky kind', () => {
    expect(at('tunnel rainbow', 0).scene.tunnels[0]).toMatchObject({ rainbow: true, face: -1 });
    for (const kind of ['badge', 'spin', 'float', 'sit']) {
      expect(at(`sky 3 ${kind}`, 0.4).scene.sky).toMatchObject({ n: 2, kind });
    }
    expect(at('', 0.4).scene.sky).toBeNull();
  });

  it('brings the train, the plane and the faller near their stretch only', () => {
    expect(at('train', 0.1).scene.train).toMatchObject({ item: 0 });
    expect(at('plane 4', 0.5).scene.plane).toMatchObject({ n: 3 });
    expect(at('fall 5', 0.2).scene.fall?.n).toBe(4);
    const far = at('train, plane 4, fall 5', 1.6).scene;
    expect([far.train, far.plane, far.fall]).toEqual([null, null, null]);
  });

  it('stands cut-outs beside the road, numbered from 1, clear of tunnels', () => {
    const { figures } = at('figures 2 3:5 often 1', 0.05).scene;
    expect(figures.length).toBeGreaterThan(10);
    expect(new Set(figures.map((f) => f.n))).toEqual(new Set([1, 2]));
    expect(figures.filter((f) => f.n === 2).every((f) => f.h === 5)).toBe(true);
    expect(figures.every((f) => Math.abs(f.x) >= 9.2)).toBe(true);
    expect(at('figures 1', 0.05).scene.figures.length).toBeLessThan(figures.length);
    const tube = at('\nfigures 1 often 1, tunnel rainbow', 1);
    const [t] = tube.scene.tunnels;
    expect(tube.scene.figures.every((f) => f.s - tube.road.s < t.d || f.s - tube.road.s > t.d + t.length)).toBe(true);
  });

  it('ignores words it does not know', () => {
    const { scene } = at('cones, balloons 3, ramps, fly, moon', 0.3);
    expect(scene).toEqual({ tunnels: [], sky: null, train: null, plane: null, fall: null, figures: [] });
  });

  it('sways the same at both ends of the loop', () => {
    const f: Figure = { key: 1, n: 0, h: 3, s: 40, x: 10 };
    const a = sway(f, { phase: 0, loopSeconds: 7 });
    const b = sway(f, { phase: 1, loopSeconds: 7 });
    expect(b.lean).toBeCloseTo(a.lean);
    expect(b.tall).toBeCloseTo(a.tall);
  });
});

describe('road events that remember', () => {
  const figure: Figure = { key: 7, n: 0, h: 3, s: 100, x: 9.5 };
  const around = { figures: [figure], length: 1032, fall: false, narrow: false, seconds: 0 };

  it('knocks a figure over once when driven through, and lets it land', () => {
    const before = step(null, 9.5, 95, 20, 1 / 30, around);
    expect(before.flyers).toHaveLength(0);
    const hit = step(before, 9.5, 101, 20, 1 / 30, around);
    expect(hit).not.toBe(before);
    expect(before.gone).toHaveLength(0);
    expect(hit.gone).toEqual([[7, 100]]);
    expect(hit.flyers).toHaveLength(1);
    let state: RoadsideState = step(hit, 9.5, 101, 0, 1 / 30, around);
    expect(state.flyers).toHaveLength(1);
    for (let i = 0; i < 90; i++) state = step(state, 9.5, 101, 0, 1 / 30, around);
    expect(state.flyers).toHaveLength(0);
    expect(state.gone).toHaveLength(1);
  });

  it('misses what is beside the car and what a jump passes', () => {
    const before = step(null, 0, 95, 20, 1 / 30, around);
    expect(step(before, 0, 101, 20, 1 / 30, around).flyers).toHaveLength(0);
    expect(step(before, 9.5, 400, 20, 1 / 30, around).flyers).toHaveLength(0);
  });

  it('keeps the faller bouncing above the road', () => {
    let state: RoadsideState | null = null;
    let low = 99;
    let ups = 0;
    for (let i = 0; i < 300; i++) {
      const next: RoadsideState = step(state, 0, 0, 0, 1 / 30, { ...around, fall: true });
      if (state?.faller && state.faller.v < 0 && next.faller!.v > 0) ups++;
      state = next;
      low = Math.min(low, state.faller!.y);
    }
    expect(low).toBeGreaterThanOrEqual(2.4);
    expect(ups).toBeGreaterThan(2);
  });
});
