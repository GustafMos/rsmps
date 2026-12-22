import { defineNode } from '../../define';
import { defineAudio } from '../../audio/types';

/** Hardware MIDI input (Web MIDI: keyboards, pads, controllers). Live only; silent in exports. */
export default defineNode({
  id: 'midi-device',
  title: 'MIDI Device',
  category: 'synth',
  description: 'Notes from a connected MIDI keyboard or controller.',
  guide: {
    does: 'Notes from a connected MIDI keyboard or controller.',
    steps: [
      'Add it. It needs no wires: it makes notes by itself.',
      'Pick the device in MIDI device. Change Channel and Transpose in the panel until it does what you want. Channel: 0 = all.',
      'Use the MIDI output: wire it into a node that takes notes.',
    ],
    seeAlso: ['midi-keyboard', 'audio-to-midi', 'fm-synth'],
  },
  keywords: ['hardware', 'controller', 'usb', 'keyboard', 'web midi', 'pad'],
  inputs: {},
  outputs: { midi: { type: 'midi', label: 'MIDI' } },
  params: {
    device: { type: 'device', device: 'midi-input', default: '', label: 'MIDI device', hint: 'Leave on "All devices" to listen to every connected MIDI input.' },
    channel: { type: 'number', default: 0, min: 0, max: 16, step: 1, integer: true, label: 'Channel', hint: '0 = all.' },
    transpose: { type: 'number', default: 0, min: -48, max: 48, step: 1, integer: true, unit: 'st', label: 'Transpose' },
  },
  summary: (p) => `${p.device ? 'one device' : 'all devices'} · ${p.channel ? 'ch ' + p.channel : 'all channels'}`,
  audio: defineAudio({
    liveMidi: true,
    create: () => ({ sounding: new Int16Array(128 * 16).fill(-1) }),
    process(st, io) {
      const out = io.midiOut.midi;
      const want = (io.params.device as string).trim().toLowerCase();
      const ch = io.params.channel as number;
      const tr = io.params.transpose as number;
      for (const ev of io.live.deviceMidi) {
        if (want && ev.device?.toLowerCase() !== want && !(ev.deviceName ?? ev.device ?? '').toLowerCase().includes(want)) continue; // id match, or (older projects) part of the name
        if (ch && ev.channel !== ch - 1) continue;
        if (ev.type === 'on' || ev.type === 'off') {
          const key = ev.channel * 128 + ev.note;
          if (ev.type === 'on') {
            const note = Math.max(0, Math.min(127, ev.note + tr));
            st.sounding[key] = note;
            out.push(note === ev.note ? ev : { ...ev, note });
          } else {
            const note = st.sounding[key] >= 0 ? st.sounding[key] : ev.note;
            st.sounding[key] = -1;
            out.push(note === ev.note ? ev : { ...ev, note });
          }
        } else out.push(ev);
      }
    },
  }),
});
