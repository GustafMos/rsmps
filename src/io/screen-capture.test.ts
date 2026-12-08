import { describe, expect, it, vi } from 'vitest';
import { ScreenCaptures, screenSoundWarning, captureName, chooseFailure, displayOptions, infoOf, mirrorsItself, parseDesktopSources, screenSupport, type ScreenEnv } from './screen-capture';
import { screenAudioWired, screenCaptureIds, screenSoundNodes, ScreenAudioRouter } from './screen-audio';
import screenIn from '../engine/nodes/input/screen-in.node';
import type { GraphDoc } from '../engine/types';

const CHROME = 'Mozilla/5.0 (X11; Linux x86_64) Chrome/130.0 Safari/537.36';

describe('what this browser can capture', () => {
  const md = { getDisplayMedia: () => undefined };
  it('phones and tablets have no getDisplayMedia', () => {
    expect(screenSupport({ mediaDevices: {}, userAgent: 'iPhone' }, false).supported).toBe(false);
    expect(screenSupport(undefined, false).supported).toBe(false);
  });
  it('Chrome and Edge can capture this tab, Firefox cannot, the desktop app has its own picker', () => {
    expect(screenSupport({ mediaDevices: md, userAgent: CHROME }, false)).toMatchObject({ supported: true, currentTab: true });
    expect(screenSupport({ mediaDevices: md, userAgent: 'Mozilla/5.0 Firefox/130.0' }, false)).toMatchObject({ supported: true, currentTab: false });
    expect(screenSupport({ mediaDevices: md, userAgent: CHROME + ' Windows NT' }, true)).toMatchObject({ supported: true, currentTab: false, desktop: true, desktopSound: true });
    expect(screenSupport({ mediaDevices: md, userAgent: CHROME + ' Linux' }, true).desktopSound).toBe(false);
  });
});

describe('browser sound support', () => {
  const md = { getDisplayMedia: () => undefined };
  it('Firefox and Safari cannot share sound, Chrome and the desktop app can', () => {
    expect(screenSupport({ mediaDevices: md, userAgent: 'Mozilla/5.0 (X11; Linux x86_64; rv:130.0) Gecko/20100101 Firefox/130.0' }, false).browserSound).toBe(false);
    expect(screenSupport({ mediaDevices: md, userAgent: 'Mozilla/5.0 (Macintosh) AppleWebKit/605.1.15 Version/17.0 Safari/605.1.15' }, false).browserSound).toBe(false);
    expect(screenSupport({ mediaDevices: md, userAgent: CHROME }, false).browserSound).toBe(true);
    expect(screenSupport({ mediaDevices: md, userAgent: CHROME + ' Edg/130.0' }, false).browserSound).toBe(true);
    expect(screenSupport({ mediaDevices: md, userAgent: 'Mozilla/5.0 Firefox/130.0' }, true).browserSound).toBe(true);
  });
});

describe('getDisplayMedia options', () => {
  it('browser choice', () => {
    expect(displayOptions({ sound: false, frameRate: 30, cursor: 'always' })).toEqual({
      video: { cursor: 'always', frameRate: { ideal: 30, max: 30 } },
      audio: false,
      surfaceSwitching: 'include',
      selfBrowserSurface: 'exclude',
    });
    const withSound = displayOptions({ sound: true, cursor: 'never' });
    expect(displayOptions({ sound: false, cursor: 'always' })).not.toHaveProperty('windowAudio');
    expect(withSound).toMatchObject({ audio: true, systemAudio: 'include', windowAudio: 'system', video: { cursor: 'never' } });
  });
  it('this tab', () => {
    expect(displayOptions({ sound: false, cursor: 'always', currentTab: true })).toMatchObject({ preferCurrentTab: true, selfBrowserSurface: 'include' });
  });
});

describe('Screen Capture summary', () => {
  const sum = (p: Record<string, unknown>) => screenIn.summary!(p as never);
  it('says when the sound is on but the capture has none; old projects without the flag still work', () => {
    expect(sum({ captureId: 'c', sourceName: 'Window: OBS', sound: true })).toBe('Window: OBS · no sound');
    expect(sum({ captureId: 'c', sourceName: 'Window: OBS', sound: true, soundShared: true })).toBe('Window: OBS');
    expect(sum({ captureId: 'c', sourceName: 'Window: OBS', sound: false })).toBe('Window: OBS');
    expect(sum({ captureId: '', sound: true })).toBe('nothing chosen yet');
  });
});

describe('no-sound warning', () => {
  it('tells what to do for each kind of capture', () => {
    expect(screenSoundWarning('window')).toMatch(/^This window has no sound\..*Chrome tab or Entire screen/);
    expect(screenSoundWarning('screen')).toMatch(/Also share system audio.*Mac/);
    expect(screenSoundWarning('tab')).toMatch(/Also share tab audio/);
    expect(screenSoundWarning('unknown')).toMatch(/Firefox/);
  });
});

describe('names and the hall of mirrors', () => {
  it('names what is captured', () => {
    expect(captureName('window', 'OBS')).toBe('Window: OBS');
    expect(captureName('screen', 'Entire screen')).toBe('Screen: Entire screen');
    expect(captureName('self', 'x')).toBe('This RSMPS window');
    expect(captureName('window', 'a'.repeat(80)).length).toBeLessThan(60);
  });
  it('RSMPS itself, this tab or the whole screen repeat inside themselves', () => {
    expect(mirrorsItself({ self: true })).toBe(true);
    expect(mirrorsItself({ currentTab: true })).toBe(true);
    expect(mirrorsItself({ displaySurface: 'monitor' })).toBe(true);
    expect(mirrorsItself({ displaySurface: 'window' })).toBe(false);
    expect(mirrorsItself({ displaySurface: 'browser' })).toBe(false);
    expect(infoOf({ displaySurface: 'window' }, 'OBS', false, {})).toMatchObject({ kind: 'window', name: 'Window: OBS', mirrors: false });
    expect(infoOf({ displaySurface: 'monitor' }, 'screen:0:0', false, {}).name).toBe('Screen');
    expect(infoOf({ displaySurface: 'window' }, 'window:12:0', false, {}).name).toBe('Window');
    expect(infoOf({ displaySurface: 'monitor' }, 'Screen 1', true, {})).toMatchObject({ kind: 'screen', mirrors: true, hasSound: true });
    expect(infoOf({}, '', false, { self: true })).toMatchObject({ kind: 'self', name: 'This RSMPS window', mirrors: true });
    expect(infoOf({}, '', false, { currentTab: true })).toMatchObject({ name: 'This RSMPS tab', mirrors: true });
  });
  it('plain failures', () => {
    expect(chooseFailure({ name: 'NotAllowedError' }).cancelled).toBe(true);
    expect(chooseFailure({ name: 'NotFoundError' }).cancelled).toBe(false);
  });
});

describe('desktop source list', () => {
  it('puts this window first, then screens, then windows, and drops junk', () => {
    const list = parseDesktopSources({
      sources: [
        { id: 'w1', name: 'OBS', kind: 'window', thumbnail: 'data:image/png;base64,A' },
        { id: 's1', name: 'Screen 1', kind: 'screen', thumbnail: 'javascript:alert(1)' },
        { id: 'me', name: 'This RSMPS window', kind: 'window', self: true, thumbnail: '' },
        { id: '', name: 'x' },
        null,
      ],
    });
    expect(list.map((s) => s.id)).toEqual(['me', 's1', 'w1']);
    expect(list[1].thumbnail).toBe('');
    expect(parseDesktopSources({})).toEqual([]);
  });
});

function fakeStream(opts: { audio?: boolean; surface?: string } = {}) {
  const listeners: Record<string, () => void> = {};
  const video = { stop: vi.fn(), getSettings: () => ({ displaySurface: opts.surface ?? 'window', frameRate: 60 }), label: 'OBS', addEventListener: (n: string, f: () => void) => (listeners[n] = f), applyConstraints: vi.fn(() => Promise.resolve()) };
  const audio = { stop: vi.fn() };
  const stream = {
    getVideoTracks: () => [video],
    getAudioTracks: () => (opts.audio ? [audio] : []),
    getTracks: () => [video, ...(opts.audio ? [audio] : [])],
    addEventListener: () => undefined,
  } as unknown as MediaStream;
  return { stream, video, listeners };
}

function env(f: ReturnType<typeof fakeStream>, over: Partial<ScreenEnv> = {}): ScreenEnv {
  return {
    getDisplayMedia: vi.fn(() => Promise.resolve(f.stream)),
    createVideo: () => ({ muted: false, playsInline: false, srcObject: null, play: () => Promise.resolve(), pause: () => undefined }) as unknown as HTMLVideoElement,
    desktop: false,
    userAgent: CHROME,
    ...over,
  };
}

describe('ScreenCaptures', () => {
  const nav = globalThis as { navigator?: unknown };
  const withNav = (fn: () => Promise<void>) => async () => {
    const before = Object.getOwnPropertyDescriptor(nav, 'navigator');
    Object.defineProperty(nav, 'navigator', { value: { mediaDevices: { getDisplayMedia: () => undefined }, userAgent: CHROME }, configurable: true });
    try {
      await fn();
    } finally {
      if (before) Object.defineProperty(nav, 'navigator', before);
      else delete nav.navigator;
    }
  };

  it('keeps the stream, reports its name and notices when sharing stops', withNav(async () => {
    const f = fakeStream({ surface: 'window' });
    const caps = new ScreenCaptures(env(f));
    const seen = vi.fn();
    caps.subscribe(seen);
    expect(caps.source('a')).toBeNull();
    const r = await caps.choose('a', { sound: false, cursor: 'always' });
    expect(r.ok && r.info.name).toBe('Window: OBS');
    expect(caps.source('a')?.state).toBe('live');
    f.listeners.ended?.();
    expect(caps.source('a')?.state).toBe('stopped');
    expect(seen).toHaveBeenCalled();
    caps.stop('a');
    expect(caps.source('a')).toBeNull();
    expect(f.video.stop).toHaveBeenCalled();
  }));

  it('a cancelled picker is a plain message, not an error', withNav(async () => {
    const f = fakeStream();
    const caps = new ScreenCaptures(env(f, { getDisplayMedia: () => Promise.reject(Object.assign(new Error('x'), { name: 'NotAllowedError' })) }));
    const r = await caps.choose('a', { sound: false, cursor: 'always' });
    expect(r).toMatchObject({ ok: false, cancelled: true });
    expect(caps.source('a')).toBeNull();
  }));

  it('desktop: tells the app the choice first, then asks for the picture', withNav(async () => {
    const f = fakeStream();
    const order: string[] = [];
    const e = env(f, { desktop: true, userAgent: CHROME + ' Windows NT', choose: (id, sound) => (order.push(`choose ${id} ${sound}`), Promise.resolve()), getDisplayMedia: () => (order.push('capture'), Promise.resolve(f.stream)) });
    const caps = new ScreenCaptures(e);
    const r = await caps.choose('a', { sound: true, cursor: 'always', desktop: { id: 'window:1:0', name: 'RSMPS', kind: 'window', self: true, thumbnail: '' } });
    expect(order).toEqual(['choose window:1:0 true', 'capture']);
    expect(r.ok && r.info).toMatchObject({ kind: 'self', mirrors: true });
    expect((await caps.choose('b', { sound: false, cursor: 'always' })).ok).toBe(false); // the picker must have been used
  }));

  it('closes captures whose node is gone, but not one made a moment ago', withNav(async () => {
    const f = fakeStream();
    const caps = new ScreenCaptures(env(f));
    await caps.choose('a', { sound: false, cursor: 'always' });
    caps.keepOnly(new Set());
    expect(caps.source('a')).not.toBeNull();
    vi.useFakeTimers();
    vi.setSystemTime(Date.now() + 6000);
    caps.keepOnly(new Set());
    vi.useRealTimers();
    expect(caps.source('a')).toBeNull();
  }));

  it('never runs faster than the project when RSMPS is in the picture', withNav(async () => {
    const f = fakeStream({ surface: 'monitor' });
    const caps = new ScreenCaptures(env(f));
    await caps.choose('a', { sound: false, cursor: 'always' });
    caps.tune('a', 60, 30);
    expect(f.video.applyConstraints).toHaveBeenCalledWith({ frameRate: { ideal: 30, max: 30 } });
  }));
});

describe('sound of a capture', () => {
  const graph: GraphDoc = {
    nodes: [
      { id: 'a', type: 'screen-in', x: 0, y: 0, params: { captureId: 'c1', sound: true } },
      { id: 'b', type: 'screen-in', x: 0, y: 0, params: { captureId: 'c2', sound: false } },
      { id: 'c', type: 'screen-in', x: 0, y: 0, params: { captureId: 'c3', sound: true } },
      { id: 'o', type: 'audio-out', x: 0, y: 0, params: {} },
    ],
    edges: [
      { id: 'e1', from: { node: 'a', port: 'audio' }, to: { node: 'o', port: 'audio' } },
      { id: 'e2', from: { node: 'b', port: 'audio' }, to: { node: 'o', port: 'audio' } },
    ],
  } as unknown as GraphDoc;
  it('only a node with Include sound on and its Sound wired is fed', () => {
    expect([...screenSoundNodes(graph)]).toEqual([['a', 'c1']]);
    expect(screenAudioWired(graph)).toBe(true);
    expect([...screenCaptureIds(graph)].sort()).toEqual(['c1', 'c2', 'c3']);
  });
  it('hands the capture stream to the audio engine and takes it away again', () => {
    const set = vi.fn();
    const s = fakeStream({ audio: true }).stream;
    let have: MediaStream | null = null;
    const router = new ScreenAudioRouter(set, () => have);
    router.setGraph(graph);
    expect(set).not.toHaveBeenCalled();
    have = s;
    router.refresh();
    expect(set).toHaveBeenCalledWith('a', s);
    have = null;
    router.refresh();
    expect(set).toHaveBeenLastCalledWith('a', null);
  });
});
