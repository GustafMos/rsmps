import type { Try, TrySpec } from '../types';

const line = (a: number, b: number) => ({ keys: [{ t: 0, v: a, interp: 'smooth' }, { t: 1, v: b, interp: 'smooth' }] });

export const TRIES: Try[] = [
  {
    id: 'b90-13-keyframes-split',
    version: '0.90.0-beta.13',
    title: 'Split and merge keyframes',
    steps: [
      'Press play: the star slides across, turns and grows. One Keyframes node drives all three.',
      'Right-click Keyframes (or tap More) and choose Split into one node per setting. Each setting now has its own Keyframes node.',
      'Select the three Keyframes nodes and choose Merge keyframes. They join back into one.',
    ],
    expect: 'The star moves exactly the same before the split, after it and after the merge. Every wire stays in place.',
    nodes: <TrySpec[]>[
      { id: 'kf', type: 'keyframes', label: 'Keyframes', at: [0, 0], params: { channels: 3, curve: line(0.2, 0.8), curve2: line(0, 360), curve3: line(0.2, 0.6) } },
      { id: 'star', type: 'shape', label: 'Star', at: [340, 0], params: { kind: 'star', sides: 5, fill: [1, 0.8, 0.25, 1] } },
      { id: 'out', type: 'image-out', label: 'Output', at: [680, 0], params: { enabled: false } },
    ],
    wires: ['kf.value>star.x', 'kf.value2>star.rotation', 'kf.value3>star.width', 'star>out'],
    focus: 'out',
  },
  {
    id: 'b90-13-send-to',
    version: '0.90.0-beta.13',
    title: 'One Output, several files',
    steps: [
      'Click Output. Under Send to you see Save a file plus a Looping GIF, both switched off so nothing exports yet.',
      'Press Add a destination and pick Picture.',
      'Look at the Outputs panel and the Export button: they count every switched-on destination.',
      'Switch them on and press Export to get all the files at once.',
    ],
    expect: 'One Output node makes a video, a looping GIF and a picture from the same picture, each with its own small settings.',
    nodes: <TrySpec[]>[
      { id: 'ring', type: 'shape', label: 'Ring', at: [0, 0], params: { kind: 'ring', width: 0.3, height: 0.5, thickness: 30, fill: [1, 0.45, 0.2, 1] } },
      { id: 'out', type: 'image-out', label: 'Output', at: [340, 0], params: { enabled: false, sendTo: [{ id: 'd1', kind: 'gif', on: false }] } },
    ],
    wires: ['ring>out'],
    focus: 'out',
  },
];
