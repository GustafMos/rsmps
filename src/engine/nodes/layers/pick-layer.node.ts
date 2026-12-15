import { defineNode } from '../../define';
import { LAYER_CHOICES, layerLabel, layersOf, withLayers } from '../../lib/layers';
import type { ImageValue } from '../../types';

/**
 * Pick Layer: takes one layer off a picture and gives it as a normal picture (no layers on it). The layer texture is returned itself, not
 * copied: it was drawn by the pool (gpu.alloc / gpu.pass), and the engine retains every texture of an output through `texturesOf`, so
 * the new value keeps it alive in the normal way (the same as a node that passes its input on). A picture without that layer gives nothing
 * (null) and a plain line on the node.
 */
export default defineNode({
  id: 'pick-layer',
  title: 'Pick Layer',
  category: 'composite',
  description: 'Takes a depth map, normals, an object matte or motion that travels with a picture and gives it as a normal picture.',
  guide: {
    does: 'Takes one extra layer (depth, normals, matte or motion) off a picture and gives it as a normal picture.',
    steps: [
      'Wire a picture that carries layers into Image. The viewer names them next to the node name.',
      'Pick the layer in the Layer setting.',
      'Wire Image on to Output, a Depth of Field or any node that wants that picture.',
    ],
    needs: [{ input: 'image', hint: 'Wire a picture that carries layers here.' }],
    seeAlso: ['attach-layer', 'depth-estimate', 'depth-convert'],
  },
  keywords: ['extract', 'aov', 'depth pass', 'get depth', 'split layers', 'normals', 'matte', 'pass', 'layers'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    layer: {
      type: 'enum',
      default: 'depth',
      label: 'Layer',
      aka: ['AOV', 'pass'],
      options: LAYER_CHOICES.map((c) => ({ value: c.value, label: c.label })),
      hint: 'Which layer of the picture to take.',
    },
  },
  summary: (p, wired) => (wired?.has('image') ? `${layerLabel(String(p.layer))} layer` : 'Wire a picture into Image'),
  render(ctx) {
    const src = ctx.in.image as ImageValue;
    const name = ctx.params.layer as 'depth' | 'normal' | 'matte' | 'motion';
    const layer = layersOf(src)[name];
    if (!layer) {
      ctx.note(`This picture has no ${layerLabel(name)} layer`);
      return { image: null };
    }
    return { image: { ...withLayers(src, undefined), texture: layer.texture } };
  },
});
