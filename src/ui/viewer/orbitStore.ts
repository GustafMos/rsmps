/**
 * Orbit view state: on / off and the work camera. Lives only in the viewer (not saved in the project, not undoable).
 * `effectiveCamera` is the one place the on-picture handles ask "which camera is the picture drawn with now?".
 */
import type { CameraValue } from '../../engine/types';
import { createStore, useSelector } from '../store/createStore';
import { DEFAULT_WORK_CAMERA, viewFields } from './orbitView';

export interface OrbitState {
  on: boolean;
  cam: CameraValue;
}

export const orbitStore = createStore<OrbitState>({ on: false, cam: DEFAULT_WORK_CAMERA });

export const setOrbitCam = (cam: CameraValue): void => orbitStore.set((s) => ({ ...s, cam }));
export const turnOrbit = (on: boolean): void => orbitStore.set((s) => (s.on === on ? s : { ...s, on }));

/** Turn Orbit view on, starting from the camera the picture has now so nothing jumps. */
export function startOrbit(from: CameraValue | null): void {
  orbitStore.set((s) => ({ on: true, cam: from ? { ...s.cam, ...viewFields(from), kind: 'camera' } : s.cam }));
}

/** The work camera while Orbit view is on, else null. */
export const useOrbitCam = (): CameraValue | null => useSelector(orbitStore, (s) => (s.on ? s.cam : null));

/** The camera a 3D picture is really drawn with: the scene's own, or while Orbit view is on the work camera over it (same light, floor). */
export function effectiveCamera(scene: CameraValue, orbit: CameraValue | null = orbitStore.get().on ? orbitStore.get().cam : null): CameraValue {
  return orbit ? { ...scene, ...viewFields(orbit) } : scene;
}
