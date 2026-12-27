import { describe, expect, it } from 'vitest';
import type { VirtualOutApi } from '../../io/api';
import type { VirtualOutStatus } from '../../io/desktop';
import { CAMERA_SIZES, DEFAULT_VIRTUAL_OUT_SETTINGS, VirtualOutController, cableAdvice, cameraNotice, letterbox, loadVirtualOutSettings, micPickHint, onLabel, pickVirtualCable, saveVirtualOutSettings, type VirtualOutEnv } from './virtualOut';

describe('picking a virtual cable', () => {
  it('prefers our own microphone, then the usual cables, never the default', () => {
    const d = (id: string, label: string) => ({ id, label });
    expect(pickVirtualCable([d('a', 'Speakers (Realtek)'), d('b', 'CABLE Input (VB-Audio Virtual Cable)')])).toBe('b');
    expect(pickVirtualCable([d('a', 'BlackHole 2ch'), d('b', 'RSMPS-Microphone-Out')])).toBe('b');
    expect(pickVirtualCable([d('a', 'MacBook Speakers'), d('c', 'BlackHole 2ch')])).toBe('c');
    expect(pickVirtualCable([d('default', 'Virtual default'), d('a', 'Speakers')])).toBeNull();
    expect(pickVirtualCable([])).toBeNull();
  });
});

describe('the words', () => {
  it('maps the camera state to what the section says', () => {
    expect(cameraNotice(null)).toBeNull();
    expect(cameraNotice({ camera: 'ready', platform: 'win32' })).toBe('pick');
    expect(cameraNotice({ camera: 'needs-setup', platform: 'win32' })).toBe('setup');
    expect(cameraNotice({ camera: 'needs-loopback', platform: 'linux' })).toBe('loopback');
    expect(cameraNotice({ camera: 'needs-ffmpeg', platform: 'linux' })).toBe('ffmpeg');
    expect(cameraNotice({ camera: 'needs-obs', platform: 'darwin' })).toBe('obs');
    expect(cameraNotice({ camera: 'needs-obs-camera', platform: 'darwin' })).toBe('obs-camera');
    expect(cameraNotice({ camera: 'unsupported', platform: 'win32' })).toBe('dev');
  });
  it('says what to install and what to pick in the other app', () => {
    expect(cableAdvice('win32')?.text).toMatch(/Download VB-CABLE.*CABLE Output/);
    expect(cableAdvice('darwin')?.text).toMatch(/BlackHole 2ch/);
    expect(cableAdvice('linux')).toBeNull();
    expect(micPickHint('win32', 'CABLE Input (VB-Audio Virtual Cable)')).toMatch(/CABLE Output/);
    expect(micPickHint('darwin', 'BlackHole 2ch')).toMatch(/BlackHole 2ch/);
    expect(micPickHint('linux', 'RSMPS-Microphone-Out')).toMatch(/RSMPS-Microphone\./);
  });
  it('labels the button', () => {
    expect(onLabel(false, false)).toBeNull();
    expect(onLabel(true, false)).toBe('Camera on');
    expect(onLabel(false, true)).toBe('Mic on');
    expect(onLabel(true, true)).toBe('Camera & mic on');
  });
});

describe('letterbox and settings', () => {
  it('fits a picture whole with black bars', () => {
    expect(letterbox(1000, 1000, 1280, 720)).toEqual({ x: 280, y: 0, w: 720, h: 720 });
    expect(letterbox(1920, 1080, 1280, 720)).toEqual({ x: 0, y: 0, w: 1280, h: 720 });
    expect(letterbox(0, 0, 640, 480)).toEqual({ x: 0, y: 0, w: 640, h: 480 });
  });
  it('remembers size and devices only, and survives damaged storage', () => {
    const mem: Record<string, string> = {};
    const store = { getItem: (k: string) => mem[k] ?? null, setItem: (k: string, v: string) => void (mem[k] = v) };
    saveVirtualOutSettings({ size: '1080p30', micDevice: 'x', extraMic: 'default' }, store);
    expect(loadVirtualOutSettings(store)).toEqual({ size: '1080p30', micDevice: 'x', extraMic: 'default' });
    mem['rsmps.virtualout.settings'] = '{"size":"8k"}';
    expect(loadVirtualOutSettings(store).size).toBe('720p30');
    mem['rsmps.virtualout.settings'] = 'not json';
    expect(loadVirtualOutSettings(store)).toEqual(DEFAULT_VIRTUAL_OUT_SETTINGS);
  });
  it('has the default size first', () => {
    expect(CAMERA_SIZES[0].id).toBe('720p30');
    expect(CAMERA_SIZES.every((s) => s.width % 4 === 0)).toBe(true);
  });
});

const READY: VirtualOutStatus = { platform: 'win32', camera: 'ready', device: null, cameraRunning: false, micRunning: false, error: null };

function rig(statuses: VirtualOutStatus[] = [READY]) {
  const calls: string[] = [];
  const pending: ((v: boolean) => void)[] = [];
  let tick: () => void = () => undefined;
  const feed: [boolean, string | undefined][] = [];
  const api: VirtualOutApi = {
    supported: true,
    status: async () => statuses.length > 1 ? statuses.shift()! : statuses[0],
    setup: async () => { calls.push('setup'); return READY; },
    remove: async () => READY,
    cameraStart: async (s) => { calls.push(`start ${s.width}x${s.height}`); return READY; },
    cameraStop: async () => { calls.push('stop'); return READY; },
    frame: (b) => new Promise<boolean>((r) => { calls.push(`frame ${b.byteLength}`); pending.push(r); }),
    micStart: async () => undefined,
    micStop: async () => undefined,
    audioStream: () => null,
  };
  const stage = { canvas: {} as HTMLCanvasElement, attach: () => undefined, draw: () => undefined, dispose: () => undefined };
  const env: VirtualOutEnv = {
    createStage: () => stage,
    readPixels: () => new Uint8ClampedArray(1280 * 720 * 4),
    findCanvas: () => null,
    every: (_ms, fn) => { tick = fn; return () => { tick = () => undefined; }; },
    createMix: () => null,
    openMic: () => Promise.reject(new Error('no')),
    sink: () => null,
    onDevicesChange: () => () => undefined,
  };
  const host = { setProgramFeed: (on: boolean, who?: string) => void feed.push([on, who]), programCanvas: () => null };
  const c = new VirtualOutController(api, () => undefined, host, env);
  return { c, calls, pending, tick: () => tick(), feed };
}

describe('the camera', () => {
  it('starts at the chosen size, holds the program feed as "camera", and keeps one picture in flight', async () => {
    const r = rig();
    await r.c.setCamera(true, DEFAULT_VIRTUAL_OUT_SETTINGS);
    expect(r.c.store.get().camera).toBe('on');
    expect(r.calls).toContain('start 1280x720');
    expect(r.feed[0]).toEqual([true, 'camera']);
    r.tick();
    r.tick();
    r.tick();
    expect(r.calls.filter((c) => c.startsWith('frame'))).toEqual([`frame ${1280 * 720 * 4}`]);
    r.pending[0](true);
    await new Promise((res) => setTimeout(res, 0));
    expect(r.c.store.get().frames).toBe(1);
    r.tick();
    expect(r.calls.filter((c) => c.startsWith('frame')).length).toBe(2);
    await r.c.setCamera(false, DEFAULT_VIRTUAL_OUT_SETTINGS);
    expect(r.c.store.get().camera).toBe('off');
    expect(r.feed.at(-1)).toEqual([false, 'camera']);
    expect(r.calls.at(-1)).toBe('stop');
  });
  it('waits for setup, then starts by itself', async () => {
    const r = rig([{ ...READY, camera: 'needs-setup' }]);
    await r.c.setCamera(true, DEFAULT_VIRTUAL_OUT_SETTINGS);
    expect(r.c.store.get().camera).toBe('waiting');
    expect(r.calls).toEqual([]);
    await r.c.setup();
    expect(r.c.store.get().camera).toBe('on');
  });
});

describe('nothing is left behind', () => {
  it('50 camera and 50 mic cycles leave no timers, listeners, stages, sinks or feed holders', async () => {
    const live = { intervals: 0, listeners: 0, stages: 0, sinks: 0, mixes: 0 };
    const feed = new Set<string>();
    const api: VirtualOutApi = {
      supported: true, status: async () => READY, setup: async () => READY, remove: async () => READY,
      cameraStart: async () => READY, cameraStop: async () => READY, frame: async () => true,
      micStart: async () => undefined, micStop: async () => undefined, audioStream: () => null,
    };
    let fire: (() => void) | null = null;
    const env: VirtualOutEnv = {
      createStage: () => { live.stages++; return { canvas: {} as HTMLCanvasElement, attach: () => undefined, draw: () => undefined, dispose: () => void live.stages-- }; },
      readPixels: () => null,
      findCanvas: () => null,
      every: (_ms, _fn) => { live.intervals++; let on = true; return () => { if (on) { on = false; live.intervals--; } }; },
      createMix: () => { live.mixes++; return { stream: {} as MediaStream, add: () => false, close: () => void live.mixes-- }; },
      openMic: () => Promise.reject(new Error('no')),
      sink: () => { live.sinks++; return { setDevice: async () => true, close: () => void live.sinks-- }; },
      onDevicesChange: (fn) => { live.listeners++; fire = fn; let on = true; return () => { if (on) { on = false; live.listeners--; } }; },
    };
    const host = { setProgramFeed: (on: boolean, who = '') => void (on ? feed.add(who) : feed.delete(who)), programCanvas: () => null };
    const c = new VirtualOutController(api, () => undefined, host, env, async () => [{ id: 'cable', label: 'CABLE Input (VB-Audio Virtual Cable)' }]);
    for (let i = 0; i < 50; i++) {
      await c.setCamera(true, DEFAULT_VIRTUAL_OUT_SETTINGS);
      expect(c.store.get().camera).toBe('on');
      await c.setCamera(false, DEFAULT_VIRTUAL_OUT_SETTINGS);
    }
    for (let i = 0; i < 50; i++) {
      await c.setMic(true, DEFAULT_VIRTUAL_OUT_SETTINGS);
      expect(c.store.get().mic).toBe('on');
      await c.setMic(false, DEFAULT_VIRTUAL_OUT_SETTINGS);
    }
    await c.dispose();
    expect(live).toEqual({ intervals: 0, listeners: 0, stages: 0, sinks: 0, mixes: 0 });
    expect(feed.size).toBe(0);
    void fire;
  });

  it('starts the microphone by itself when the cable shows up, and stops listening when it is switched off', async () => {
    let outputs: { id: string; label: string }[] = [];
    let listeners = 0;
    let fire: () => void = () => undefined;
    const api: VirtualOutApi = {
      supported: true, status: async () => READY, setup: async () => READY, remove: async () => READY,
      cameraStart: async () => READY, cameraStop: async () => READY, frame: async () => true,
      micStart: async () => undefined, micStop: async () => undefined, audioStream: () => null,
    };
    const env: VirtualOutEnv = {
      createStage: () => null, readPixels: () => null, findCanvas: () => null,
      every: () => () => undefined,
      createMix: () => ({ stream: {} as MediaStream, add: () => false, close: () => undefined }),
      openMic: () => Promise.reject(new Error('no')),
      sink: () => ({ setDevice: async () => true, close: () => undefined }),
      onDevicesChange: (fn) => { listeners++; fire = fn; return () => { listeners--; }; },
    };
    const c = new VirtualOutController(api, () => undefined, null, env, async () => outputs);
    await c.setMic(true, DEFAULT_VIRTUAL_OUT_SETTINGS);
    expect(c.store.get().mic).toBe('waiting');
    expect(listeners).toBe(1);
    outputs = [{ id: 'cable', label: 'CABLE Input (VB-Audio Virtual Cable)' }];
    fire();
    await new Promise((r) => setTimeout(r, 20));
    expect(c.store.get().mic).toBe('on');
    await c.setMic(false, DEFAULT_VIRTUAL_OUT_SETTINGS);
    expect(listeners).toBe(0);
  });

  it('stops polling for the engine sound once it has joined', async () => {
    let intervals = 0;
    let engine: MediaStream | null = null;
    let fn: () => void = () => undefined;
    const api: VirtualOutApi = {
      supported: true, status: async () => READY, setup: async () => READY, remove: async () => READY,
      cameraStart: async () => READY, cameraStop: async () => READY, frame: async () => true,
      micStart: async () => undefined, micStop: async () => undefined, audioStream: () => engine,
    };
    const env: VirtualOutEnv = {
      createStage: () => null, readPixels: () => null, findCanvas: () => null,
      every: (_ms, f) => { intervals++; fn = f; let on = true; return () => { if (on) { on = false; intervals--; } }; },
      createMix: () => ({ stream: {} as MediaStream, add: () => true, close: () => undefined }),
      openMic: () => Promise.reject(new Error('no')),
      sink: () => ({ setDevice: async () => true, close: () => undefined }),
      onDevicesChange: () => () => undefined,
    };
    const c = new VirtualOutController(api, () => undefined, null, env, async () => [{ id: 'cable', label: 'CABLE Input' }]);
    await c.setMic(true, DEFAULT_VIRTUAL_OUT_SETTINGS);
    expect(intervals).toBe(1);
    engine = {} as MediaStream;
    fn();
    expect(intervals).toBe(0);
    await c.setMic(false, DEFAULT_VIRTUAL_OUT_SETTINGS);
  });
});
