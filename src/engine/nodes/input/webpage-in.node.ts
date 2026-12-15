import { defineNode } from '../../define';
import { liveInputKernel } from '../../audio/live-input';
import { WEBPAGE_LIVE_ONLY, webpageAddress, webpageShort, webpageSource } from '../../lib/live-source';

/**
 * A live web page as a picture, with its sound: stream alert overlays, chat boxes, clocks, any page that animates.
 * The desktop app draws the page in a hidden browser window (a normal web page cannot draw another site), keeps the transparent
 * background transparent, and the picture goes on the graph like any other. The page's sound arrives on the Sound output.
 * `liveTick` is stamped by the player so a live picture is never served from the evaluation cache; leave it alone.
 */
export default defineNode({
  id: 'webpage-in',
  title: 'Web Page',
  category: 'input',
  madeFor: ['live'],
  description: 'Shows a web page as a live picture with its sound: a stream alert overlay, a chat box, a clock, any page that moves. A page with a see-through background stays see-through, so you can put it over your camera. Desktop app only. Live preview only.',
  keywords: ['web page', 'webpage', 'website', 'browser', 'browser source', 'overlay', 'alert', 'alerts', 'stream alerts', 'stream overlay', 'widget', 'chat', 'donation', 'tip', 'ko-fi', 'kofi', 'streamlabs', 'streamelements', 'obs', 'stream', 'streaming', 'html', 'url', 'transparent', 'live'],
  guide: {
    does: 'Shows a web page as a live picture, with its sound. Made for stream alert overlays: the page stays see-through, so you can lay it over your camera.',
    steps: [
      'Add Web Page and paste the overlay link into URL. The page appears right away (desktop app only).',
      'Wire Image to a Merge, with your camera below and Web Page on top. A see-through page lets the camera show through.',
      'Wire Sound to an Audio Output node, so the alert sounds go to your stream. The page makes no sound on the computer outside RSMPS.',
      'Stuck or blank? Press Reload page. To try an alert, use the "send test alert" button on the site that made the overlay.',
    ],
    seeAlso: ['merge', 'camera-in', 'screen-in'],
  },
  inputs: {},
  outputs: {
    image: { type: 'image', label: 'Image' },
    audio: { type: 'audio', label: 'Sound', hint: 'The sound the page makes, for example alert sounds. Wire it to an Output node.' },
  },
  params: {
    url: { type: 'string', remote: true, default: '', label: 'URL', hint: 'The address of the page, for example your alert overlay link. http:// or https://' },
    size: {
      type: 'enum',
      default: 'project',
      label: 'Size',
      options: [
        { value: 'project', label: 'Match project' },
        { value: '1280x720', label: '1280 x 720' },
        { value: '1920x1080', label: '1920 x 1080' },
        { value: 'custom', label: 'Custom' },
      ],
      hint: 'How big the page is drawn, like the size of a browser tab. Match project uses the picture size of your project.',
    },
    frameRate: {
      type: 'enum',
      default: '30',
      label: 'Frame rate',
      options: [
        { value: '15', label: '15 fps' },
        { value: '30', label: '30 fps' },
        { value: '60', label: '60 fps' },
      ],
      hint: 'How many pictures per second to take of the page. Lower is lighter on the computer.',
    },
    freeze: { type: 'bool', default: false, label: 'Freeze', hint: 'Hold the current picture.' },
    css: { advanced: true, type: 'string', remote: true, default: '', label: 'Custom CSS', group: 'Page', hint: 'Extra style rules added to the page every time it loads, for example "body { zoom: 1.2 }". Leave empty for none.' },
    zoom: { advanced: true, type: 'number', default: 1, min: 0.25, max: 5, step: 0.05, label: 'Zoom', group: 'Page', hint: 'Make the page bigger or smaller, like zooming a browser tab.' },
    transparent: { advanced: true, type: 'bool', default: true, label: 'Transparent', group: 'Page', hint: 'On: parts of the page without a background are see-through. Off: they are white.' },
    width: { advanced: true, type: 'number', default: 1280, min: 16, max: 3840, step: 1, label: 'Custom width', group: 'Page', hint: 'Used when Size is Custom.', visibleIf: (p) => p.size === 'custom' },
    height: { advanced: true, type: 'number', default: 720, min: 16, max: 2160, step: 1, label: 'Custom height', group: 'Page', hint: 'Used when Size is Custom.', visibleIf: (p) => p.size === 'custom' },
    gain: { advanced: true, type: 'number', default: 0, min: -40, max: 40, step: 0.1, unit: 'db', label: 'Sound level', group: 'Sound' },
    monitor: { advanced: true, type: 'bool', default: true, label: 'Hear it', group: 'Sound', hint: 'On: the Sound output is audible. Off: it is silent.' },
    gate: { type: 'bool', default: false, label: 'Noise gate', visibleIf: () => false },
    gateThreshold: { type: 'number', default: -50, min: -90, max: -10, step: 0.5, unit: 'db', label: 'Gate level', visibleIf: () => false },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
  },
  summary: (p) => {
    const url = webpageAddress(p);
    if (!url) return String(p.url ?? '').trim() ? 'not a web address' : 'no address';
    const text = webpageShort(url);
    return p.freeze ? `${text} (frozen)` : text;
  },
  async render(ctx) {
    void ctx.time.seconds; // live: re-render every frame
    const host = ctx.host;
    const width = Math.max(1, Math.round(ctx.canvas.width));
    const height = Math.max(1, Math.round(ctx.canvas.height));
    // Match project = the project's real size, not the smaller preview: the page must lay itself out the same in the preview and the export
    const unit = ctx.canvas.unit > 0 ? ctx.canvas.unit : 1;
    const project = { width: Math.round(width / unit), height: Math.round(height / unit) };
    const clear = () => ({ image: ctx.gpu.pass({ label: 'webpage-clear', size: { width, height, unit: ctx.unitFor(width, height) }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' }) });
    const source = webpageSource(ctx.nodeId, ctx.params, project);
    // no address yet: a see-through picture, no error (the summary says what is missing)
    if (!source) {
      if (String(ctx.params.url ?? '').trim()) throw new Error('That is not a web address. It must start with http:// or https://');
      return clear();
    }
    if (!host.liveFrame) throw new Error(WEBPAGE_LIVE_ONLY);
    const frame = await host.liveFrame(source, 0, ctx.time.seconds);
    if (!frame) return clear(); // the first picture is on its way
    return { image: { kind: 'image', texture: frame.texture, width: frame.width, height: frame.height, unit: ctx.unitFor(frame.width, frame.height) } };
  },
  // the sound of the page: same kernel as the Webcam's microphone (the host feeds it; see io/webpage.ts)
  audio: liveInputKernel,
});
