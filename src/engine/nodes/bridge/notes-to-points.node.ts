import { defineNode } from '../../define';
import { defineAudio } from '../../audio/types';
import type { PointsValue } from '../../types';
import { previewDots } from './points-preview';

/** Most held notes that become points (a hand has ten fingers; chords on a pedal can have more). */
export const HELD_MAX = 32;
const NAMES_N = Array.from({ length: HELD_MAX }, (_, i) => `n${i}`);
const NAMES_V = Array.from({ length: HELD_MAX }, (_, i) => `v${i}`);
const NAMES_T = Array.from({ length: HELD_MAX }, (_, i) => `t${i}`);

/**
 * Builds one point per held note (pure: `read(name)` gives the numbers the sound side published).
 * x = the pitch across (lowest..highest note over -size..size), y = how hard the key was hit (0..1, from -size/2 up to size/2).
 * Values on every point: `pitch` (the note number, 60 = middle C), `velocity` (0..1), `held` (seconds the key has been down), `size`
 * (bigger for a harder hit) and `id` (the note number, so a note keeps its identity from frame to frame).
 */
export function notesToPoints(minNote: number, maxNote: number, size: number, read: (name: string) => number): PointsValue {
  const n = Math.max(0, Math.min(HELD_MAX, Math.round(read('count'))));
  const span = Math.max(1, maxNote - minNote);
  const P = new Float32Array(n * 3);
  const pitch = new Float32Array(n);
  const velocity = new Float32Array(n);
  const held = new Float32Array(n);
  const dot = new Float32Array(n);
  for (let k = 0; k < n; k++) {
    const note = read(NAMES_N[k]);
    const v = Math.min(1, Math.max(0, read(NAMES_V[k])));
    P[k * 3] = (Math.min(1, Math.max(0, (note - minNote) / span)) - 0.5) * 2 * size;
    P[k * 3 + 1] = (v - 0.5) * size;
    pitch[k] = note;
    velocity[k] = v;
    held[k] = Math.max(0, read(NAMES_T[k]));
    dot[k] = size * 0.06 * (0.6 + 1.4 * v);
  }
  return {
    kind: 'points',
    count: n,
    P,
    attrs: { pitch: { size: 1, data: pitch }, velocity: { size: 1, data: velocity }, held: { size: 1, data: held }, size: { size: 1, data: dot }, id: { size: 1, data: pitch.slice() } },
  };
}

/**
 * MIDI to Points: every key held down is a point, so pressing keys makes points appear and letting go makes them vanish.
 *
 * Sound side (`audio`, runs in the AudioWorklet): keeps the held notes in press order (the way MIDI to Numbers reads them) and publishes
 * `count`, and for each held note `n<i>` (the note), `v<i>` (velocity 0..1) and `t<i>` (seconds held). Picture side (`render`): reads
 * them with `Host.signal` and builds the points (`notesToPoints`). A live MIDI device or keyboard is silent in an export; notes from an
 * Audio Timeline are exported exactly.
 * This file may only import audio code and pure helpers: it is bundled into the AudioWorklet.
 */
export default defineNode({
  id: 'notes-to-points',
  title: 'MIDI to Points',
  category: 'points',
  description: 'Makes one point for every key you hold down: across by pitch, up by how hard you pressed. Pressing keys makes points appear.',
  keywords: ['midi', 'notes', 'keys', 'keyboard', 'piano', 'points', 'dots', 'velocity', 'pitch', 'audio reactive', 'played', 'chord', 'bridge', 'Notes to Points'],
  guide: {
    does: 'Makes one point for every note being held. The point sits across by pitch and up by how hard the key was pressed, and carries Pitch, Velocity and Held.',
    steps: [
      'Wire notes (a MIDI Keyboard, a MIDI Device or an Audio Timeline) into Notes. Nothing shows until a key is down.',
      'Select the MIDI Keyboard and press keys: a point appears for each and disappears when you let go.',
      'Wire Points into Draw Points to see them, or into Copy to Points to grow a shape on every key.',
    ],
    needs: [{ input: 'midi', hint: 'Wire the notes into Notes: a MIDI Keyboard, a MIDI Device or an Audio Timeline.' }],
    seeAlso: ['midi-value', 'midi-keyboard', 'draw-points', 'copies-on-points'],
  },
  inputs: { midi: { type: 'midi', label: 'Notes' } },
  outputs: { points: { type: 'points', label: 'Points' }, image: { type: 'image', label: 'Picture' } },
  optionalOutputs: ['image'],
  previewOutput: 'image',
  params: {
    minNote: { type: 'number', default: 48, min: 0, max: 126, step: 1, integer: true, label: 'Lowest note', hint: 'The note that sits at the left edge.' },
    maxNote: { type: 'number', default: 84, min: 1, max: 127, step: 1, integer: true, label: 'Highest note', hint: 'The note that sits at the right edge.' },
    size: { type: 'number', default: 2, min: 0.1, max: 20, softMax: 6, step: 0.05, label: 'Size', hint: 'How big the spread is in the scene. 2 is as wide as a picture turned into points.' },
  },
  summary: (p, wired) => (wired && !wired.has('midi') ? 'Wire notes in' : `A point for each held note, ${p.minNote}..${p.maxNote}`),
  audio: defineAudio({
    create: () => ({
      held: new Uint8Array(128),
      vel: new Float64Array(128),
      since: new Float64Array(128), // sample at which each key went down
      order: new Int16Array(128), // press order, oldest first
      nOrder: 0,
      sample: 0,
    }),
    process(st, io) {
      for (const ev of io.midiIn.midi) {
        if (ev.type === 'on') {
          if (!st.held[ev.note]) {
            st.held[ev.note] = 1;
            st.since[ev.note] = st.sample + ev.offset;
            st.order[st.nOrder++] = ev.note;
          }
          st.vel[ev.note] = ev.velocity;
        } else if (ev.type === 'off' && st.held[ev.note]) {
          st.held[ev.note] = 0;
          let j = 0;
          for (let i = 0; i < st.nOrder; i++) if (st.order[i] !== ev.note) st.order[j++] = st.order[i];
          st.nOrder = j;
        }
      }
      st.sample += io.frames;
      const total = st.nOrder as number;
      // the newest HELD_MAX keys (the oldest ones are left out when a hand holds more than that)
      const first = Math.max(0, total - HELD_MAX);
      const count = total - first;
      io.signal('count', count);
      for (let k = 0; k < count; k++) {
        const note = st.order[first + k];
        io.signal(NAMES_N[k], note);
        io.signal(NAMES_V[k], st.vel[note]);
        io.signal(NAMES_T[k], Math.max(0, (st.sample - st.since[note]) / io.sampleRate));
      }
    },
    reset(st) {
      st.held.fill(0);
      st.nOrder = 0;
    },
  }),
  render(ctx) {
    const t = ctx.time.seconds; // reading the clock makes this node re-render every frame
    const p = ctx.params;
    const points = notesToPoints(p.minNote, p.maxNote, p.size, (name) => ctx.host.signal?.(ctx.nodeId, name, t) ?? 0);
    const image = ctx.wants('image') ? previewDots(ctx.gpu, points, p.size * 1.15, ctx.canvas) : null;
    return { points, image };
  },
});
