import { defineNode } from '../../define';
import { LAYER_CHOICES, layerLabel, layersOf, withLayers } from '../../lib/layers';
import type { ImageLayer, ImageValue } from '../../types';

/**
 * Attach Layer: a picture plus one extra picture (a depth map, normals, an object matte, motion) becomes the same picture that carries that
 * layer along the wire. Nothing is drawn when the layer already has the picture's size: the layer picture itself is kept (the engine counts
 * it as kept by the new value). Another size is resampled once to the picture's size.
 */
export default defineNode({
  id: 'attach-layer',
  title: 'Attach Layer',
  category: 'composite',
  description:
    'Attaches a depth map, normals, an object matte or motion to a picture, so the extra picture travels with it along the wire (colour work in between keeps it). Pick Layer takes it out again.',
  guide: {
    does: 'Attaches a depth map, normals, an object matte or motion to a picture so it travels along the wire with it.',
    steps: [
      'Wire the picture into Image and the extra picture (for example a depth map from Depth from Picture) into Layer picture.',
      'Pick what the extra picture is in the Layer setting.',
      'Wire Image on to the next nodes. The viewer names the layers next to the node name.',
      'To use a layer as a picture again, add Pick Layer.',
    ],
    needs: [
      { input: 'image', hint: 'Wire the picture here.' },
      { input: 'layerPicture', hint: 'Wire the depth map, normals or matte here.' },
    ],
    seeAlso: ['pick-layer', 'depth-estimate', 'depth-ai'],
  },
  keywords: ['depth', 'normals', 'matte', 'aov', 'pass', 'add depth', 'bundle', 'layers', 'channel', 'attach', 'extra picture'],
  inputs: {
    image: { type: 'image', required: true, label: 'Image' },
    layerPicture: { type: 'image', required: true, label: 'Layer picture' },
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    layer: {
      type: 'enum',
      default: 'depth',
      label: 'Layer',
      aka: ['AOV', 'pass'],
      options: LAYER_CHOICES.map((c) => ({ value: c.value, label: c.label })),
      hint: 'What the picture wired into Layer picture is: a depth map, normals, an object matte or motion.',
    },
  },
  summary: (p, wired) => (wired?.has('layerPicture') ? `${layerLabel(String(p.layer))} layer attached` : 'Wire a picture into Layer picture'),
  render(ctx) {
    const src = ctx.in.image as ImageValue;
    const lay = ctx.in.layerPicture as ImageValue;
    const name = ctx.params.layer as 'depth' | 'normal' | 'matte' | 'motion';
    let layer: ImageLayer;
    if (lay.width === src.width && lay.height === src.height) {
      layer = { texture: lay.texture, format: lay.texture.format };
    } else {
      const f = lay.texture.format;
      const made = ctx.gpu.pass({
        label: 'attach-layer resample',
        size: { width: src.width, height: src.height },
        format: f === 'rgba16float' || f === 'rgba32float' ? f : 'rgba8unorm',
        textures: { src: lay },
        wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, uv, 0.0); }',
      });
      layer = { texture: made.texture, format: made.texture.format };
    }
    // a NEW value: the picture's own texture is shared, other layers are kept, the one of this name is replaced
    return { image: withLayers(src, { ...layersOf(src), [name]: layer }) };
  },
});
