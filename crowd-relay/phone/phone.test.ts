import { describe, expect, it } from 'vitest';
import { CLOSE, QUALITY } from '../shared/protocol';
import { canJoinAgain, clientIdOr, closeText, initialState, newClientId, parseLocation, reconnectDelay, reduce, statusText, wsUrl, iceUrl, DEFAULT_TITLE, type PhoneState } from './logic';

const ROOM = 'abcdefghjk';
const msg = (o: object) => ({ type: 'message' as const, text: JSON.stringify(o) });

describe('parseLocation', () => {
  it('reads room from path and uses own origin', () => {
    expect(parseLocation({ origin: 'https://r.example', pathname: `/j/${ROOM}`, search: '' })).toEqual({ room: ROOM, relay: 'https://r.example' });
  });
  it('accepts ?room= and ?relay=', () => {
    expect(parseLocation({ origin: 'http://a', pathname: '/crowd.html', search: `?room=${ROOM}&relay=http://b:1/` })).toEqual({ room: ROOM, relay: 'http://b:1' });
  });
  it('rejects bad codes', () => {
    expect(parseLocation({ origin: 'http://a', pathname: '/j/nope', search: '' }).room).toBe('');
  });
  it('builds urls', () => {
    expect(wsUrl('https://r', ROOM)).toBe(`wss://r/api/rooms/${ROOM}/ws?role=phone`);
    expect(wsUrl('http://r', ROOM)).toBe(`ws://r/api/rooms/${ROOM}/ws?role=phone`);
    expect(iceUrl('https://r', ROOM)).toBe(`https://r/api/ice?room=${ROOM}`);
    expect(iceUrl('https://r', ROOM, true)).toBe(`https://r/api/ice?room=${ROOM}&turn=1`);
  });
});

describe('reconnectDelay', () => {
  it('backs off 1s..15s', () => {
    expect([0, 1, 2, 3, 4, 5, 9].map(reconnectDelay)).toEqual([1000, 2000, 4000, 8000, 15000, 15000, 15000]);
  });
});

describe('texts', () => {
  it('status text', () => {
    expect(statusText('waiting', true)).toBe('Connected. Waiting for the organiser.');
    expect(statusText('approved', true)).toBe("You're in. You may be shown at any moment.");
    expect(statusText('live', true)).toBe("You're on screen now");
    expect(statusText('live', false)).toContain('not connected');
  });
  it('close text', () => {
    expect(closeText(CLOSE.unknownRoom)).toBe('This code has ended. Scan the code on the screen again.');
    expect(closeText(1006)).toBeNull();
  });
});

describe('reduce', () => {
  const live = (): PhoneState => reduce(initialState(), { type: 'start' }).state;
  it('start -> live waiting', () => {
    expect(live()).toEqual({ phase: 'live', status: 'waiting', operator: false, connected: false });
  });
  it('welcome sets operator and quality', () => {
    const r = reduce(live(), msg({ t: 'welcome', id: 'x', room: { title: 'Hi' }, operator: true }));
    expect(r.state).toMatchObject({ operator: true, status: 'waiting' });
    expect(r.fx.title).toBe('Hi');
    expect(r.fx.status).toBe('waiting');
    expect(reduce(initialState(), msg({ t: 'welcome', id: 'x', room: { title: '' }, operator: false })).fx.title).toBe(DEFAULT_TITLE);
  });
  it('the organiser seen before Start is still there after Start', () => {
    const before = reduce(initialState(), msg({ t: 'welcome', id: 'x', room: { title: '' }, operator: true })).state;
    expect(reduce(before, { type: 'start' }).state).toMatchObject({ phase: 'live', operator: true });
    const gone = reduce(before, msg({ t: 'operator', present: false })).state;
    expect(reduce(gone, { type: 'start' }).state).toMatchObject({ operator: false });
  });
  it('status live vibrates once and applies quality', () => {
    const a = reduce(live(), msg({ t: 'status', status: 'live' }));
    expect(a.fx).toEqual({ status: 'live', vibrate: true });
    expect(QUALITY[a.fx.status!].maxFramerate).toBe(30);
    expect(reduce(a.state, msg({ t: 'status', status: 'live' })).fx.vibrate).toBe(false);
  });
  it('ignores junk and unknown status', () => {
    const s = live();
    expect(reduce(s, { type: 'message', text: 'nope' }).state).toBe(s);
    expect(reduce(s, msg({ t: 'status', status: 'wat' })).fx).toEqual({});
  });
  it('passes signals through', () => {
    expect(reduce(live(), msg({ t: 'signal', data: { candidate: null } })).fx.signal).toEqual({ candidate: null });
  });
  it('operator presence', () => {
    expect(reduce(live(), msg({ t: 'operator', present: true })).state).toMatchObject({ operator: true });
  });
  it('socket close: reconnect or final', () => {
    expect(reduce(live(), { type: 'socket-close', code: 1006 }).fx.reconnect).toBe(true);
    const k = reduce(live(), { type: 'socket-close', code: CLOSE.kicked });
    expect(k.state).toEqual({ phase: 'stopped', message: 'The organiser removed you. Your camera is off.', again: false });
    expect(k.fx.teardown).toBe(true);
    expect(reduce(live(), { type: 'socket-close', code: CLOSE.unknownRoom }).state.phase).toBe('stopped');
  });
  it('stop', () => {
    const r = reduce(live(), { type: 'stop' });
    expect(r.state).toEqual({ phase: 'stopped', message: 'Stopped. Your camera is off.', again: true });
    expect(r.fx.teardown).toBe(true);
  });
});

describe('client id and join again', () => {
  const rnd = (n: number) => Uint8Array.from({ length: n }, (_, i) => i * 17 + 1);
  it('makes 16 hex characters and keeps a valid kept one', () => {
    expect(newClientId(rnd)).toMatch(/^[0-9a-f]{16}$/);
    expect(clientIdOr('0123456789abcdef', rnd)).toBe('0123456789abcdef');
    expect(clientIdOr('nope', rnd)).toBe(newClientId(rnd));
    expect(clientIdOr(null, rnd)).toBe(newClientId(rnd));
  });
  it('join again is offered unless the code is dead or the person was removed', () => {
    expect(canJoinAgain(CLOSE.kicked)).toBe(false);
    expect(canJoinAgain(CLOSE.roomClosed)).toBe(false);
    expect(canJoinAgain(1006)).toBe(true);
    const live = reduce(initialState(), { type: 'start' }).state;
    expect(reduce(live, { type: 'socket-close', code: CLOSE.full }).state).toMatchObject({ phase: 'stopped', again: false });
  });
});

import { iceHasTurn, routeWant } from './logic';
describe('delay manager helpers', () => {
  it('routeWant reads only route messages', () => {
    expect(routeWant('{"t":"route","want":"turn"}')).toBe('turn');
    expect(routeWant('{"t":"route","want":"direct"}')).toBe('direct');
    expect(routeWant('{"t":"route","want":"x"}')).toBeNull();
    expect(routeWant('{"t":"status"}')).toBeNull();
    expect(routeWant('nope')).toBeNull();
  });
  it('iceHasTurn is false for a STUN-only (capped) answer', () => {
    expect(iceHasTurn({ iceServers: [{ urls: 'stun:x' }], turn: false, capped: true })).toBe(false);
    expect(iceHasTurn({ iceServers: [{ urls: 'turn:x' }], turn: true })).toBe(true);
    expect(iceHasTurn(null)).toBe(false);
  });
});
