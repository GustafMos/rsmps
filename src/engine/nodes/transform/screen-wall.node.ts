import { defineNode } from '../../define';
import { drawSurfaces } from '../../lib/warp-gpu';
import { conformRect } from '../../../io/frame';
import { DEFAULT_ASPECT, readAspect, readScreens, wallFrame, wallGuideLines } from '../../lib/wall-layout';
import { wallPictureSize } from '../../lib/wall-picture';
import { placeTouches, readWallTouches, touchPoints } from '../../lib/wall-touches';
import type { ImageValue } from '../../types';

/** The whole picture as two triangles (x, y, u, v, s, t, opacity, brightness, softS, softT per vertex), for the draw that adds the guides. */
const FULL = Float32Array.from(
  [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]].flatMap(([x, y]) => [x, y, x, y, x, y, 1, 1, 0, 0]),
);

export const wallSummary = (p: Record<string, unknown>): string => {
  const list = readScreens(p.screens);
  if (!list.length) return 'No screens yet: drop a photo of the screens';
  const lost = list.filter((s) => s.found === false).length;
  const wired = list.filter((s) => s.wired).length;
  const n = `${list.length} screen${list.length === 1 ? '' : 's'}${wired ? ` · ${wired} wired` : ''}`;
  return lost ? `${n} · ${lost} not found in the photo` : n;
};

/** The line on the node when screens can join: how many are in, and how many show the picture (shown by the app once a room exists). */
export const wallLiveSummary = (list: readonly { found?: boolean; on: boolean }[], joined: number, showing: number): string => {
  const total = Math.max(list.length, joined);
  if (total === 0) return 'No screens yet: scan the QR code on each device';
  const n = `${total} screen${total === 1 ? '' : 's'}`;
  return showing > 0 ? `${n} · ${showing} showing the picture` : `${n} · none showing the picture yet`;
};

/**
 * Screen Wall: phones, tablets and old displays lying on a table or hanging on a wall each show a square code; ONE photo of them all
 * tells the node where every screen is. The Image output is the wired picture with every screen's outline and number drawn on it
 * (Show Screens), so the viewer shows the layout. It is a Transform node (beside Projection Map, which also lays a picture out over
 * several places), not an Output: it passes a picture on. Screens join by QR through the crowd relay (io/wall.ts, a room per node made by store/wallRooms.ts); the picture sent to
 * them is the hidden \`wall\` output (the wired picture cut to the wall's shape), sent as ONE video.
 *
 * Touches is a SLOT output (docs/ENGINE.md, "Slot outputs"): the fingers need no picture, so it is made without one, in the same frame, and
 * what follows a finger may be wired back into Image. The node is live only while Touches is wired (\`liveSlot\`, io/live-stamp.ts).
 */
export default defineNode({
  id: 'screen-wall',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  liveSlot: true,
  title: 'Screen Wall',
  category: 'transform',
  description: 'Run one picture across many separate screens (phones, tablets, old monitors). Each screen shows a code; one photo of them all gives every screen\'s place. Outlines and numbers are drawn on the picture.',
  keywords: ['pass along', 'forward', 'mesh', 'tree', 'relay screens', 'phones', 'tablets', 'multi screen', 'video wall', 'mosaic', 'displays', 'tabletop', 'second screen', 'map the screens', 'device wall', 'touch', 'touches', 'fingers', 'screens', 'wall', 'calibrate', 'layout', 'monitors'],
  guide: {
    does: 'Lays one picture across many separate screens. Every screen shows a square code; you take one photo of all of them and the node learns where each one is.',
    steps: [
      'Wire the picture you want on the wall into Image. It shows every screen\'s outline and number once they are placed.',
      'Scan the QR code on each phone, or press Add a wired display for a monitor plugged into this computer. Each screen shows its code. In the desktop app phones join over your Wi-Fi with no account; wired displays need no network at all.',
      'Take one photo of all the screens, or drop a photo into the node panel. The screens appear on the picture.',
      'Moved a phone? Take the photo again, or drag its corners on the picture. To react to fingers, press Add touch input (or wire Touches into a Screen Touch).',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture to run across the screens.' }],
    seeAlso: ['screen-touch', 'projection-map', 'marker-camera', 'crowd-cameras'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image', afterSlot: true } },
  optionalOutputs: ['wall'],
  outputs: {
    image: { type: 'image', label: 'Image', hint: 'The picture with every screen outlined and numbered (when Show Screens is on).' },
    touches: { type: 'points', label: 'Touches', slot: true, hint: 'Every finger on the screens as a point, with its number (id), the screen it is on (screen) and how long it has been down (age, seconds). Wire it into a Screen Touch, Draw Points or Copies on Points. The result may go back into this wall\'s picture.' },
    wall: { type: 'image', label: 'Wall picture', hint: 'The wired picture cut to the wall\'s shape: this is what is sent to the screens.', visibleIf: () => false },
  },
  params: {
    screens: {
      type: 'json',
      default: [],
      label: 'Screens',
      hint: 'The screens and where they are on the wall. Made by the photo and the list in the panel; drag them on the picture to tidy.',
    },
    guides: { type: 'bool', default: true, label: 'Show Screens', hint: 'Draws the outline and number of every screen on the picture, so you see the layout. Off: the picture goes on unchanged.' },
    aspect: { type: 'number', default: DEFAULT_ASPECT, min: 0.1, max: 10, step: 0.01, label: 'Wall shape', hint: 'Wall width divided by height, found from the last photo. For information.', advanced: true, group: 'Advanced' },
    fit: {
      type: 'enum',
      default: 'fill',
      label: 'Fit',
      hint: 'Fill: the picture covers the wall and its edges are cut off to match the wall\'s shape. Stretch: the whole picture is squeezed into the wall\'s shape.',
      options: [
        { value: 'fill', label: 'Fill' },
        { value: 'stretch', label: 'Stretch' },
      ],
    },
    quality: {
      type: 'enum',
      default: '1920',
      label: 'Picture size',
      hint: 'Long side of the picture sent to the screens. Bigger is sharper and needs a faster network.',
      group: 'Advanced',
      options: [
        { value: '1280', label: '1280 px' },
        { value: '1920', label: '1920 px' },
        { value: '2560', label: '2560 px' },
        { value: '3840', label: '3840 px' },
      ],
    },
    routing: {
      type: 'enum',
      default: 'auto',
      label: 'Routing',
      aka: ['pass along', 'forward', 'mesh', 'tree'],
      hint: 'How the picture reaches the screens. Automatic: this computer sends to every screen until there are more than the number below, then screens pass the picture on to each other. Direct: this computer sends to every screen. Pass along: always let screens pass it on (needs more screens than the number below).',
      group: 'Advanced',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'direct', label: 'Direct only' },
        { value: 'tree', label: 'Pass along' },
      ],
    },
    directMax: {
      type: 'number',
      default: 4,
      min: 1,
      max: 16,
      step: 1,
      label: 'Direct feeds',
      hint: 'How many screens get the picture straight from this computer; the others get it from a screen next to them. Fewer is easier on this computer and its network.',
      group: 'Advanced',
      visibleIf: (p) => p.routing !== 'direct',
    },
    relay: { type: 'string', remote: true, default: '', label: 'Relay address', hint: 'Your relay (set up once, free).', group: 'Advanced', visibleIf: () => false },
    session: { type: 'string', default: '', label: 'Room', visibleIf: () => false },
  },
  summary: (p) => wallSummary(p),
  render(ctx) {
    if (ctx.part === 'slot') {
      // no picture here: positions are on the wall's own shape (Screen Touch maps them onto the picture with its Picture wire)
      const reading = readWallTouches(ctx.host, String(ctx.params.session ?? ''), () => ctx.time.seconds);
      return { touches: { ...touchPoints(placeTouches(reading)), touch: reading } };
    }
    const src = ctx.in.image as ImageValue;
    // the whole list, so a screen keeps its number when another is switched off
    const list = readScreens(ctx.params.screens);
    // the picture for the screens: the wired picture cut (or squeezed) to the wall's shape, `quality` px on the long side
    let wall: ImageValue | undefined;
    if (ctx.wants('wall')) {
      const size = wallPictureSize(readAspect(ctx.params.aspect), Number(ctx.params.quality));
      const rect = conformRect(src, size, ctx.params.fit === 'stretch' ? 'stretch' : 'fill', 'center');
      wall = rect
        ? (ctx.gpu.pass({
            label: 'wall picture',
            size: { width: size.width, height: size.height, unit: src.unit * (rect.w / src.width) },
            textures: { src },
            uniforms: { rect: [rect.x, rect.y, rect.w, rect.h] },
            wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let l = (px - u.rect.xy) / u.rect.zw;
  if (l.x < 0.0 || l.x > 1.0 || l.y < 0.0 || l.y > 1.0) { return vec4f(0.0); }
  let tpp = vec2f(textureDimensions(src)) / u.rect.zw;
  return sampleCrisp(src, l, tpp);
}`,
          }) as ImageValue)
        : src;
    }
    if (!ctx.params.guides || !list.some((s) => s.on && s.found !== false)) return { image: src, ...(wall ? { wall } : {}) };
    // the outlines sit where the wall picture lies on this picture (cut or squeezed to the wall's shape), so a 4:1 wall is drawn 4:1
    const wallSize = wallPictureSize(readAspect(ctx.params.aspect), Number(ctx.params.quality));
    const lines = wallGuideLines(list, src.width, src.height, wallFrame(wallSize.width, wallSize.height, src.width, src.height, ctx.params.fit === 'stretch' ? 'stretch' : 'fill'));
    return { image: drawSurfaces(ctx.gpu, src, [{ src, tri: FULL }], lines), ...(wall ? { wall } : {}) };
  },
});
