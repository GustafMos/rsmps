import { defineNode } from '../../define';

/**
 * Controller: what the player presses while a game plays, as numbers.
 *
 * Contract with the Game page (src/io, src/ui): the host answers `host.signal('game.controls', name, seconds)` for these names, and 0 for
 * every name while the game is not playing (or when the host has no such signal):
 *   steer   -1 (left) .. 1 (right)       arrow keys / A D / gamepad stick / on-screen stick
 *   gas     -1 (reverse, brake) .. 1     arrow keys / W S / gamepad triggers / on-screen stick
 *   stickX  -1 .. 1, stickY -1 .. 1      a free stick (stickY up is positive)
 *   a, b, c 0 or 1                       three buttons (space / shift / Z, gamepad A / B / X, on-screen buttons)
 * The node is live (hidden `liveTick` param, see io/live-stamp.ts), so it reads again on every frame.
 */
const advOut = (p: Record<string, unknown>): boolean => p.advOut === true;

export default defineNode({
  id: 'game-controller',
  title: 'Controller',
  category: 'game',
  madeFor: ['game'],
  description:
    'What the player presses, as numbers. Arrow keys or W A S D steer and speed up, a gamepad works too, and on a phone an on-screen stick and buttons appear while the game plays. All numbers are 0 when the game is not playing.',
  guide: {
    does: 'Turns the keys, gamepad or on-screen stick into numbers you can wire into anything: steering, speed, jumping.',
    steps: [
      'Wire Steer and Gas into a Drive node (or any number setting).',
      'Open the Game page and press Play.',
      'Use the arrow keys or W A S D, a gamepad, or the on-screen stick on a phone. Turn on Advanced outputs for a free stick and three buttons.',
    ],
    seeAlso: ['drive', 'walk-controls'],
  },
  keywords: ['game', 'controller', 'gamepad', 'joystick', 'keyboard', 'steer', 'gas', 'buttons', 'input', 'play', 'wasd', 'arrows', 'touch'],
  inputs: {},
  outputs: {
    steer: { type: 'number', label: 'Steer', hint: 'Left is -1, right is 1.' },
    gas: { type: 'number', label: 'Gas', hint: 'Forward is 1, brake or reverse is -1.' },
    stick: { type: 'vector', label: 'Stick', hint: 'A free stick: x is left to right, y is down to up, z is 0.', visibleIf: advOut },
    a: { type: 'number', label: 'Button A', hint: '1 while pressed (space bar).', visibleIf: advOut },
    b: { type: 'number', label: 'Button B', hint: '1 while pressed (shift).', visibleIf: advOut },
    c: { type: 'number', label: 'Button C', hint: '1 while pressed (Z key, gamepad X).', visibleIf: advOut },
  },
  params: {
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows the free Stick and the three buttons A, B and C.' },
  },
  summary: (p) => `arrows or W A S D, gamepad, on-screen stick on a phone${p.advOut ? ' · with stick and buttons' : ''}`,
  render(ctx) {
    const read = (name: string): number => {
      const v = ctx.host.signal?.('game.controls', name, ctx.time.seconds) ?? 0;
      return Number.isFinite(v) ? v : 0;
    };
    return {
      steer: read('steer'),
      gas: read('gas'),
      stick: [read('stickX'), read('stickY'), 0],
      a: read('a'),
      b: read('b'),
      c: read('c'),
    };
  },
});
