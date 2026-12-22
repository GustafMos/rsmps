import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b90-37-scope-waterfall-speed',
    version: '0.90.0-beta.37',
    title: 'Scope Waterfall plays at full speed',
    steps: [
      'Switch the Oscillator on: select it and press B, or tap the switch on its header.',
      'Press Play and open the Speed panel.',
      'In your result, write which browser you used (Firefox, Edge, Brave ...).',
    ],
    expect: 'It holds the project’s 24 frames per second, in Firefox too. It should also hold when you wire a video’s Sound or a Microphone in instead of the Oscillator, and a quiet microphone still draws a clear wave.',
    nodes: [
      { id: 'tone', type: 'oscillator', at: [0, 0], label: 'Oscillator (your sound)', off: true, params: { wave: 'triangle', frequency: 180 } },
      { id: 'scope', type: 'oscilloscope', at: [320, 0], label: 'Oscilloscope', params: { background: [0, 0, 0, 0], gain: -10, auto: true, window: 30, thickness: 3, glow: 0.8 } },
      { id: 'stack', type: 'infinite-zoom', at: [640, 0], label: 'Infinite Zoom (16 levels, 2 frames older each)', params: { scale: 0.92, centre: [0.5, 0.465], levels: 16, delay: 2, fade: 0.05, hueStep: 4, dissolve: 0.05 } },
      { id: 'bg', type: 'color', at: [640, 320], label: 'Background', params: { color: [0.01, 0.01, 0.03, 1] } },
      { id: 'comp', type: 'merge', at: [960, 0], label: 'Merge', params: { mode: 'normal' } },
      { id: 'out', type: 'image-out', at: [1280, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['tone.audio>scope.audio', 'scope>stack', 'bg.color>comp.background', 'stack>comp.foreground', 'comp>out'],
    focus: 'comp',
  },
  {
    id: 'b90-37-floating-cards-fixed',
    version: '0.90.0-beta.37',
    title: 'Floating cards, fixed after your test',
    steps: [
      'Look at the Media panel and the Inspector.',
      'Look at Export at the top right, then select the Output node.',
      'In the Inspector look at Send to.',
      'Move the pointer across the project tabs and away again.',
    ],
    expect: 'Flat cards with no grain, white instead of violet, one grey Export pill that turns white while the Output is selected, a small tick, and no tab stays highlighted.',
    nodes: [
      { id: 'pic', type: 'test-pattern', at: [0, 0], label: 'Your picture' },
      { id: 'out', type: 'image-out', at: [320, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['pic>out'],
    focus: 'out',
  },
  {
    id: 'b90-37-pop-out-viewer',
    version: '0.90.0-beta.37',
    title: 'Pop the picture out of the graph',
    steps: ['Put the graph over the picture.', 'Press the round button at the top right of the graph.', 'Press it again.'],
    expect: 'The picture becomes a Viewer card on the graph, then goes back behind the graph. The nodes stay readable (never zoomed below 70%).',
    nodes: [
      { id: 'pic', type: 'test-pattern', at: [0, 0], label: 'Your picture' },
      { id: 'out', type: 'image-out', at: [320, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['pic>out'],
    focus: 'out',
  },
  {
    id: 'b90-37-crowd-wifi-relay',
    version: '0.90.0-beta.37',
    title: 'Crowd Cameras on Wi-Fi, no Cloudflare',
    steps: [
      'Use the desktop app. Switch Crowd Cameras on (select it and press B) and allow the port when asked.',
      'Scan the QR code with a phone on the same Wi-Fi and let it in (accept the "not secure" warning once).',
      'Look at the phone in the node’s panel.',
    ],
    expect: 'The phone joins with no Cloudflare account, and its row shows the route and delay, such as "Wi-Fi · 40 ms".',
    nodes: [
      { id: 'crowd', type: 'crowd-cameras', at: [0, 0], label: 'Crowd Cameras', off: true },
      { id: 'out', type: 'image-out', at: [320, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['crowd>out'],
    focus: 'crowd',
  },
  {
    id: 'b90-37-fill-cache-still-full',
    version: '0.90.0-beta.37',
    title: 'Fill cache: a still picture is all green',
    steps: ['Switch Fill cache on and wait a few seconds.', 'Look at the green bar on the timeline.', 'Set Evolution per loop on the Noise to 1.'],
    expect: 'With the still Noise the whole bar is green at once, with no gaps, and it says "Nothing moves here". Once the Noise moves, the bar fills frame by frame as before.',
    nodes: [
      { id: 'noise', type: 'noise', at: [0, 0], label: 'Noise (still)', params: { evolution: 0 } },
      { id: 'out', type: 'image-out', at: [320, 0], label: 'Output', params: { enabled: false } },
    ],
    wires: ['noise>out'],
    focus: 'out',
  },
];
