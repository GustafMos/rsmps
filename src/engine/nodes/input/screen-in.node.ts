import { defineNode } from '../../define';
import { liveInputKernel } from '../../audio/live-input';
import { SCREEN_LIVE_ONLY, screenCropRect, screenSource } from '../../lib/live-source';

/**
 * Live picture of a screen, an app window, a browser tab or RSMPS itself (for picture-in-picture while streaming).
 * The user picks what to share with the button in the inspector (the browser's own picker, or RSMPS's picker in the desktop app);
 * that choice cannot be repeated by the page, so the capture is kept while the node exists and `captureId` names it.
 * `liveTick` is stamped by the player so a live picture is never served from the evaluation cache; leave it alone.
 */
export default defineNode({
  id: 'screen-in',
  title: 'Screen Capture',
  category: 'input',
  madeFor: ['live'],
  description: 'Live picture of your screen, an app window, a browser tab or RSMPS itself, for picture-in-picture while you stream. Press Choose what to capture in its settings. Needs a computer (not a phone). Live preview only: to export, record it first.',
  keywords: ['screen', 'capture', 'screen capture', 'screen share', 'share screen', 'window', 'desktop', 'monitor', 'display', 'tab', 'obs', 'stream', 'streaming', 'pip', 'picture in picture', 'record screen', 'screencast', 'live', 'game capture'],
  guide: {
    does: 'Brings a live picture of your screen, an app window or a browser tab into your project, for picture-in-picture while you stream.',
    steps: [
      'Add Screen Capture and select it. Press Choose what to capture (a big button at the top of its settings).',
      'Pick a screen, a window or a tab in the list that opens. The picture appears at once.',
      'Wire Image to an Output node (or to Merge to put it behind or beside your webcam).',
      'Want its sound too? Tick Include sound before you choose. In the browser\'s list pick a Chrome tab, or Entire screen and switch on Also share system audio (a single app window has no sound). Then wire Sound to an Output node.',
    ],
    seeAlso: ['camera-in', 'merge'],
  },
  inputs: {},
  outputs: {
    image: { type: 'image', label: 'Image' },
    audio: { type: 'audio', label: 'Sound', hint: 'Only does something when Include sound is on.' },
  },
  params: {
    sound: { type: 'bool', default: false, label: 'Include sound', hint: 'Also share the sound of the tab, window or computer. Tick this before you press Choose what to capture, then pick a Chrome tab, or Entire screen with Also share system audio switched on. A single app window has no sound; Firefox and Safari share no sound.' },
    frameRate: {
      type: 'enum',
      default: 'project',
      label: 'Frame rate',
      options: [
        { value: 'project', label: 'Match project' },
        { value: 'auto', label: 'Auto' },
        { value: '15', label: '15 fps' },
        { value: '30', label: '30 fps' },
        { value: '60', label: '60 fps' },
      ],
      hint: 'How many pictures per second to ask for. Match project asks for the project frame rate. When the picture shows RSMPS itself it never goes above the project frame rate.',
    },
    freeze: { type: 'bool', default: false, label: 'Freeze', hint: 'Hold the current picture.' },
    cursor: {
      advanced: true,
      type: 'enum',
      default: 'always',
      label: 'Mouse pointer',
      options: [
        { value: 'always', label: 'Show' },
        { value: 'never', label: 'Hide' },
      ],
      hint: 'Show or hide the mouse pointer in the picture. Some browsers decide this themselves.',
    },
    cropLeft: { advanced: true, type: 'number', default: 0, min: 0, max: 0.49, step: 0.005, label: 'Crop left', group: 'Crop', hint: 'Cut this fraction (0 to 0.49) off the left side. Crop to keep only part of the picture.' },
    cropTop: { advanced: true, type: 'number', default: 0, min: 0, max: 0.49, step: 0.005, label: 'Crop top', group: 'Crop' },
    cropRight: { advanced: true, type: 'number', default: 0, min: 0, max: 0.49, step: 0.005, label: 'Crop right', group: 'Crop' },
    cropBottom: { advanced: true, type: 'number', default: 0, min: 0, max: 0.49, step: 0.005, label: 'Crop bottom', group: 'Crop' },
    gain: { advanced: true, type: 'number', default: 0, min: -40, max: 40, step: 0.1, unit: 'db', label: 'Sound level', group: 'Sound' },
    monitor: { advanced: true, type: 'bool', default: true, label: 'Hear it', group: 'Sound', hint: 'On: the Sound output is audible. Off: it is silent. When the sound of the whole computer is shared, it also contains what RSMPS itself plays, so it echoes: share one tab\'s sound instead, or turn this off.' },
    gate: { type: 'bool', default: false, label: 'Noise gate', visibleIf: () => false },
    gateThreshold: { type: 'number', default: -50, min: -90, max: -10, step: 0.5, unit: 'db', label: 'Gate level', visibleIf: () => false },
    soundShared: { type: 'bool', default: false, label: 'Has sound', visibleIf: () => false },
    captureId: { type: 'string', default: '', label: 'Capture', visibleIf: () => false },
    sourceName: { type: 'string', default: '', label: 'What is captured', visibleIf: () => false },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
  },
  summary: (p) => {
    if (!p.captureId) return 'nothing chosen yet';
    const what = p.sourceName ? String(p.sourceName) : 'screen';
    const shown = p.freeze ? `${what} (frozen)` : what;
    return p.sound === true && p.soundShared !== true ? `${shown} · no sound` : shown;
  },
  async render(ctx) {
    void ctx.time.seconds; // live: re-render every frame
    const host = ctx.host;
    if (!host.liveFrame) throw new Error(SCREEN_LIVE_ONLY);
    const source = screenSource(ctx.params, ctx.time.fps);
    if (!source) {
      // nothing chosen yet: a dark picture, no error (the settings hold the button, the summary says what is missing)
      const width = Math.max(1, Math.round(ctx.canvas.width));
      const height = Math.max(1, Math.round(ctx.canvas.height));
      return { image: ctx.gpu.pass({ label: 'screen-none', size: { width, height, unit: ctx.unitFor(width, height) }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.04, 0.04, 0.05, 1.0); }' }) };
    }
    const maxSide = ctx.proxy < 1 ? Math.ceil(Math.max(ctx.canvas.width, ctx.canvas.height)) : 0;
    const frame = await host.liveFrame(source, maxSide, ctx.time.seconds);
    if (!frame) throw new Error('Waiting for the first picture…');
    const crop = screenCropRect(frame.width, frame.height, ctx.params);
    if (!crop.cropped) return { image: { kind: 'image', texture: frame.texture, width: frame.width, height: frame.height, unit: ctx.unitFor(frame.width, frame.height) } };
    const image = ctx.gpu.pass({
      label: 'screen-crop',
      size: { width: crop.width, height: crop.height, unit: ctx.unitFor(crop.width, crop.height) },
      textures: { src: { texture: frame.texture } },
      uniforms: { off: [crop.x / frame.width, crop.y / frame.height], span: [crop.width / frame.width, crop.height / frame.height] },
      wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smp, u.off + uv * u.span, 0.0); }',
    });
    return { image };
  },
  // the sound of the capture: same kernel as the Webcam's microphone (the host feeds it; see io/screen-audio.ts)
  audio: liveInputKernel,
});
