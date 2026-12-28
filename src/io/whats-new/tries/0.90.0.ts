import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'r-to-points-depth',
    version: '0.90.0',
    title: 'Turn a photo into points in 3D',
    steps: [
      'Choose your photo on the Media In node.',
      'Select AI Depth and press Estimate depth (download the model if it asks).',
      'Press Play and watch the camera sway.',
      'Select To Points, set Fill gaps to Off, then set it back.',
    ],
    expect: 'The photo stands in 3D. With Fill gaps on, the background carries on behind the things in front instead of a black hole.',
    nodes: [
      { id: 'photo', type: 'media-in', label: 'Your photo' },
      { id: 'depth', type: 'depth-ai', label: 'Press Estimate depth' },
      { id: 'pts', type: 'to-points', label: 'Points in 3D', params: { from: 'picture' } },
      { id: 'cam', type: 'camera', label: 'Swaying camera', params: { azimuth: 0, elevation: 0, distance: 3.6, motion: 'sway', motionAmount: 0.35 } },
      { id: 'draw', type: 'draw-points', label: 'Draw Points' },
    ],
    wires: ['photo>depth', 'photo>pts.picture', 'depth.depth>pts.depth', 'pts.points>draw.points', 'cam.camera>draw.camera'],
    focus: 'draw',
  },
  {
    id: 'r-beta-off-check',
    version: '0.90.0',
    title: 'Updates when beta updates are off',
    steps: [
      'This is for the desktop app on a beta version.',
      'In Settings > General, turn Get beta updates off.',
      'Press Check for updates.',
    ],
    expect: 'On a beta it says beta updates are off and offers Turn on and check. On this full release it says you have the latest version.',
    where: 'desktop-app',
    nodes: [],
    wires: [],
  },
];
