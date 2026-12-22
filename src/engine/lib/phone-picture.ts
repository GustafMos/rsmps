/**
 * The phone's camera picture as an image value, shared by Phone Camera and Phone Link: asks the host for the frame of the linked
 * phone, then mirrors and turns it on the GPU when asked. Throws a sentence for the user while there is nothing to show.
 */
import type { ImageValue, RenderCtx } from '../types';
import { phoneSource } from './live-source';

export type PhonePictureParams = Readonly<Record<string, unknown>>;

// eslint-disable-next-line @typescript-eslint/no-explicit-any
export async function phonePicture(ctx: RenderCtx<any, any>, p: PhonePictureParams): Promise<ImageValue> {
  void ctx.time.seconds; // live: re-render every frame
  const host = ctx.host;
  if (!host.liveFrame) throw new Error('A phone camera is not available here (exports and headless runs cannot use one). Record it first.');
  const source = phoneSource(p);
  if (!source) throw new Error('Not linked to a phone yet. Use "Link a phone" in the inspector and scan the QR code.');
  const maxSide = ctx.proxy < 1 ? Math.ceil(Math.max(ctx.canvas.width, ctx.canvas.height)) : 0;
  const frame = await host.liveFrame(source, maxSide, ctx.time.liveSeconds);
  if (!frame) throw new Error('Waiting for the phone picture…');
  const turns = p.rotate === 'auto' || p.rotate === undefined ? 0 : Number(p.rotate) / 90;
  const mirror = !!p.mirror;
  const swap = turns % 2 === 1;
  const width = swap ? frame.height : frame.width;
  const height = swap ? frame.width : frame.height;
  const unit = ctx.unitFor(width, height);
  if (turns === 0 && !mirror) return { kind: 'image', texture: frame.texture, width, height, unit };
  return ctx.gpu.pass({
    label: 'phone-camera-orient',
    size: { width, height, unit },
    textures: { src: { texture: frame.texture } },
    uniforms: { turns, mirror },
    wgsl: `fn fx(uv: vec2f, px: vec2f) -> vec4f {
  var o = uv;
  if (u.mirror > 0.5) { o.x = 1.0 - o.x; }
  var s = o;
  if (u.turns > 2.5) { s = vec2f(1.0 - o.y, o.x); }
  else if (u.turns > 1.5) { s = vec2f(1.0 - o.x, 1.0 - o.y); }
  else if (u.turns > 0.5) { s = vec2f(o.y, 1.0 - o.x); }
  return textureSampleLevel(src, smpNearest, s, 0.0);
}`,
  });
}
