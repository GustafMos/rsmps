import { defineNode } from '../../define';
import { liveInputKernel } from '../../audio/live-input';
import { phonePicture } from '../../lib/phone-picture';

/**
 * A phone's camera, streamed to this computer through the QR-code phone link (needs the dev server in LAN mode:
 * `npm run dev:lan`, see docs/LIVE_INPUT.md). `session` is the pairing token the app fills in when you scan the code;
 * `liveTick` is stamped by the player so the live picture is never served from the evaluation cache. Leave both alone.
 * Live preview only: the Record button in the inspector saves the picture as a clip in Media, which exports.
 *
 * Replaced by Phone Link (picture, movement and sound over one QR code): hidden from the add menu, still works in saved projects.
 */
export default defineNode({
  id: 'phone-camera',
  title: 'Phone Camera',
  category: 'input',
  requires: ['local-server'],
  hidden: true,
  description: 'Replaced by Phone Link, which carries the picture, the movement and the sound over one QR code. This old node still works in saved projects. Needs the app started with "npm run dev:lan" and both devices on the same Wi-Fi.',
  guide: {
    does: 'Replaced by Phone Link, which carries the picture, the movement and the sound over one QR code. This old node still works in saved projects.',
    steps: [
      'Add it. It needs no wires: it makes a picture by itself.',
      'Change Session, Mirror and Freeze in the panel until it looks right. Mirror: Flip horizontally.',
      'Its outputs are Image, Sound and Silent tap (always live): wire the ones you need into the nodes that use them.',
    ],
    seeAlso: ['camera-in', 'ar-camera', 'phone-camera-rig'],
  },
  keywords: ['phone', 'mobile', 'camera', 'qr', 'live', 'webcam', 'stream'],
  inputs: {},
  outputs: {
    image: { type: 'image', label: 'Image' },
    audio: { type: 'audio', label: 'Sound' },
    tap: { type: 'audio', label: 'Silent tap (always live)' },
  },
  params: {
    session: { type: 'string', default: '', label: 'Session', visibleIf: () => false },
    mirror: { type: 'bool', default: false, label: 'Mirror', hint: 'Flip horizontally.' },
    freeze: { type: 'bool', default: false, label: 'Freeze', hint: 'Hold the current frame.' },
    rotate: {
      type: 'enum',
      default: 'auto',
      label: 'Rotate',
      hint: 'Auto uses the picture as the phone sends it (phones usually report their orientation).',
      options: [
        { value: 'auto', label: 'Auto' },
        { value: '0', label: '0°' },
        { value: '90', label: '90° clockwise' },
        { value: '180', label: '180°' },
        { value: '270', label: '270° clockwise' },
      ],
    },
    gain: { type: 'number', default: 0, min: -40, max: 40, step: 0.1, unit: 'db', label: 'Input gain', group: 'Sound' },
    monitor: { type: 'bool', default: false, label: 'Hear the phone', group: 'Sound', hint: 'Play the phone\'s sound on your speakers too. Off: it still goes to the Audio Output, the stream and recordings, you just don\'t hear it (a phone near the speakers feeds back).' },
    gate: { type: 'bool', default: false, label: 'Noise gate', group: 'Sound' },
    gateThreshold: { type: 'number', default: -50, min: -90, max: -10, step: 0.5, unit: 'db', label: 'Gate level', group: 'Sound', visibleIf: (p) => !!p.gate },
    latencyMs: { type: 'number', default: 150, min: 0, max: 1000, step: 1, label: 'Link delay ms', group: 'Sound', hint: 'How late the phone sound arrives (WiFi + WebRTC, typically 100-300 ms). A Timeline recording this sound moves the take earlier by this much so it lines up.' },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
  },
  summary: (p) => (p.session ? 'linked' : 'not linked'),
  async render(ctx) {
    return { image: await phonePicture(ctx, ctx.params) };
  },
  // The phone's microphone (set up by the app through AudioEngine.setLiveStream). Live only: silent in exports.
  audio: liveInputKernel,
});
