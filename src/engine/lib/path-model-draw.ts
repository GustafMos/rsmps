/**
 * Shared settings of the nodes that draw a 3D Model built from a path (Tube Along Path, Copies Along Path): the built-in camera
 * (a 3/4 view from above that frames everything, so the first picture is already good) and the light. A wired Camera replaces the view.
 */
import { LIGHT_FROM_CAMERA_PARAM, LIGHT_PARAMS } from './gen-3d';
import { simpleCamera } from './gen-camera';
import type { CameraValue, ParamSchema, Vec3 } from '../types';

export const VIEW_PARAMS = {
  viewAzimuth: { type: 'number', default: 30, min: -180, max: 180, step: 1, unit: 'deg', label: 'View: turn', group: 'Built-in camera', advanced: true, hint: 'Which side it is seen from. Ignored when a Camera is wired in.' },
  viewElevation: { type: 'number', default: 28, min: -80, max: 89, step: 1, unit: 'deg', label: 'View: height', group: 'Built-in camera', advanced: true, hint: 'How high the built-in camera looks down from. Ignored when a Camera is wired in.' },
  x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', group: 'Built-in camera', advanced: true },
  y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', group: 'Built-in camera', advanced: true },
  scale: { type: 'number', default: 1.1, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', group: 'Built-in camera', advanced: true, hint: 'How much of the frame everything fills. Ignored when a Camera is wired in.' },
  cameraType: {
    type: 'enum',
    default: 'perspective',
    label: 'Built-in camera',
    group: 'Built-in camera',
    advanced: true,
    options: [
      { value: 'perspective', label: 'Perspective' },
      { value: 'orthographic', label: 'Orthographic' },
    ],
  },
  fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', group: 'Built-in camera', advanced: true, visibleIf: (p: Record<string, unknown>) => p.cameraType === 'perspective' },
  ...LIGHT_PARAMS,
  ...LIGHT_FROM_CAMERA_PARAM,
} satisfies ParamSchema;

/**
 * The built-in camera of these nodes, looking at a FIXED sphere (the path's box plus `pad`), so the picture does not zoom while the tube
 * grows or the copies slide. Same maths as the 3D Scene's built-in camera (`renderModelParts`), only with the sphere chosen by the caller.
 */
export function framedCamera(
  p: { cameraType: string; fov: number; scale: number; x: number; y: number; viewAzimuth: number; viewElevation: number },
  pts: readonly Vec3[],
  pad: number,
  width: number,
  height: number,
): CameraValue {
  const lo = [Infinity, Infinity, Infinity];
  const hi = [-Infinity, -Infinity, -Infinity];
  for (const q of pts) for (let r = 0; r < 3; r++) {
    lo[r] = Math.min(lo[r], q[r]);
    hi[r] = Math.max(hi[r], q[r]);
  }
  if (!pts.length) for (let r = 0; r < 3; r++) { lo[r] = -1; hi[r] = 1; }
  const centre = [0, 1, 2].map((r) => (lo[r] + hi[r]) / 2);
  const radius = 0.5 * Math.hypot(hi[0] - lo[0], hi[1] - lo[1], hi[2] - lo[2]) + pad || 1;
  const unit = simpleCamera({ ortho: p.cameraType === 'orthographic', fovDeg: p.fov, frameSize: p.scale, x: p.x, y: p.y, width, height });
  const az = (p.viewAzimuth * Math.PI) / 180;
  const el = (p.viewElevation * Math.PI) / 180;
  const dd = -unit.position[2];
  const off: Vec3 = [dd * Math.cos(el) * Math.sin(az), dd * Math.sin(el), -dd * Math.cos(el) * Math.cos(az)];
  return {
    ...unit,
    position: [centre[0] + off[0] * radius, centre[1] + off[1] * radius, centre[2] + off[2] * radius],
    target: [centre[0], centre[1], centre[2]],
    orthoSize: unit.orthoSize * radius,
  };
}
