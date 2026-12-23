import { defineNode } from '../../define';
import { depthConvertPass, depthMaskPass } from '../../lib/depth-heuristic';

/**
 * Converts between the two depth conventions (lib/depth.ts): the 3D nodes' scene depth (distance in scene units, alpha = hit) and the
 * picture depth every 2D depth consumer reads (white = near, 0..1). Only needed when a 3D node's Depth output feeds Depth Slice, Defocus or
 * Image to 3D relief, or when a picture depth must feed something that wants distances.
 */
export default defineNode({
  id: 'depth-convert',
  title: 'Depth Remap',
  category: 'composite',
  description:
    'Converts a depth picture between conventions: the Depth output of the 3D nodes (distance in scene units) and a depth map (white = near), which Depth Slice, Defocus, Image to 3D and Image to Splats read.',
  guide: {
    does: 'Converts a depth picture between conventions: the Depth output of the 3D nodes (distance in scene units) and a depth map (white = near), which Depth Slice, Defocus, Image to 3D and.',
    steps: [
      'Wire a picture into Depth.',
      'Change Convert, Near distance and Far distance in the panel until it looks right. Near distance: Scene units that map to white. Use the same two numbers as Image to Splats.',
      'Its outputs are Depth and Mask (near = white): wire the ones you need into the nodes that use them.',
    ],
    needs: [
      { input: 'depth', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['depth-estimate', 'depth-ai', 'depth-slice'],
  },
  keywords: ['depth', 'z depth', 'depth map', 'convert', 'scene depth', 'distance', 'invert depth', 'near far', 'disparity', 'camera depth of field', 'Depth Convert'],
  inputs: { depth: { type: 'image', required: true, label: 'Depth' } },
  outputs: { depth: { type: 'image', label: 'Depth' }, mask: { type: 'mask', label: 'Mask (near = white)' } },
  optionalOutputs: ['mask'],
  params: {
    mode: {
      type: 'enum',
      default: 'scene-to-picture',
      label: 'Convert',
      options: [
        { value: 'scene-to-picture', label: '3D distance to depth map' },
        { value: 'picture-to-scene', label: 'Depth map to 3D distance' },
      ],
      hint: 'A depth map is white = near, black = far. 3D distance is the Depth output of 3D Object, SDF 3D and Image to 3D: scene units in red, alpha 1 where something was hit.',
    },
    near: { type: 'number', default: 3.5, min: 0.05, max: 100, step: 0.01, label: 'Near distance', hint: 'Scene units that map to white. Use the same two numbers as Image to Splats.' },
    far: { type: 'number', default: 5.5, min: 0.05, max: 200, step: 0.01, label: 'Far distance', hint: 'Scene units that map to black.' },
    disparity: { type: 'bool', default: false, label: 'Lens spacing', aka: ['Disparity', 'Inverse depth'], hint: 'Map steps are even in 1 / distance, as a real lens blurs: near things get most of the range. Turn on before Defocus for a true depth of field.' },
    invert: { type: 'bool', default: false, label: 'Invert', hint: 'Flip the result (black = near).' },
  },
  summary: (p) => (p.mode === 'scene-to-picture' ? `3D to map ${p.near}-${p.far}` : `map to 3D ${p.near}-${p.far}`),
  render(ctx) {
    const p = ctx.params;
    const depth = depthConvertPass(ctx.gpu, ctx.in.depth, p.mode === 'scene-to-picture', p.near, p.far, p.invert, p.disparity);
    // The mask is always the depth MAP (white = near): the result when converting to a map, the input when converting from one.
    return { depth, mask: ctx.wants('mask') ? depthMaskPass(ctx.gpu, p.mode === 'scene-to-picture' ? depth : ctx.in.depth) : null };
  },
});
