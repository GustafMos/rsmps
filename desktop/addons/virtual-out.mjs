// "Use RSMPS in other apps": the Output picture as a webcam and the Output sound as a microphone.
//
//   Picture: the page draws the Output at a fixed size and posts raw RGBA frames here. On Windows they go to our own helper
//   (resources/camera/rsmps-camera.exe, the "RSMPS Camera" device); on a Mac to our helper that writes into OBS's virtual camera
//   (desktop/native/camera-mac; OBS stays closed); on Linux to FFmpeg, which writes them to a v4l2loopback device.
//   Sound: the page plays the sound into an output device of its choosing. Only Linux needs help from here: a virtual
//   microphone is made with `pactl` and removed again when it is switched off or the app quits.
//
// Nothing is installed, registered or started until the page asks. All process starting is injected, so this is testable.
import { spawn as nodeSpawn, execFile as nodeExecFile, execFileSync as nodeExecFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';

export class VirtualOutError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** The sizes the camera can have. The page picks one of these; nothing else is accepted (width is a multiple of 4). */
export const CAMERA_SIZES = [
  { id: '480p30', width: 640, height: 480, fps: 30 },
  { id: '720p30', width: 1280, height: 720, fps: 30 },
  { id: '1080p30', width: 1920, height: 1080, fps: 30 },
];

export const CAMERA_NAME = 'RSMPS Camera';
const OBS_APP = '/Applications/OBS.app';
const SINK = 'rsmps_mic';
const SOURCE = 'rsmps_microphone';

/** The size asked for, if it is one of the fixed sizes. */
export function pickSize(body) {
  const w = Number(body?.width);
  const h = Number(body?.height);
  const f = Number(body?.fps);
  const s = CAMERA_SIZES.find((x) => x.width === w && x.height === h && x.fps === f);
  if (!s) throw new VirtualOutError('That camera size is not offered.');
  return s;
}

/** Which /sys/class/video4linux entry is a loopback camera we can write to. `entries` is [{ dev: 'video2', name: '...' }]. */
export function pickLoopback(entries) {
  const looks = (n) => /RSMPS Camera|Dummy video device|v4l2loopback|loopback/i.test(n);
  const hits = entries.filter((e) => looks(e.name));
  const best = hits.find((e) => /RSMPS Camera/i.test(e.name)) ?? hits[0];
  return best ? `/dev/${best.dev}` : null;
}

/** FFmpeg arguments that turn raw RGBA frames on stdin into a v4l2 camera. */
export function v4l2Args({ width, height, fps, device }) {
  return ['-hide_banner', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgba', '-s', `${width}x${height}`, '-r', String(fps), '-i', '-', '-f', 'v4l2', '-pix_fmt', 'yuv420p', device];
}

/** PowerShell text that runs `exe arg` as administrator and exits with its exit code. A declined permission prompt exits 1223. */
export function elevateCommand(exe, arg) {
  const q = (s) => `'${String(s).replace(/'/g, "''")}'`;
  return `try { $p = Start-Process -FilePath ${q(exe)} -ArgumentList ${q(arg)} -Verb RunAs -Wait -WindowStyle Hidden -PassThru -ErrorAction Stop; exit $p.ExitCode } catch { if ($_.Exception.Message -match 'cancel') { exit 1223 } else { [Console]::Error.WriteLine($_.Exception.Message); exit 1 } }`;
}

/**
 * @param {{
 *   platform?: string,
 *   exe?: string | null,
 *   binary?: () => Promise<string | null>,
 *   spawn?: typeof nodeSpawn,
 *   execFile?: (file: string, args: string[], opts?: object) => Promise<{ code: number, stdout: string, stderr: string }>,
 *   fs?: { existsSync: (p: string) => boolean, readFileSync: (p: string, enc: string) => string, readdirSync: (p: string) => string[] },
 *   execFileSync?: (file: string, args: string[], opts?: object) => unknown,
 *   readyTimeoutMs?: number,
 * }} cfg
 */
export function createVirtualOutService({ platform = process.platform, exe = null, binary = async () => null, spawn = nodeSpawn, execFile = runFile, fs = { existsSync, readFileSync, readdirSync }, execFileSync = nodeExecFileSync, readyTimeoutMs = 6000 } = {}) {
  /** @type {null | { proc: import('node:child_process').ChildProcess, size: typeof CAMERA_SIZES[number], busy: boolean, ended: boolean, frames: number, dropped: number, error: string | null }} */
  let cam = null;
  /** Module numbers made by us for the Linux virtual microphone (null = not running). */
  let mic = null;
  let lastError = null;

  const helper = platform === 'win32' || platform === 'darwin';
  const hasExe = () => helper && !!exe && fs.existsSync(exe);

  function loopbackDevice() {
    try {
      const base = '/sys/class/video4linux';
      const entries = fs
        .readdirSync(base)
        .filter((d) => /^video\d+$/.test(d))
        .map((d) => {
          let name = '';
          try {
            name = fs.readFileSync(`${base}/${d}/name`, 'utf8').trim();
          } catch {
            /* unreadable: not ours */
          }
          return { dev: d, name };
        });
      return pickLoopback(entries);
    } catch {
      return null;
    }
  }

  async function status() {
    const base = { platform, device: null, cameraRunning: !!cam, micRunning: !!mic, error: lastError };
    if (platform === 'win32') {
      if (!hasExe()) return { ...base, camera: 'unsupported' };
      const r = await execFile(exe, ['status']);
      return { ...base, camera: r.code === 0 && /^registered/m.test(r.stdout) ? 'ready' : 'needs-setup' };
    }
    if (platform === 'darwin') {
      if (!hasExe()) return { ...base, camera: 'unsupported' };
      const r = await execFile(exe, ['status']);
      if (r.code === 0 && /^ready/m.test(r.stdout)) return { ...base, camera: 'ready' };
      return { ...base, camera: fs.existsSync(OBS_APP) ? 'needs-obs-camera' : 'needs-obs' };
    }
    if (platform === 'linux') {
      const device = loopbackDevice();
      if (!device) return { ...base, camera: 'needs-loopback' };
      if (!(await binary())) return { ...base, device, camera: 'needs-ffmpeg' };
      return { ...base, device, camera: 'ready' };
    }
    return { ...base, camera: 'unsupported' };
  }

  async function elevated(arg) {
    if (platform !== 'win32' || !hasExe()) throw new VirtualOutError('The RSMPS Camera is not part of this build of the app.', 409);
    if (arg === 'unregister') await cameraStop();
    const r = await execFile('powershell', ['-NoProfile', '-NonInteractive', '-Command', elevateCommand(exe, arg)]);
    if (r.code === 0) return status();
    if (r.code === 1223) throw new VirtualOutError('Windows asked for permission and it was not given, so nothing was changed. Press the button again and choose Yes.', 409);
    throw new VirtualOutError(`${arg === 'register' ? 'The RSMPS Camera could not be set up' : 'The RSMPS Camera could not be removed'}${r.stderr.trim() ? `: ${r.stderr.trim().split('\n')[0].slice(0, 200)}` : '.'}`, 500);
  }

  async function cameraStart(body) {
    const size = pickSize(body);
    if (cam) await cameraStop();
    let cmd;
    let args;
    if (platform === 'win32') {
      if (!hasExe()) throw new VirtualOutError('The RSMPS Camera is not part of this build of the app.', 409);
      const s = await status();
      if (s.camera !== 'ready') throw new VirtualOutError('Set up the RSMPS Camera first.', 409);
      cmd = exe;
      args = ['send', String(size.width), String(size.height), String(size.fps)];
    } else if (platform === 'darwin') {
      if (!hasExe()) throw new VirtualOutError('The camera helper is not part of this build of the app.', 409);
      const s = await status();
      if (s.camera !== 'ready') throw new VirtualOutError('Switch the camera on in OBS once first (see the steps shown).', 409);
      cmd = exe;
      args = ['send', String(size.width), String(size.height), String(size.fps)];
    } else if (platform === 'linux') {
      const s = await status();
      if (s.camera === 'needs-loopback') throw new VirtualOutError('No virtual camera device was found. Install it first (see the steps shown).', 409);
      if (s.camera === 'needs-ffmpeg') throw new VirtualOutError('The camera uses the FFmpeg add-on, which is not installed yet.', 409);
      cmd = await binary();
      args = v4l2Args({ ...size, device: s.device });
    } else throw new VirtualOutError('The camera for other apps is not available on this computer yet.', 409);

    const proc = spawn(cmd, args, { stdio: ['pipe', 'pipe', 'pipe'], windowsHide: true });
    const c = { proc, size, busy: false, ended: false, frames: 0, dropped: 0, error: null };
    let stderr = '';
    proc.stderr?.on('data', (d) => {
      stderr = (stderr + d.toString()).slice(-2000);
    });
    proc.stdin?.on('error', () => undefined);
    proc.on('error', (err) => end(c, `The camera program could not start: ${err.message}`));
    proc.on('close', (code) => end(c, code === 0 ? null : explain(stderr)));
    cam = c;
    lastError = null;
    // Windows and Mac: the helper says "ready" when the device accepts frames. Linux: FFmpeg has no ready line; a quick death is the failure.
    await new Promise((resolve) => {
      let done = false;
      const fin = () => {
        if (!done) {
          done = true;
          clearTimeout(timer);
          resolve();
        }
      };
      const timer = setTimeout(fin, helper ? readyTimeoutMs : Math.min(readyTimeoutMs, 800));
      if (helper) proc.stdout?.on('data', (d) => /ready/.test(d.toString()) && fin());
      proc.once('close', fin);
      proc.once('error', fin);
    });
    if (c.ended) {
      const why = c.error ?? 'The camera stopped as soon as it started.';
      throw new VirtualOutError(why, 500);
    }
    return { ...(await status()), size: size.id };
  }

  function end(c, error) {
    if (c.ended) return;
    c.ended = true;
    c.proc.stdin?.removeAllListeners('drain');
    if (error && !c.error) c.error = error;
    if (cam === c) {
      cam = null;
      lastError = c.error;
    }
  }

  function explain(text) {
    // The Mac helper writes one plain sentence.
    if (platform === 'darwin' && text.trim()) return text.trim().split('\n').pop().slice(0, 200);
    if (/Permission denied/i.test(text)) return 'This computer did not let RSMPS write to the virtual camera. Add your user to the "video" group, then log in again.';
    if (/No such file|not a v4l2|Inappropriate ioctl|Invalid argument/i.test(text)) return 'The virtual camera device did not accept the picture. Check that it was loaded with exclusive_caps=1.';
    const last = text.trim().split('\n').pop();
    return last ? `The camera stopped: ${last.slice(0, 200)}` : 'The camera stopped unexpectedly.';
  }

  /** One frame of w*h*4 bytes. Returns false when it was dropped (the helper has not caught up yet). */
  function frame(buf) {
    const c = cam;
    if (!c || c.ended) throw new VirtualOutError(c?.error ?? 'The camera is not on.', 410);
    if (buf.byteLength !== c.size.width * c.size.height * 4) throw new VirtualOutError('That picture is not the size of the camera.');
    if (c.busy || !c.proc.stdin?.writable) {
      c.dropped++;
      return false;
    }
    c.frames++;
    if (!c.proc.stdin.write(buf)) {
      c.busy = true;
      c.proc.stdin.once('drain', () => {
        c.busy = false;
      });
    }
    return true;
  }

  async function cameraStop() {
    const c = cam;
    if (!c) return { ...(await status()) };
    cam = null;
    c.ended = true;
    try {
      c.proc.stdin?.end();
    } catch {
      /* closed */
    }
    await new Promise((resolve) => {
      const t = setTimeout(() => {
        try {
          c.proc.kill();
        } catch {
          /* gone */
        }
        resolve();
      }, 1500);
      c.proc.once('close', () => {
        clearTimeout(t);
        resolve();
      });
    });
    return status();
  }

  /** Linux: a virtual microphone named RSMPS-Microphone. Elsewhere there is nothing to do here. */
  async function micStart() {
    if (platform !== 'linux') return { supported: false, running: false };
    if (mic) return { supported: true, running: true };
    await unloadLeftovers();
    const load = async (args) => {
      const r = await execFile('pactl', ['load-module', ...args]);
      const id = Number(r.stdout.trim());
      if (r.code !== 0 || !Number.isInteger(id)) throw new VirtualOutError('The virtual microphone could not be made. Check that PulseAudio or PipeWire is running.', 500);
      return id;
    };
    const ids = [];
    try {
      ids.push(await load([`module-null-sink`, `sink_name=${SINK}`, 'sink_properties=device.description=RSMPS-Microphone-Out']));
      ids.push(await load(['module-remap-source', `master=${SINK}.monitor`, `source_name=${SOURCE}`, 'source_properties=device.description=RSMPS-Microphone']));
    } catch (err) {
      for (const id of ids) await execFile('pactl', ['unload-module', String(id)]);
      throw err;
    }
    mic = ids;
    return { supported: true, running: true };
  }

  /** Modules a crashed earlier run left behind (our two names only), newest first. */
  async function unloadLeftovers() {
    const r = await execFile('pactl', ['list', 'short', 'modules']);
    if (r.code !== 0) return;
    const ids = [];
    for (const line of r.stdout.split('\n')) {
      const [id, , args = ''] = line.split('\t');
      if (/^\d+$/.test(id ?? '') && (new RegExp(`(^|\\s)sink_name=${SINK}(\\s|$)`).test(args) || new RegExp(`(^|\\s)source_name=${SOURCE}(\\s|$)`).test(args))) ids.push(Number(id));
    }
    for (const id of ids.sort((a, b) => b - a)) await execFile('pactl', ['unload-module', String(id)]);
  }

  async function micStop() {
    const ids = mic;
    mic = null;
    if (ids) for (const id of [...ids].reverse()) await execFile('pactl', ['unload-module', String(id)]);
    return { supported: platform === 'linux', running: false };
  }

  return {
    status,
    setup: () => elevated('register'),
    remove: () => elevated('unregister'),
    cameraStart,
    cameraStop,
    frame,
    micStart,
    micStop,
    /** The page went away or the app quits: leave nothing running. Safe to call twice; the service works again afterwards. */
    dispose() {
      const c = cam;
      cam = null;
      if (c) {
        c.ended = true;
        try {
          c.proc.kill();
        } catch {
          /* gone */
        }
      }
      const ids = mic;
      mic = null;
      if (ids) {
        for (const id of [...ids].reverse()) {
          try {
            execFileSync('pactl', ['unload-module', String(id)], { timeout: 2000, stdio: 'ignore' });
          } catch {
            /* already gone */
          }
        }
      }
    },
  };
}

/** Run a program to the end; never throws (a program that cannot start has code -1). */
function runFile(file, args) {
  return new Promise((resolve) => {
    try {
      nodeExecFile(file, args, { windowsHide: true, timeout: 120000 }, (err, stdout, stderr) => {
        const code = err ? (typeof err.code === 'number' ? err.code : -1) : 0;
        resolve({ code, stdout: String(stdout ?? ''), stderr: String(stderr ?? err?.message ?? '') });
      });
    } catch (err) {
      resolve({ code: -1, stdout: '', stderr: String(err?.message ?? err) });
    }
  });
}
