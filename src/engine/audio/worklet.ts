/**
 * AudioWorklet entry: runs the whole audio graph (AudioGraphRunner) inside one processor.
 * Bundled by Vite as a separate module (see engine.ts). Imports only audio code: no image nodes,
 * no DOM, no WebGPU.
 */
import { registerAudioNodes } from './nodes';
import type { GraphDoc } from '../types';
import type { FromWorklet, ToWorklet } from './protocol';
import { MAX_MICS, WORKLET_NAME } from './protocol';
import { AudioGraphRunner } from './runner';
import { BLOCK_SIZE } from './types';

/* AudioWorkletGlobalScope globals (not in the DOM lib). */
declare const sampleRate: number;
declare class AudioWorkletProcessor {
  readonly port: MessagePort;
  constructor();
}
declare function registerProcessor(name: string, ctor: new () => AudioWorkletProcessor): void;

class RsmpsProcessor extends AudioWorkletProcessor {
  /** The program mix: everything wired to Audio Output, every microphone included (stream, recordings, meters). */
  private runner: AudioGraphRunner;
  /** The speakers mix: the same graph, live inputs with Hear it off silenced. A separate runner so effects keep separate state. Runs only when needed. */
  private spk: AudioGraphRunner;
  private doc: GraphDoc | null = null;
  private spkDoc: GraphDoc | null = null;
  private spkScratchL = new Float32Array(BLOCK_SIZE);
  private spkScratchR = new Float32Array(BLOCK_SIZE);
  private sinceMeters = 0;
  private sinceSignals = 0;
  private sinceRec = 0;
  private reportedError = false;
  private scratch = new Float32Array(BLOCK_SIZE * 4);
  private slotBlocks: ([Float32Array, Float32Array] | null)[] = Array.from({ length: MAX_MICS }, () => null);

  constructor() {
    super();
    const registry = registerAudioNodes();
    this.runner = new AudioGraphRunner(registry, { sampleRate });
    this.spk = new AudioGraphRunner(registry, { sampleRate, speakerMix: true });
    this.port.onmessage = (e: MessageEvent<ToWorklet>) => {
      try {
        this.onMessage(e.data);
      } catch (err) {
        this.post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    };
  }

  private post(msg: FromWorklet): void {
    this.port.postMessage(msg);
  }

  private syncSpeakerGraph(): void {
    if (this.doc) this.spk.setGraph(this.doc);
    this.spkDoc = this.doc;
  }

  private onMessage(m: ToWorklet): void {
    const r = this.runner;
    switch (m.type) {
      case 'graph':
        r.setGraph(m.doc);
        this.doc = m.doc;
        if (this.spkDoc) this.syncSpeakerGraph(); // the speakers pass is running: keep it on the same graph
        break;
      case 'asset':
        r.setAsset(m.id, { sampleRate: m.sampleRate, channels: m.channels, video: m.video });
        this.spk.setAsset(m.id, { sampleRate: m.sampleRate, channels: m.channels, video: m.video });
        break;
      case 'transport':
        r.setTransport({ playing: m.playing, seconds: m.seconds, duration: m.duration, loopSeconds: m.loopSeconds, loop: m.loop, item: m.item, sync: m.sync });
        break;
      case 'midi':
        for (const ev of m.events) {
          r.sendMidi(null, ev);
          if (this.spkDoc) this.spk.sendMidi(null, ev);
        }
        break;
      case 'arm':
        r.armRecording(m.nodeId, m.target);
        break;
      case 'recStart':
        r.startRecording(m.latency);
        break;
      case 'recStop': {
        const take = r.stopRecording();
        const transfer: ArrayBuffer[] = [];
        if (take?.pcm) for (const ch of take.pcm.channels) if (!transfer.includes(ch.buffer as ArrayBuffer)) transfer.push(ch.buffer as ArrayBuffer);
        this.port.postMessage({ type: 'take', take } satisfies FromWorklet, transfer);
        break;
      }
      case 'path':
        r.setPath(m.nodeId, m.path);
        this.spk.setPath(m.nodeId, m.path);
        break;
      case 'micSlots':
        r.setMicSlots(m.slots);
        this.spk.setMicSlots(m.slots);
        break;
      case 'note': {
        const ev = { type: m.on ? ('on' as const) : ('off' as const), note: m.note, velocity: m.on ? m.velocity : 0, value: 0, offset: 0, channel: 0 };
        r.sendMidi(m.nodeId, ev);
        if (this.spkDoc) this.spk.sendMidi(m.nodeId, { ...ev });
        break;
      }
    }
  }

  process(inputs: Float32Array[][], outputs: Float32Array[][]): boolean {
    // outputs[0] = speakers mix, outputs[1] = record bus, outputs[2] = program mix (stream). Without a third output
    // the program mix is rendered straight into the speakers output.
    const out = outputs[0];
    if (!out || out.length === 0) return true;
    const outL = out[0];
    const outR = out[1];
    const rec = outputs[1];
    const recL = rec && rec.length > 0 ? rec[0] : undefined;
    const recR = rec && rec.length > 1 ? rec[1] : undefined;
    const prog = outputs[2];
    const progL = prog && prog.length > 0 ? prog[0] : undefined;
    const progR = prog && prog.length > 1 ? prog[1] : undefined;
    const inp = inputs[0];
    const micL = inp && inp.length > 0 ? inp[0] : undefined;
    const micR = inp && inp.length > 1 ? inp[1] : micL;
    const total = outL.length;
    // One worklet input per microphone node: build [L, R] pairs for slots that carry audio.
    const slots = this.slotBlocks;
    for (let k = 0; k < MAX_MICS; k++) {
      const ch = inputs[k];
      slots[k] = ch && ch.length > 0 ? [ch[0], ch.length > 1 ? ch[1] : ch[0]] : null;
    }
    const slotArg = total <= BLOCK_SIZE ? slots : undefined;
    try {
      // One pass serves both mixes unless a live input has Hear it off.
      const twoMixes = !!progL && this.runner.needsSpeakerMix();
      if (twoMixes && this.spkDoc !== this.doc) this.syncSpeakerGraph();
      if (!twoMixes && this.spkDoc) this.spkDoc = null; // stop forwarding MIDI; the next start rebuilds the graph
      for (let p = 0; p < total; p += BLOCK_SIZE) {
        const n = Math.min(BLOCK_SIZE, total - p);
        const mL = micL?.subarray(p, p + n);
        const mR = micR?.subarray(p, p + n);
        const pl = progL ? progL.subarray(p, p + n) : outL.subarray(p, p + n);
        const prr = progL ? (progR ? progR.subarray(p, p + n) : this.scratch.subarray(0, n)) : outR ? outR.subarray(p, p + n) : this.scratch.subarray(0, n);
        if (twoMixes) {
          const sl = outL.subarray(p, p + n);
          const sr = outR ? outR.subarray(p, p + n) : this.spkScratchR.subarray(0, n);
          this.spk.followTime(this.runner);
          this.spk.process(sl, sr, n, mL, mR, slotArg);
          if (!outR) for (let i = 0; i < n; i++) sl[i] = (sl[i] + sr[i]) * 0.5;
        }
        this.runner.process(pl, prr, n, mL, mR, slotArg, recL?.subarray(p, p + n), recR?.subarray(p, p + n));
        if (progL && !progR) for (let i = 0; i < n; i++) pl[i] = (pl[i] + prr[i]) * 0.5;
        if (!twoMixes && progL) {
          // single pass: the speakers hear exactly the program mix
          const sl = outL.subarray(p, p + n);
          sl.set(pl);
          if (outR) outR.subarray(p, p + n).set(prr);
        } else if (!twoMixes && !progL && !outR) {
          for (let i = 0; i < n; i++) pl[i] = (pl[i] + prr[i]) * 0.5;
        }
      }
    } catch (err) {
      outL.fill(0);
      outR?.fill(0);
      progL?.fill(0);
      progR?.fill(0);
      if (!this.reportedError) {
        this.reportedError = true;
        this.post({ type: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    }
    this.sinceMeters += total;
    if (this.sinceMeters >= sampleRate / 30) {
      this.sinceMeters = 0;
      this.post({ type: 'meters', meters: this.runner.takeMeters() });
    }
    this.sinceRec += total;
    if (this.sinceRec >= sampleRate / 30) {
      this.sinceRec = 0;
      const state = this.runner.recordingState();
      if (state.armed) this.post({ type: 'recState', state });
    }
    this.sinceSignals += total;
    if (this.sinceSignals >= sampleRate / 60) {
      this.sinceSignals = 0;
      const signals = this.runner.signalSnapshot();
      if (Object.keys(signals).length) this.post({ type: 'signals', signals });
    }
    return true;
  }
}

registerProcessor(WORKLET_NAME, RsmpsProcessor);
