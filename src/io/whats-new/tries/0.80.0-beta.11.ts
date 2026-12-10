import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b11-fire-colors',
    version: '0.80.0-beta.11',
    title: 'Fire in your own colors',
    steps: [
      'Select the Smoke & Fire 3D node. Its fire is already pink and purple.',
      'In the settings, find Core color and pick another color. The middle of the flame changes.',
      'Pick a different Edge color to change the tips of the flame.',
      'Set Flame color to Blue, then back to Your own colors.',
    ],
    expect: 'The flame shows the colors you pick: Core color in the hot middle, Edge color at the tips. Blue gives a blue gas flame.',
    nodes: [
      { id: 'fire', type: 'smoke-fire-3d', label: 'Smoke & Fire 3D', params: { flameColor: 'custom', flameInner: [1, 0.4, 0.9, 1], flameOuter: [0.35, 0.1, 0.9, 1] } },
    ],
    wires: [],
    focus: 'fire',
  },
  {
    id: 'b11-blast-fluid-colors',
    version: '0.80.0-beta.11',
    title: 'Blast and fluid fire colors',
    steps: [
      'Select the Explosion 3D node. Its blast is green and teal. Change the Core color.',
      'Select the Fluid 2D node. Its Look is Fire, in green and teal too.',
      'Tick Advanced settings at the bottom of its settings. Change its Flame color to Purple, then to Your own colors, and pick a Core color.',
    ],
    expect: 'The explosion and its sparks, and the fluid flame, use the colors you pick instead of orange.',
    nodes: [
      { id: 'blast', type: 'explosion-3d', label: 'Explosion 3D', params: { goOffAt: 0.3, flameColor: 'custom', flameInner: [0.6, 1, 0.5, 1], flameOuter: [0.05, 0.55, 0.6, 1] } },
      { id: 'fluid', type: 'fluid-2d', label: 'Fluid 2D', params: { look: 'fire', flameColor: 'custom', flameInner: [0.6, 1, 0.5, 1], flameOuter: [0.05, 0.55, 0.6, 1] } },
    ],
    wires: [],
    focus: 'blast',
  },
];
