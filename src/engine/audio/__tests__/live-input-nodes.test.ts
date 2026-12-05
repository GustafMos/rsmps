import { describe, expect, it } from 'vitest';
import { AudioGraphRunner } from '../runner';
import { SR, audioRegistry, makeGraph, peak, sine } from '../testing';
import { defineAudio } from '../types';
import { registerAudioNodes } from '../nodes';

const BS = 128;
const tone = sine(440, SR, SR, 0.25);

function run(spec: Parameters<typeof makeGraph>[0], slotOf: Record<string, number>, registry = audioRegistry()) {
  const r = new AudioGraphRunner(registry, { sampleRate: SR, fadeOnRebuild: false });
  r.setGraph(makeGraph(spec, { duration: 5, loop: false }));
  r.setTransport({ playing: true, seconds: 0, duration: 5, loop: false });
  r.setMicSlots(slotOf);
  const total = Math.floor((0.5 * SR) / BS) * BS;
  const L = new Float32Array(total);
  const a = new Float32Array(BS);
  const b = new Float32Array(BS);
  for (let p = 0; p < total; p += BS) {
    const blk = tone.subarray(p, p + BS);
    r.process(a, b, BS, undefined, undefined, [[blk, blk]]);
    L.set(a, p);
  }
  return L;
}

const OUT = { id: 'out', type: 'audio-out', params: { limiter: false } };
const OSC = { id: 'o', type: 'oscillator', params: { frequency: 220, level: -20 } };

describe('live sound nodes without a tap output', () => {
  for (const type of ['webpage-in', 'screen-in']) {
    it(`${type}: its sound plays and the rest of the mix keeps playing`, () => {
      const withNode = run({ nodes: [{ id: 'w', type, params: { monitor: false } }, OSC, OUT], edges: ['w.audio -> out.audio', 'o.audio -> out.audio'] }, { w: 0 });
      const oscOnly = run({ nodes: [OSC, OUT], edges: ['o.audio -> out.audio'] }, {});
      expect(peak(withNode, 4800)).toBeGreaterThan(peak(oscOnly, 4800) + 0.1);
    });
  }
});

describe('a kernel that throws', () => {
  it('goes silent alone; the other nodes keep playing', () => {
    const reg = registerAudioNodes();
    const osc = reg.get('oscillator')!;
    reg.register({ ...osc, id: 'broken', title: 'Broken', audio: defineAudio({ create: () => ({}), process() { throw new Error('boom'); } }) });
    const L = run({ nodes: [{ id: 'x', type: 'broken' }, OSC, OUT], edges: ['x.audio -> out.audio', 'o.audio -> out.audio'] }, {}, reg);
    expect(peak(L, 4800)).toBeGreaterThan(0.05);
  });
});
