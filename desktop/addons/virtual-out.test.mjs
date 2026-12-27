import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { describe, expect, it } from 'vitest';
import { VirtualOutError, createVirtualOutService, elevateCommand, pickLoopback, pickSize, v4l2Args } from './virtual-out.mjs';

function fakeProc({ ready = true, die = null } = {}) {
  const p = new EventEmitter();
  p.stdin = new PassThrough();
  p.stdout = new PassThrough();
  p.stderr = new PassThrough();
  p.written = [];
  p.stdin.on('data', (d) => p.written.push(d));
  p.kill = () => queueMicrotask(() => p.emit('close', null));
  p.stdin.on('finish', () => queueMicrotask(() => p.emit('close', 0)));
  if (ready) queueMicrotask(() => p.stdout.write('ready\n'));
  if (die) queueMicrotask(() => { p.stderr.write(die.text); p.emit('close', 1); });
  return p;
}
const ok = (stdout = '') => ({ code: 0, stdout, stderr: '' });
const fsWith = (names, exeThere = true) => ({
  existsSync: () => exeThere,
  readdirSync: () => Object.keys(names),
  readFileSync: (p) => names[p.split('/').slice(-2)[0]] ?? '',
});

describe('pure helpers', () => {
  it('accepts only the fixed sizes', () => {
    expect(pickSize({ width: 1280, height: 720, fps: 30 }).id).toBe('720p30');
    expect(() => pickSize({ width: 1281, height: 720, fps: 30 })).toThrow(VirtualOutError);
    expect(() => pickSize({})).toThrow(/not offered/);
  });
  it('finds the loopback device, preferring ours', () => {
    expect(pickLoopback([{ dev: 'video0', name: 'Integrated Camera' }])).toBeNull();
    expect(pickLoopback([{ dev: 'video0', name: 'Integrated Camera' }, { dev: 'video4', name: 'Dummy video device (0x0000)' }])).toBe('/dev/video4');
    expect(pickLoopback([{ dev: 'video2', name: 'Dummy video device' }, { dev: 'video5', name: 'RSMPS Camera' }])).toBe('/dev/video5');
  });
  it('writes the FFmpeg arguments and the elevation command', () => {
    expect(v4l2Args({ width: 1280, height: 720, fps: 30, device: '/dev/video4' }).join(' ')).toContain('-f rawvideo -pix_fmt rgba -s 1280x720 -r 30 -i - -f v4l2 -pix_fmt yuv420p /dev/video4');
    expect(elevateCommand("C:\\O'Neil\\rsmps-camera.exe", 'register')).toContain("'C:\\O''Neil\\rsmps-camera.exe'");
  });
});

describe('Windows camera', () => {
  const make = (extra = {}) => {
    const procs = [];
    const calls = [];
    const svc = createVirtualOutService({
      platform: 'win32',
      exe: 'C:\\r\\rsmps-camera.exe',
      fs: fsWith({}),
      spawn: (cmd, args) => { const p = fakeProc(); p.args = [cmd, args]; procs.push(p); return p; },
      execFile: async (file, args) => { calls.push([file, args]); return extra.exec ? extra.exec(file, args) : ok('registered\n'); },
    });
    return { svc, procs, calls };
  };
  it('reports setup state from the helper', async () => {
    const a = make({ exec: () => ok('not-registered\n') });
    expect((await a.svc.status()).camera).toBe('needs-setup');
    expect((await make().svc.status()).camera).toBe('ready');
  });
  it('is unsupported without the helper (dev build)', async () => {
    const s = createVirtualOutService({ platform: 'win32', exe: null });
    expect((await s.status()).camera).toBe('unsupported');
  });
  it('explains a declined permission prompt', async () => {
    const { svc } = make({ exec: (f) => (f === 'powershell' ? { code: 1223, stdout: '', stderr: '' } : ok('not-registered\n')) });
    await expect(svc.setup()).rejects.toThrow(/not given/);
  });
  it('refuses to start before setup', async () => {
    const { svc } = make({ exec: () => ok('not-registered\n') });
    await expect(svc.cameraStart({ width: 1280, height: 720, fps: 30 })).rejects.toThrow(/Set up/);
  });
  it('starts the helper, writes whole frames, drops one when the pipe is full and checks the size', async () => {
    const { svc, procs } = make();
    await svc.cameraStart({ width: 640, height: 480, fps: 30 });
    expect(procs[0].args[1]).toEqual(['send', '640', '480', '30']);
    const frame = Buffer.alloc(640 * 480 * 4);
    expect(svc.frame(frame)).toBe(true);
    expect(() => svc.frame(Buffer.alloc(10))).toThrow(/size/);
    procs[0].stdin.write = () => false; // the pipe is full
    expect(svc.frame(frame)).toBe(true); // this one is written, then the service waits for the pipe to empty
    expect(svc.frame(frame)).toBe(false); // dropped while busy
    procs[0].stdin.emit('drain');
    procs[0].stdin.write = () => true;
    expect(svc.frame(frame)).toBe(true);
    await svc.cameraStop();
    expect(() => svc.frame(frame)).toThrow(/not on/);
  });
});

describe('Mac camera (through the OBS camera)', () => {
  const make = (stdout, files = {}) => {
    const procs = [];
    const svc = createVirtualOutService({
      platform: 'darwin',
      exe: '/r/rsmps-camera',
      fs: { ...fsWith({}), existsSync: (p) => p === '/r/rsmps-camera' || !!files[p] },
      spawn: (cmd, args) => { const p = fakeProc(); p.args = [cmd, args]; procs.push(p); setTimeout(() => p.stdout.emit('data', 'ready\n'), 5); return p; },
      execFile: async () => ok(stdout),
    });
    return { svc, procs };
  };
  it('says whether OBS is missing, its camera is off, or ready', async () => {
    expect((await make('no-device\n').svc.status()).camera).toBe('needs-obs');
    expect((await make('no-device\n', { '/Applications/OBS.app': true }).svc.status()).camera).toBe('needs-obs-camera');
    expect((await make('ready\n').svc.status()).camera).toBe('ready');
  });
  it('sends frames to the helper', async () => {
    const a = make('ready\n');
    await a.svc.cameraStart({ width: 1280, height: 720, fps: 30 });
    expect(a.procs[0].args).toEqual(['/r/rsmps-camera', ['send', '1280', '720', '30']]);
    a.svc.dispose();
  });
});

describe('Linux camera and microphone', () => {
  const make = (names, { ffmpeg = '/usr/bin/ffmpeg', pactl = [] } = {}) => {
    const calls = [];
    const procs = [];
    let id = 40;
    const svc = createVirtualOutService({
      platform: 'linux',
      fs: fsWith(names),
      binary: async () => ffmpeg,
      readyTimeoutMs: 50,
      spawn: (cmd, args) => { const p = fakeProc({ ready: false }); p.args = [cmd, args]; procs.push(p); return p; },
      execFile: async (file, args) => { calls.push([file, ...args]); return args[0] === 'load-module' ? ok(`${++id}\n`) : ok(); },
    });
    return { svc, calls, procs };
  };
  it('asks for the loopback device, then for FFmpeg, then is ready', async () => {
    expect((await make({ video0: 'Integrated Camera' }).svc.status()).camera).toBe('needs-loopback');
    expect((await make({ video4: 'Dummy video device' }, { ffmpeg: null }).svc.status()).camera).toBe('needs-ffmpeg');
    const s = await make({ video4: 'Dummy video device' }).svc.status();
    expect(s.camera).toBe('ready');
    expect(s.device).toBe('/dev/video4');
  });
  it('sends frames to FFmpeg writing the device', async () => {
    const { svc, procs } = make({ video4: 'Dummy video device' });
    await svc.cameraStart({ width: 1280, height: 720, fps: 30 });
    expect(procs[0].args[0]).toBe('/usr/bin/ffmpeg');
    expect(procs[0].args[1].at(-1)).toBe('/dev/video4');
    await svc.cameraStop();
  });
  it('reports why FFmpeg died at once', async () => {
    const svc = createVirtualOutService({ platform: 'linux', fs: fsWith({ video4: 'Dummy video device' }), binary: async () => '/f', readyTimeoutMs: 50, spawn: () => fakeProc({ ready: false, die: { text: 'open /dev/video4: Permission denied' } }), execFile: async () => ok() });
    await expect(svc.cameraStart({ width: 640, height: 480, fps: 30 })).rejects.toThrow(/video/);
  });
  it('makes the virtual microphone and removes it again, newest first', async () => {
    const { svc, calls } = make({});
    expect((await svc.micStart()).running).toBe(true);
    expect(calls[0]).toEqual(['pactl', 'list', 'short', 'modules']);
    calls.shift();
    expect(calls[0]).toEqual(['pactl', 'load-module', 'module-null-sink', 'sink_name=rsmps_mic', 'sink_properties=device.description=RSMPS-Microphone-Out']);
    expect(calls[1].slice(0, 4)).toEqual(['pactl', 'load-module', 'module-remap-source', 'master=rsmps_mic.monitor']);
    await svc.micStop();
    expect(calls.slice(2)).toEqual([['pactl', 'unload-module', '42'], ['pactl', 'unload-module', '41']]);
  });
  it('removes microphone modules a crashed run left behind, and only ours', async () => {
    const calls = [];
    const listing = ['12\tmodule-null-sink\tsink_name=rsmps_mic sink_properties=device.description=RSMPS-Microphone-Out', '13\tmodule-remap-source\tmaster=rsmps_mic.monitor source_name=rsmps_microphone', '14\tmodule-null-sink\tsink_name=other_sink', ''].join('\n');
    const svc = createVirtualOutService({ platform: 'linux', fs: fsWith({}), execFile: async (f, a) => { calls.push(a.join(' ')); return a[0] === 'list' ? ok(listing) : a[0] === 'load-module' ? ok('50\n') : ok(); } });
    await svc.micStart();
    expect(calls.filter((c) => c.startsWith('unload-module'))).toEqual(['unload-module 13', 'unload-module 12']);
    expect(calls.findIndex((c) => c.startsWith('load-module'))).toBeGreaterThan(calls.indexOf('unload-module 12'));
  });
  it('dispose unloads the microphone at once, twice is safe, and the camera starts again afterwards', async () => {
    const sync = [];
    let id = 70;
    const procs = [];
    const svc = createVirtualOutService({
      platform: 'linux', fs: fsWith({ video4: 'Dummy video device' }), binary: async () => '/f', readyTimeoutMs: 50,
      spawn: () => { const p = fakeProc({ ready: false }); procs.push(p); return p; },
      execFile: async (f, a) => (a[0] === 'load-module' ? ok(`${++id}\n`) : ok()),
      execFileSync: (f, a, o) => { sync.push([...a, o.timeout]); },
    });
    await svc.micStart();
    await svc.cameraStart({ width: 640, height: 480, fps: 30 });
    svc.dispose();
    svc.dispose();
    expect(sync).toEqual([['unload-module', '72', 2000], ['unload-module', '71', 2000]]);
    expect((await svc.status()).micRunning).toBe(false);
    await svc.cameraStart({ width: 640, height: 480, fps: 30 });
    expect(procs.length).toBe(2);
    await svc.cameraStop();
  });
  it('frame after the helper exits is a 410 and nothing is kept', async () => {
    const procs = [];
    const svc = createVirtualOutService({ platform: 'linux', fs: fsWith({ video4: 'Dummy video device' }), binary: async () => '/f', readyTimeoutMs: 50, spawn: () => { const p = fakeProc({ ready: false }); procs.push(p); return p; }, execFile: async () => ok() });
    await svc.cameraStart({ width: 640, height: 480, fps: 30 });
    procs[0].emit('close', 1);
    let err;
    try { svc.frame(Buffer.alloc(640 * 480 * 4)); } catch (e) { err = e; }
    expect(err.status).toBe(410);
    expect((await svc.status()).cameraRunning).toBe(false);
    expect(procs[0].stdin.listenerCount('drain')).toBe(0);
  });
  it('undoes the first module when the second fails', async () => {
    const calls = [];
    const svc = createVirtualOutService({ platform: 'linux', fs: fsWith({}), execFile: async (f, a) => { calls.push(a); return a[1] === 'module-remap-source' ? { code: 1, stdout: '', stderr: 'x' } : ok('7\n'); } });
    await expect(svc.micStart()).rejects.toThrow(/PulseAudio or PipeWire/);
    expect(calls.at(-1)).toEqual(['unload-module', '7']);
  });
  it('does nothing for the microphone elsewhere, and a Mac build without the helper has no camera', async () => {
    const s = createVirtualOutService({ platform: 'darwin' });
    expect((await s.micStart()).supported).toBe(false);
    expect((await s.status()).camera).toBe('unsupported');
    await expect(s.cameraStart({ width: 640, height: 480, fps: 30 })).rejects.toThrow(/not part of this build/);
  });
});
