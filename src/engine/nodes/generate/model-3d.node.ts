import { defineNode } from '../../define';
import { SPIN_AROUND_PARAM } from '../../lib/gen-common';
import { PIVOT_PARAMS, STRETCH_PARAMS } from '../../lib/gen-3d';
import { modelFilesSummary, modelNameSuffix, renderModel } from '../../lib/model-render';
import { withPictureColor } from '../../lib/gen-material';

/**
 * 3D Model (legacy id, kept so saved graphs keep working). The same thing now lives in the 3D Object node: pick
 * "Custom model…" in its Shape list. This node is hidden from the add menu; all rendering is in lib/model-render.ts.
 */
export default defineNode({
  id: 'model-3d',
  hidden: true,
  title: '3D Model',
  category: 'generate',
  description:
    'Renders an imported 3D model (.glb, self-contained .gltf, or .obj) with the same cameras and lighting as the 3D Object node. Up to 2 million triangles; Draco/meshopt-compressed and multi-file .gltf are not supported (export as .glb). Skins and animations are ignored.',
  guide: {
    does: 'Renders an imported 3D model (.glb, self-contained .gltf, or .obj) with the same cameras and lighting as the 3D Object node.',
    steps: [
      'It already works on its own. To feed it, wire a picture into Size from.',
      'Choose your file in 3D model. Change Fit to view, Move X and Move Y in the panel until it looks right. Fit to view: Center the model and scale it to fill the same space as the 3D Object shapes.',
      'Use the Image output: wire it into the next effect, or into Output to see the result.',
    ],
  },
  keywords: ['glb', 'gltf', 'obj', 'mesh', 'import', 'model', '3d', 'low poly', 'render', 'wavefront'],
  inputs: {
    size: { type: 'image', label: 'Size from' },
    camera: { type: 'camera', label: 'Camera' },
    texture: { type: 'image', label: 'Texture' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    model: { type: 'assets', default: [], accept: 'model', label: '3D model', hint: 'A .glb, .gltf or .obj file. With several files, each batch item uses its own.' },
    autoFit: { type: 'bool', default: true, label: 'Fit to view', hint: 'Center the model and scale it to fill the same space as the 3D Object shapes.', group: 'Object' },
    posX: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move X', group: 'Object', hint: 'Scene units.' },
    posY: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Y', hint: 'Up is positive.', group: 'Object' },
    posZ: { type: 'number', default: 0, min: -20, max: 20, step: 0.01, scrubSpan: 8, label: 'Move Z', hint: 'Away from the camera is positive.', group: 'Object' },
    objectScale: { type: 'number', default: 1, min: 0.01, max: 20, step: 0.01, scrubSpan: 4, label: 'Model scale', group: 'Object' },
    ...STRETCH_PARAMS,
    rotX: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate X', hint: 'Tilt.', group: 'Rotation' },
    rotY: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate Y', hint: 'Turn.', group: 'Rotation' },
    rotZ: { type: 'number', default: 0, min: -360, max: 360, step: 1, scrubSpan: 360, unit: 'deg', label: 'Rotate Z', hint: 'Roll.', group: 'Rotation' },
    spinX: { advanced: true, type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin X', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinY: { type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin Y', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinZ: { advanced: true, type: 'number', default: 0, min: -16, max: 16, step: 1, integer: true, unit: 'cycles', label: 'Spin Z', group: 'Rotation', hint: 'Turns per loop (whole, so it loops exactly) or per second.' },
    spinAround: { ...SPIN_AROUND_PARAM, advanced: true },
    ...PIVOT_PARAMS,
    shading: { advanced: true,
      type: 'enum',
      default: 'smooth',
      label: 'Shading',
      group: 'Look',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'flat', label: 'Flat' },
        { value: 'unlit', label: 'Unlit' },
      ],
    },
    colorMode: { advanced: true,
      type: 'enum',
      default: 'model',
      label: 'Color',
      group: 'Look',
      options: [
        { value: 'model', label: 'As in the file' },
        { value: 'tint', label: 'Tint the file’s colors' },
        { value: 'override', label: 'One flat color' },
      ],
    },
    baseColor: { type: 'color', default: [0.8, 0.8, 0.85, 1], label: 'Tint / color', perPixel: true, group: 'Look', visibleIf: (p) => p.colorMode !== 'model' },
    nearestTexture: { advanced: true, type: 'bool', default: false, label: 'Crisp texture', group: 'Look', hint: 'Nearest-neighbor texture sampling, for pixel-art textures.' },
    backFaces: { advanced: true, type: 'bool', default: false, label: 'Show back faces', group: 'Look', hint: 'Draw both sides of every triangle, not only the ones the file marks double-sided.' },
    wireframe: { advanced: true, type: 'bool', default: false, label: 'Wireframe overlay', group: 'Look', hint: 'Limited to 300,000 triangles.' },
    wireColor: { advanced: true, type: 'color', default: [0, 0, 0, 0.6], label: 'Wireframe color', group: 'Look', visibleIf: (p) => p.wireframe === true },
    cameraType: {
      type: 'enum',
      default: 'perspective',
      label: 'Built-in camera',
      advanced: true, group: 'Built-in camera',
      options: [
        { value: 'perspective', label: 'Perspective' },
        { value: 'orthographic', label: 'Orthographic' },
      ],
    },
    fov: { type: 'number', default: 30, min: 5, max: 90, step: 1, unit: 'deg', label: 'Perspective', advanced: true, group: 'Built-in camera', visibleIf: (p) => p.cameraType === 'perspective' },
    x: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame X', advanced: true, group: 'Built-in camera', hint: 'Ignored when a Camera is wired in.' },
    y: { type: 'number', default: 0.5, min: -0.5, max: 1.5, step: 0.005, unit: 'norm', label: 'Frame Y', hint: 'Position in the frame (built-in camera only).', advanced: true, group: 'Built-in camera' },
    scale: { type: 'number', default: 0.6, min: 0.02, max: 3, step: 0.005, unit: 'norm', label: 'Frame size', advanced: true, group: 'Built-in camera', hint: 'Fraction of the frame’s shorter side. Ignored when a Camera is wired in.' },
    lightAzimuth: { type: 'number', default: -35, min: -180, max: 180, step: 1, unit: 'deg', label: 'Light azimuth', hint: 'Left to right.', advanced: true, group: 'Lighting' },
    lightElevation: { type: 'number', default: 40, min: -90, max: 90, step: 1, unit: 'deg', label: 'Light height', advanced: true, group: 'Lighting' },
    ambient: { type: 'number', default: 0.35, min: 0, max: 1, step: 0.01, label: 'Ambient light', advanced: true, group: 'Lighting' },
    specular: { type: 'number', default: 0.2, min: 0, max: 1, step: 0.01, label: 'Shininess', advanced: true, group: 'Lighting' },
    gloss: { type: 'number', default: 32, min: 2, max: 256, step: 1, label: 'Highlight focus', advanced: true, group: 'Lighting' },
    cel: { type: 'bool', default: false, label: 'Cel shading', advanced: true, group: 'Lighting', hint: 'Posterises the light into a few flat bands. Great for pixel art.' },
    celSteps: { type: 'number', default: 3, min: 2, max: 8, step: 1, integer: true, label: 'Shading bands', advanced: true, group: 'Lighting', visibleIf: (p) => p.cel === true },
  },
  titleSuffix: (p, { assetName }) => modelNameSuffix(p.model, assetName),
  summary: (p) => `${modelFilesSummary(p)} · ${p.shading}${p.cel ? ` · ${p.celSteps}-band cel` : ''}`,
  async render(ctx) {
    const pic = ctx.params.colorMode === 'model' ? null : ctx.colorMaps?.baseColor;
    const p = pic ? { ...ctx.params, baseColor: [1, 1, 1, ctx.params.baseColor[3] ?? 1] } : ctx.params;
    const image = await renderModel(ctx, p, ctx.in.size ?? ctx.canvas, ctx.in.camera, ctx.in.texture, null, withPictureColor(null, pic));
    return { image };
  },
});
