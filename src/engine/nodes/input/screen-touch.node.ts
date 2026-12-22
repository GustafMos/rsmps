import { defineNode } from '../../define';
import { IDENTITY_FRAME, readAspect, wallFrame, wallToFrame, type WallFrame } from '../../lib/wall-layout';
import type { ImageValue, PointsValue } from '../../types';

/**
 * Screen Touch: fingers on the screens of a Screen Wall, as numbers and points, in the coordinates of the picture wired into that wall.
 * A device input like Phone Motion: it changes no other node and reads one wall room, live (hidden `liveTick`, see io/live-stamp.ts).
 *
 * Contract with the app (src/io/wall-touch.ts, answered through `Host.signal('wall.<room>', name)`): `live` 1 while the room is open here,
 * `count`, `touching`, `x` / `y` (the finger that went down last; when it lifts the newest of those still down takes over; with none down,
 * where it last was), `tap` (1 for a moment), `x.i` `y.i` `id.i` `screen.i` `age.i` for
 * finger i (oldest first), and `fit`, `pw`, `ph` (how the picture lies on the wall: 0 fill / 1 stretch, the wall picture's pixels). x / y are
 * WALL space (0..1 of the wall picture, y down). The step from wall space to the picture wired into the Screen Wall (`wallFrame`: Fill cuts it
 * to the wall's shape, Stretch squeezes it) needs that picture's size, which the node has on its Picture wire; without one, wall space is
 * used as it is (right for Stretch, and for a picture of the wall's own shape).
 * An export has no fingers: `export` answers 1 then and every output is neutral.
 */
const MAX_FINGERS = 10;
/** The Touches points lie like a picture turned into points does: 4 scene units wide, centred on the origin, y up (see PointsValue). */
const POINTS_WIDTH = 4;

const advOut = (p: Record<string, unknown>): boolean => p.advOut === true;

interface Reading { live: boolean; fingers: { x: number; y: number; id: number; screen: number; age: number }[]; x: number; y: number; tap: number; frame: WallFrame; aspect: number }

const NONE: Reading = { live: false, fingers: [], x: 0.5, y: 0.5, tap: 0, frame: IDENTITY_FRAME, aspect: 16 / 9 };

export default defineNode({
  id: 'screen-touch',
  title: 'Screen Touch',
  category: 'input',
  description:
    'Where fingers touch the screens of a Screen Wall (phones, tablets, monitors), as positions on the wall\'s picture. Wire Position into a shape and it follows the finger across every screen. Several fingers and several screens work at once.',
  keywords: ['touch', 'tap', 'finger', 'phones', 'table', 'tabletop', 'multi touch', 'multitouch', 'touch wall', 'interactive', 'touchscreen', 'pointer', 'screens', 'cursor', 'press', 'pen', 'tablet'],
  guide: {
    does: 'Tells you where fingers touch the screens of a Screen Wall, so a picture can follow a finger or react to a tap, even from one phone to the next.',
    steps: [
      'Make a Screen Wall with a picture wired in and join your screens to it. Or open the Screen Wall panel and press Add touch input: it builds this whole chain with a ring that follows your finger.',
      'In this node\'s panel, pick the Screen Wall to listen to (it picks itself when the project has only one).',
      'Touch any screen. Wire Position into the Position of a Shape or any 2D position, Touching into anything that should act while a finger is down, and Tap into anything that should happen on a quick tap.',
      'Wire the same picture that goes into the Screen Wall into Picture, so positions line up with it even when the wall has a different shape than the picture.',
    ],
    seeAlso: ['screen-wall', 'phone-link', 'shape'],
  },
  inputs: {
    picture: { type: 'image', label: 'Picture', hint: 'The picture you wire into the Screen Wall. Wire the same one here so positions line up with it exactly. Only its size is used.' },
  },
  outputs: {
    position: { type: 'vector', label: 'Position', hint: 'Where the newest finger is (or last was), as x, y on the picture: 0 to 1 from the left and from the top. Wire it into a Shape\'s Position and the shape sits under the finger.' },
    touching: { type: 'number', label: 'Touching', hint: '1 while a finger is down on any screen, else 0.' },
    tap: { type: 'number', label: 'Tap (1 for a moment)', hint: '1 for a moment after a quick tap that did not drag.' },
    touches: { type: 'points', label: 'Touches', hint: 'Every finger as a point, with its number (id), the screen it is on (screen) and how long it has been down (age, seconds). Wire it into Draw Points or Copies on Points.', visibleIf: advOut },
    count: { type: 'number', label: 'Finger count', hint: 'How many fingers are down on all the screens together.', visibleIf: advOut },
  },
  params: {
    room: { type: 'string', default: '', label: 'Screen Wall room', visibleIf: () => false },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
    advOut: { type: 'bool', default: false, label: 'Advanced outputs', group: 'Advanced', hint: 'Shows Touches (every finger as a point) and the finger count.' },
  },
  summary: (p, wired) => {
    if (!String(p.room ?? '')) return 'No Screen Wall: add one, or pick it in the panel';
    return wired?.has('picture') ? 'Touch any screen · positions follow the picture' : 'Touch any screen · wire the wall\'s picture into Picture to match it';
  },
  render(ctx) {
    const room = String(ctx.params.room ?? '');
    const id = `wall.${room}`;
    const sig = (name: string): number => {
      const v = ctx.host.signal?.(id, name, ctx.time.seconds) ?? 0;
      return Number.isFinite(v) ? v : 0;
    };
    let r: Reading = NONE;
    if (!room) ctx.note('No Screen Wall: add one, or pick it in the panel');
    else if (!ctx.host.signal || sig('export') === 1) ctx.note('Touches are live only: an export or a headless run has none');
    else if (sig('live') !== 1) ctx.note('That Screen Wall is not open here: pick it again in the panel, or open the project where the wall was made');
    else {
      const pw = sig('pw');
      const ph = sig('ph');
      const src = ctx.in.picture as ImageValue | undefined;
      const fit = sig('fit') === 1 ? 'stretch' : 'fill';
      const frame = src && pw > 0 && ph > 0 ? wallFrame(pw, ph, src.width, src.height, fit) : IDENTITY_FRAME;
      const n = Math.min(MAX_FINGERS, Math.max(0, Math.round(sig('count'))));
      const at = (x: number, y: number) => wallToFrame([x, y], frame);
      const fingers: Reading['fingers'] = [];
      for (let i = 0; i < n; i++) {
        const [x, y] = at(sig(`x.${i}`), sig(`y.${i}`));
        fingers.push({ x, y, id: sig(`id.${i}`), screen: sig(`screen.${i}`), age: sig(`age.${i}`) });
      }
      const [x, y] = at(sig('x'), sig('y'));
      r = { live: true, fingers, x, y, tap: sig('tap') === 1 ? 1 : 0, frame, aspect: src ? src.width / Math.max(1, src.height) : pw > 0 && ph > 0 ? readAspect(pw / ph) : 16 / 9 };
      ctx.note(fingers.length ? `${fingers.length} finger${fingers.length === 1 ? '' : 's'} down` : 'No touches yet: touch any screen');
    }
    const n = r.fingers.length;
    const P = new Float32Array(n * 3);
    const idA = new Float32Array(n);
    const screenA = new Float32Array(n);
    const ageA = new Float32Array(n);
    r.fingers.forEach((f, i) => {
      P[i * 3] = (f.x - 0.5) * POINTS_WIDTH;
      P[i * 3 + 1] = (0.5 - f.y) * (POINTS_WIDTH / r.aspect);
      idA[i] = f.id;
      screenA[i] = f.screen;
      ageA[i] = f.age;
    });
    const touches: PointsValue = { kind: 'points', count: n, P, attrs: { id: { size: 1, data: idA }, screen: { size: 1, data: screenA }, age: { size: 1, data: ageA } } };
    return { position: [r.x, r.y, 0], touching: n ? 1 : 0, tap: r.tap, touches, count: n };
  },
});
