import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-42-audio-reactive',
    version: '0.90.0-beta.42',
    title: 'Audio Reactive on any setting',
    steps: [
      'Switch the Microphone on (Bypass on its header, or select it and press B) and allow the microphone. Make some noise or play music.',
      'Look at the Shape: its Width follows the Kick through a Beat Detector and a Remap.',
      'Right-click Height on the Shape (long-press on a phone) and pick Audio Reactive > Loudness.',
      'Open the same menu again and pick Stop reacting to take it out.',
    ],
    expect: 'The shape pulses wider with each kick. After step 3 its height follows the loudness as well, and after step 4 the height goes back to still.',
    nodes: [
      { id: 'bg', type: 'gradient', at: [0, 0], label: 'Dark background', params: { kind: 'linear', colors: [[0.02, 0.02, 0.07], [0.1, 0.06, 0.2]] } },
      { id: 'mic', type: 'microphone', at: [0, 480], label: 'Microphone', off: true },
      { id: 'beat', type: 'beat-detect', at: [340, 480], label: 'Beat Detector' },
      { id: 'remap', type: 'remap', at: [680, 480], label: 'Audio Reactive: Kick', params: { fromMin: 0, fromMax: 1, toMin: 0.2, toMax: 0.6, clamp: true } },
      { id: 'shape', type: 'shape', at: [1020, 480], label: 'Shape', params: { kind: 'ellipse', x: 0.5, y: 0.5, width: 0.2, height: 0.3, fill: [1, 0.6, 0.15, 1] } },
      { id: 'merge', type: 'merge', at: [1360, 0], label: 'Shape over background' },
      { id: 'out', type: 'image-out', at: [1700, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['mic.tap>beat.audio', 'beat.kick>remap.value', 'remap>shape.width', 'bg>merge.background', 'shape>merge.foreground', 'merge>out'],
    focus: 'shape',
  },
  {
    id: 'b90-42-art-look-templates',
    version: '0.90.0-beta.42',
    title: 'Five new art looks',
    steps: [
      'Open Templates and pick Melting Sun. Press play.',
      'Open Templates and pick Oscilloscope Portrait, then Tape Decay Loop.',
      'Open Templates and pick Crumbling Statue, then Bead Ball.',
    ],
    expect: 'Each opens already showing its look: a melting glowing sun, a face in green wave lines, a worn video tape, a statue turning to sand, and a jelly ball of beads that drops and wobbles.',
    nodes: [
      { id: 'sky', type: 'gradient', at: [0, 0], label: 'Sky', params: { kind: 'linear', angle: 90, colors: [[0.1, 0.02, 0.2], [0.5, 0.06, 0.25], [0.9, 0.3, 0.12]] } },
      { id: 'sun', type: 'shape', at: [0, 480], label: 'Sun disc', params: { kind: 'ellipse', x: 0.5, y: 0.43, width: 0.5, height: 0.5, fill: [1, 0.93, 0.6, 1], soft: 24 } },
      { id: 'both', type: 'merge', at: [340, 0], label: 'Sun on the sky' },
      { id: 'melt', type: 'drip', at: [680, 0], label: 'Melt', params: { length: 360, unevenness: 0.8, streakWidth: 22, grow: false, from: 'light' } },
      { id: 'trail', type: 'feedback', at: [1020, 0], label: 'Warm decaying trail', params: { live: false, memory: 48, decay: 0.93, zoom: 1.0, shiftY: 5 } },
      { id: 'out', type: 'image-out', at: [1360, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['sky>both.background', 'sun>both.foreground', 'both>melt', 'melt>trail', 'trail>out'],
    focus: 'trail',
    project: { duration: 4, loop: true },
  },
];
