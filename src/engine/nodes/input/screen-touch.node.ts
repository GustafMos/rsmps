import { defineNode } from '../../define';
import { NO_TOUCHES, placeTouches, readWallTouches, touchPoints } from '../../lib/wall-touches';
import type { ImageValue, PointsValue, WallTouches } from '../../types';

/**
 * Screen Touch: fingers on the screens of a Screen Wall, as numbers and points, in the coordinates of the picture wired into that wall.
 * A device input like Phone Motion, live (hidden `liveTick`, see io/live-stamp.ts). It reads them from the wall's Touches wire (a slot
 * output, so the answer can go round into the wall's picture in the same frame). Old projects without that wire still name a `room`.
 * The reading and placing are shared with the Screen Wall (lib/wall-touches.ts, which documents the contract with the app).
 */
const advOut = (p: Record<string, unknown>): boolean => p.advOut === true;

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
      'Wire the Screen Wall\'s Touches into Touches here (or pick the wall in this node\'s panel, which makes that wire). With only one wall it is wired as you add this node.',
      'Touch any screen. Wire Position into the Position of a Shape or any 2D position, Touching into anything that should act while a finger is down, and Tap into anything that should happen on a quick tap.',
      'Wire the same picture that goes into the Screen Wall into Picture, so positions line up with it even when the wall has a different shape than the picture.',
    ],
    seeAlso: ['screen-wall', 'phone-link', 'shape'],
  },
  inputs: {
    touches: { type: 'points', label: 'Touches', hint: 'Wire a Screen Wall\'s Touches here. It may go round: what follows a finger can go back into that wall\'s picture.' },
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
    if (!wired?.has('touches') && !String(p.room ?? '')) return 'Wire a Screen Wall\'s Touches in';
    return wired?.has('picture') ? 'Touch any screen · positions follow the picture' : 'Touch any screen · wire the wall\'s picture into Picture to match it';
  },
  render(ctx) {
    // wired (even while nothing arrives): the wire is all it reads. Not wired: the room an older project stored.
    const wire = ctx.in.touches as PointsValue | null | undefined;
    const wired = !!wire || !!ctx.inputSignature?.('touches');
    const reading: WallTouches = wired ? (wire?.touch ?? NO_TOUCHES) : readWallTouches(ctx.host, String(ctx.params.room ?? ''), () => ctx.time.seconds);
    const live = reading.state === 'live';
    const placed = placeTouches(reading, ctx.in.picture as ImageValue | undefined);
    const n = placed.fingers.length;
    if (live) ctx.note(n ? `${n} finger${n === 1 ? '' : 's'} down` : 'No touches yet: touch any screen');
    else if (reading.state === 'export') ctx.note('Touches are live only: an export or a headless run has none');
    else if (reading.state === 'closed') ctx.note('That Screen Wall is not open here: open the project where the wall was made, or make a new room on the wall');
    else if (!wired) ctx.note('Wire a Screen Wall\'s Touches in');
    else if (wire?.touch) ctx.note('That Screen Wall has no room yet');
    else ctx.note(wire ? 'Those points are not touches: wire a Screen Wall\'s Touches here' : 'Nothing arrives on Touches: is the Screen Wall switched off?');
    const touches = touchPoints(placed);
    return { position: live ? [placed.x, placed.y, 0] : [0.5, 0.5, 0], touching: n ? 1 : 0, tap: live ? reading.tap : 0, touches, count: n };
  },
});
