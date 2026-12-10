import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b81-1-fill-cache',
    version: '0.81.0-beta.1',
    title: 'Fill cache turns the bar green',
    steps: [
      'Look at the bar under the timeline: it is empty, because nothing has been drawn yet.',
      'Press FILL CACHE next to the bar (on a phone, the Fill button in the transport).',
      'Wait and watch the note beside it ("Caching N of M frames") and the bar turning green.',
      'When it says "All frames cached", press play: it runs smoothly without drawing anything again.',
    ],
    expect: 'The green bar fills up by itself in spare time, you can keep working meanwhile, and playback is smooth once the whole bar is green.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Slow cloud', params: { scale: 120, octaves: 8, evolution: 4 } },
      { id: 'blur', type: 'blur', label: 'Soften', params: { radius: 60 } },
    ],
    wires: ['noise>blur'],
    focus: 'blur',
  },
  {
    id: 'b81-1-live-background-cache',
    version: '0.81.0-beta.1',
    title: 'Live fire caches in the background',
    steps: [
      'This project is set to Live (Project settings, "How you\'ll use this project"). Look at the Output in the viewer.',
      'Click Smoke & Fire 3D and change something, for example Wind. Then stop touching it.',
      'Wait about two seconds: the picture shows "Caching in the background" with a percentage while the rest keeps playing.',
      'When it is done, press play. Simulation in the panel now says Use cache.',
    ],
    expect: 'The fire caches itself a moment after you stop changing it, shows its progress meanwhile, and then plays smoothly from the cache.',
    nodes: [{ id: 'fire', type: 'smoke-fire-3d', label: 'Smoke & Fire 3D' }],
    wires: [],
    focus: 'fire',
    project: { workMode: 'live' },
  },
  {
    id: 'b81-1-start-page-tabs',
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
