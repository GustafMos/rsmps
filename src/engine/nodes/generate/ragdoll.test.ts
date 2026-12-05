import { describe, expect, it } from 'vitest';
import { drawRagdollPreview } from '../../lib/ragdoll/preview';
import node from './ragdoll.node';
import type { RagdollValue } from '../../types';

const def = node as unknown as {
  params: Record<string, { default: unknown }>;
  summary: (p: Record<string, unknown>, wired?: ReadonlySet<string>) => string;
  inputs: Record<string, { visibleIf?: (p: Record<string, unknown>) => boolean }>;
  render: (ctx: unknown) => Promise<{ ragdoll: RagdollValue }>;
};
const defaults = () => Object.fromEntries(Object.entries(def.params).map(([k, v]) => [k, v.default]));

/** The part of a render context this node reads. `startNow(frame)` is what the wired number says at each frame. */
function ctxOf(params: Record<string, unknown>, frame: number, startNow?: (f: number) => number, path = 'g/ragdoll') {
  const pulls: number[] = [];
  return {
    pulls,
    ctx: {
      params: { ...defaults(), ...params },
      time: { seconds: frame / 10, frame, fps: 10, duration: 60, phase: 0, loop: false },
      path,
      in: { startNow: startNow ? startNow(frame) : null },
      inputSignature: (n: string) => (n === 'startNow' && startNow ? 'wired' : ''),
      pull: async (_n: string, at: { seconds: number }) => {
        const f = Math.round(at.seconds * 10);
        pulls.push(f);
        return startNow ? startNow(f) : null;
      },
      wants: () => false,
    },
  };
}

describe('ragdoll node', () => {
  it('describes the ragdoll with the settings it was given', async () => {
    const { ctx } = ctxOf({ startAt: 2.5, hitOn: true, hitPart: 'leftShoulder', hitDir: [0, 0, -2], hitStrength: 20, floppy: 0.4 }, 0);
    const v = (await def.render(ctx)).ragdoll;
    expect(v).toMatchObject({ kind: 'ragdoll', startAt: 2.5, startNow: false, floppy: 0.4, floor: 'feet', gravity: 9.81, bounce: 0.1, friction: 0.8 });
    expect(v.hit).toEqual({ part: 'leftShoulder', dir: [0, 0, -1], strength: 20 });
  });

  it('has no hit unless Hit is on, and a bad direction becomes "pushed backward"', async () => {
    expect((await def.render(ctxOf({ hitOn: false }, 0).ctx)).ragdoll.hit).toBeNull();
    expect((await def.render(ctxOf({ hitOn: true, hitDir: 'nonsense' }, 0).ctx)).ragdoll.hit?.dir).toEqual([0, 0, -1]);
  });

  it('says in the summary when it goes limp and where it is hit', () => {
    expect(def.summary({ ...defaults(), startAt: 1, hitOn: true, hitPart: 'leftShoulder' })).toBe('Goes limp at 1.0 s · hit in the left shoulder');
    expect(def.summary({ ...defaults(), startAt: 1 })).toBe('Goes limp at 1.0 s · no hit');
    expect(def.summary({ ...defaults() }, new Set(['startNow']))).toBe('Goes limp when Start now turns on · no hit');
  });

  it('shows the Start now socket only in the advanced settings', () => {
    expect(def.inputs.startNow.visibleIf!({ advanced: false })).toBe(false);
    expect(def.inputs.startNow.visibleIf!({ advanced: true })).toBe(true);
  });

  it('Start now: starts at the first frame the wire was above 0, the same when scrubbing', async () => {
    const wire = (f: number) => (f >= 12 && f <= 14 ? 1 : f >= 30 ? 2 : 0);
    const at = async (frame: number) => (await def.render(ctxOf({ startAt: 99 }, frame, wire, 'a').ctx)).ragdoll;
    expect((await at(5)).startAt).toBe(Infinity);
    expect((await at(40)).startAt).toBeCloseTo(1.2, 9);
    expect((await at(40)).startNow).toBe(true);
    // back before it: not started yet; later frames agree
    expect((await at(8)).startAt).toBe(Infinity);
    expect((await at(12)).startAt).toBeCloseTo(1.2, 9);
    expect((await at(50)).startAt).toBeCloseTo(1.2, 9);
  });

  it('Start now: the frame being drawn is the first one above 0', async () => {
    const wire = (f: number) => (f >= 7 ? 1 : 0);
    const a = await def.render(ctxOf({}, 7, wire, 'b').ctx);
    expect(a.ragdoll.startAt).toBeCloseTo(0.7, 9);
    const b = await def.render(ctxOf({}, 6, wire, 'c').ctx);
    expect(b.ragdoll.startAt).toBe(Infinity);
  });
});

describe('ragdoll preview picture', () => {
  const redAt = (px: Uint8Array, w: number) => {
    let n = 0, sx = 0, sy = 0;
    for (let i = 0; i < px.length; i += 4) if (px[i] > 200 && px[i + 1] < 110 && px[i + 2] < 110) {
      n++; sx += (i / 4) % w; sy += Math.floor(i / 4 / w);
    }
    return { n, x: n ? sx / n : 0, y: n ? sy / n : 0 };
  };
  it('draws a figure with nothing red when there is no hit', () => {
    const px = drawRagdollPreview(200, 300, null);
    expect(px.length).toBe(200 * 300 * 4);
    expect(redAt(px, 200).n).toBe(0);
  });
  it('puts a red mark at the hit part, with the arrow on the side it is pushed to', () => {
    const left = redAt(drawRagdollPreview(200, 300, { part: 'leftShoulder', dir: [1, 0, 0], strength: 6 }), 200);
    const right = redAt(drawRagdollPreview(200, 300, { part: 'leftShoulder', dir: [-1, 0, 0], strength: 6 }), 200);
    expect(left.n).toBeGreaterThan(20);
    expect(left.x).toBeGreaterThan(right.x); // pushed toward the character's left = the right of the picture
    const head = redAt(drawRagdollPreview(200, 300, { part: 'head', dir: [0, 0, -1], strength: 6 }), 200);
    const foot = redAt(drawRagdollPreview(200, 300, { part: 'leftFoot', dir: [0, 0, 1], strength: 6 }), 200);
    expect(head.y).toBeLessThan(foot.y);
    expect(head.n).toBeGreaterThan(10);
  });

  it('keeps one stable start when Start at is keyed over time', async () => {
    const v = (f: number) => Math.max(1, 3 - 0.1 * f); // 3 s falling to 1 s at frame 20
    const at = async (frame: number) => {
      const { ctx } = ctxOf({}, frame, undefined, 'k/ragdoll');
      const c = ctx as unknown as Record<string, unknown>;
      c.in = { startAt: v(frame) };
      c.inputSignature = (n: string) => (n === 'startAt' ? 'keyed' : '');
      c.pull = async (_n: string, a: { seconds: number }) => v(Math.round(a.seconds * 10));
      return (await def.render(c)).ragdoll;
    };
    expect((await at(5)).startAt).toBe(Infinity);
    const a = await at(15);
    const b = await at(16);
    const c = await at(30);
    expect(a.startAt).toBeCloseTo(1.5, 5);
    expect(b.startAt).toBe(a.startAt);
    expect(c.startAt).toBeCloseTo(1.5, 5); // first frame f with 3 - 0.1 f <= f / 10 is f = 15
    expect((await at(31)).startAt).toBe(c.startAt);
  });
});
