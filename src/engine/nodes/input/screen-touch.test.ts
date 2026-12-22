import { describe, expect, it } from 'vitest';
import node from './screen-touch.node';
import type { Host, ImageValue, PointsValue } from '../../types';
import { WallTouchState } from '../../../io/wall-touch';
import { turnScreen, type WallScreen } from '../../lib/wall-layout';

/** A fake host that answers `wall.<room>` from a real WallTouchState (the app's own), so the node and the app agree on the names. */
function wallHost(state: WallTouchState | null, opts: { exporting?: boolean; room?: string; now?: () => number } = {}) {
  const asked: string[] = [];
  const room = opts.room ?? 'abcdefghjk';
  const host: Host = {
    assetInfo: () => null,
    assetFrame: async () => null,
    signal(nodeId, name) {
      asked.push(`${nodeId}|${name}`);
      if (nodeId !== `wall.${room}`) return 0;
      if (name === 'export') return opts.exporting ? 1 : 0;
      if (opts.exporting || !state) return 0;
      return state.signal(name, opts.now?.() ?? 0);
    },
  };
  return { host, asked };
}

const ASPECT = 2;
const phone = (id: string, x0: number, over: Partial<WallScreen> = {}): WallScreen => ({ id, name: id, code: 0, w: 300, h: 450, on: true, quad: [[x0, 0.2], [x0 + 0.2, 0.2], [x0 + 0.2, 0.8], [x0, 0.8]], ...over });
const wallState = (fit: 'fill' | 'stretch' = 'fill', screens: WallScreen[] = [phone('a', 0.05), phone('b', 0.55)]) => {
  const s = new WallTouchState();
  s.setLayout({ screens, aspect: ASPECT, pw: 1920, ph: 960, fit });
  return s;
};
const P = { room: 'abcdefghjk' };

/** A picture of the given size (only its size is used by the node). */
const pic = (width: number, height: number): ImageValue => ({ kind: 'image', width, height, unit: 1 }) as unknown as ImageValue;

/**
 * Runs the node's render with a hand-made context (the node only reads `params`, `in.picture`, `host` and the clock, and calls `note`):
 * this needs no graphics card. Returns the outputs and the last note.
 */
async function run(params: Record<string, unknown>, inputs: Record<string, unknown>, host: Host) {
  const notes: string[] = [];
  const ctx = { params: { room: '', advOut: false, liveTick: '', ...params }, in: inputs, host, time: { seconds: 0 }, note: (t: string) => notes.push(t) };
  const out = (await (node as unknown as { render(c: unknown): Promise<Record<string, unknown>> | Record<string, unknown> }).render(ctx)) as Record<string, unknown>;
  return { out, note: notes[notes.length - 1] ?? '' };
}

describe('screen-touch', () => {
  it('reads the room it is set to, in the namespace wall.<room>, and nothing else', async () => {
    const s = wallState();
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    const { host, asked } = wallHost(s);
    await run(P, {}, host);
    expect(asked.length).toBeGreaterThan(0);
    expect(asked.every((a) => a.startsWith('wall.abcdefghjk|'))).toBe(true);
  });

  it('one finger: Position in wall space with no picture wired, Touching 1', async () => {
    const s = wallState();
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    const { out: o } = await run(P, {}, wallHost(s).host);
    const pos = o.position as number[];
    expect(pos[0]).toBeCloseTo(0.15, 5);
    expect(pos[1]).toBeCloseTo(0.5, 5);
    expect(pos[2]).toBe(0);
    expect(o.touching).toBe(1);
    expect(o.count).toBe(1);
    expect(o.tap).toBe(0);
  });

  it('Fill: with the picture wired, a finger on the wall is placed in the picture\'s own coordinates (the wall shows a cut of it)', async () => {
    // a 2:1 wall (1920 x 960) over a 16:9 picture (1920 x 1080): the wall shows the middle 8/9 of the picture's height
    const s = wallState('fill');
    s.apply('a', [{ id: 0, x: 0.5, y: 0 }, { id: 1, x: 0.5, y: 1 }].map((p) => ({ ...p, down: true })), 0);
    const { out: o } = await run(P, { picture: pic(192, 108) }, wallHost(s).host);
    const cut = (1 - 960 / 1080) / 2;
    const pts = o.touches as PointsValue;
    expect(pts.count).toBe(2);
    // the top of the screen is at wall y 0.2: the picture's y is cut + 0.2 * (960/1080)
    const topY = cut + 0.2 * (960 / 1080);
    const x = 0.05 + 0.1; // the middle of the phone
    expect((o.position as number[])[0]).toBeCloseTo(x, 5);
    // Position is the newest finger (the bottom one); the points stay oldest first
    expect((o.position as number[])[1]).toBeCloseTo(cut + 0.8 * (960 / 1080), 5);
    // points: x from -2..2 across the picture, y up, 4 / aspect tall
    expect(pts.P[0]).toBeCloseTo((x - 0.5) * 4, 5);
    expect(pts.P[1]).toBeCloseTo((0.5 - topY) * (4 / (192 / 108)), 5);
    expect(pts.P[2]).toBe(0);
  });

  it('Stretch: the picture is squeezed into the wall, so wall space is picture space', async () => {
    const s = wallState('stretch');
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    const { out: o } = await run(P, { picture: pic(192, 108) }, wallHost(s).host);
    const pos = o.position as number[];
    expect(pos[0]).toBeCloseTo(0.15, 5);
    expect(pos[1]).toBeCloseTo(0.5, 5);
  });

  it('a turned screen: its centre is still its centre in the picture', async () => {
    const turned = turnScreen(phone('a', 0.4), Math.PI / 2, ASPECT);
    const s = wallState('stretch', [turned]);
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    const { out: o } = await run(P, {}, wallHost(s).host);
    const c = turned.quad.reduce((a, q) => [a[0] + q[0] / 4, a[1] + q[1] / 4], [0, 0]);
    expect((o.position as number[])[0]).toBeCloseTo(c[0], 3);
    expect((o.position as number[])[1]).toBeCloseTo(c[1], 3);
  });

  it('Touches: every finger is a point with id, screen and age, oldest first', async () => {
    const s = wallState('stretch');
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1000);
    s.apply('b', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1600);
    const { out: o } = await run(P, {}, wallHost(s, { now: () => 2000 }).host);
    const pts = o.touches as PointsValue;
    expect(pts.kind).toBe('points');
    expect(pts.count).toBe(2);
    expect(pts.P).toHaveLength(6);
    expect([...pts.attrs.screen.data]).toEqual([1, 2]);
    expect(pts.attrs.id.data[1]).toBeGreaterThan(pts.attrs.id.data[0]);
    expect(pts.attrs.age.data[0]).toBeCloseTo(1, 5);
    expect(pts.attrs.age.data[1]).toBeCloseTo(0.4, 5);
    expect(o.count).toBe(2);
  });

  it('no touches: Touching 0, an empty Touches, Position stays where the last finger was', async () => {
    const s = wallState('stretch');
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: false }], 10);
    const { out: o } = await run(P, {}, wallHost(s, { now: () => 5000 }).host);
    expect(o.touching).toBe(0);
    expect((o.touches as PointsValue).count).toBe(0);
    expect((o.position as number[])[0]).toBeCloseTo(0.15, 5);
  });

  it('Tap is 1 for a moment after a quick tap', async () => {
    const s = wallState('stretch');
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 1000);
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: false }], 1100);
    const at = async (now: number) => (await run(P, {}, wallHost(s, { now: () => now }).host)).out.tap;
    expect(await at(1150)).toBe(1);
    expect(await at(1500)).toBe(0);
  });

  it('with no room, an unknown room, no host signal or during an export it shows no touches and does not throw', async () => {
    const s = wallState();
    s.apply('a', [{ id: 0, x: 0.5, y: 0.5, down: true }], 0);
    const cases: [Record<string, unknown>, Host][] = [
      [{ room: '' }, wallHost(s).host],
      [{ room: 'zzzzzzzzzz' }, wallHost(s).host],
      [P, { assetInfo: () => null, assetFrame: async () => null }],
      [P, wallHost(s, { exporting: true }).host],
    ];
    for (const [params, host] of cases) {
      const { out: o, note } = await run(params, {}, host);
      expect(note.length).toBeGreaterThan(0);
      expect(o.touching).toBe(0);
      expect(o.count).toBe(0);
      expect(o.tap).toBe(0);
      expect((o.position as number[]).every(Number.isFinite)).toBe(true);
    }
  });

  it('says what it is missing on the node, in plain words', async () => {
    const def = node as unknown as { summary(p: Record<string, unknown>, w: Set<string>): string; guide: { steps: string[] } };
    expect(def.summary({ room: '' } as never, new Set())).toMatch(/Wire a Screen Wall's Touches in/);
    expect(def.summary({ room: '' } as never, new Set(['touches']))).toMatch(/Touch any screen/);
    expect(def.summary({ room: 'abc' } as never, new Set())).toMatch(/Touch any screen/);
    expect(def.guide.steps.length).toBeLessThanOrEqual(4);
  });
});
