import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-60-crop-shape',
    version: '0.90.0-beta.60',
    title: 'Cut a vertical picture out of a camera',
    steps: [
      'Switch Your camera on (the button on its header).',
      'Select Crop. Shape is already 9:16 vertical.',
      'On the picture, drag the frame to where you want it and size it from a corner.',
    ],
    expect: 'The frame stays 9:16 and the result is a vertical 1080 x 1920 picture, ready for TikTok.',
    nodes: [
      { id: 'cam', type: 'camera-in', label: 'Your camera', off: true },
      { id: 'crop', type: 'crop', label: 'Crop', params: { shape: '9:16' } },
    ],
    wires: ['cam>crop'],
    focus: 'crop',
  },
  {
    id: 'b90-60-mac-camera',
    version: '0.90.0-beta.60',
    title: 'Camera for other apps on a Mac',
    steps: [
      'Open Camera & mic for other apps and tick Camera for other apps.',
      'If it asks for OBS, follow the four steps it lists.',
      'In Zoom or Discord, pick the camera called OBS Virtual Camera.',
      'For sound, tick Microphone for other apps (it needs BlackHole) and pick BlackHole in the other app.',
    ],
    expect: 'The other app shows your Output with OBS closed, and hears its sound.',
    where: 'desktop-app',
    nodes: [{ id: 'noise', type: 'noise', label: 'Picture to send' }],
    wires: [],
    focus: 'noise',
  },
  {
    id: 'b90-60-mac-permission',
    version: '0.90.0-beta.60',
    title: 'A Mac remembers the camera permission',
    steps: [
      'On a Mac, switch Your camera on and allow it if macOS asks.',
      'Quit RSMPS and open it again.',
      'Come back here and switch Your camera on.',
    ],
    expect: 'The picture appears with no permission question.',
    where: 'desktop-app',
    nodes: [{ id: 'cam', type: 'camera-in', label: 'Your camera', off: true }],
    wires: [],
    focus: 'cam',
  },
];
