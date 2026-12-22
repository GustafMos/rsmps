import { defineNode } from '../../define';
import { liveInputKernel } from '../../audio/live-input';
import { liveDebug } from '../../lib/live-debug';
import { cameraRequest, liveOrientOfNode } from '../../lib/live-source';

/**
 * Live webcam. The host opens the camera lazily, shares one stream between nodes using the same device and
 * closes it when nothing has asked for a frame for a few seconds. Live only: exports and headless runs have
 * no camera, so the node reports a readable error there (the Record button in the inspector saves the picture as a clip in Media).
 * `liveTick` is stamped by the player so a live picture is never served from the evaluation cache; leave it alone.
 */
export default defineNode({
  id: 'camera-in',
  title: 'Camera In',
  category: 'input',
  madeFor: ['live'],
  description: 'Live picture from a webcam, the camera of this phone or tablet, or another capture device (not the 3D camera; see 3D Camera). Needs camera permission. Live preview only: to export, record it first.',
  guide: {
    does: 'Live picture from a webcam, the camera of this phone or tablet, or another capture device (not the 3D camera; see 3D Camera). Needs camera permission.',
    steps: [
      'Add it, then press Play (Space): the camera starts when playback starts. It needs no wires: it makes a picture by itself.',
      'Pick the device in Camera. Change Side, Resolution and Frame rate in the panel until it looks right.',
      'Its outputs are Image, Sound and Silent tap (always live): wire the ones you need into the nodes that use them.',
    ],
    seeAlso: ['phone-camera', 'ar-camera', 'phone-camera-rig'],
  },
  keywords: ['webcam', 'camera', 'live', 'video', 'phone', 'phone camera', 'back camera', 'front camera', 'selfie', 'this device', 'tablet', 'camera input', 'capture', 'usb camera'],
  inputs: {},
  outputs: {
    image: { type: 'image', label: 'Image' },
    audio: { type: 'audio', label: 'Sound' },
    tap: { type: 'audio', label: 'Silent tap (always live)' },
  },
  params: {
    device: { type: 'device', device: 'video-input', default: '', label: 'Camera', hint: 'Automatic opens the camera that Side (below) asks for. Pick a camera from the list to use exactly that one: the side is then set by the chosen camera, so Side is hidden. Two Camera In nodes that pick the same camera share one picture. Use Name this camera in Camera controls to give a camera a name you recognise.' },
    facing: {
      type: 'enum',
      default: 'auto',
      label: 'Side',
      options: [
        { value: 'auto', label: 'Any' },
        { value: 'back', label: 'Back camera' },
        { value: 'front', label: 'Front camera' },
      ],
      hint: 'On a phone or tablet: which of its own cameras to open. Used while Camera is on Automatic; a camera picked from the list sets the side by itself. The back camera is never mirrored.',
      visibleIf: (p) => !p.device,
    },
    resolution: {
      type: 'enum',
      default: 'auto',
      label: 'Resolution',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: '640x480', label: '640 × 480' },
        { value: '1280x720', label: '1280 × 720' },
        { value: '1920x1080', label: '1920 × 1080' },
      ],
      hint: 'Auto: the sharpest the camera gives, up to 1920 × 1080. Pick a smaller size if the project runs slowly.',
    },
    frameRate: {
      type: 'enum',
      default: 'auto',
      label: 'Frame rate',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: 'project', label: 'Match project' },
        { value: '24', label: '24 fps' },
        { value: '25', label: '25 fps' },
        { value: '30', label: '30 fps' },
        { value: '50', label: '50 fps' },
        { value: '60', label: '60 fps' },
      ],
      hint: 'How many pictures per second to ask the camera for. Match project asks for the project frame rate. A rate the camera cannot do is replaced by the nearest one it can; the inspector shows what it really delivers. The picture is shown at the project frame rate at most.',
    },
    clash: { advanced: true,
      type: 'enum',
      default: 'turns',
      label: 'When cameras clash',
      group: 'Two cameras',
      options: [
        { value: 'turns', label: 'Take turns' },
        { value: 'always', label: 'Always take turns' },
        { value: 'stop', label: 'Stop with a message' },
      ],
      hint: 'Many phone browsers can open only one camera at a time. Take turns: the page keeps one camera (the main one) open, and now and then closes it for a moment to take a new picture from each other camera. Every Camera In keeps showing its last picture meanwhile, and the main camera freezes for a moment during each visit. Always take turns does this even when the phone could run both. Stop with a message: the Camera In shows an error instead.',
    },
    role: { advanced: true,
      type: 'enum',
      default: 'auto',
      label: 'Role',
      group: 'Two cameras',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'main', label: 'Main camera' },
        { value: 'visited', label: 'Visited camera' },
      ],
      hint: 'Only matters when cameras take turns. The main camera stays live; a visited camera gets a new picture now and then. Automatic: the Camera In whose settings you are looking at is the main one, otherwise the one that started first. If two Webcams both say Main camera, the one that started first wins and the other says so in its settings.',
      visibleIf: (p) => p.clash !== 'stop',
    },
    every: { advanced: true,
      type: 'number',
      default: 5,
      min: 0,
      max: 120,
      step: 1,
      unit: 's',
      label: 'Refresh every',
      group: 'Two cameras',
      hint: 'How often a visited camera gets a new picture, in seconds. Each visited camera uses its own value; the main camera ignores it. 0 means only when you press Refresh now (the first picture is still taken once by itself). Each visit pauses the main camera for about a second.',
      visibleIf: (p) => p.clash !== 'stop',
    },
    settle: { advanced: true,
      type: 'number',
      default: 3,
      min: 0,
      max: 30,
      step: 1,
      label: 'Settle frames',
      group: 'Two cameras',
      hint: 'How many pictures to let go by after a visited camera opens before one is kept, so the exposure has settled and the picture is not dark. More is brighter but makes each visit longer.',
      visibleIf: (p) => p.clash !== 'stop',
    },
    mirror: { type: 'bool', default: true, label: 'Mirror', hint: 'Flip horizontally, like a mirror (natural for a front camera).' },
    freeze: { type: 'bool', default: false, label: 'Freeze', hint: 'Hold the current frame.' },
    zoom: { type: 'number', default: 1, min: 0.5, max: 30, step: 0.01, label: 'Zoom', group: 'Camera controls', hint: 'Uses the zoom of the camera itself when it has one (see Camera controls below for its range), otherwise the picture is cropped and enlarged about the centre. Never below 1x on a camera without zoom.' },
    exposureComp: { type: 'number', default: 0, min: -8, max: 8, step: 0.1, label: 'Exposure comp.', group: 'Camera controls', hint: 'Make the picture brighter or darker, in stops. Only for cameras that offer it; limited to the range of the camera.' },
    focusDistance: { advanced: true, type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Focus distance', group: 'Camera controls', hint: '0 is nearest, 1 is farthest. Used only while Focus is set to Manual in Camera controls below.' },
    colorTemp: { advanced: true, type: 'number', default: 5000, min: 2000, max: 10000, step: 50, label: 'Colour temperature', group: 'Camera controls', hint: 'In kelvin: low is warm, high is cool. Used only while White balance is set to Manual in Camera controls below.' },
    cameraExtra: { advanced: true, type: 'string', default: '', label: 'Camera extras', visibleIf: () => false },
    micDevice: { advanced: true, type: 'device', device: 'audio-input', default: '', label: 'Microphone', group: 'Sound', hint: 'The microphone for this camera\'s sound. It is opened (and asked permission for) only once one of the sound outputs is wired.' },
    gain: { advanced: true, type: 'number', default: 0, min: -40, max: 40, step: 0.1, unit: 'db', label: 'Input gain', group: 'Sound' },
    monitor: { advanced: true, type: 'bool', default: false, label: 'Hear it', group: 'Sound', hint: 'Play the camera\'s microphone on your speakers too. Off: it still goes through your effects to the Audio Output, the stream and recordings, you just don\'t hear it (no echo).' },
    gate: { advanced: true, type: 'bool', default: false, label: 'Noise gate', group: 'Sound' },
    gateThreshold: { advanced: true, type: 'number', default: -50, min: -90, max: -10, step: 0.5, unit: 'db', label: 'Gate level', group: 'Sound', visibleIf: (p) => !!p.gate },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
  },
  summary: (p) => {
    if (p.freeze) return 'frozen';
    const side = p.device ? 'camera' : p.facing === 'back' ? 'back' : p.facing === 'front' ? 'front' : 'automatic';
    const z = Number(p.zoom ?? 1);
    return `${side} · ${Number.isFinite(z) ? Math.round(z * 100) / 100 : 1}x`;
  },
  async render(ctx) {
    void ctx.time.seconds; // live: re-render every frame
    const host = ctx.host;
    if (!host.liveFrame) throw new Error('A live camera is not available here (exports and headless runs cannot use one). Record it first.');
    const source = cameraRequest(ctx.params, ctx.time.fps);
    const nothing = (label: string) => {
      const width = Math.max(1, Math.round(ctx.canvas.width));
      const height = Math.max(1, Math.round(ctx.canvas.height));
      return { image: ctx.gpu.pass({ label, size: { width, height, unit: ctx.unitFor(width, height) }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' }) };
    };
    // the AR view owns the camera: nothing here, so what is merged over it shows over the phone's own camera picture
    if (host.liveBlocked?.(source)) return nothing('camera-blocked');
    const maxSide = ctx.proxy < 1 ? Math.ceil(Math.max(ctx.canvas.width, ctx.canvas.height)) : 0;
    const frame = await host.liveFrame(source, maxSide, ctx.time.liveSeconds);
    if (!frame) {
      // two cameras take turns and this one has not had its first visit yet: nothing to show, but not an error
      if (host.liveWaiting?.(source)) return nothing('camera-waiting');
      throw new Error('Waiting for the camera…');
    }
    const unit = ctx.unitFor(frame.width, frame.height);
    const mirror = liveOrientOfNode('camera-in', ctx.params).mirror;
    // a camera without a zoom of its own: crop and enlarge about the centre (never below 1x)
    const zoom = frame.nativeZoom ? 1 : Math.max(1, Number(ctx.params.zoom ?? 1) || 1);
    if (!mirror && zoom <= 1 && !liveDebug.copy) return { image: { kind: 'image', texture: frame.texture, width: frame.width, height: frame.height, unit } };
    const image = ctx.gpu.pass({
      label: 'camera-mirror',
      size: { width: frame.width, height: frame.height, unit },
      textures: { src: { texture: frame.texture } },
      uniforms: { zoom },
      wgsl: zoom > 1 || !mirror
        ? 'fn fx(uv: vec2f, px: vec2f) -> vec4f { var o = (uv - vec2f(0.5)) / u.zoom + vec2f(0.5); ' + (mirror ? 'o.x = 1.0 - o.x; ' : '') + 'return textureSampleLevel(src, smp, o, 0.0); }'
        : 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return textureSampleLevel(src, smpNearest, vec2f(1.0 - uv.x, uv.y), 0.0); }',
    });
    return { image };
  },
  // the microphone: same kernel as the Microphone node (the host feeds it; see reconcileMics in audio/engine.ts)
  audio: liveInputKernel,
});
