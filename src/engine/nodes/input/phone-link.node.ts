import { defineNode } from '../../define';
import { liveInputKernel } from '../../audio/live-input';
import { phonePicture } from '../../lib/phone-picture';
import { applyRig, defaultRigCamera } from '../../lib/motion-rig';
import { SENSORS_FROM_OPTIONS, motionReader, motionSession } from '../../lib/motion-source';
import { isTake, neutralFrame } from '../../lib/motion-take';
import { NO_SMOOTH, MOTION_OUTPUTS, MOTION_VECTOR_OUTPUTS, shapeOutputs, type ShapeParams } from './phone-motion.node';

/**
 * Phone Link: ONE node, ONE QR code and ONE connection for everything a phone gives: its camera picture, its movement (orientation,
 * position, touch pad, shake...), its microphone, and a ready 3D camera that follows the phone. It replaces Phone Camera, Phone Motion
 * and Phone 3D Camera Rig, which each needed their own code and could not share a phone.
 *
 * The phone page (src/phone/main.ts, opened with `&link=1`) asks for camera and motion permission together and sends the picture
 * (WebRTC, or JPEG frames) and the sensor frames over the same pairing WebSocket. On this side the picture is read through
 * `Host.liveFrame` (kind 'phone') and the movement through the signal bridge (`phone.<token>`), both keyed by the same `session`.
 *
 * Only Image and Camera are on the node's face. Every other value (the Phone Motion channels, the sound) is an output that appears
 * when wired or when "Advanced outputs" is on. Outputs are optional: the picture and the movement are only read while something is wired
 * to them, so a node used only for its Camera never decodes video and one used only for its picture never reads sensors.
 * `liveTick` is stamped by the player so a live node is never served from the cache. Leave `session` and `liveTick` alone.
 */

const adv = (p: Record<string, unknown>): boolean => p.advOut === true;

/** The tap of a phone touch pad is a number called `tap` in Phone Motion; here that name belongs to the sound, so it is `padTap`. */
const { tap: padTapOut, ...MOTION_NUMBERS } = MOTION_OUTPUTS;

const withAdv = <T extends Record<string, object>>(o: T): { [K in keyof T]: T[K] & { visibleIf: typeof adv } } =>
  Object.fromEntries(Object.entries(o).map(([k, v]) => [k, { ...v, visibleIf: adv }])) as never;

const OUTPUTS = {
  image: { type: 'image', label: 'Image', hint: 'The phone\'s camera picture.' },
  camera: { type: 'camera', label: 'Camera', hint: 'A 3D camera that follows the phone. Wire it into the Camera socket of a 3D node.' },
  ...withAdv(MOTION_NUMBERS),
  padTap: { ...padTapOut, label: 'Pad tap (1 for a moment)', visibleIf: adv },
  ...withAdv(MOTION_VECTOR_OUTPUTS),
  audio: { type: 'audio', label: 'Sound', hint: 'The phone\'s microphone. On your speakers only with "Hear the phone" on; always in the stream and recordings.', visibleIf: adv },
  tap: { type: 'audio', label: 'Silent tap (always live)', hint: 'The phone\'s microphone, not played to the speakers: for Audio to MIDI, Envelope Follower or a Timeline.', visibleIf: adv },
} as const;

/** Every output that is read from the phone's movement (all but the picture and the sound). */
const MOTION_PORTS = ['camera', ...Object.keys(MOTION_NUMBERS), 'padTap', ...Object.keys(MOTION_VECTOR_OUTPUTS)];

/** The phone's movement as it is: no gain, no inversion, no limit (the Phone Motion node has those; here the numbers are plain). */
const PLAIN_SHAPE = { gainX: 1, gainY: 1, gainZ: 1, invertX: false, invertY: false, invertZ: false, deadzone: 0, limit: 0, tiltRange: 45, shakeGain: 1 } as const;

const NEUTRAL = neutralFrame();

const NOT_LINKED = 'Not linked to a phone yet. Select this node, scan the QR code with your phone, open the link and press Start.';

export default defineNode({
  id: 'phone-link',
  title: 'Phone Link',
  category: 'input',
  requires: ['local-server'],
  description:
    'Use your phone as a camera and a controller at once. One QR code links it: its camera picture comes out of Image, and a ready 3D camera that follows how you move the phone comes out of Camera. Needs the app started with "npm run dev:lan" (or the desktop app) and both devices on the same Wi-Fi.',
  keywords: ['phone', 'mobile', 'camera', 'qr', 'live', 'webcam', 'stream', 'link', 'gyro', 'gyroscope', 'tilt', 'sensor', 'orientation', 'motion', 'look around', 'orbit', '3d camera', 'vr', 'window', 'first person', 'controller', 'touch', 'shake', 'ar', 'microphone', 'sound', 'phone camera', 'phone motion', 'camera rig'],
  guide: {
    does: 'Links your phone to this computer with one QR code and brings in what the phone sees (Image) and how you move it (Camera).',
    steps: [
      'Select this node and scan the QR code in the inspector with your phone. Allow the page to open (it warns that the connection is not private: it is your own computer).',
      'On the phone press Start and allow the camera and motion. The line on the node says "Picture + movement" when both arrive.',
      'Wire Image into any effect, or Camera into the Camera socket of a 3D node: moving the phone now moves the view. Press Recenter in the inspector to set straight ahead.',
    ],
    seeAlso: ['object-3d', 'world-ar', 'camera'],
  },
  inputs: {
    base: { type: 'camera', label: 'Base camera (optional)', hint: 'Start from this camera (its field of view and distance) instead of the default one.', visibleIf: adv },
  },
  outputs: OUTPUTS,
  optionalOutputs: ['image', ...MOTION_PORTS],
  previewOutput: 'image',
  defaultPins: ['cameraMode'],
  params: {
    session: { type: 'string', default: '', label: 'Session', visibleIf: () => false },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    take: { type: 'json', default: null, label: 'Recorded take', visibleIf: () => false },
    cameraMode: {
      type: 'enum',
      default: 'look',
      label: 'Camera style',
      hint: 'Look around in place: the camera turns its head where it stands, like a window you look through. Swing round the object: the phone moves the camera round the thing it looks at.',
      options: [
        { value: 'look', label: 'Look around' },
        { value: 'orbit', label: 'Swing round' },
      ],
    },
    lockRoll: { type: 'bool', default: false, label: 'Keep horizon level', hint: 'Ignore the phone\'s sideways tilt: the horizon stays level.', group: 'Camera' },
    moveScale: { type: 'number', default: 1, min: -1000, max: 1000, step: 0.05, label: 'Units per meter', hint: 'How far the camera moves in the scene when the phone moves one meter (needs a phone that tracks position, or two fingers on the phone\'s touch pad). 0 keeps the camera in place.', group: 'Camera' },
    heightOffset: { type: 'number', default: 0, min: -1000, max: 1000, step: 0.05, label: 'Height offset', hint: 'Raises or lowers the camera.', group: 'Camera' },
    mode: {
      type: 'enum',
      default: 'relative',
      label: 'Angles',
      hint: 'Relative: the pose you recentered at is 0. Absolute: referenced to north by the compass (needs Android Chrome, or iPhone with the compass); falls back to relative when the phone has none.',
      group: 'Camera',
      options: [
        { value: 'relative', label: 'Relative to Recenter' },
        { value: 'absolute', label: 'Absolute' },
      ],
    },
    smoothing: { type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, label: 'Smoothing', hint: 'Live only. 0 = raw sensor; higher removes shake with a little lag.', group: 'Camera' },
    mirror: { type: 'bool', default: false, label: 'Mirror', hint: 'Flip the picture horizontally.', group: 'Picture' },
    rotate: {
      type: 'enum',
      default: 'auto',
      label: 'Rotate',
      hint: 'Auto uses the picture as the phone sends it (phones usually report their orientation).',
      group: 'Picture',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: '0', label: '0°' },
        { value: '90', label: '90° clockwise' },
        { value: '180', label: '180°' },
        { value: '270', label: '270° clockwise' },
      ],
    },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', hint: 'Shows every movement value (yaw, pitch, roll, position, shake, touch pad...) and the sound as sockets on the node. You never need them for Image and Camera.', group: 'Advanced' },
    device: {
      type: 'enum',
      default: 'linked',
      label: 'Sensors from',
      hint: 'Linked phone: the phone you link with the QR code. This device: the motion sensors of the phone or tablet this app is running on (no QR code, no picture).',
      group: 'Advanced',
      options: [...SENSORS_FROM_OPTIONS],
      visibleIf: (p) => adv(p) || p.device === 'this',
    },
    gain: { advanced: true, type: 'number', default: 0, min: -40, max: 40, step: 0.1, unit: 'db', label: 'Input gain', group: 'Sound', visibleIf: adv },
    monitor: { advanced: true, type: 'bool', default: false, label: 'Hear the phone', group: 'Sound', hint: 'Play the phone\'s sound on your speakers too. Off: it still goes to the Audio Output, the stream and recordings, you just don\'t hear it (a phone near the speakers feeds back).', visibleIf: adv },
    gate: { advanced: true, type: 'bool', default: false, label: 'Noise gate', group: 'Sound', visibleIf: adv },
    gateThreshold: { advanced: true, type: 'number', default: -50, min: -90, max: -10, step: 0.5, unit: 'db', label: 'Gate level', group: 'Sound', visibleIf: (p) => adv(p) && !!p.gate },
    latencyMs: { advanced: true, type: 'number', default: 150, min: 0, max: 1000, step: 1, label: 'Link delay ms', group: 'Sound', hint: 'How late the phone sound arrives (Wi-Fi + WebRTC, typically 100-300 ms). A Timeline recording this sound moves the take earlier by this much so it lines up.', visibleIf: adv },
    source: { advanced: true,
      type: 'enum',
      default: 'live',
      label: 'Movement source',
      hint: 'Live reads the phone. Recorded plays the movement take you recorded: no phone needed, and exports reproduce it exactly.',
      group: 'Recording',
      options: [
        { value: 'live', label: 'Live' },
        { value: 'recorded', label: 'Recorded take' },
      ],
      visibleIf: (p) => !!p.take,
    },
    recLoop: { advanced: true, type: 'bool', default: false, label: 'Loop take', hint: 'The take repeats; smoothing wraps around the seam.', group: 'Recording', visibleIf: (p) => adv(p) || !!p.take },
    recBlend: { advanced: true, type: 'number', default: 12, min: 0, max: 120, step: 1, integer: true, label: 'Loop blend', hint: 'Fades the last frames into the first so the loop has no jump. Shortens the take by this much.', group: 'Recording', visibleIf: (p) => !!p.recLoop && (adv(p) || !!p.take) },
    takeSmoothing: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Take smoothing', hint: 'Smooths the recorded take (zero lag). 0 = as recorded.', group: 'Recording', visibleIf: (p) => !!p.take },
    keepFast: { advanced: true, type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Keep fast moves', hint: 'Smooth small jitter more than large deliberate motion.', group: 'Recording', visibleIf: (p) => !!p.take },
    loopTake: { advanced: true, type: 'bool', default: false, label: 'Repeat the take', hint: 'Play the take again from the start when it ends (otherwise it holds its last pose).', group: 'Recording', visibleIf: (p) => !!p.take },
  },
  summary: (p) => {
    const style = p.cameraMode === 'orbit' ? 'swing round' : 'look around';
    if (p.device === 'this') return `this device · ${style}`;
    return p.session ? `linked · ${style}` : 'not linked: select and scan the code';
  },
  async render(ctx) {
    const p = ctx.params;
    const out: Record<string, unknown> = {};
    // A node that was just added has no phone yet: that is not a failure. It shows a blank picture and a camera standing still (the node
    // says "Not linked: scan the code") instead of a red error. Exports and headless runs still say plainly that there is no phone.
    const exporting = !ctx.host.signal || ctx.host.signal(`phone.${motionSession(p)}`, 'export', ctx.time.seconds) === 1;
    const waiting = !p.session && p.device !== 'this' && !isTake(p.take) && !exporting;
    if (ctx.wants('image')) {
      const blank = () => {
        const width = Math.max(1, Math.round(ctx.canvas.width));
        const height = Math.max(1, Math.round(ctx.canvas.height));
        return ctx.gpu.pass({ label: 'phone-link-waiting', size: { width, height, unit: ctx.unitFor(width, height) }, wgsl: 'fn fx(uv: vec2f, px: vec2f) -> vec4f { return vec4f(0.0); }' });
      };
      if (waiting) out.image = blank();
      else {
        try {
          out.image = await phonePicture(ctx, p);
        } catch (err) {
          // the phone is not there yet (code not scanned, page not started, first frame on the way): blank, and the node says why
          if (!/^Waiting for the phone/.test(err instanceof Error ? err.message : '')) throw err;
          out.image = blank();
        }
      }
    }
    if (MOTION_PORTS.some((k) => ctx.wants(k))) {
      void ctx.time.seconds; // live: re-render every frame
      const read = waiting ? (n: string) => NEUTRAL[n] ?? 0 : motionReader(p, ctx.host, ctx.time.seconds, 'Phone Link', NO_SMOOTH, NOT_LINKED);
      const o = shapeOutputs(read, { ...PLAIN_SHAPE, mode: p.mode, deadzone: 0 } as ShapeParams);
      const camera = applyRig(ctx.in.base ?? defaultRigCamera(), o.yaw, o.pitch, o.roll, [o.posX, o.posY, o.posZ], {
        orbit: p.cameraMode === 'orbit',
        lockRoll: p.lockRoll,
        heightOffset: p.heightOffset,
        moveScale: p.moveScale,
      });
      const { tap, ...numbers } = o;
      Object.assign(out, numbers, { padTap: tap, camera, rotation: [o.objX, o.objY, o.objZ], rate: [o.rateX, o.rateY, o.rateZ], acceleration: [o.accX, o.accY, o.accZ], position: [o.posX, o.posY, o.posZ] });
    }
    return out as never;
  },
  // The phone's microphone (routed in by the app through AudioEngine.setLiveStream, see io/phone-audio.ts). Live only: silent in exports.
  audio: liveInputKernel,
});
