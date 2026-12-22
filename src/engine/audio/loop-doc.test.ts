import { describe, expect, it } from 'vitest';
import { GROUP_IN, GROUP_MAX_DEPTH, GROUP_OUT, GROUP_TYPE } from '../group';
import { RUN_ON, repeatTime, restartSeconds, type LoopSettings } from '../lib/own-loop';
import type { GraphDoc, NodeInstance } from '../types';
import { loopTime, soundDoc, SOUND_LOOP_TYPE, type SoundNode } from './loop-doc';
import { analyzeSignalsOffline, renderAudioOffline } from './offline';
import { audioAssetIds, AudioGraphRunner, hasAudioOutput, hasExportAudio, signalTapIds } from './runner';
import { audioRegistry, makeGraph, renderGraph } from './testing';
import type { AudioTime } from './types';

const SR = 48000;
const FADE = 240;
/** A marker source: a rising ramp of 4 s, so every sample says where in the file it came from. */
const ramp = Float32Array.from({ length: SR * 4 }, (_, i) => i / (SR * 8));
const assets = { r: { sampleRate: SR, channels: [ramp, ramp] } };
const reg = audioRegistry();

interface G {
  kind?: 'group' | 'loop' | 'repeat';
  params?: Record<string, unknown>;
  bypass?: boolean;
}
/** A group that passes one sound (or MIDI) wire through, `inner` around it when given. */
function through(id: string, g: G = {}, inner?: NodeInstance, type = 'audio'): NodeInstance {
  const edge = (a: string, ap: string, b: string, bp: string) => ({ id: `${a}${b}`, from: { node: a, port: ap }, to: { node: b, port: bp } });
  return {
    id,
    type: GROUP_TYPE,
    x: 0,
    y: 0,
    bypass: g.bypass,
    params: {
      kind: g.kind ?? 'group',
      nodes: inner ? [inner] : [],
      edges: inner ? [edge(GROUP_IN, 'in1', inner.id, 'in1'), edge(inner.id, 'out1', GROUP_OUT, 'out1')] : [edge(GROUP_IN, 'in1', GROUP_OUT, 'out1')],
      inputs: [{ id: 'in1', name: 'Sound', type }],
      outputs: [{ id: 'out1', name: 'Sound', type }],
      exposed: [],
      ...g.params,
    },
  };
}
const loop = (id: string, seconds: number, params: Record<string, unknown> = {}, inner?: NodeInstance) =>
  through(id, { kind: 'loop', params: { loopSeconds: seconds, loopSpeed: 1, loopRun: false, loopStart: 0, loopHold: true, ...params } }, inner);

/** file -> groups (in series) -> audio out, plus `file -> out2` when `direct`. */
function doc(groups: NodeInstance[], opts: { direct?: boolean; duration?: number; loopProject?: boolean; fileParams?: Record<string, unknown> } = {}): GraphDoc {
  const base = makeGraph(
    { nodes: [{ id: 'file', type: 'audio-file', params: { assets: ['r'], ...opts.fileParams } }, { id: 'out', type: 'audio-out', params: { limiter: false } }], edges: [] },
    { duration: opts.duration ?? 4, loop: opts.loopProject ?? false },
  );
  const chain = ['file', ...groups.map((g) => g.id), 'out'];
  const edges = chain.slice(1).map((to, i) => ({ id: `w${i}`, from: { node: chain[i], port: i === 0 ? 'audio' : 'out1' }, to: { node: to, port: to === 'out' ? 'audio' : 'in1' } }));
  if (opts.direct) edges.push({ id: 'd', from: { node: 'file', port: 'audio' }, to: { node: 'out', port: 'audio' } });
  return { ...base, nodes: [...base.nodes, ...groups], edges };
}
const run = (d: GraphDoc, seconds: number) => renderGraph(d, seconds, { assets }).left;
/** The limiter of the output is out of the way at these levels: the ramp stays under 0.5. */
const at = (x: Float32Array, i: number) => x[i];

/** Every sample of `got` outside the fades around `cuts` equals `want(i)`. */
function matches(got: Float32Array, want: (i: number) => number, cuts: number[], fade = FADE): void {
  let worst = 0;
  for (let i = 0; i < got.length; i++) {
    if (cuts.some((c) => i >= c - fade && i < c + fade)) continue;
    worst = Math.max(worst, Math.abs(got[i] - want(i)));
  }
  expect(worst).toBeLessThan(1e-5);
}

describe('sound through groups', () => {
  it('keeps the constants of group.ts', () => {
    const d = doc([through('g')]);
    expect(GROUP_TYPE).toBe('group');
    expect(GROUP_MAX_DEPTH).toBe(8);
    expect(soundDoc(d, reg)).not.toBe(d);
  });

  it('returns the same document when no sound leaves a group, and changes no sample', () => {
    const d = doc([], { direct: false });
    expect(soundDoc(d, reg)).toBe(d);
    const g = through('g');
    const into = { ...d, nodes: [...d.nodes, g], edges: [...d.edges, { id: 'x', from: { node: 'file', port: 'audio' }, to: { node: 'g', port: 'in1' } }] };
    expect(soundDoc(into, reg)).toBe(into);
    expect(run(into, 0.5)).toEqual(run(d, 0.5));
  });

  it('plain, Repeat, bypassed and nested groups pass sound through', () => {
    const want = run(doc([]), 0.5);
    for (const groups of [[through('g')], [through('g', { kind: 'repeat' })], [through('g', {}, through('h'))], [through('g'), through('h')], [loop('l', 1, {}, undefined)].map((l) => ({ ...l, bypass: true }))]) {
      expect(run(doc(groups), 0.5)).toEqual(want);
    }
    expect(Math.max(...want)).toBeGreaterThan(0.01);
  });

  it('a 1 s Loop Group plays the first second again and again, with a short fade at the cut', () => {
    const src = run(doc([]), 1);
    const got = run(doc([loop('l', 1)]), 3.5);
    matches(got, (i) => at(src, i % SR), [0, SR, 2 * SR, 3 * SR]);
    for (const c of [SR, 2 * SR, 3 * SR]) {
      expect(Math.abs(got[c - 1])).toBeLessThan(src[SR - 1] / 100);
      expect(got[c]).toBe(0);
    }
  });

  it('restarts on the exact sample when the loop is not a whole number of blocks', () => {
    const src = run(doc([]), 1);
    const period = 12345;
    const got = run(doc([loop('l', period / SR)]), 1);
    matches(got, (i) => at(src, i % period), [0, 1, 2, 3].map((k) => k * period));
    for (const k of [1, 2, 3]) {
      expect(got[k * period]).toBe(0);
    }
  });

  it('the same source wired straight to the output too keeps the project time', () => {
    const src = run(doc([]), 2.5);
    const got = run(doc([loop('l', 1)], { direct: true }), 2.5);
    matches(got, (i) => at(src, i) + at(src, i % SR), [0, SR, 2 * SR]);
  });

  it('speed keeps the pitch: held length restarts every second, old timing (no loopHold) sooner', () => {
    const src = run(doc([]), 2);
    const held = run(doc([loop('l', 1, { loopSpeed: 2 })]), 2);
    matches(held, (i) => at(src, i % SR), [0, SR, 2 * SR]);
    const old = loop('l', 1, { loopSpeed: 2 });
    delete old.params.loopHold;
    matches(run(doc([old]), 2), (i) => at(src, i % (SR / 2)), [0, SR / 2, SR, (3 * SR) / 2, 2 * SR]);
  });

  it('Start at begins inside the loop and Keep running never restarts', () => {
    const src = run(doc([]), 3);
    const started = run(doc([loop('l', 1, { loopStart: 0.25 })]), 2);
    matches(started, (i) => at(src, (i + SR / 4) % SR), [0, (3 * SR) / 4, (7 * SR) / 4]);
    const running = run(doc([loop('l', 1, { loopRun: true, loopStart: 0.5 })]), 2);
    matches(running, (i) => at(src, i + SR / 2), [0]); // (the file's own fade-in at the very start)
  });

  it('a seek into the middle plays what that moment plays', () => {
    const d = doc([loop('l', 1)]);
    const whole = run(d, 3);
    const r = new AudioGraphRunner(reg, { sampleRate: SR, fadeOnRebuild: false });
    r.setGraph(d);
    r.setAsset('r', assets.r);
    r.setTransport({ playing: true, seconds: 2.4, duration: 4, loop: false });
    const l = new Float32Array(128);
    const rr = new Float32Array(128);
    r.process(l, rr, 128);
    r.process(l, rr, 128);
    for (let i = 0; i < 128; i++) expect(l[i]).toBeCloseTo(whole[Math.round(2.4 * SR) + 128 + i], 6);
    r.setTransport({ playing: false });
    r.process(l, rr, 128);
    expect(Math.max(...l)).toBe(0);
  });

  it('starts over with the project loop', () => {
    const src = run(doc([]), 1);
    const got = run(doc([loop('l', 1)], { duration: 1.5, loopProject: true }), 4);
    const total = 1.5 * SR;
    matches(got, (i) => at(src, (i % total) % SR), [0, SR, total, total + SR, 2 * total, 2 * total + SR], FADE + 128);
  });

  it('nested loops run the inner clock inside the outer one', () => {
    const src = run(doc([]), 1);
    const got = run(doc([loop('a', 1, {}, loop('b', 0.3))]), 2);
    const cuts = [0, 0.3, 0.6, 0.9, 1, 1.3, 1.6, 1.9, 2].map((s) => Math.round(s * SR));
    matches(got, (i) => at(src, (i % SR) % Math.round(0.3 * SR)), cuts);
    // the outer speed also shortens the inner loop in real time, the sound keeping its own speed
    const fast = run(doc([loop('a', 1, { loopSpeed: 2 }, loop('b', 0.5))]), 1);
    matches(fast, (i) => at(src, i % (SR / 4)), [0, 1, 2, 3, 4].map((k) => (k * SR) / 4));
  });

  it('two loops one after the other: the later one is the outer clock', () => {
    const src = run(doc([]), 1);
    const got = run(doc([loop('a', 0.4), loop('b', 1)]), 2);
    const cuts = [0, 0.4, 0.8, 1, 1.4, 1.8, 2].map((s) => Math.round(s * SR));
    matches(got, (i) => at(src, (i % SR) % Math.round(0.4 * SR)), cuts);
  });

  it('export equals a block by block live run', async () => {
    const d = doc([loop('l', 0.7)], { duration: 2, loopProject: true, direct: true });
    const out = (await renderAudioOffline(d, reg, async (id) => assets[id as 'r'], { duration: 2, loop: true, sampleRate: SR }))!;
    const live = renderGraph(d, 2, { assets }).left;
    expect(out.channels[0]).toEqual(live);
  });

  it('live sources pass through unlooped, and a chain mixes both', () => {
    const d = doc([loop('l', 1)]);
    const mic = { ...d, nodes: d.nodes.map((n) => (n.id === 'file' ? { ...n, type: 'microphone', params: {} } : n)) };
    const s = soundDoc(mic, reg);
    expect(s.nodes.some((n) => n.type === SOUND_LOOP_TYPE)).toBe(false);
    expect(s.edges.some((e) => e.from.node === 'file' && e.to.node === 'out')).toBe(true);

    // file and mic into a mixer, the mixer into the loop: mixer and file are cloned, the mic is not
    const m = makeGraph({ nodes: [{ id: 'file', type: 'audio-file' }, { id: 'mic', type: 'microphone' }, { id: 'mix', type: 'mixer' }, { id: 'out', type: 'audio-out', params: { limiter: false } }], edges: ['file.audio -> mix.audio', 'mic.audio -> mix.audio'] });
    const g = loop('l', 1);
    const both = { ...m, nodes: [...m.nodes, g], edges: [...m.edges, { id: 'a', from: { node: 'mix', port: 'audio' }, to: { node: 'l', port: 'in1' } }, { id: 'b', from: { node: 'l', port: 'out1' }, to: { node: 'out', port: 'audio' } }] };
    const made = soundDoc(both, reg);
    expect((made.nodes as SoundNode[]).map((n) => n.cloneOf).filter(Boolean).sort()).toEqual(['file', 'mix']);
    expect(made.edges.some((e) => e.from.node === 'mic' && e.to.node === 'l/~loop:out1/mix')).toBe(true);
  });

  it('a microphone on any worklet input stays whole when a restart cuts the block', () => {
    const m = makeGraph({ nodes: [{ id: 'mic', type: 'microphone', params: { monitor: true } }, { id: 'file', type: 'audio-file' }, { id: 'out', type: 'audio-out', params: { limiter: false } }], edges: ['mic.audio -> out.audio'] });
    const g = loop('l', 100 / SR);
    const d = { ...m, nodes: [...m.nodes, g], edges: [...m.edges, { id: 'a', from: { node: 'file', port: 'audio' }, to: { node: 'l', port: 'in1' } }, { id: 'b', from: { node: 'l', port: 'out1' }, to: { node: 'out', port: 'audio' } }] };
    const r = new AudioGraphRunner(reg, { sampleRate: SR, fadeOnRebuild: false });
    r.setGraph(d);
    r.setMicSlots({ mic: 7 });
    r.setTransport({ playing: true, seconds: 0, duration: 4, loop: false });
    const mic = ramp.slice(0, 128);
    const slots: ([Float32Array, Float32Array] | null)[] = [null, null, null, null, null, null, null, [mic, mic]];
    const l = new Float32Array(128);
    const rr = new Float32Array(128);
    r.process(l, rr, 128, null, null, slots);
    for (let i = 0; i < 128; i++) expect(l[i]).toBeCloseTo(mic[i], 6);
    expect(r.faultCount).toBe(0);
  });

  it('clone ids are stable, assets are found, export has sound and meters show on the real node', () => {
    const d = doc([loop('l', 1)]);
    expect(soundDoc(d, reg).nodes.map((n) => n.id)).toEqual(expect.arrayContaining(['l/~loop:out1', 'l/~loop:out1/file']));
    expect(audioAssetIds(d, reg)).toEqual(['r']);
    expect(hasExportAudio(d, reg)).toBe(true);
    expect(hasAudioOutput(d, reg)).toBe(true);
    const { runner } = renderGraph(d, 0.5, { assets });
    expect(runner.takeMeters().file[0]).toBeGreaterThan(0.01);
    // a group output with nothing inside is no sound
    const empty = doc([through('g', { params: { edges: [] } })]);
    expect(hasExportAudio(empty, reg)).toBe(false);
  });

  it('a tap fed through a group reads the sound', async () => {
    const d = doc([loop('l', 1)]);
    const tapped = { ...d, nodes: [...d.nodes, { id: 'env', type: 'audio-level', x: 0, y: 0, params: {} }], edges: [...d.edges, { id: 't', from: { node: 'l', port: 'out1' }, to: { node: 'env', port: 'audio' } }] };
    expect(signalTapIds(tapped, reg)).toEqual(['env']);
    const tracks = (await analyzeSignalsOffline(tapped, reg, async () => assets.r, { duration: 0.5, fps: 24, loop: false }))!;
    expect(tracks.keys().some((k) => k.nodeId === 'env')).toBe(true);
  });

  it('releases notes held over the cut', () => {
    const m = makeGraph({ nodes: [{ id: 'seq', type: 'audio-timeline', params: { clips: { tracks: [{ id: 't', kind: 'midi', name: 'M' }], clips: [{ id: 'c', track: 't', kind: 'midi', start: 0, length: 4, notes: [{ t: 0.5, d: 3, note: 60, vel: 1 }] }] } } }, { id: 'syn', type: 'synth' }, { id: 'out', type: 'audio-out' }], edges: ['syn.audio -> out.audio'] });
    const g = through('l', { kind: 'loop', params: { loopSeconds: 1 } }, undefined, 'midi');
    const d = { ...m, nodes: [...m.nodes, g], edges: [...m.edges, { id: 'a', from: { node: 'seq', port: 'midi' }, to: { node: 'l', port: 'in1' } }, { id: 'b', from: { node: 'l', port: 'out1' }, to: { node: 'syn', port: 'midi' } }] };
    const x = renderGraph(d, 1.45).left;
    const loud = (from: number, to: number) => Math.max(...x.slice(from * SR, to * SR).map(Math.abs));
    expect(loud(0.6, 0.9)).toBeGreaterThan(0.01);
    expect(loud(1.35, 1.45)).toBeLessThan(0.002); // the note does not hang into the next pass
  });

  it('the clock matches the pictures', () => {
    const time = { seconds: 0, sample: 0, bpm: 120, playing: true, loop: false, duration: 10, item: 0 } as AudioTime;
    const p: LoopSettings = { length: 3, speed: 1.5, keepRunning: false, start: 0.4, holdLength: false };
    for (const t of [0, 0.5, 1.9, 7.25]) {
      const out = { ...time };
      loopTime(out, time, [{ id: 'a', loop: p }], Math.round(t * SR), SR);
      expect(out.seconds).toBeCloseTo(repeatTime(t, p) / p.speed, 4);
      expect(out.loopSeconds).toBeCloseTo(restartSeconds(p), 9);
      expect(out.loop).toBe(true);
    }
    const out = { ...time };
    loopTime(out, time, [{ id: 'a', loop: { ...p, keepRunning: true } }], SR, SR);
    expect([out.loop, out.duration]).toEqual([false, RUN_ON]);
  });
});
