import { defineNode } from '../../define';
import { PICTURE_CHANNELS as CHANNELS, pictureToMask } from '../../lib/image-to-mask';

export default defineNode({
  id: 'image-to-mask',
  title: 'Image to Mask',
  category: 'composite',
  description: 'Use one channel of an image (brightness, alpha, red, green or blue) as a mask.',
  guide: {
    does: 'Use one channel of an image (brightness, alpha, red, green or blue) as a mask.',
    steps: [
      'Wire a picture into Image.',
      'Change Channel and Invert in the panel until it does what you want.',
      'Use the Mask output: wire it into the Mask socket of an effect to limit where it works.',
    ],
    needs: [
      { input: 'image', hint: 'Wire a picture here.' },
    ],
    seeAlso: ['alpha-to-mask', 'cutout', 'set-alpha'],
  },
  keywords: ['luma', 'luminance', 'channel', 'matte', 'grayscale', 'extract'],
  inputs: { image: { type: 'image', required: true, label: 'Image' } },
  outputs: { mask: { type: 'mask', label: 'Mask' } },
  params: {
    channel: { type: 'enum', default: 'luma', options: CHANNELS, label: 'Channel' },
    invert: { type: 'bool', default: false, label: 'Invert' },
  },
  summary: (p) => `${p.channel}${p.invert ? ' · inverted' : ''}`,
  render(ctx) {
    return { mask: pictureToMask(ctx.gpu, ctx.in.image, ctx.params.channel, ctx.params.invert) };
  },
});
