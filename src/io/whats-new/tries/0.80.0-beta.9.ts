import type { Try } from '../types';

export const TRIES: Try[] = [
  {
    id: 'b9-feedback-live-trail',
    version: '0.80.0-beta.9',
    title: 'Live trail on Feedback',
    steps: [
      'Press Play. The ring zooms away in a tunnel.',
      'Select the Feedback node and switch on Live trail.',
      'While it plays, drag Zoom per frame, Turn per frame or Shift X per frame.',
    ],
    expect: 'With Live trail on, what you change smears into the trail as you do it, like a video mixer. With it off, the trail is rebuilt each time and does not smear.',
    nodes: [
      { id: 'ring', type: 'shape', label: 'Ring', params: { kind: 'ring', width: 0.3, height: 0.5, thickness: 30, fill: [1, 0.45, 0.2, 1] } },
      { id: 'fb', type: 'feedback', label: 'Feedback', params: { live: false, memory: 24, zoom: 1.03, rotate: 1 } },
    ],
    wires: ['ring>fb'],
    focus: 'fb',
  },
  {
    id: 'b9-animal-pose',
    version: '0.80.0-beta.9',
    title: 'Animal Pose: faster and steadier',
    steps: [
      'Select the Media In node and drop a clip or picture of a cat or dog on it.',
      'Press Play and watch the skeleton on the animal.',
      'Move around the graph and drag the play head while it plays.',
    ],
    expect: 'The skeleton sits on the eyes, nose, back and legs and follows the animal. The app keeps responding while it works; nothing freezes.',
    nodes: [
      { id: 'src', type: 'media-in', label: 'Drop a cat or dog here' },
      { id: 'pose', type: 'animal-pose', label: 'Animal Pose' },
    ],
    wires: ['src>pose'],
    focus: 'pose',
  },
  {
    id: 'b9-send-results',
    version: '0.80.0-beta.9',
    title: 'Send your results',
    steps: [
      'Open the Tries panel and mark a few tries Works or Broken.',
      'Press Send results.',
      'A GitHub page opens with your results filled in. Read it, then press Submit there.',
    ],
    expect: 'Your marks are filled in on the GitHub page. Nothing is sent until you press Submit on that page.',
    nodes: [{ id: 'note', type: 'text', label: 'Nothing to wire here', params: { text: 'Mark tries,\nthen Send results', fontSize: 90 } }],
    wires: [],
    focus: 'note',
  },
];
