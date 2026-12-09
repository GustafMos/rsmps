import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b1-beta-updates',
    version: '0.80.0-beta.1',
    title: 'Get beta updates',
    steps: [
      'Open Settings > General.',
      'Turn on Get beta updates and check for updates.',
    ],
    expect: 'The app finds newer 0.8 test builds. Turned off, you move to the next full release when it comes.',
    where: 'desktop-app',
    nodes: [{ id: 'note', type: 'text', label: 'Settings, not nodes', params: { text: 'Settings >\nGeneral', fontSize: 90 } }],
    wires: [],
    focus: 'note',
  },
];
