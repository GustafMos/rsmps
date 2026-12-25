import { defineNode } from '../../define';
import { DEMO_PICTURES, demoPicture } from '../../lib/fall/demo';
import { parsePoints, pointAt, setCount, slotOf, totalOf } from '../../lib/subject-points';
import { wrapIndex } from '../input/media-pick.node';
import { pointProjects } from '../../lib/project-list';
import { listInput } from '../../lib/project-list-port';

// sockets for the next picture and the preview stay out of sight until all sockets are asked for (or they are wired)
const rare = (p: Record<string, unknown>): boolean => p.__advanced === true || p.__expanded === true;

export default defineNode({
  id: 'subject-point',
  title: 'Subject Points',
  category: 'web',
  description:
    'Remembers where the subject is in each picture of a list and gives out that place for the picture a number asks for. Tap the picture to set it. Wire Point into Depth Flight Fly through, and Across into its Tall screen focus.',
  keywords: ['focus', 'subject', 'centre', 'center', 'face', 'person', 'point of interest', 'crop', 'focal', 'position', 'per picture', 'list', 'fly through', 'web'],
  guide: {
    does: 'Keeps one place per picture, like where the face is, and hands out the one a number asks for.',
    steps: [
      'Add it, wire your Media Switcher Picture into Picture, and give both the same Index.',
      'Look at this node and tap the subject. Change Index and tap the next one.',
      'Wire Point into Depth Flight Fly through, and Across into its Tall screen focus.',
      'Set Pictures to how many you have, so it wraps around with the Media Switcher.',
    ],
    seeAlso: ['media-pick', 'depth-flight', 'page-input'],
  },
  projects: pointProjects,
  inputs: {
    image: { type: 'image', label: 'Picture' },
    list: listInput(),
  },
  outputs: {
    point: { type: 'vector', label: 'Point', hint: 'Where the subject is: from the left, from the top.' },
    across: { type: 'number', label: 'Across', hint: 'How far from the left the subject is, 0 to 1.' },
    nextPoint: { type: 'vector', label: 'Next point', hint: 'The same for the next picture.', visibleIf: rare },
    nextAcross: { type: 'number', label: 'Next across', visibleIf: rare },
    image: { type: 'image', label: 'Preview', hint: 'The wired picture, unchanged.', visibleIf: rare },
  },
  optionalOutputs: ['nextPoint', 'nextAcross', 'image'],
  // the first outputs are numbers: looking at the node shows the picture to tap on
  previewOutput: 'image',
  defaultPins: ['index'],
  params: {
    index: { type: 'number', default: 0, min: -100000, max: 100000, softMin: 0, softMax: 12, step: 1, label: 'Index', hint: 'Which picture: 0 is the first. It wraps around, and parts of a number are dropped.' },
    points: { type: 'string', hideWhenWired: 'list', multiline: true, default: '', label: 'Points', hint: 'One per picture, from the left and from the top, 0 to 1: 0.53 0.27, 0.22 0.42, - (a dash is not set: the middle).' },
    count: { advanced: true, type: 'number', default: 0, min: 0, max: 1000, step: 1, integer: true, label: 'Pictures', hint: 'How many pictures there are. 0 = as many as the list has.' },
  },
  summary: (p, wired) => {
    if (wired?.has('list')) return 'from the project list';
    const list = parsePoints(p.points);
    const total = totalOf(list, p.count);
    const set = setCount(list, total);
    return set ? `${set} of ${total} set` : 'none set: tap the picture';
  },
  render(ctx) {
    const { index, points, count } = ctx.params;
    const list = parsePoints(points);
    const slot = slotOf(list, index, count);
    const total = totalOf(list, count);
    const here = pointAt(list, slot);
    const next = pointAt(list, total ? wrapIndex(slot + 1, total) : 0);
    const image = ctx.wants('image') ? (ctx.in.image ?? demoPicture(ctx.gpu, ctx.canvas, wrapIndex(index, DEMO_PICTURES))) : null;
    return { point: [here[0], here[1], 0], across: here[0], nextPoint: [next[0], next[1], 0], nextAcross: next[0], image };
  },
});
