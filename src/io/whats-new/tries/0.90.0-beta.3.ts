import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-3-million-chain',
    version: '0.90.0-beta.3',
    title: 'A million points, shaken and moved',
    steps: [
      'Press play. A million small dots burst out and swirl, then get shaken and pushed about.',
      'Click Jitter and change Amount. The cloud gets rougher or smoother.',
      'Click Noise Move and change Strength. The whole cloud ripples more.',
      'Right-click the picture (long-press on a phone) and choose Speed. Look at the time next to Jitter and Noise Move: it should be small.',
    ],
    expect: 'A glowing cloud of one million points that plays smoothly, and small times on Jitter and Noise Move in the Speed panel (a few thousandths of a second on a real graphics card).',
    nodes: [
      {
        id: 'sim',
        type: 'simulate-points',
        label: '1,000,000 points',
        params: { born: 'start', amount: 1000000, maxPoints: 1000000, life: 8, speed: 1, randomSpeed: 0.8, gravity: 0.2, swirl: 1.5, swirlSize: 1, floorOn: false, size: 0.012, lifeSpread: 0.2 },
      },
      { id: 'jit', type: 'jitter-points', label: 'Shake', params: { amount: 0.05, everyFrame: true } },
      { id: 'move', type: 'noise-move-points', label: 'Ripple', params: { strength: 0.4, size: 2, speed: 1 } },
      { id: 'draw', type: 'draw-points', label: 'Show dots', params: { look: 'round', size: 0.7, glow: 0.3 } },
    ],
    wires: ['sim.points>jit.points', 'jit.points>move.points', 'move.points>draw.points'],
    focus: 'draw',
  },
  {
    id: 'b90-3-attract-big-cloud',
    version: '0.90.0-beta.3',
    title: 'Pull a big cloud together',
    steps: [
      'Press play. A cloud of 200,000 points is pulled toward the middle.',
      'Click Attract and raise its strength. The cloud squeezes tighter and the picture stays smooth.',
      'Click Set Value and change the color. All points change at once.',
    ],
    expect: 'A big cloud of points that is drawn into a knot at the centre, changing instantly when you move a slider.',
    nodes: [
      { id: 'ball', type: 'to-points', label: 'A ball of points' },
      {
        id: 'sim',
        type: 'simulate-points',
        label: '200,000 points',
        params: { born: 'start', amount: 200000, maxPoints: 200000, life: 30, lifeSpread: 0, speed: 0, randomSpeed: 0.6, gravity: 0, floorOn: false, size: 0.01 },
      },
      { id: 'pull', type: 'attract-points', label: 'Pull in' },
      { id: 'paint', type: 'set-point-value', label: 'Color', params: { name: 'Cd' } },
      { id: 'draw', type: 'draw-points', label: 'Show dots', params: { look: 'round', size: 0.7, glow: 0.4 } },
    ],
    wires: ['ball.points>sim.points', 'sim.points>pull.points', 'pull.points>paint.points', 'paint.points>draw.points'],
    focus: 'draw',
  },
  {
    id: 'b90-3-person-mask-live',
    version: '0.90.0-beta.3',
    title: 'Person Mask on a live camera',
    steps: [
      'Switch the Webcam on: click it and press Bypass on its header (or press B). Allow the camera if asked.',
      'Press play and move around in front of the camera. The cut-out follows you; it may trail you by a moment.',
      'Press pause. The cut-out snaps exactly onto you.',
    ],
    expect: 'Your picture with only you shown and the background removed. While playing it follows smoothly, and when paused it fits your outline exactly.',
    nodes: [
      { id: 'cam', type: 'camera-in', label: 'Webcam', off: true },
      { id: 'who', type: 'person-mask', label: 'Find the person' },
    ],
    wires: ['cam.image>who.image'],
    focus: 'who',
  },
  {
    id: 'b90-3-calm-meters',
    version: '0.90.0-beta.3',
    title: 'Calmer timings and meters',
    steps: [
      'Right-click the picture (long-press on a phone) and choose Speed, so the times show.',
      'Press play.',
      'Watch the numbers on the nodes and in the panel. They update a few times a second, not on every frame.',
    ],
    expect: 'Readable numbers that change gently a few times a second instead of flickering, while the picture plays as before.',
    nodes: [
      { id: 'noise', type: 'noise', label: 'Clouds' },
      { id: 'blur', type: 'blur', label: 'Soften' },
    ],
    wires: ['noise>blur'],
    focus: 'blur',
  },
];
