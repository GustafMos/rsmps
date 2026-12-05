import { defineNode } from '../../define';
import { isHome, walkCamera } from '../../lib/walk';

const NUM = { type: 'number' as const, default: 0, min: -100000, max: 100000, step: 0.01 };
const KEY = (label: string, def: string, hint?: string) => ({ type: 'string' as const, default: def, label, group: 'Keys', hint });

/**
 * Walk Controls: a camera you walk with the keyboard and mouse (or a joystick on a phone). The node itself only turns its numbers into a
 * camera (where you have walked to); the keys and the mouse live in the app's viewer, which writes those numbers like dragging a slider.
 * The spot you walked to is saved with the project and renders the same in an export.
 */
export default defineNode({
  id: 'walk-controls',
  title: 'Walk Controls',
  category: 'input',
  description: 'Walk or fly through a 3D scene. Wire its Camera output into a Gaussian Splat, Scan 3D or any 3D object, press Walking, then use W A S D and drag to look. The spot you walk to is kept.',
  guide: {
    does: 'A camera you can walk around with. It moves any 3D object it is wired to (a splat, a scan, a 3D Object) through the scene.',
    steps: [
      'Press Walk around on your splat (or wire this node\'s Camera output into any 3D node\'s Camera input).',
      'Press Walking. W A S D move, drag in the picture to look around, Q goes down, E goes up, hold Shift to run. On a phone, use the joystick and drag to look.',
      'Press Esc or Walking again to stop. The place you walked to is saved. Press Reset to go back to the start.',
    ],
    seeAlso: ['splat-3d', 'scan-3d', 'camera'],
  },
  keywords: ['walk', 'fly', 'wasd', 'first person', 'move', 'keyboard', 'explore', 'navigate', 'game controls', 'camera', 'joystick', 'look around', 'splat', 'walkthrough'],
  inputs: { camera: { type: 'camera', label: 'Camera (optional)' } },
  outputs: { camera: { type: 'camera', label: 'Camera' } },
  params: {
    mode: {
      type: 'enum',
      default: 'walk',
      label: 'Movement',
      options: [
        { value: 'walk', label: 'Walk' },
        { value: 'fly', label: 'Fly' },
      ],
      optionHints: { walk: 'W moves you forward along the ground, however you look. Q and E change your height.', fly: 'W moves you the way you are looking, up or down included.' },
    },
    speed: { type: 'number', default: 0.8, min: 0.01, max: 100, step: 0.05, label: 'Speed', hint: 'How far you move in one second, in scene units (a fitted splat is about 2 units wide). Shift runs 2.5 times faster.' },
    lookSpeed: { type: 'number', default: 0.3, min: 0.02, max: 5, step: 0.02, label: 'Look speed', hint: 'Degrees you turn for each pixel you drag.' },
    moveX: { ...NUM, label: 'Sideways', group: 'Where you are', hint: 'How far you have moved (x, y, z), set by walking. Type a number to jump somewhere. Added to the input camera\'s position.' },
    moveY: { ...NUM, label: 'Up', group: 'Where you are' },
    moveZ: { ...NUM, label: 'Forward', group: 'Where you are' },
    turn: { ...NUM, label: 'Turn', unit: 'deg' as const, group: 'Where you are', hint: 'Which way you face, in degrees from the input camera. Positive turns right.' },
    lookUp: { ...NUM, label: 'Look up', unit: 'deg' as const, max: 89, min: -89, group: 'Where you are', hint: 'Positive looks up. Held within 89 degrees so the view never flips.' },
    kForward: { ...KEY('Forward key', 'w', 'One key. The arrow keys always work too: up and down move, left and right turn.'), advanced: true },
    kBack: { ...KEY('Back key', 's'), advanced: true },
    kLeft: { ...KEY('Left key', 'a'), advanced: true },
    kRight: { ...KEY('Right key', 'd'), advanced: true },
    kUp: { ...KEY('Up key', 'e'), advanced: true },
    kDown: { ...KEY('Down key', 'q'), advanced: true },
    kRun: { ...KEY('Run key', 'shift', 'Hold this to move faster. Type shift, control or a letter.'), advanced: true },
  },
  summary: (p, wired) => {
    const moved = Math.hypot(p.moveX, p.moveY, p.moveZ);
    const home = isHome({ moveX: p.moveX, moveY: p.moveY, moveZ: p.moveZ, turn: p.turn, lookUp: p.lookUp });
    const k = [p.kForward, p.kLeft, p.kBack, p.kRight].map((x: string) => String(x).toUpperCase()).join(' ');
    const base = wired?.has('camera') ? '' : ' · built-in camera';
    return `${p.mode === 'fly' ? 'fly' : 'walk'} · ${k} · ${home ? 'at the start' : `moved ${moved.toFixed(1)} units`}${base}`;
  },
  render(ctx) {
    const p = ctx.params;
    return { camera: walkCamera(ctx.in.camera, { moveX: p.moveX, moveY: p.moveY, moveZ: p.moveZ, turn: p.turn, lookUp: p.lookUp }) };
  },
});
