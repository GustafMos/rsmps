import { defineNode } from '../../define';
import { lookOf } from '../../../io/crowd-compose';

/**
 * Crowd Cameras: audience phones scan a QR code, open a web page and stream their camera live to this app. The operator lets
 * phones in and picks which phone (or a grid) goes on screen. ONE output: Image. When the node is added it makes a room and its
 * Image shows the big join code, so the first step is: wire Image to the screen and let people scan.
 *
 * The picture is made by io/crowd.ts (host.liveFrame, kind 'crowd'); phones that are not approved are never drawn. `session` is the
 * room code (made by the inspector panel), `pick` the phone chosen by "Show now", `liveTick` is stamped by the player.
 */

const adv = (p: Record<string, unknown>): boolean => p.advanced === true;

const SHOW = [
  { value: 'qr', label: 'QR code to join' },
  { value: 'one', label: 'One phone' },
  { value: 'grid', label: 'Grid of phones' },
  { value: 'auto', label: 'Switch automatically' },
];

export default defineNode({
  id: 'crowd-cameras',
  title: 'Crowd Cameras',
  category: 'input',
  description:
    'Let the audience send you their phone cameras. People scan a QR code (shown by this node on the big screen), their phone camera comes into the app live, and you choose which phone, or a grid, goes on screen. Nothing is shown before you let a phone in. In the desktop app it works right away on your Wi-Fi (this computer is the relay); a free Cloudflare relay of your own is only needed for phones on other networks, and for the web version (one-time setup in the inspector).',
  keywords: ['crowd', 'audience', 'phones', 'camera', 'qr', 'live', 'concert', 'stream', 'guests', 'webrtc', 'multi', 'cams', 'grid', 'share'],
  guide: {
    does: 'Shows a big QR code for the audience, then puts the phones you let in on screen: one, a grid, or switching by itself.',
    steps: [
      'In the desktop app there is nothing to set up: phones on the same Wi-Fi as this computer just work (they show a "not secure" warning once: tap Advanced, then Continue). For phones on other networks, or in the web version, select this node and follow the two setup steps once (press Deploy to Cloudflare, wait about a minute, paste the address it shows, press Connect). It is free; the Deploy page asks you for nothing. Phones on mobile data need a free TURN key, with steps in this node\'s panel.',
      'Wire Image to the screen (or an Output node). It shows the big QR code right away: people scan it with their phone camera and press Start.',
      'Select this node: every phone that joins appears in a list with a small live preview. Press Let in for the ones you want. Nothing reaches the screen before you do.',
      'Press Show now on a phone to put it on screen, or set Show to Grid of phones or Switch automatically. Press Remove to send someone away.',
    ],
    seeAlso: ['phone-link', 'url-in'],
  },
  inputs: {},
  outputs: { image: { type: 'image', label: 'Image', hint: 'The QR code, then the phones you let in.' } },
  params: {
    show: { type: 'enum', default: 'qr', label: 'Show', hint: 'What is on screen: the code people scan, one phone, all let-in phones in a grid, or one phone at a time.', options: SHOW },
    every: { type: 'number', default: 5, min: 1, max: 600, softMax: 60, step: 1, unit: 's', label: 'Switch every', hint: 'Seconds each phone stays on screen.', visibleIf: (p) => p.show === 'auto' },
    fit: {
      type: 'enum',
      default: 'fill',
      label: 'Fit',
      hint: 'Fill: the picture covers its space (the edges may be cut). Fit: the whole picture is shown, with bars.',
      options: [
        { value: 'fill', label: 'Fill' },
        { value: 'fit', label: 'Fit' },
      ],
    },
    advanced: { type: 'bool', default: false, label: 'More options', hint: 'Shows who may join without asking, how many phones the grid shows, and the relay address.', group: 'Advanced' },
    policy: {
      type: 'enum',
      default: 'ask',
      label: 'New phones',
      hint: 'Ask me first: a phone waits (you see a small preview, the screen does not) until you let it in. Let everyone in: every new phone may be shown at once.',
      group: 'Advanced',
      options: [
        { value: 'ask', label: 'Ask me first' },
        { value: 'all', label: 'Let everyone in' },
      ],
      visibleIf: adv,
    },
    maxShown: { type: 'number', default: 9, min: 1, max: 30, step: 1, integer: true, label: 'Most phones shown', hint: 'The grid shows at most this many phones. A laptop copes with about 12 to 16.', group: 'Advanced', visibleIf: adv },
    relay: { type: 'string', remote: true, default: '', label: 'Relay address', hint: 'Your relay (set up once, free). Filled in for you when you connect it. Looks like https://rsmps-crowd.yourname.workers.dev', group: 'Advanced', visibleIf: adv },
    session: { type: 'string', default: '', label: 'Room', visibleIf: () => false },
    pick: { type: 'string', default: '', label: 'Picked phone', visibleIf: () => false },
    liveTick: { type: 'string', default: '', label: 'Live tick', visibleIf: () => false },
  },
  summary: (p) => {
    if (!p.session) return 'making the room…'; // the inspector shows the live state (setup needed, room being made); this line is the plain fallback
    const l = lookOf(p);
    return l.show === 'qr' ? 'showing the QR code' : l.show === 'one' ? 'one phone' : l.show === 'grid' ? 'grid of phones' : `switching every ${l.every} s`;
  },
  async render(ctx) {
    void ctx.time.seconds; // live: re-render every frame
    const p = ctx.params;
    const host = ctx.host;
    if (!host.liveFrame) throw new Error('Crowd Cameras needs the live app with phones connected (not exports or headless runs). Record it first.');
    const room = String(p.session ?? '');
    // No room yet: the picture says what is missing (the relay, or a new room), by itself, from this node's own params.
    const l = lookOf(p);
    const maxSide = ctx.proxy < 1 ? Math.ceil(Math.max(ctx.canvas.width, ctx.canvas.height)) : 0;
    const frame = await host.liveFrame({ kind: 'crowd', room, relay: String(p.relay ?? ''), show: l.show, pick: l.pick, every: l.every, fit: l.fit, max: l.max }, maxSide, ctx.time.liveSeconds);
    if (!frame) throw new Error('Waiting for the first picture…');
    return { image: { kind: 'image', texture: frame.texture, width: frame.width, height: frame.height, unit: ctx.unitFor(frame.width, frame.height) } };
  },
});
