import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b7-screen-sound',
    version: '0.80.0-beta.7',
    title: 'Screen recording with sound',
    steps: [
      'Select Screen Capture and tick Include sound.',
      'Press Choose what to capture and pick a browser tab that plays music (or Entire screen with Also share system audio switched on).',
      'Select the Recorder and press Record. Stop after a few seconds.',
    ],
    expect: 'The clip has the sound. The Screen Capture node says "no sound" when the sound was not shared. Firefox and Safari cannot share sound: the node says so.',
    where: 'chrome-or-desktop-app',
    nodes: [
      { id: 'screen', type: 'screen-in', label: 'Screen Capture' },
      { id: 'rec', type: 'recorder', label: 'Recorder' },
      { id: 'sound', type: 'audio-out', label: 'Audio Output' },
    ],
    wires: ['screen>rec', 'screen.audio>rec.audio', 'screen.audio>sound.audio'],
    focus: 'rec',
  },
];
