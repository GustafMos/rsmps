import { describe, expect, it } from 'vitest';
import { CLOSE } from '../shared/protocol';
import { defaultName, initialWall, parseWallLocation, photoSize, pictureStyle, reduceWall, viewOf, wallReconnectDelay, wallWsUrl, type WallEvent, type WallState } from './wall-logic';

const IDENT = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const msg = (m: object): WallEvent => ({ type: 'message', text: JSON.stringify(m) });
const run = (s: WallState, ...evs: WallEvent[]) => evs.reduce((st, e) => reduceWall(st, e).state, s);
const joined = () => run(initialWall(), { type: 'socket-open' }, { type: 'tap' }, msg({ t: 'welcome', id: 's1', room: { title: '' }, operator: true }));

describe('wall page: where to connect', () => {
  it('reads the room from the path and the relay from the origin', () => {
    expect(parseWallLocation({ origin: 'https://x.workers.dev', pathname: '/w/abcdefghjk', search: '' })).toEqual({ room: 'abcdefghjk', relay: 'https://x.workers.dev' });
    expect(parseWallLocation({ origin: 'https://x', pathname: '/w/short', search: '' }).room).toBe('');
    expect(wallWsUrl('https://x.dev', 'abcdefghjk')).toBe('wss://x.dev/api/rooms/abcdefghjk/ws?role=screen');
    expect(wallReconnectDelay(0)).toBe(1000);
    expect(wallReconnectDelay(9)).toBe(15000);
  });
});

describe('wall page: state machine', () => {
  it('starts on the tap screen; the tap joins and says hello when the socket is open', () => {
    const s = initialWall();
    expect(viewOf(s)).toBe('join');
    const open = reduceWall(s, { type: 'socket-open' });
    expect(open.fx.hello).toBeFalsy(); // not before the tap: nobody joins by merely opening the link
    const tap = reduceWall(open.state, { type: 'tap' });
    expect(tap.fx.hello).toBe(true);
    expect(viewOf(tap.state)).toBe('wait');
  });
  it('tap before the socket opens: hello comes with the socket', () => {
    const t = reduceWall(initialWall(), { type: 'tap' });
    expect(t.fx.hello).toBeFalsy();
    expect(reduceWall(t.state, { type: 'socket-open' }).fx.hello).toBe(true);
  });
  it('code, then picture once placed', () => {
    let s = joined();
    s = run(s, msg({ t: 'show', what: 'code', code: 5, n: 3 }));
    expect(viewOf(s)).toBe('code');
    expect(s.code).toBe(5);
    expect(s.n).toBe(3);
    s = run(s, msg({ t: 'place', m: IDENT, pw: 1920, ph: 1080 }), msg({ t: 'show', what: 'picture' }));
    expect(viewOf(s)).toBe('picture');
    expect(pictureStyle(s)).toEqual({ width: '1920px', height: '1080px', transform: 'matrix3d(1,0,0,0,0,1,0,0,0,0,1,0,0,0,0,1)' });
    s = run(s, msg({ t: 'show', what: 'code' }));
    expect(viewOf(s)).toBe('code');
  });
  it('a screen not in the photo (place null) keeps its code even when asked for the picture', () => {
    let s = run(joined(), msg({ t: 'show', what: 'code', code: 2, n: 1 }), msg({ t: 'place', m: null, pw: 100, ph: 100 }), msg({ t: 'show', what: 'picture' }));
    expect(viewOf(s)).toBe('code');
    expect(pictureStyle(s)).toBeNull();
  });
  it('blank, and the camera duty replaces the code', () => {
    let s = run(joined(), msg({ t: 'show', what: 'code', code: 1 }), msg({ t: 'camera', on: true }));
    expect(viewOf(s)).toBe('camera');
    s = run(s, msg({ t: 'camera', on: false }));
    expect(viewOf(s)).toBe('code');
    expect(viewOf(run(s, msg({ t: 'show', what: 'blank' })))).toBe('blank');
  });
  it('rotating or resizing shows the code again and says hello again', () => {
    let s = run(joined(), msg({ t: 'show', what: 'code', code: 1 }), msg({ t: 'place', m: IDENT, pw: 10, ph: 10 }), msg({ t: 'show', what: 'picture' }));
    expect(viewOf(s)).toBe('picture');
    const r = reduceWall(s, { type: 'resized' });
    expect(r.fx.hello).toBe(true);
    expect(viewOf(r.state)).toBe('code');
    expect(r.state.moved).toBe(true);
    // the organiser's new photo sets things right
    const back = run(r.state, msg({ t: 'place', m: IDENT, pw: 10, ph: 10 }), msg({ t: 'show', what: 'picture' }));
    expect(viewOf(back)).toBe('picture');
  });
  it('keeps its state when the connection drops and retries; final codes stop it', () => {
    const s = run(joined(), msg({ t: 'show', what: 'code', code: 4 }));
    const lost = reduceWall(s, { type: 'socket-close', code: 1006 });
    expect(lost.fx.reconnect).toBe(true);
    expect(viewOf(lost.state)).toBe('code');
    expect(lost.state.connected).toBe(false);
    const back = reduceWall(lost.state, { type: 'socket-open' });
    expect(back.fx.hello).toBe(true); // a reconnect says hello again: same client id, the organiser gives the place back
    const kicked = reduceWall(s, { type: 'socket-close', code: CLOSE.kicked });
    expect(viewOf(kicked.state)).toBe('stopped');
    expect(kicked.state.message).toMatch(/removed/);
    expect(kicked.fx.teardown).toBe(true);
    expect(viewOf(reduceWall(s, { type: 'socket-close', code: CLOSE.roomClosed }).state)).toBe('stopped');
    expect(reduceWall(s, { type: 'socket-close', code: CLOSE.badMessage }).state.message).toMatch(/went wrong/);
  });
  it('ignores malformed or hostile messages', () => {
    const s = run(joined(), msg({ t: 'show', what: 'code', code: 4, n: 2 }));
    const bad: unknown[] = [
      { t: 'show', what: '<img src=x onerror=alert(1)>' },
      { t: 'show', what: 'code', code: 'x' },
      { t: 'show', what: 'code', code: 1000 },
      { t: 'place', m: IDENT.slice(1), pw: 10, ph: 10 },
      { t: 'place', m: IDENT.map(() => 'a'), pw: 10, ph: 10 },
      { t: 'place', m: [...IDENT.slice(1), 1e99], pw: 10, ph: 10 },
      { t: 'place', m: IDENT, pw: -1, ph: 10 },
      { t: 'camera', on: 'true' },
      { t: 'signal', data: { evil: 1 } },
      { t: 'unknown' },
      [1, 2],
      'text',
    ];
    for (const b of bad) expect(run(s, msg(b as object))).toEqual(s);
    expect(run(s, { type: 'message', text: 'not json {' })).toEqual(s);
    expect(run(s, { type: 'message', text: 'x'.repeat(100_000) })).toEqual(s);
  });
  it('only an offer or a candidate reaches the connection code', () => {
    const r = reduceWall(joined(), msg({ t: 'signal', data: { sdp: { type: 'offer', sdp: 'v=0' } } }));
    expect(r.fx.signal).toEqual({ sdp: { type: 'offer', sdp: 'v=0' } });
  });
  it('names a device by its size, and sizes the photo to 1600 px', () => {
    expect(defaultName(390, 844)).toBe('Phone');
    expect(defaultName(820, 1180)).toBe('Tablet');
    expect(defaultName(1920, 1080)).toBe('Screen');
    expect(photoSize(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(photoSize(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
