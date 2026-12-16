import { afterAll, describe, expect, it, vi } from 'vitest';
import type { RagdollValue } from '../../types';

/** The 3D Character with a Ragdoll wired in, without a GPU: the picture is replaced by a copy of the posed vertices. */
let snap: Float32Array | null = null;
vi.mock('../../lib/model-render', async (orig) => {
  const real = await orig<typeof import('../../lib/model-render')>();
  return {
    ...real,
    renderModel: async (_c: unknown, _b: unknown, _s: unknown, _cam: unknown, _a: unknown, _b2: unknown, _c2: unknown, _d: unknown, live?: { prepare(): void; model: { positions: Float32Array } }) => {
      live?.prepare();
      snap = live ? live.model.positions.slice() : null;
      return {};
    },
  };
});

import { clearRagdollRuns } from '../../lib/ragdoll/sim';
import character from './character-3d.node';

const def = character as unknown as { params: Record<string, { default: unknown }>; render: (ctx: unknown) => Promise<unknown> };
const defaults = () => Object.fromEntries(Object.entries(def.params).map(([k, v]) => [k, v.default]));
const rag = (o: Partial<RagdollValue> = {}): RagdollValue => ({ kind: 'ragdoll', startAt: 1, startNow: false, hit: null, floppy: 0.7, floor: 'feet', floorHeight: -1, gravity: 9.81, bounce: 0.1, friction: 0.8, ...o });

async function draw(frame: number, ragdoll: RagdollValue | null): Promise<Float32Array> {
  snap = null;
  await def.render({
    params: defaults(),
    in: { ragdoll },
    canvas: { width: 64, height: 64 },
    item: { index: 0 },
    host: {},
    time: { seconds: frame / 30, frame, fps: 30, duration: 20, phase: 0, loop: false },
    path: 'g/char',
    wants: (o: string) => o === 'image', // the picture is the part that reads the pose (a part nobody asks a picture of does not draw it)
    inputSignature: () => '',
    pull: async () => null,
  });
  return snap!;
}

afterAll(() => clearRagdollRuns());

describe('3D Character with a Ragdoll', () => {
  it('is exactly as without one before the start time', async () => {
    const plain = await draw(10, null);
    const before = await draw(10, rag());
    expect(Array.from(before)).toEqual(Array.from(plain));
    const justBefore = await draw(29, rag());
    expect(Array.from(justBefore)).toEqual(Array.from(await draw(29, null)));
  });

  it('starts from the same picture, then goes limp and ends up lower', async () => {
    const plain = await draw(30, null);
    const first = await draw(30, rag());
    let worst = 0;
    for (let i = 0; i < plain.length; i++) worst = Math.max(worst, Math.abs(first[i] - plain[i]));
    expect(worst).toBeLessThan(0.02); // the first frame is the pose it had (up to the skinning of a rebuilt hips position)
    const later = await draw(30 + 150, rag());
    let lowest = Infinity, lowestPlain = Infinity;
    for (let i = 1; i < later.length; i += 3) lowest = Math.min(lowest, later[i]);
    for (let i = 1; i < plain.length; i += 3) lowestPlain = Math.min(lowestPlain, plain[i]);
    // it lies on the floor under where the feet were, and the head is no longer up high
    expect(lowest).toBeGreaterThan(lowestPlain - 0.1);
    let top = -Infinity;
    for (let i = 1; i < later.length; i += 3) top = Math.max(top, later[i]);
    expect(top - lowest).toBeLessThan(0.6);
  });
});
