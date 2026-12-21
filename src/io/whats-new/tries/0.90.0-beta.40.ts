import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-40-screen-touch',
    version: '0.90.0-beta.40',
    title: 'Touch the screens',
    steps: [
      'Switch Screen Wall and Screen Touch on (select each and press B).',
      'Scan the Screen Wall QR code with one or two phones and take the photo so the screens are placed.',
      'Touch a phone and drag your finger, then drag onto the next phone.',
    ],
    expect: 'A yellow ring under your finger on the phones and in the viewer, jumping to the next phone when your finger does. Lift and it hides.',
    nodes: [
      { id: 'moving', type: 'noise', at: [0, 0], label: 'Moving picture', params: { scale: 380, octaves: 3, evolution: 2 } },
      { id: 'touch', type: 'screen-touch', at: [0, 420], label: 'Touch: where fingers are', off: true },
      { id: 'ring', type: 'shape', at: [260, 420], label: 'Ring that follows a finger', params: { kind: 'ring', width: 0.12, height: 0.12, thickness: 14, soft: 10, fill: [1, 0.82, 0.3, 1] } },
      { id: 'over', type: 'stack', at: [520, 170], label: 'Ring over the picture' },
      {
        id: 'wall',
        type: 'screen-wall',
        at: [780, 170],
        label: 'Screen Wall',
        off: true,
        params: {
          aspect: 1.7778,
          screens: [
            { id: 's1', name: 'Phone', code: 0, w: 390, h: 844, quad: [[0.04, 0.12], [0.2, 0.12], [0.2, 0.88], [0.04, 0.88]] },
            { id: 's2', name: 'Tablet', code: 1, w: 820, h: 1180, quad: [[0.3, 0.1], [0.58, 0.1], [0.58, 0.9], [0.3, 0.9]] },
          ],
        },
      },
      { id: 'out', type: 'image-out', at: [1040, 170], label: 'Output', params: { enabled: false } },
    ],
    wires: ['moving>over.images', 'ring>over.images', 'moving>ring.size', 'moving>touch.picture', 'touch.position>ring.@xyz', 'touch.touching>over.opacity', 'over>wall', 'wall>out'],
    focus: 'wall',
  },
];
