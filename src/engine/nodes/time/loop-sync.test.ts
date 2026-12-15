import { describe, expect, it } from 'vitest';
import { defineNode } from '../../define';
import { animatedSource, sampleAt, sourceChain } from '../../lib/util-testsource';
import { harness } from '../../testing';
import { fadeLength, loopSyncSpeed, loopSyncTime, roundPosition } from './loop-sync.node';
import node from './loop-sync.node';

const L = 2;
const FRAME = 0.1;
const base = { loopSeconds: L, clip: 4, frame: FRAME };

describe('loopSyncTime (pure maths)', () => {
  it('stretch: the first frame of every loop is source time 0, the frame before the end is the last source frame', () => {
    for (const times of [1, 2, 3, 7]) {
      const p = { ...base, times, fit: 'stretch' as const };
      expect(loopSyncTime(0, p)).toBeCloseTo(0);
      expect(loopSyncTime(L, p)).toBeCloseTo(0);
      expect(loopSyncTime(3 * L, p)).toBeCloseTo(0);
      // one project frame before the loop end: one project frame of source (clip * times / loop) short of the clip's end
      expect(loopSyncTime(L - FRAME, p)).toBeCloseTo(4 - (FRAME * 4 * times) / L, 6);
      // every round starts at 0
      for (let k = 0; k < times; k++) expect(loopSyncTime((k * L) / times, p)).toBeCloseTo(0, 6);
    }
  });

  it('stretch speed is clip * times / loop', () => {
    expect(loopSyncSpeed({ ...base, times: 2, fit: 'stretch' })).toBeCloseTo(4);
    expect(loopSyncSpeed({ loopSeconds: 4, clip: 4, times: 1, fit: 'stretch' })).toBeCloseTo(1);
    expect(loopSyncSpeed({ loopSeconds: 2, clip: 3, times: 1, fit: 'stretch' })).toBeCloseTo(1.5);
  });

  it('bounce: 0 at the start of every round, top in the middle, never past the last frame', () => {
    const p = { ...base, times: 2, fit: 'bounce' as const };
    expect(loopSyncTime(0, p)).toBeCloseTo(0);
    expect(loopSyncTime(L, p)).toBeCloseTo(0);
    expect(loopSyncTime(L / 4, p)).toBeCloseTo(4 - FRAME); // middle of round 1
    expect(loopSyncTime(L / 2, p)).toBeCloseTo(0); // start of round 2
    for (let i = 0; i <= 200; i++) {
      const v = loopSyncTime((i / 200) * L, p);
      expect(v).toBeGreaterThanOrEqual(-1e-9);
      expect(v).toBeLessThanOrEqual(4 - FRAME + 1e-9);
    }
  });

  it('fade: normal speed, starts over every round', () => {
    const p = { ...base, times: 2, fit: 'fade' as const };
    expect(loopSyncTime(0.3, p)).toBeCloseTo(0.3);
    expect(loopSyncTime(1, p)).toBeCloseTo(0);
    expect(loopSyncTime(1.3, p)).toBeCloseTo(0.3);
    expect(loopSyncTime(L, p)).toBeCloseTo(0);
  });

  it('whole times only, and exact boundaries do not land just before the next round', () => {
    expect(roundPosition(2 / 3, 2, 3)).toBe(0);
    expect(loopSyncTime(0.6, { ...base, times: 2.4, fit: 'fade' })).toBeCloseTo(0.6); // 2.4 rounds to 2
    expect(loopSyncTime(0, { loopSeconds: 2, clip: 4, times: 3, fit: 'stretch', frame: FRAME })).toBe(0);
  });

  it('the fade is clamped to what the clip can supply', () => {
    expect(fadeLength(0.5, 4, 2)).toBe(0.5);
    expect(fadeLength(0.5, 2.2, 2)).toBeCloseTo(0.2);
    expect(fadeLength(0.5, 1.5, 2)).toBe(0);
    expect(fadeLength(5, 40, 2)).toBe(2);
  });
});

describe('loop-sync summary', () => {
  const clock = { loop: true, frames: 20, fps: 10 }; // 2 s loop
  const s = (p: Record<string, unknown>) => node.summary!({ clip: 4, times: 1, fit: 'stretch', blend: 0.5, ...p } as never, undefined, clock);
  it('says it in plain words', () => {
    expect(s({ clip: 2, times: 1 })).toBe('Plays once per loop · normal speed');
    expect(s({ clip: 3, times: 2 })).toBe('Plays 2× per loop · 3× faster');
    expect(s({ clip: 3, times: 1 })).toBe('Plays once per loop · 1.5× faster');
    expect(s({ fit: 'bounce', times: 1 })).toBe('There and back, 1× per loop');
    expect(node.summary!({ clip: 4, times: 1, fit: 'stretch', blend: 0.5 } as never, new Set())).toBe('Wire a clip or animation into Image');
  });
});

// A clip that is a ramp over its own length (4 s): brightness = seconds / 4, so the picture tells which source time was shown.
const ramp = animatedSource('ls-ramp', (s) => s / 4);
const px = (v: number) => Math.round(255 * v);

describe('loop-sync node', () => {
  const frames = [0, 0.3, 0.7, 1.1, 1.5, 1.9];
  for (const fit of ['stretch', 'bounce', 'fade']) {
    for (const half of [false, true]) {
      it(`${fit}: frame ${half ? 'loopFrames' : '20'} is the same picture as frame 0${half ? ' (loopLength = half of the project)' : ''}`, async () => {
        const t = await harness([ramp]);
        const project = half ? { duration: 2, loopLength: 1 } : {};
        const c = sourceChain(t, 'ls-ramp', 'loop-sync', { clip: 4, times: 2, fit, blend: 0.3 }, project);
        const loop = half ? 1 : 2;
        for (const f of frames) {
          const a = await sampleAt(t, c.graph, c.node, f % loop);
          const b = await sampleAt(t, c.graph, c.node, (f % loop) + loop);
          expect(b).toBe(a);
        }
      });
    }
  }

  it('stretch plays the whole clip each round: halfway through a round shows the middle of the clip', async () => {
    const t = await harness([ramp]);
    const c = sourceChain(t, 'ls-ramp', 'loop-sync', { clip: 4, times: 2, fit: 'stretch' });
    expect(Math.abs((await sampleAt(t, c.graph, c.node, 0)) - px(0))).toBeLessThanOrEqual(1);
    expect(Math.abs((await sampleAt(t, c.graph, c.node, 0.5)) - px(0.5))).toBeLessThanOrEqual(1);
    expect(Math.abs((await sampleAt(t, c.graph, c.node, 1)) - px(0))).toBeLessThanOrEqual(1);
    expect(Math.abs((await sampleAt(t, c.graph, c.node, 0.9)) - px(0.9))).toBeLessThanOrEqual(1); // last frame of a round: 90 % through the clip
  });

  it('what is wired in sees a project as long as the clip', async () => {
    const lens = defineNode({
      id: 'ls-len',
      title: 'ls-len',
      category: 'input',
      description: 'test: brightness = loop length / 10',
      inputs: {},
      outputs: { image: { type: 'image' } },
      params: {},
      render(ctx) {
        const v = ctx.time.loopSeconds / 10;
        return { image: ctx.gpu.pass({ size: { width: 4, height: 4 }, uniforms: { v }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(u.v, u.v, u.v, 1.0); }' }) };
      },
    });
    const t = await harness([lens]);
    const c = sourceChain(t, 'ls-len', 'loop-sync', { clip: 4 }); // project loop is 2 s
    expect(Math.abs((await sampleAt(t, c.graph, c.node, 0.5)) - px(0.4))).toBeLessThanOrEqual(1);
  });

  it('fade at the start of a round blends in the footage that follows the end', async () => {
    const t = await harness([ramp]);
    const c = sourceChain(t, 'ls-ramp', 'loop-sync', { clip: 4, times: 1, fit: 'fade', blend: 1 });
    // round = 2 s; at t = 0 the picture is the footage at 2 s (0.5); at 1.0 s (past the fade) it is the plain 1.0 s (0.25)
    expect(Math.abs((await sampleAt(t, c.graph, c.node, 0)) - px(0.5))).toBeLessThanOrEqual(2);
    expect(Math.abs((await sampleAt(t, c.graph, c.node, 1.0)) - px(0.25))).toBeLessThanOrEqual(2);
  });
});
