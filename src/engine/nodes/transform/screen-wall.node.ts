import { defineNode } from '../../define';
import { drawSurfaces } from '../../lib/warp-gpu';
import { DEFAULT_ASPECT, readScreens, wallGuideLines } from '../../lib/wall-layout';
import type { ImageValue } from '../../types';

/** The whole picture as two triangles (x, y, u, v, s, t, opacity, brightness, softS, softT per vertex), for the draw that adds the guides. */
const FULL = Float32Array.from(
  [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]].flatMap(([x, y]) => [x, y, x, y, x, y, 1, 1, 0, 0]),
);

export const wallSummary = (p: Record<string, unknown>): string => {
  const list = readScreens(p.screens);
  if (!list.length) return 'No screens yet: drop a photo of the screens';
  const lost = list.filter((s) => s.found === false).length;
  const n = `${list.length} screen${list.length === 1 ? '' : 's'}`;
  return lost ? `${n} · ${lost} not found in the photo` : n;
};

/**
 * Screen Wall: phones, tablets and old displays lying on a table or hanging on a wall each show a square code; ONE photo of them all
 * tells the node where every screen is. The Image output is the wired picture with every screen's outline and number drawn on it
 * (Show Screens), so the viewer shows the layout. It is a Transform node (beside Projection Map, which also lays a picture out over
 * several places), not an Output: it passes a picture on. Screens joining and getting the picture is added later (relay, session and
 * quality are kept here for that and do nothing yet).
 */
export default defineNode({
  id: 'screen-wall',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Screen Wall',
  category: 'transform',
  description: 'Run one picture across many separate screens (phones, tablets, old monitors). Each screen shows a code; one photo of them all gives every screen\'s place. Outlines and numbers are drawn on the picture.',
  keywords: ['phones', 'tablets', 'multi screen', 'video wall', 'mosaic', 'displays', 'tabletop', 'second screen', 'map the screens', 'device wall', 'screens', 'wall', 'calibrate', 'layout', 'monitors'],
  guide: {
    does: 'Lays one picture across many separate screens. Every screen shows a square code; you take one photo of all of them and the node learns where each one is.',
    steps: [
      'Wire the picture you want on the wall into Image. It shows every screen\'s outline and number once they are placed.',
      'Open the page on each phone or screen so it shows its code (use Show a code here to try it on a second window).',
      'Take one photo of all the screens, or drop a photo into the node panel. The screens appear on the picture.',
      'Moved a phone? Take the photo again. To tidy one by hand, drag its corners on the picture.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture to run across the screens.' }],
    seeAlso: ['projection-map', 'marker-camera', 'crowd-cameras'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image', hint: 'The picture with every screen outlined and numbered (when Show Screens is on).' } },
  params: {
    screens: {
      type: 'json',
      default: [],
      label: 'Screens',
      hint: 'The screens and where they are on the wall. Made by the photo and the list in the panel; drag them on the picture to tidy.',
    },
    guides: { type: 'bool', default: true, label: 'Show Screens', hint: 'Draws the outline and number of every screen on the picture, so you see the layout. Off: the picture goes on unchanged.' },
    aspect: { type: 'number', default: DEFAULT_ASPECT, min: 0.1, max: 10, step: 0.01, label: 'Wall shape', hint: 'Wall width divided by height, found from the last photo. For information.', advanced: true, group: 'Advanced' },
    quality: {
      type: 'enum',
      default: '1920',
      label: 'Picture size',
      hint: 'Long side of the picture sent to the screens.',
      group: 'Advanced',
      options: [
        { value: '1280', label: '1280 px' },
        { value: '1920', label: '1920 px' },
        { value: '2560', label: '2560 px' },
        { value: '3840', label: '3840 px' },
      ],
      visibleIf: () => false, // used when screens can join
    },
    relay: { type: 'string', remote: true, default: '', label: 'Relay address', hint: 'Your relay (set up once, free).', group: 'Advanced', visibleIf: () => false },
    session: { type: 'string', default: '', label: 'Room', visibleIf: () => false },
  },
  summary: (p) => wallSummary(p),
  render(ctx) {
    const src = ctx.in.image as ImageValue;
    // the whole list, so a screen keeps its number when another is switched off
    const list = readScreens(ctx.params.screens);
    if (!ctx.params.guides || !list.some((s) => s.on && s.found !== false)) return { image: src };
    const lines = wallGuideLines(list, src.width, src.height);
    return { image: drawSurfaces(ctx.gpu, src, [{ src, tri: FULL }], lines) };
  },
});
