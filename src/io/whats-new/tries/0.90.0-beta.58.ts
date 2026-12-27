import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-58-face',
    version: '0.90.0-beta.58',
    title: 'A close face with a deep background',
    steps: [
      'Drop a close-up photo of a face, with a lot of room behind it, on A face photo.',
      'On AI Depth press Estimate depth (press Get the AI model first if asked).',
      'Set Passes to Two, near again and press Estimate depth again.',
      'Drag Near range up.',
    ],
    expect: "The nose and lips stand out more from the rest of the face.",
    nodes: [
      { id: 'src', type: 'media-in', label: 'A face photo' },
      { id: 'depth', type: 'depth-ai', label: 'AI Depth' },
    ],
    wires: ['src>depth.image'],
    focus: 'depth',
  },
  {
    id: 'b90-58-large',
    version: '0.90.0-beta.58',
    title: 'The large depth model',
    steps: [
      'Drop a picture with thin things (spokes, fingers, hair) on Your picture.',
      'On AI Depth set Model to Large, fine detail.',
      'Press Get the AI model and download it (352 MB).',
      'Press Estimate depth.',
    ],
    expect: "Thin things that the small model loses show up in the depth. It takes longer.",
    where: 'computer',
    nodes: [
      { id: 'src', type: 'media-in', label: 'Your picture' },
      { id: 'depth', type: 'depth-ai', label: 'AI Depth' },
    ],
    wires: ['src>depth.image'],
    focus: 'depth',
  },
  {
    id: 'b90-58-cache',
    version: '0.90.0-beta.58',
    title: 'Cached fire and smoke do not flash',
    steps: [
      'Turn on Fill cache and stay paused.',
      'Wait until the whole bar is green.',
      'Press play.',
    ],
    expect: "Smoke that moves smoothly with no flashing, with one jump where the loop starts again.",
    nodes: [{ id: 'fire', type: 'depth-fire-smoke', label: 'Depth Fire & Smoke', params: { fire: 0.55 } }],
    wires: [],
    focus: 'fire',
  },
  {
    id: 'b90-58-fade',
    version: '0.90.0-beta.58',
    title: 'AI Depth keeps its contrast',
    steps: [
      'Drop a long video on Your video.',
      'On AI Depth press Estimate depth.',
      'Compare the depth near the start and near the end.',
    ],
    expect: "The later frames are as contrasty as the first ones.",
    nodes: [
      { id: 'src', type: 'media-in', label: 'Your video' },
      { id: 'depth', type: 'depth-ai', label: 'AI Depth' },
    ],
    wires: ['src>depth.image'],
    focus: 'depth',
  },
  {
    id: 'b90-58-ffmpeg',
    version: '0.90.0-beta.58',
    title: 'Install FFmpeg on a Mac',
    steps: [
      'On a Mac, open Plugins and find Official add-ons.',
      'Press Install on FFmpeg.',
    ],
    expect: "It downloads and shows as installed, and the video formats that need it can be picked when exporting.",
    where: 'desktop-app',
    nodes: [],
    wires: [],
  },
];
