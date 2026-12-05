import { describe, expect, it } from 'vitest';
import { PENDING_MS, createPending, loopbackFor, toSourceList, validChoice, requestFromApp } from './capture.mjs';

const thumb = (data) => ({ isEmpty: () => !data, toDataURL: () => data });

describe('desktop screen capture helpers', () => {
  it('accepts only well-formed choices', () => {
    expect(validChoice({ id: 'screen:1:0', audio: true })).toEqual({ id: 'screen:1:0', audio: true });
    expect(validChoice({ id: 'window:123456:0' })).toEqual({ id: 'window:123456:0', audio: false });
    for (const bad of [null, {}, { id: 5 }, { id: 'file:///etc/passwd' }, { id: 'screen:' }, { id: 'screen:1 0' }, 'screen:1:0']) expect(validChoice(bad)).toBeNull();
  });

  it('keeps one pending choice, once, and forgets an old one', () => {
    let t = 1000;
    const p = createPending(() => t);
    expect(p.take()).toBeNull();
    p.set({ id: 'screen:1:0', audio: false });
    expect(p.has()).toBe(true);
    expect(p.take()).toEqual({ id: 'screen:1:0', audio: false });
    expect(p.take()).toBeNull();
    p.set({ id: 'window:2:0', audio: true });
    t += PENDING_MS + 1;
    expect(p.has()).toBe(false);
    expect(p.take()).toBeNull();
  });

  it('lists this RSMPS window first, then screens, then windows, each with a picture', () => {
    const list = toSourceList(
      [
        { id: 'window:11:0', name: 'OBS', thumbnail: thumb('data:image/png;base64,AAA') },
        { id: 'screen:0:0', name: 'Entire screen', thumbnail: thumb('data:image/png;base64,BBB') },
        { id: 'window:22:0', name: 'RSMPS - project', thumbnail: thumb('data:image/png;base64,CCC') },
        { id: 'bad id', name: 'x', thumbnail: thumb('') },
        { id: 'screen:1:0', name: '', thumbnail: thumb('') },
      ],
      'window:22:0',
    );
    expect(list.map((s) => [s.id, s.kind, !!s.self])).toEqual([
      ['window:22:0', 'window', true],
      ['screen:0:0', 'screen', false],
      ['screen:1:0', 'screen', false],
      ['window:11:0', 'window', false],
    ]);
    expect(list[0].name).toBe('This RSMPS window');
    expect(list[1]).toMatchObject({ name: 'Entire screen', thumbnail: 'data:image/png;base64,BBB' });
    expect(list[2]).toMatchObject({ name: 'Untitled', thumbnail: '' });
  });

  it('adds this RSMPS window when the system did not return it', () => {
    const list = toSourceList([{ id: 'screen:0:0', name: 'Screen 1', thumbnail: thumb('') }], 'window:99:0');
    expect(list[0]).toMatchObject({ id: 'window:99:0', self: true, thumbnail: '' });
    expect(list).toHaveLength(2);
  });

  it('shares computer sound on Windows only', () => {
    expect(loopbackFor('win32', true)).toBe('loopback');
    expect(loopbackFor('win32', false)).toBeUndefined();
    expect(loopbackFor('darwin', true)).toBeUndefined();
    expect(loopbackFor('linux', true)).toBeUndefined();
  });

  it('takes requests from the app window even when Chromium fills the fields differently', () => {
    const main = { processId: 4, routingId: 1 };
    const app = 'app://rsmps';
    expect(requestFromApp({ frame: { processId: 4, routingId: 1, url: 'app://rsmps/index.html' }, securityOrigin: 'app://rsmps' }, main, app)).toBe(true);
    expect(requestFromApp({ frame: { processId: 4, routingId: 1, url: 'app://rsmps/index.html' }, securityOrigin: 'app://rsmps/' }, main, app)).toBe(true);
    expect(requestFromApp({ frame: { processId: 4, routingId: 1 }, securityOrigin: '' }, main, app)).toBe(true);
    expect(requestFromApp({ frame: { processId: 4, routingId: 7, top: { processId: 4, routingId: 1 }, url: 'app://rsmps/x' } }, main, app)).toBe(true);
    expect(requestFromApp({ frame: null, securityOrigin: 'app://rsmps' }, main, app)).toBe(true);
    expect(requestFromApp({ frame: { processId: 9, routingId: 1, url: 'app://rsmps/' }, securityOrigin: 'app://rsmps' }, main, app)).toBe(false);
    expect(requestFromApp({ frame: { processId: 4, routingId: 1, url: 'https://evil.example/' }, securityOrigin: 'https://evil.example' }, main, app)).toBe(false);
    expect(requestFromApp({ frame: null, securityOrigin: '' }, main, app)).toBe(false);
    expect(requestFromApp({ frame: { processId: 4, routingId: 1 } }, null, app)).toBe(false);
  });
});
