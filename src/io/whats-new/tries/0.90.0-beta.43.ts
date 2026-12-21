import type { Try } from '../types';

const clip = (id: string, source: number, start: number, name: string) => ({ id, kind: 'video', source, track: 0, start, in: 0, duration: 3, fadeIn: 0, fadeOut: 0, level: 1, name });

export const TRIES: Try[] = [
  {
    id: 'b90-43-add-transition',
    version: '0.90.0-beta.43',
    title: 'Add a transition on a cut',
    steps: [
      'Select Media Timeline and press Open editor. Two pictures sit one after the other, with a small + on the cut between them.',
      'Press the + and pick Add transition. A block appears on the cut.',
      'Drag the right edge of the block to the right. It grows on both sides of the cut.',
      'Tap the block and press Open on the graph. On the new Morph / Transition node, set Style to Wipe · Linear.',
      'Press play and watch across the cut at 3 seconds.',
    ],
    expect: 'A new frame called Transition is on the graph, already wired. The gradient changes to the noise with a wipe, over the length you dragged.',
    nodes: [
      { id: 'a', type: 'gradient', label: 'Picture one' },
      { id: 'b', type: 'noise', label: 'Picture two' },
      { id: 'tl', type: 'media-timeline', label: 'Media Timeline', params: { edit: { clips: [clip('c0', 0, 0, 'Gradient'), clip('c1', 1, 3, 'Noise')] } } },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
    ],
    wires: ['a>tl.clips', 'b>tl.clips', 'tl>out'],
    focus: 'tl',
    project: { duration: 6, loop: true },
  },
  {
    id: 'b90-43-own-transition',
    version: '0.90.0-beta.43',
    title: 'Make your own transition',
    steps: [
      'Look at the wires: Outgoing, Incoming and Progress leave Media Timeline, go through Morph / Transition and come back into Transitions.',
      'Press play and watch across the cut at 3 seconds.',
      'On the Morph / Transition node, set Style to Warp · Spin, then play across the cut again.',
    ],
    expect: 'The cut is drawn by the nodes you see: first a wipe from the gradient to the noise, then a spin after you change Style.',
    nodes: [
      { id: 'a', type: 'gradient', label: 'Picture one' },
      { id: 'b', type: 'noise', label: 'Picture two' },
      {
        id: 'tl',
        type: 'media-timeline',
        label: 'Media Timeline',
        params: { edit: { clips: [clip('c0', 0, 0, 'Gradient'), clip('c1', 1, 3, 'Noise')], transitions: [{ id: 't1', at: 'c1', source: 0, duration: 1.5 }] } },
      },
      { id: 'tr', type: 'transition', label: 'Morph / Transition', params: { mode: 'linear', softness: 0.1 } },
      { id: 'out', type: 'image-out', label: 'Output', params: { enabled: false } },
    ],
    wires: ['a>tl.clips', 'b>tl.clips', 'tl.outgoing>tr.a', 'tl.incoming>tr.b', 'tl.progress>tr.progress', 'tr>tl.transitions', 'tl>out'],
    focus: 'tl',
    project: { duration: 6, loop: true },
  },
];
