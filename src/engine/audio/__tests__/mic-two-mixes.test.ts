import { describe, expect, it } from 'vitest';
import { AudioGraphRunner } from '../runner';
import { SR, audioRegistry, makeGraph, peak, sine } from '../testing';

const BS = 128;

/** The host's job in worklet.ts, in miniature: run the speakers pass only when a live input has Hear it off. */
function run(spec: Parameters<typeof makeGraph>[0], mic: Float32Array, seconds = 0.5) {
  const doc = makeGraph(spec, { duration: 5, loop: false });
  const mk = (speakerMix: boolean) => {
    const r = new AudioGraphRunner(audioRegistry(), { sampleRate: SR, fadeOnRebuild: false, speakerMix });
    r.setGraph(doc);
    r.setTransport({ playing: true, seconds: 0, duration: 5, loop: false });
    r.setMicSlots({ mic: 0 });
    return r;
  };
  const prog = mk(false);
  const spk = mk(true);
  const two = prog.needsSpeakerMix();
  const total = Math.floor((seconds * SR) / BS) * BS;
  const P = new Float32Array(total);
  const S = new Float32Array(total);
  const a = new Float32Array(BS);
  const b = new Float32Array(BS);
  for (let p = 0; p < total; p += BS) {
    const blk = mic.subarray(p, p + BS);
    const slots: [Float32Array, Float32Array][] = [[blk, blk]];
    if (two) {
      spk.followTime(prog);
      spk.process(a, b, BS, undefined, undefined, slots);
      S.set(a, p);
    }
    prog.process(a, b, BS, undefined, undefined, slots);
    P.set(a, p);
    if (!two) S.set(a, p); // one pass serves both mixes
  }
  return { P, S, two };
}
const MIC = { id: 'mic', type: 'microphone' };
const OUT = { id: 'out', type: 'audio-out', params: { limiter: false } };
const tone = sine(440, SR, SR, 0.25);

describe('the microphone in two mixes', () => {
  it('Hear it off: reaches the program mix, not the speakers', () => {
    const r = run({ nodes: [{ ...MIC, params: { monitor: false } }, OUT], edges: ['mic.audio -> out.audio'] }, tone);
    expect(r.two).toBe(true);
    expect(peak(r.P, 4800)).toBeCloseTo(0.25, 2);
    expect(peak(r.S)).toBe(0);
  });
  it('Hear it on: reaches both, with a single pass', () => {
    const r = run({ nodes: [{ ...MIC, params: { monitor: true } }, OUT], edges: ['mic.audio -> out.audio'] }, tone);
    expect(r.two).toBe(false);
    expect(peak(r.P, 4800)).toBeCloseTo(0.25, 2);
    expect(peak(r.S, 4800)).toBeCloseTo(0.25, 2);
  });
  it('no microphone at all: a single pass', () => {
    const r = run({ nodes: [{ id: 'o', type: 'oscillator' }, OUT], edges: ['o.audio -> out.audio'] }, tone);
    expect(r.two).toBe(false);
  });
  it('a microphone that is not wired to anything does not cost a second pass', () => {
    const r = run({ nodes: [MIC, OUT], edges: [] }, tone);
    expect(r.two).toBe(false);
  });
  it('a stateful effect between the mic and the output works in both passes, without crosstalk', () => {
    const spec = {
      nodes: [
        { ...MIC, params: { monitor: false } },
        { id: 'o', type: 'oscillator', params: { frequency: 220, level: -20 } },
        { id: 'fx', type: 'delay', params: { time: 50, feedback: 0.4, mix: 0.5 } },
        OUT,
      ],
      edges: ['mic.audio -> fx.audio', 'fx.audio -> out.audio', 'o.audio -> out.audio'],
    };
    const r = run(spec, tone, 1);
    expect(r.two).toBe(true);
    // program: oscillator plus the delayed mic; speakers: the oscillator alone (mic silenced), with its own delay state
    expect(peak(r.P, 9600)).toBeGreaterThan(peak(r.S, 9600) + 0.1);
    expect(peak(r.S, 9600)).toBeGreaterThan(0.02); // the oscillator is still heard on the speakers
    // the speakers pass has no trace of the mic's 440 Hz: its echoes never leaked in from the program pass
    const only = run({ nodes: [{ id: 'o', type: 'oscillator', params: { frequency: 220, level: -20 } }, OUT], edges: ['o.audio -> out.audio'] }, tone, 1);
    expect(peak(r.S, 9600)).toBeCloseTo(peak(only.P, 9600), 3);
  });
});
