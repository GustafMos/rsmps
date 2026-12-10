import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b14-import-and-panels',
    version: '0.80.0-beta.14',
    title: 'Import from File, panels come back',
    steps: [
      'Open the File menu and press Import files…, then pick a picture. (Use the More tab on a phone.)',
      'Close the Inspector with the X in its title bar.',
      'Look at the right edge of the window and press the Inspector button there.',
      'Open the View menu in the top bar, and look at the Show panels list.',
    ],
    expect: 'The picture lands in the Media panel, which opens by itself if it was closed. After the X, the Inspector disappears, a message says how to get it back, and a slim strip (or a Show Inspector button under Outputs) brings it back when pressed. The View menu lists Media, Inspector and Outputs with ticks, and the same list is under File > Panels.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Noise', at: [0, 0] },
      { id: 'blur', type: 'blur', label: 'Blur', at: [300, 0] },
    ],
    wires: ['noise>blur'],
    focus: 'blur',
  },
];
