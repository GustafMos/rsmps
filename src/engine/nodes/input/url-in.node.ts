import { defineNode } from '../../define';
import { urlSource } from '../../lib/live-source';

/**
 * A picture from a web address: a still that is re-fetched every few seconds (also an IP-camera "snapshot"
 * URL), an MJPEG stream, or a video file. See docs/LIVE_INPUT.md for what browsers allow.
 * `liveTick` is stamped by the player so a live picture is never served from the evaluation cache; leave it alone.
 */
export default defineNode({
  id: 'url-in',
  title: 'Stream In',
  category: 'input',
  madeFor: ['live'],
  description:
    'Picture from a web address: a snapshot URL refreshed every few seconds, an MJPEG stream (e.g. a phone "IP webcam" app), a live stream ending in .m3u8 or a video file. Twitch, YouTube and similar web pages do not work here: use Screen Capture for those. The server must allow other sites to read it (CORS headers), and on an https page the address must be https. Live preview only.',
  keywords: ['url', 'stream', 'mjpeg', 'ip camera', 'phone', 'network', 'http', 'webcam', 'hls', 'm3u8', 'live stream', 'twitch', 'youtube', 'rtsp', 'rtmp', 'kick', 'URL / Stream'],
  guide: {
    does: 'Shows a picture from a web address: a camera snapshot, a phone camera app, a live stream ending in .m3u8, or a video file.',
    steps: [
      'Paste the address into URL. Type stays on Auto, which picks the right kind from the address.',
      'If the picture does not show, read the message on the node: the website must allow other sites to read it (CORS), and on an https page the address must be https too.',
      'Twitch, YouTube, Kick, Facebook, Instagram and TikTok links are web pages, not stream addresses: play them in a browser window and use the Screen Capture node on that window. An overlay or alert link is a web page too: use the Browser Source node in the desktop app.',
      'rtsp:// camera addresses do not work in a browser. Use the camera\'s MJPEG or snapshot address, or a converter that makes a .m3u8 live stream.',
    ],
    seeAlso: ['webpage-in', 'screen-in', 'camera-in'],
  },
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    url: { type: 'string', remote: true, default: '', label: 'URL', hint: 'http(s)://…  A picture, MJPEG, a live .m3u8 stream or a video file. The server must allow other sites (CORS). Twitch / YouTube pages do not work: use Screen Capture.' },
    kind: {
      type: 'enum',
      default: 'auto',
      label: 'Type',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: 'image', label: 'Picture, refreshed' },
        { value: 'mjpeg', label: 'MJPEG stream' },
        { value: 'video', label: 'Video file' },
        { value: 'hls', label: 'Live .m3u8 stream' },
      ],
    },
    refresh: {
      type: 'number',
      default: 2,
      min: 0.1,
      max: 3600,
      softMax: 60,
      step: 0.1,
      unit: 's',
      label: 'Refresh every',
      visibleIf: (p) => p.kind === 'image',
    },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
  },
  summary: (p) => (p.url ? String(p.url).replace(/^https?:\/\//, '').slice(0, 28) : 'no address'),
  async render(ctx) {
    void ctx.time.seconds; // live: re-render every frame
    const host = ctx.host;
    const source = urlSource(ctx.params);
    if (!source) throw new Error('Enter an address (URL).');
    if (!host.liveFrame) throw new Error('Network pictures are not available here (exports and headless runs). Record it first.');
    const maxSide = ctx.proxy < 1 ? Math.ceil(Math.max(ctx.canvas.width, ctx.canvas.height)) : 0;
    const frame = await host.liveFrame(source, maxSide, ctx.time.liveSeconds);
    if (!frame) throw new Error('Waiting for the first picture…');
    return { image: { kind: 'image', texture: frame.texture, width: frame.width, height: frame.height, unit: ctx.unitFor(frame.width, frame.height) } };
  },
});
