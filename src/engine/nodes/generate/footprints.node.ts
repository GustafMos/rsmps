import { defineNode } from '../../define';
import { bootPrint, dragMesh, footMarks, STEP } from '../../lib/footprints';
import { DULL, onSurface } from '../../lib/flat-mesh';
import { applyCameraLight } from '../../lib/gen-3d';
import { groundOf, type Ground } from '../../lib/ground-of';
import { renderModelParts } from '../../lib/model-render';
import { modelValue } from '../../lib/model-value';
import { pastMotion } from '../../lib/past-motion';
import { VIEW_PARAMS } from '../../lib/path-model-draw';
import type { ModelPart, ModelValue, Vec3 } from '../../types';

/**
 * Footprints: the marks two feet leave on the ground (lib/footprints.ts). It asks the feet's Motions where they were at every step of the
 * time so far, so the prints are there however the clip is played.
 */

const grounds = new WeakMap<ModelValue, Ground>();
const BOOT = bootPrint();
const DRAG = dragMesh();

export default defineNode({
  id: 'footprints',
  title: 'Footprints',
  category: 'generate',
  description: 'Prints left where feet have stood, and drag marks where a foot scrapes along: for snow, sand or mud. Wire the Left foot and Right foot of a 3D Character into it, and the ground into Surface.',
  keywords: ['footprints', 'footsteps', 'tracks', 'prints', 'boots', 'trail', 'snow', 'sand', 'mud', 'limp', 'drag marks', 'walk', 'feet'],
  guide: {
    does: 'Leaves a print each time a foot comes down, and they stay.',
    steps: [
      'Wire a 3D Character\'s Left foot and Right foot into Left foot and Right foot (the character needs a Motion to walk somewhere).',
      'Wire the ground into Surface, then wire 3D Model into a 3D Scene together with the ground and the character.',
      'Size and Color change the print. Wire a flat model into Print to use your own shape. Drag marks draws where a foot slides on the ground, as with a limp.',
    ],
    needs: [{ input: 'leftFoot', hint: 'Wire the Left foot of a 3D Character in.' }],
    seeAlso: ['character-3d', 'action-sequence', 'drips', 'scene-3d'],
  },
  inputs: {
    leftFoot: { type: 'motion', label: 'Left foot' },
    rightFoot: { type: 'motion', label: 'Right foot' },
    surface: { type: 'model', label: 'Surface' },
    print: { type: 'model', label: 'Print', hint: 'Your own mark: a flat model about 0.3 long lying at the origin, toe toward +z. Empty = a boot sole.' },
    camera: { type: 'camera', label: 'Camera' },
    size: { type: 'image', label: 'Size from' },
  },
  outputs: { image: { type: 'image', label: 'Image' }, model: { type: 'model', label: '3D Model' } },
  skippableOutputs: ['image'],
  defaultPins: ['printSize', 'color'],
  params: {
    printSize: { type: 'number', default: 1, min: 0.05, max: 20, softMax: 3, step: 0.01, label: 'Size', hint: 'Size of the person: 1 = 1.75 m tall.' },
    color: { type: 'color', default: [0.14, 0.18, 0.28, 1], label: 'Color', hint: 'The shade inside a print. A dark blue-grey reads as a dent in snow.' },
    drag: { type: 'bool', default: true, label: 'Drag marks', hint: 'Marks where a foot slides along the ground, as a limping one does.' },
    floor: { type: 'number', default: 0, min: -100, max: 100, softMin: -5, softMax: 5, step: 0.01, label: 'Floor height', advanced: true, hint: 'The ground where no Surface is wired.' },
    ...VIEW_PARAMS,
  },
  summary: (_p, wired) => (wired?.has('leftFoot') || wired?.has('rightFoot') ? `Prints of the wired feet${wired.has('surface') ? '' : ' · on a flat floor: wire a Surface'}` : 'Wire the feet of a 3D Character in'),
  async render(ctx) {
    const p = applyCameraLight(ctx.params, ctx.in.camera);
    const surface = ctx.in.surface ?? null;
    let ground: Ground | null = null;
    if (surface) {
      ground = grounds.get(surface) ?? null;
      if (!ground) grounds.set(surface, (ground = groundOf(surface.parts)));
    }
    const under = (at: Vec3) => ground?.(at[0], at[2]) ?? { y: p.floor, normal: [0, 1, 0] as Vec3 };
    const own = ctx.in.print?.parts ?? null;
    const color = p.color as number[];
    const tint = { mode: 'override' as const, color: [color[0], color[1], color[2], 1] as [number, number, number, number] };
    const now = ctx.time.seconds;
    const parts: ModelPart[] = [];
    let n = 0;
    for (const port of ['leftFoot', 'rightFoot'] as const) {
      if (!ctx.in[port]) continue;
      const places: Vec3[] = [];
      const was = pastMotion(ctx, port);
      for (let k = 0; k * STEP <= now + 1e-6; k++) {
        const m = await was(k * STEP);
        if (m) places.push(m.pos);
      }
      for (const mark of footMarks(places, (at) => at[1] - under(at).y, { size: p.printSize, drag: p.drag })) {
        const hit = under(mark.at);
        const spot = [mark.at[0], hit.y, mark.at[2]];
        const lift = 0.005 * p.printSize + (n++ % 8) * 0.0002;
        if (mark.kind === 'drag') parts.push({ name: 'Drag', mesh: DRAG, matrix: onSurface(spot, hit.normal, 0.06 * p.printSize, mark.long * 1.15, mark.yaw, lift), shading: 'flat', material: DULL, tint });
        else {
          const m = onSurface(spot, hit.normal, p.printSize, p.printSize, mark.yaw, lift, p.printSize);
          if (own) for (const q of own) parts.push({ ...q, matrix: times(m, q.matrix) });
          else parts.push({ name: 'Print', mesh: BOOT, matrix: m, shading: 'flat', material: DULL, tint });
        }
      }
    }
    const image = ctx.wants('image') ? await renderModelParts(ctx, p, ctx.in.size ?? ctx.canvas, ctx.in.camera, [...(surface?.parts ?? []), ...parts]) : null;
    return { image, model: modelValue(parts) };
  },
});

/** a * b, column-major 4x4. */
function times(a: readonly number[], b: readonly number[]): number[] {
  const o = new Array<number>(16).fill(0);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  return o;
}
