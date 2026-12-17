import { defineNode } from '../../define';
import { defineAudio } from '../../audio/types';
import { dbToLin } from '../../audio/dsp';

/** The state of one Audio File kernel. */
interface FileState { g: number; expected: number; fade: number; pos: number; run: boolean | null; seenRestart: number; seenPlaying: boolean; gate: number }

/**
 * "Own clock": the file does not follow the playhead. It runs while `run` is true: switching Playing on = running (from where it paused), off = paused;
 * a change of Restart count starts it again from the beginning. The first block only notes the params and waits (loading a project never fires a sound);
 * a file that reaches its end stops unless it repeats. Starts and stops ramp over 64 samples so they do not click. The sample positions depend
 * only on the blocks counted, so the same params give the same sound every time.
 */
function ownClockBlock(st: FileState, io: { params: Record<string, any>; frames: number; out: Record<string, [Float32Array, Float32Array]> }, asset: { frames: number; sampleRate: number; left: Float32Array; right: Float32Array } | undefined): void { // eslint-disable-line @typescript-eslint/no-explicit-any
  const playing = io.params.playing === true;
  const restart = Number(io.params.restart) || 0;
  if (st.run === null) {
    st.run = false; // opening a project never starts a sound: it waits for a change of Playing or Restart count
    st.seenRestart = restart;
    st.seenPlaying = playing;
    st.pos = 0;
  } else {
    if (playing !== st.seenPlaying) st.run = playing;
    if (restart !== st.seenRestart) {
      st.pos = 0;
      st.run = true;
    }
    st.seenRestart = restart;
    st.seenPlaying = playing;
  }
  if (!asset || asset.frames === 0) return;
  const [ol, or] = io.out.audio;
  const sr = asset.sampleRate;
  const skip = Math.round(io.params.startOffset * sr);
  const len = asset.frames - skip;
  if (len <= 0) return;
  const loop = !!io.params.loop;
  const target = dbToLin(io.params.gain);
  const g0 = st.g;
  const n = io.frames;
  for (let i = 0; i < n; i++) {
    // the gate ramps toward 1 while running, toward 0 when paused, so a pause is a short fade, not a click
    st.gate = st.run ? Math.min(1, st.gate + 1 / 64) : Math.max(0, st.gate - 1 / 64);
    if (st.gate <= 0 && !st.run) continue;
    let p = st.pos;
    if (p >= len) {
      if (loop) p = p % len;
      else {
        st.run = false;
        st.gate = 0;
        continue;
      }
    }
    const k = skip + p;
    const g = (g0 + ((target - g0) * (i + 1)) / n) * st.gate;
    ol[i] = asset.left[k] * g;
    or[i] = asset.right[k] * g;
    st.pos = p + 1;
  }
  st.g = target;
}

/**
 * Plays an audio file (or the sound track of a video) in step with the transport.
 * Position in the file = transport time + "skip". Silent while paused.
 */
export default defineNode({
  id: 'audio-file',
  title: 'Audio File',
  category: 'audio-source',
  description: 'Plays a sound file, or the sound of a video, in time with the playhead.',
  guide: {
    does: 'Plays a sound file, or the sound of a video, in time with the playhead.',
    steps: [
      'Add it. It needs no wires: it makes a sound by itself.',
      'Choose your file in Sound file. Change Volume, Repeat the file and Skip into file in the panel until it sounds right. Skip into file: Start playing this far into the file when the playhead is at zero.',
      'Use the Audio output: wire it into the next sound effect, or into Audio Output to hear it.',
    ],
    seeAlso: ['audio-timeline'],
  },
  keywords: ['music', 'wav', 'mp3', 'sample', 'track', 'video sound', 'soundtrack'],
  inputs: {},
  outputs: { audio: { type: 'audio', label: 'Audio' } },
  params: {
    assets: { type: 'assets', default: [], accept: 'audio', label: 'Sound file' },
    gain: { type: 'number', default: 0, min: -60, max: 24, step: 0.1, unit: 'db', label: 'Volume' },
    loop: { type: 'bool', default: false, label: 'Repeat the file' },
    startOffset: { type: 'number', default: 0, min: 0, max: 3600, step: 0.01, unit: 's', label: 'Skip into file', hint: 'Start playing this far into the file when the playhead is at zero.' },
    ownClock: { type: 'bool', default: false, label: 'Own clock (live control)', group: 'Live control', advanced: true, hint: 'The file runs on its own clock instead of following the playhead: Playing starts and pauses it, and every change of Restart count plays it again from the start. For pages and tools that play sounds on demand (a sound board).' },
    playing: { type: 'bool', default: false, label: 'Playing', group: 'Live control', advanced: true, hint: 'Only with Own clock: switching it on plays (from where it paused), off pauses. A file with Own clock waits when the project opens: it starts only when this is switched or Restart count changes.' },
    restart: { type: 'number', default: 0, min: 0, max: 1e9, step: 1, integer: true, label: 'Restart count', group: 'Live control', advanced: true, hint: 'Only with Own clock: each time this number changes the file starts again from the beginning and plays.' },
  },
  summary: (p) => (p.assets.length ? `${p.assets[0]}${p.loop ? ' · repeat' : ''}${p.ownClock ? ' · own clock' : ''}` : 'no file'),
  audio: defineAudio({
    create: () => ({ g: 1, expected: -1, fade: 0, pos: 0, run: null as boolean | null, seenRestart: -1, seenPlaying: true, gate: 0 }),
    process(st, io) {
      const ids = io.params.assets as string[];
      const asset = ids.length ? io.assets.get(ids[0]) : undefined;
      const n = io.frames;
      if (io.params.ownClock) return ownClockBlock(st, io, asset);
      if (!asset || !io.time.playing || asset.frames === 0) {
        st.expected = -1;
        return;
      }
      const [ol, or] = io.out.audio;
      const sr = asset.sampleRate;
      const skip = Math.round(io.params.startOffset * sr);
      const len = asset.frames - skip;
      if (len <= 0) return;
      let pos = skip + io.time.sample;
      if (io.params.loop) pos = skip + (io.time.sample % len);
      if (io.time.sample !== st.expected) st.fade = 64;
      const target = dbToLin(io.params.gain);
      const g0 = st.g;
      for (let i = 0; i < n; i++) {
        let p = pos + i;
        if (io.params.loop) p = skip + ((p - skip) % len);
        if (p >= asset.frames) continue;
        const g = (g0 + ((target - g0) * (i + 1)) / n) * (st.fade > 0 ? 1 - st.fade-- / 64 : 1);
        ol[i] = asset.left[p] * g;
        or[i] = asset.right[p] * g;
      }
      st.g = target;
      st.expected = io.time.sample + n;
    },
  }),
});
