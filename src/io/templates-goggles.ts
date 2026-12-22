/**
 * "Goggles in the rain": five 3D Modeler recipes (millimetres) with a Material each kind, under rain, in one 3D Scene. The same graph
 * `make_scene` (src/mcp/scene-tool.ts) makes from them: one Object scale and Move for every part, rain set up as "Rain on it" does it.
 */
import { build } from './templates-build';
import type { GraphDoc } from '../engine/types';

const RECIPES = {
  frame: 'cup = tube 27 3 16 48 | rot 90 0 0 | bevel sharp 0.8 2 | at 33 0 0\ncup | mirror x | join (pipe 2.2 (path -9,6,0 0,10,-2 9,6,0 round=5) 12)',
  lensL: 'cyl 24.4 2 48 | rot 90 0 0 | at -33 0 -5',
  lensR: 'cyl 24.4 2 48 | rot 90 0 0 | at 33 0 -5',
  arms: 'arm = pipe 1.4 (path 60,4,0 66,4,4 66,4,100 66,-12,122 round=9) 10\narm | join (box 5 7 5 | at 61 4 1) | mirror x',
  nose: 'pad = sphere 4.5 12 | scale 0.45 1 0.8 | rot 0 0 -18 | at 8 -12 7\npad | join (pipe 0.6 (path 9,3,0 10,-6,5 8,-12,7 round=3) 8) | mirror x',
};

export function gogglesGraph(): GraphDoc {
  const place = { startShape: 'recipe', objectScale: 0.01113, posX: 0, posY: 0, posZ: -0.6388, rotX: 0, rotY: 0, rotZ: 0 };
  const part = (id: keyof typeof RECIPES, label: string, row: number, shading: 'auto' | 'smooth') => ({ id, type: 'modeler-3d', label, at: [320, row * 260] as [number, number], params: { ...place, shading, recipe: RECIPES[id] } });
  const parts = ['frame', 'lensL', 'lensR', 'arms', 'nose'] as const;
  return build(
    'Goggles in the rain',
    [
      { id: 'black', type: 'material', label: 'Black plastic', at: [0, 0], params: { model: 'plastic', baseColor: [0.051, 0.051, 0.063, 1], roughness: 0.45 } },
      { id: 'glass', type: 'material', label: 'Frosted glass', at: [0, 520], params: { model: 'glass', seeThrough: true, baseColor: [0.8, 0.922, 1, 1], roughness: 0.45 } },
      { id: 'metal', type: 'material', label: 'Metal', at: [0, 1040], params: { model: 'metal', baseColor: [0.851, 0.851, 0.878, 1], roughness: 0.2 } },
      part('frame', 'Frame', 0, 'auto'),
      part('lensL', 'Left lens', 1, 'auto'),
      part('lensR', 'Right lens', 2, 'auto'),
      part('arms', 'Arms', 3, 'smooth'),
      part('nose', 'Nose pads', 4, 'smooth'),
      { id: 'water', type: 'liquid-3d', label: 'Rain', at: [640, 780], params: { start: 'rain', thingsShape: 'real', look: 'custom', color: [0.76, 0.86, 0.96, 1], clarity: 1, glossiness: 1, thickness: 0, container: 'none', quality: 'normal', slant: 22, slantDir: 0, floorHeight: -0.6, pourHeight: 1.6, pourX: 0, pourZ: 0, boxWidth: 1.8, boxDepth: 1.76 } },
      { id: 'sky', type: 'sky', at: [640, 0], params: { sky: 'studio' } },
      { id: 'cam', type: 'camera', label: 'Camera', at: [640, 320], params: { rig: 'orbit', azimuth: -28, elevation: 18, distance: 3.4, fov: 30 } },
      { id: 'scene', type: 'scene-3d', label: 'Goggles scene', at: [960, 260], params: { shadows: true } },
      { id: 'out', type: 'image-out', at: [1280, 260] },
    ],
    [
      'black.material>frame.material',
      'glass.material>lensL.material',
      'glass.material>lensR.material',
      'metal.material>arms.material',
      'metal.material>nose.material',
      ...parts.map((id) => `${id}.model>water.things`),
      ...[...parts, 'water'].map((id) => `${id}.model>scene.models`),
      'sky.sky>scene.sky',
      'cam.camera>scene.camera',
      'scene>out',
    ],
    { width: 1280, height: 800, fps: 24, duration: 4, loop: false },
  );
}
