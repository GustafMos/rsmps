import { defineNode } from '../../define';
import { homography, invert3, isConvexQuad, isIdentityCorners, UNIT_QUAD, validCorners, type M3, type Pt } from '../../lib/warp';
import { pinPass } from '../../lib/pin-pass';

/** What the node does with its four corners; null corners = nothing to do (untouched, or not usable). */
export function pinPlan(raw: unknown): { state: 'identity' | 'ok' | 'crossed'; corners: Pt[] } {
  const c = validCorners(raw) ?? UNIT_QUAD;
  if (isIdentityCorners(c)) return { state: 'identity', corners: c };
  if (!isConvexQuad(c)) return { state: 'crossed', corners: c };
  return { state: 'ok', corners: c };
}

/** The 3x3 that sends a position of the OUTPUT frame to a position of the INPUT picture. Null when the corners cannot make one. */
export function pinMatrix(corners: Pt[], direction: 'pin' | 'unpin'): M3 | null {
  const h = homography(UNIT_QUAD, corners);
  if (!h) return null;
  return direction === 'pin' ? invert3(h) : h;
}

/** Pins a picture onto four corners you drag on the picture: keystone, screen replacement, projection mapping. */
export default defineNode({
  id: 'corner-pin',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Corner Pin',
  category: 'transform',
  description: 'Drag the four corners of the picture to fit it onto a skewed surface: a wall, a screen, a box side. Perspective is kept straight.',
  keywords: ['perspective', 'four corners', 'quad warp', 'keystone', 'projection mapping', 'projector', 'map', 'screen replacement', 'distort', 'skew'],
  guide: {
    does: 'Moves the four corners of a picture anywhere you like, with true perspective, so it lines up with a wall, a screen or a projector surface.',
    steps: [
      'Wire a picture into Image and select this node. Four numbered handles appear on the picture.',
      'Drag each handle onto the corner of the surface you want to cover. Arrow keys nudge the selected handle.',
      'Switch on Show Guides to draw a grid and corner marks into the picture, so you can line it up on the real wall.',
      'Choose Unpin to do the opposite: pull a skewed surface in a photo flat.',
    ],
    needs: [{ input: 'image', hint: 'Wire the picture to pin here.' }],
    seeAlso: ['mesh-warp', 'edge-blend', 'test-pattern'],
  },
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    corners: {
      type: 'json',
      default: [[0, 0], [1, 0], [1, 1], [0, 1]],
      label: 'Corners',
      hint: 'Four [x, y] points from 0 to 1 of the frame: top-left, top-right, bottom-right, bottom-left. They may go outside the frame (-0.5 to 1.5). Drag the handles on the picture instead of typing.',
    },
    interp: {
      type: 'enum',
      default: 'perspective',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'bilinear', label: 'Bilinear' },
      ],
      label: 'Interpolation',
      hint: 'Perspective keeps straight lines straight in depth (a wall seen at an angle). Bilinear keeps rows and columns evenly spaced.',
    },
    direction: {
      type: 'enum',
      default: 'pin',
      options: [
        { value: 'pin', label: 'Pin' },
        { value: 'unpin', label: 'Unpin' },
      ],
      label: 'Direction',
      advanced: true,
      hint: 'Pin puts the picture into the four corners. Unpin takes what is inside the four corners and stretches it to fill the frame (straightens a photographed screen).',
    },
    soften: { type: 'number', default: 1, min: 0, max: 200, softMax: 50, step: 0.5, unit: 'px', label: 'Soften', advanced: true, hint: 'Soft edge of the pinned picture. 1 is a clean, smooth edge; 0 is a hard stair-stepped edge.' },
    guides: { type: 'bool', default: false, label: 'Show Guides', hint: 'Draws a grid, the outline and numbered-looking corner marks into the picture, so you see them on the wall while lining up.' },
  },
  summary: (p) => {
    const plan = pinPlan(p.corners);
    if (plan.state === 'crossed') return 'Corners are crossed: drag them apart';
    if (plan.state === 'identity') return 'Drag the corners on the picture';
    return `${p.direction === 'unpin' ? 'Unpinned' : 'Pinned'} · ${p.interp === 'bilinear' ? 'bilinear' : 'perspective'}`;
  },
  render(ctx) {
    const src = ctx.in.image;
    const p = ctx.params;
    const plan = pinPlan(p.corners);
    if (plan.state === 'crossed') return { image: src };
    if (plan.state === 'identity' && !p.guides) return { image: src };
    const unpin = p.direction === 'unpin';
    const bilinear = p.interp === 'bilinear';
    const c = plan.corners;
    const m: M3 | null = bilinear ? [1, 0, 0, 0, 1, 0, 0, 0, 1] : pinMatrix(c, unpin ? 'unpin' : 'pin');
    if (!m) return { image: src };
    const image = ctx.gpu.pass(pinPass(src, {
      label: 'corner-pin',
      size: { width: src.width, height: src.height, unit: src.unit },
      matrix: m,
      corners: c,
      mode: (bilinear ? 2 : 0) + (unpin ? 1 : 0),
      soften: p.soften,
      guides: p.guides,
    }));
    return { image };
  },
});
