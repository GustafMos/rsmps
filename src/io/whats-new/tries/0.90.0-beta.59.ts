import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-59-mac-update',
    version: '0.90.0-beta.59',
    title: 'Updates on a Mac, beta or not',
    steps: [
      'On a Mac, install this version by hand once.',
      'Open Settings, General and turn Get beta updates on.',
      'Press Check for updates.',
      'When a newer version exists, press Restart now once it has downloaded.',
    ],
    expect: 'Today it says you are up to date. With the next beta it downloads and reopens as the new version, and with Get beta updates off it offers full releases only.',
    where: 'desktop-app',
    nodes: [],
    wires: [],
  },
];
