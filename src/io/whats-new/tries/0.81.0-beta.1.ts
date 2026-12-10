import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b1-start-page-tabs',
    version: '0.81.0-beta.1',
    title: 'A calmer start page with tabs',
    steps: [
      'Click + next to the project tabs. On a phone, open More and pick New project (new tab).',
      'Look at the page: Project basics sit at the side (on a phone, in a bar at the top you can tap open) next to the ways to begin.',
      'Click a tab above the tiles, such as 3D or Games. If you have opened projects before, the first tab is Recent.',
      'Click Start empty.',
    ],
    expect: 'The new project shows only Project basics, Start empty, Only an Output and the tabs: no timeline, no inspector, no Media panel. Recent lists your last projects, newest first; tap one to open it. The tab you picked is still the one shown next time. Start empty brings the usual screen back.',
    nodes: [{ id: 'noise', type: 'noise', label: 'Noise' }],
    wires: [],
    focus: 'noise',
  },
];
