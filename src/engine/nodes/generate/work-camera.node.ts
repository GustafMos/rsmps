import { defineNode } from '../../define';
import type { CameraValue } from '../../types';

/** The fields of a camera that say where it looks from and how: the ones the viewer's Orbit view replaces. Everything else (light, floor, clock) passes through. */
export const VIEW_FIELDS = ['projection', 'fov', 'orthoSize', 'position', 'target', 'roll', 'shift'] as const;

const FALLBACK: CameraValue = { kind: 'camera', projection: 'perspective', fov: 40, orthoSize: 2.8, position: [0, 1.2, -4.3], target: [0, 0, 0], roll: 0, shift: [0, 0] };

/**
 * Work camera: the viewer's Orbit view, as a node. Never added by hand and not in the add menu: the viewer puts it in a COPY of the
 * graph it shows (ui/viewer/orbitView.ts), between a 3D node and its camera, so the picture follows the view you are turning around
 * while the project, the export and the saved file keep the real camera. An incoming camera keeps its light and floor; only where
 * it looks from and how (lens, position, target, roll, shift) is replaced.
 */
export default defineNode({
  id: 'work-camera',
  title: 'Viewport Camera',
  category: 'generate',
  hidden: true,
  description: 'The viewer\'s Orbit view: the view you are looking around with. Only ever inside the viewer, never in your project.',
  guide: {
    does: 'The viewer\'s Orbit view: the view you are looking around with. Only ever inside the viewer, never in your project.',
    steps: [
      'It already works on its own. To feed it, wire a camera into Camera.',
      'Use the Camera output: wire it into a node that takes a camera.',
    ],
  },
  keywords: ['orbit view', 'Work Camera'],
  inputs: { camera: { type: 'camera', label: 'Camera' } },
  outputs: { camera: { type: 'camera', label: 'Camera' } },
  params: {
    view: { type: 'json', default: null, label: 'View', visibleIf: () => false },
  },
  summary: () => 'orbit view',
  render(ctx) {
    const base = (ctx.in.camera as CameraValue | undefined) ?? FALLBACK;
    const v = (ctx.params.view ?? {}) as Partial<CameraValue>;
    const out: CameraValue = { ...base, kind: 'camera' };
    for (const k of VIEW_FIELDS) if (v[k] !== undefined) (out as unknown as Record<string, unknown>)[k] = v[k];
    return { camera: out };
  },
});
