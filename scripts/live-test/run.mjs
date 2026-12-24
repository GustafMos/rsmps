#!/usr/bin/env node
// Live test: streams the real desktop app to an RTMP receiver on this computer and scores what arrives. See README.md.
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { existsSync } from 'node:fs';
import { appendFile, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import * as S from './score.mjs';
import { summaryLine, writeReport } from './report.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = resolve(here, '../..');
const require = createRequire(import.meta.url);
const windows = process.platform === 'win32';
const WARMUP_MS = 4000;
/** --full: how many of the app's last pictures are tried for a captured one. */
const LOOK_BACK = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const timeout = (promise, ms, what) =>
  new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error(`${what} took more than ${ms / 1000} s.`)), ms);
    promise.then((v) => { clearTimeout(t); ok(v); }, (e) => { clearTimeout(t); no(e); });
  });

function options() {
  const { values: v } = parseArgs({
    options: {
      project: { type: 'string', default: join(here, 'demo-project.json') },
      app: { type: 'string', default: join(repo, '.desktop-stage') },
      electron: { type: 'string' },
      ffmpeg: { type: 'string' },
      out: { type: 'string' },
      quality: { type: 'string', default: '720p30' },
      kbps: { type: 'string', default: '0' },
      preview: { type: 'string', default: 'auto' },
      view: { type: 'string', default: 'output' },
      seconds: { type: 'string', default: '20' },
      camera: { type: 'string' },
      window: { type: 'string', default: '1600x1000' },
      full: { type: 'boolean', default: false },
      'software-gpu': { type: 'boolean', default: false },
    },
  });
  if (!v.ffmpeg || !v.out) throw new Error('Needed: --ffmpeg <path to an FFmpeg with libvmaf> and --out <folder>.');
  const list = (s) => s.split(',').map((x) => x.trim()).filter(Boolean);
  const cases = [];
  for (const quality of list(v.quality)) {
    if (!S.QUALITIES[quality]) throw new Error(`Unknown --quality ${quality}. One of: ${Object.keys(S.QUALITIES).join(', ')}.`);
    for (const k of list(v.kbps)) {
      const kbps = Number(k);
      if (!(kbps === 0 || (Number.isInteger(kbps) && kbps >= 200 && kbps <= 51000))) throw new Error(`--kbps ${k}: 0 or 200 to 51000.`);
      for (const p of list(v.preview)) {
        const preview = p === 'auto' ? 'auto' : Number(p);
        if (preview !== 'auto' && !(preview > 0 && preview <= 1)) throw new Error(`--preview ${p}: auto, or a number up to 1.`);
        for (const view of list(v.view)) {
          if (view !== 'output' && view !== 'other') throw new Error(`--view ${view}: output or other.`);
          cases.push({ name: `${quality}_${kbps || 'suggested'}k_preview-${preview}_view-${view}`, quality, kbps, preview, view });
        }
      }
    }
  }
  const seconds = Number(v.seconds);
  if (!(seconds >= 5 && seconds <= 600)) throw new Error('--seconds: 5 to 600.');
  const win = /^(\d+)x(\d+)$/.exec(v.window);
  if (!win) throw new Error('--window: like 1600x1000.');
  for (const [what, path] of [['--ffmpeg', v.ffmpeg], ['--project', v.project], ['--app', v.app], ...(v.camera ? [['--camera', v.camera]] : [])]) {
    if (!existsSync(path)) throw new Error(`${what}: ${path} does not exist.`);
  }
  return { ...v, ffmpeg: resolve(v.ffmpeg), app: resolve(v.app), out: resolve(v.out), camera: v.camera && resolve(v.camera), seconds, window: [Number(win[1]), Number(win[2])], cases };
}

/** The folder to put first in the app's PATH, holding the chosen FFmpeg under the name the app looks for. */
async function ffmpegFolder(ffmpeg, tmp) {
  if (windows) {
    if (basename(ffmpeg).toLowerCase() !== 'ffmpeg.exe') throw new Error('On Windows the file given to --ffmpeg must be called ffmpeg.exe.');
    return dirname(ffmpeg);
  }
  if (basename(ffmpeg) === 'ffmpeg') return dirname(ffmpeg);
  const bin = join(tmp, 'bin');
  await mkdir(bin);
  await symlink(ffmpeg, join(bin, 'ffmpeg'));
  return bin;
}

const freePort = () =>
  new Promise((ok, no) => {
    const s = createServer();
    s.on('error', no);
    s.listen(0, '127.0.0.1', () => {
      const { port } = s.address();
      s.close(() => ok(port));
    });
  });

/** FFmpeg as the RTMP server: one connection, ends when the stream ends. */
function receiver(ffmpeg, port, file) {
  const proc = spawn(ffmpeg, ['-hide_banner', '-nostdin', '-loglevel', 'error', '-y', '-listen', '1', '-i', `rtmp://127.0.0.1:${port}/live/test`, '-c', 'copy', file], { stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
  let log = '';
  proc.stderr.on('data', (d) => { log = (log + d).slice(-1500); });
  const done = new Promise((ok) => {
    proc.on('error', (e) => { log += e.message; ok(-1); });
    proc.on('close', ok);
  });
  return { proc, done, log: () => log.trim() };
}

async function ready(page) {
  await page.waitForFunction(() => !!window.__rsmpsIo && !!window.__rsmps, null, { timeout: 90_000 });
}

/** Close whatever the app asks at start (recovery, tips). */
async function dismissDialogs(page) {
  for (let i = 0; i < 5 && (await page.locator('.rs-dlg__scrim').count()); i++) {
    const keep = page.getByRole('button', { name: 'Keep as it was' });
    if (await keep.count()) await keep.first().evaluate((el) => el.click());
    else await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
}

async function fetchRecording(page, file) {
  const size = await page.evaluate(() => window.__lt.recordingSize());
  if (!size) throw new Error('The app recorded nothing (no MediaRecorder pieces).');
  await writeFile(file, Buffer.alloc(0));
  const step = 3 * 1024 * 1024;
  for (let at = 0; at < size; at += step) await appendFile(file, Buffer.from(await page.evaluate(([a, b]) => window.__lt.recordingPart(a, b), [at, at + step]), 'base64'));
}

/** Score pairs of pictures burst by burst. `pairs`: [{ burst, clean, other }]. */
async function scoreBursts(o, dir, pairs, q) {
  const bursts = [];
  for (const b of [...new Set(pairs.map((p) => p.burst))]) {
    const mine = pairs.filter((p) => p.burst === b);
    bursts.push(await S.scorePictures(o.ffmpeg, dir, mine.map((p) => p.other), mine.map((p) => p.clean), q.width, q.height, q.fps));
  }
  const sum = S.summarise(bursts);
  if (!sum.frames) throw new Error('No burst had two pictures to score.');
  return sum;
}

/**
 * --full. Which project frame a captured picture shows is found by rendering the last frames the app had drawn by then again, at the
 * preview size, and comparing; the one that fits is then rendered at full size.
 */
async function fullCheck(o, page, dir, work, setup, q, shots, drawn, presented, clean, arrived) {
  if (!o.full) return { measured: false, why: 'run with --full' };
  if (o.camera || setup.live.length) return { measured: false, why: `the picture comes from a live input (${setup.live.join(', ') || 'camera'}), so it cannot be rendered again` };
  await mkdir(join(dir, 'full'), { recursive: true });
  await page.evaluate((id) => window.__rsmps.ed.setViewed(id), setup.output);
  await page.waitForTimeout(1500);
  const cache = new Map();
  let wrongSize = null;
  const render = async (frame, proxy) => {
    const f = ((frame % setup.totalFrames) + setup.totalFrames) % setup.totalFrames;
    const key = `${proxy ?? 'full'}-${f}`;
    if (!cache.has(key)) {
      const r = await page.evaluate(([n, f, p, w, h]) => window.__lt.renderFrame(n, f, p, w, h), [setup.output, f, proxy, q.width, q.height]);
      const file = join(dir, 'full', `${key}.png`);
      await writeFile(file, Buffer.from(r.png, 'base64'));
      cache.set(key, { size: r.size, picture: await S.cleanYuv(o.ffmpeg, file) });
    }
    return cache.get(key);
  };
  const pairs = [];
  const lags = [];
  let checked = 0;
  let clear = 0;
  for (const s of shots) {
    const draw = drawn.get(s.id);
    const frames = [...new Set(presented.slice(Math.max(0, draw.presented - LOOK_BACK), draw.presented))];
    if (!frames.length) continue;
    const proxy = Math.min(1, Math.round((Number(draw.size.split('x')[0]) / setup.width) * 10000) / 10000);
    const candidates = [];
    for (const frame of frames) {
      const r = await render(frame, proxy);
      if (r.size !== draw.size) return { measured: false, why: `the preview renders at ${r.size} but the stream drew ${draw.size}` };
      candidates.push({ frame, error: S.lumaError(r.picture, clean.get(s.id), q.width, q.height) });
    }
    checked++;
    const a = S.bestAlignment(candidates);
    // the same frame rendered again is all but identical to what was captured
    if (!a.clear || a.best.error > 5) continue;
    lags.push(frames.length - 1 - frames.indexOf(a.best.frame));
    const full = await render(a.best.frame, null);
    const [fw, fh] = full.size.split('x').map(Number);
    const [dw, dh] = draw.size.split('x').map(Number);
    if (Math.abs(fw / fh - dw / dh) > 0.02) return { measured: false, why: `the full-size Output is ${full.size} but the stream drew ${draw.size}: a custom Output frame is not handled` };
    clear++;
    pairs.push({ burst: s.burst, full: full.picture, clean: clean.get(s.id), arrived: arrived.get(s.id) });
  }
  if (!checked) return { measured: false, why: 'the project frames the app drew are not known' };
  if (clear * 2 < checked) return { measured: false, why: `only ${clear} of ${checked} pictures matched one frame clearly better than its neighbours` };
  const preview = await scoreBursts(o, work, pairs.map((p) => ({ burst: p.burst, clean: p.full, other: p.clean })), q);
  const total = await scoreBursts(o, work, pairs.filter((p) => p.arrived).map((p) => ({ burst: p.burst, clean: p.full, other: p.arrived })), q);
  return { measured: true, preview, total, clear, checked, mostRendersBehind: Math.max(...lags) };
}

async function runCase(o, page, app, c, project, tmp, state) {
  const q = S.QUALITIES[c.quality];
  const dir = join(o.out, c.name);
  const work = join(tmp, c.name);
  await rm(dir, { recursive: true, force: true });
  await mkdir(join(dir, 'clean'), { recursive: true });
  await mkdir(work, { recursive: true });
  const port = await freePort();
  const url = `rtmp://127.0.0.1:${port}/live/test`;

  // a fresh page for every case, with the project and the stream settings in place
  await page.evaluate(
    async ({ project, settings }) => {
      const { projects } = window.__rsmpsIo;
      const open = await projects.listOpen();
      const p = await projects.createProject(project, project.name);
      for (const x of open) await projects.closeProject(x.id);
      await projects.setActive(p.id);
      await projects.saveProject(p.id, project);
      await projects.flush();
      localStorage.setItem('rsmps.stream.settings', JSON.stringify(settings));
    },
    // live: false, so the project loops and every frame can be rendered again afterwards
    { project, settings: { destinations: [{ id: 'd0', service: 'custom', url, on: true, shape: 'same' }], quality: c.quality, kbps: c.kbps, remember: false, live: false } },
  );
  await page.reload();
  await ready(page);
  await page.waitForFunction(() => !!window.__rsmpsIo.player.getState().imageSize, null, { timeout: 90_000 });
  await page.waitForTimeout(800);
  await dismissDialogs(page);

  const setup = await page.evaluate(
    ({ preview, view }) => {
      const { io, ed } = window.__rsmps;
      const g = ed.state.graph;
      const def = (n) => io.registry.get(n.type);
      const output = g.nodes.find((n) => n.id === ed.state.activeOutput && def(n)?.category === 'output') ?? g.nodes.find((n) => def(n)?.category === 'output');
      if (!output) return { error: 'the project has no Output node' };
      const live = [];
      const walk = (v) => {
        if (!v || typeof v !== 'object') return;
        if (typeof v.type === 'string' && typeof v.id === 'string') {
          const d = io.registry.get(v.type);
          if (d && (d.params?.liveTick || d.liveSlot)) live.push(v.type);
        }
        Object.values(v).forEach(walk);
      };
      walk(g.nodes);
      let viewed = output.id;
      if (view === 'other') {
        // the most upstream node that feeds the Output
        const seen = new Set();
        const queue = [output.id];
        const up = [];
        while (queue.length) {
          const at = queue.shift();
          for (const e of g.edges.filter((e) => e.to.node === at && !seen.has(e.from.node))) {
            seen.add(e.from.node);
            queue.push(e.from.node);
            up.push(e.from.node);
          }
        }
        viewed = up.at(-1);
        if (!viewed) return { error: 'nothing is wired into the Output, so there is no other node to view' };
      }
      window.__lt.follow(output.id, viewed === output.id);
      io.player.setProxy(preview);
      ed.setViewed(viewed);
      return { output: output.id, viewed, live, totalFrames: io.player.getState().totalFrames, projectFps: g.project.fps, width: g.project.width };
    },
    { preview: c.preview, view: c.view },
  );
  if (setup.error) throw new Error(`Cannot run this case: ${setup.error}.`);
  if (o.camera && !setup.live.length) throw new Error('--camera was given but the project has no live input node.');
  await page.waitForTimeout(800);
  await page.evaluate(() => window.__rsmpsIo.player.play());

  const arrivedFile = join(dir, 'arrived.mkv');
  const rx = receiver(o.ffmpeg, port, arrivedFile);
  state.receiver = rx;
  await sleep(1500);
  await page.getByRole('button', { name: 'Go live' }).first().evaluate((el) => el.click());
  const confirm = page.getByRole('dialog').getByRole('button', { name: 'Go live' });
  await confirm.waitFor();
  for (let i = 0; i < 60 && !(await confirm.isEnabled()); i++) await sleep(500);
  if (!(await confirm.isEnabled())) throw new Error('The Go live button stayed disabled.');
  await confirm.evaluate((el) => el.click());
  const status = () => page.evaluate(async () => (await window.__rsmpsIo.stream.info()).current);
  let current = null;
  for (let i = 0; i < 40 && !current; i++) {
    await sleep(500);
    current = await status();
  }
  if (!current) throw new Error(`The app did not go live. ${await page.evaluate(async () => (await window.__rsmpsIo.stream.info()).last?.error ?? '')} ${rx.log()}`);
  if (!(await page.evaluate(() => window.__lt.startSeen))) throw new Error('The address guard did not see the stream start; stopping.');
  await sleep(WARMUP_MS);
  await page.evaluate(([ms, b, n]) => window.__lt.arm(ms, b, n), [o.seconds * 1000, S.BURSTS, S.BURST_LENGTH]);
  const speeds = [];
  const until = Date.now() + o.seconds * 1000 + 300;
  while (Date.now() < until) {
    await sleep(Math.min(2000, Math.max(0, until - Date.now())));
    const now = await status();
    if (!now) throw new Error('The stream stopped during the measured time.');
    speeds.push(now.speed);
  }
  const range = await page.evaluate(() => window.__lt.disarm());
  await sleep(1500);
  await page.getByRole('button', { name: 'End stream' }).first().evaluate((el) => el.click());
  const code = await timeout(rx.done, 30_000, 'Waiting for the end of the stream');
  state.receiver = null;
  if (!existsSync(arrivedFile)) throw new Error(`Nothing was received (receiver exit ${code}). ${rx.log()}`);
  await page.waitForFunction(async () => !(await window.__rsmpsIo.stream.info()).current, null, { timeout: 30_000 });
  await page.evaluate(() => {
    const { player } = window.__rsmpsIo;
    player.pause();
    window.__lt.release = player.hold(); // a live camera keeps drawing while paused, which makes saving the pictures slow
  });

  // what the page kept
  const { draws, shots, recorder, presented } = await page.evaluate(() => ({ presented: window.__lt.frames, draws: window.__lt.draws, shots: window.__lt.shots.map((s) => ({ id: s.id, burst: s.burst })), recorder: window.__lt.recorder }));
  const firstFile = join(dir, recorder?.mimeType?.includes('matroska') ? 'first-encode.mkv' : 'first-encode.webm');
  await fetchRecording(page, firstFile);
  const drawn = new Map(draws.map((d) => [d.id, d]));
  const clean = new Map();
  for (let i = 0; i < shots.length; i++) {
    const png = join(dir, 'clean', `id-${shots[i].id}.png`);
    await writeFile(png, Buffer.from(await page.evaluate((i) => window.__lt.shotPng(i), i), 'base64'));
    clean.set(shots[i].id, await S.cleanYuv(o.ffmpeg, png));
  }
  const flat = [...clean.values()].filter((p) => S.isFlat(p, q.width, q.height)).length;
  if (flat * 2 >= clean.size) throw new Error(`${flat} of ${clean.size} captured pictures are one flat colour: the app drew nothing to score (on a machine without a graphics card try --software-gpu).`);

  // the arrived video
  const ids = await S.readIds(o.ffmpeg, arrivedFile);
  const packets = await S.readPackets(o.ffmpeg, arrivedFile);
  if (packets.length !== ids.length) throw new Error(`The received video has ${packets.length} packets but ${ids.length} decoded pictures.`);
  const times = packets.map((p) => p.pts);
  const stream = S.analyseArrived({ ids, times, draws: drawn, ...range, fps: q.fps });
  // before the measured time the stream may still be black (no number yet): only the measured part has to be readable
  const received = stream.lastIndex - stream.firstIndex + 1;
  if (stream.unreadable * 5 > received) throw new Error(`The frame number is unreadable in ${stream.unreadable} of ${received} received pictures.`);
  stream.blackAtStartSeconds = times[ids.findIndex((x) => x !== null)] - times[0];
  const matched = S.matchShots(shots, ids);
  const found = S.requireMatches(matched, 'received video');
  const got = matched.filter((m) => m.index >= 0);
  const frames = await S.videoFrames(o.ffmpeg, arrivedFile, got.map((m) => m.index), q.width, q.height);
  const arrivedById = new Map(got.map((m) => [m.id, frames.get(m.index)]));
  const arrived = await scoreBursts(o, work, got.map((m) => ({ burst: m.burst, clean: clean.get(m.id), other: frames.get(m.index) })), q);

  // the first encode (the app's own recording)
  const firstIds = await S.readIds(o.ffmpeg, firstFile);
  const firstMatched = S.matchShots(shots, firstIds);
  S.requireMatches(firstMatched, 'first encode');
  const firstGot = firstMatched.filter((m) => m.index >= 0);
  const firstFrames = await S.videoFrames(o.ffmpeg, firstFile, firstGot.map((m) => m.index), q.width, q.height);
  const first = await scoreBursts(o, work, firstGot.map((m) => ({ burst: m.burst, clean: clean.get(m.id), other: firstFrames.get(m.index) })), q);
  const cleanSelf = (await scoreBursts(o, work, got.map((m) => ({ burst: m.burst, clean: clean.get(m.id), other: clean.get(m.id) })), q)).vmaf;

  // colour matrix
  const difference = S.planeDifference(got.map((m) => [frames.get(m.index), clean.get(m.id)]), q.width, q.height);
  const colour = { difference, matrix: 'bt709', note: 'No plane differs by more than 1 level.' };
  if (Math.max(...Object.values(difference).map(Math.abs)) > 1) {
    const clean601 = new Map();
    for (const m of got) clean601.set(m.id, await S.cleanYuv(o.ffmpeg, join(dir, 'clean', `id-${m.id}.png`), 'bt601'));
    const d601 = S.planeDifference(got.map((m) => [frames.get(m.index), clean601.get(m.id)]), q.width, q.height);
    const total = (d) => Math.abs(d.y) + Math.abs(d.u) + Math.abs(d.v);
    colour.difference601 = d601;
    if (total(d601) < total(difference)) {
      colour.matrix = 'bt601';
      colour.vmafAgainstBt601 = (await scoreBursts(o, work, got.map((m) => ({ burst: m.burst, clean: clean601.get(m.id), other: frames.get(m.index) })), q)).vmaf;
      colour.note = `The video fits bt601 better than bt709 (against bt601: Y ${d601.y.toFixed(2)}, U ${d601.u.toFixed(2)}, V ${d601.v.toFixed(2)}; quality against bt601 ${colour.vmafAgainstBt601.toFixed(1)}). A player that assumes bt709 shows slightly wrong colours.`;
    } else {
      colour.note = `A plane differs by more than 1 level; bt709 still fits better than bt601 (bt601: Y ${d601.y.toFixed(2)}, U ${d601.u.toFixed(2)}, V ${d601.v.toFixed(2)}).`;
    }
  }

  // one picture to look at: from the middle of the middle burst that has matches
  const pick = got.filter((m) => m.burst === got[Math.floor(got.length / 2)].burst);
  const shown = pick[Math.floor(pick.length / 2)];
  await S.sideBySide(o.ffmpeg, work, join(dir, 'side-by-side.png'), clean.get(shown.id), frames.get(shown.index), q.width, q.height, colour.matrix);

  await page.evaluate(() => window.__lt.release());
  const full = await fullCheck(o, page, dir, work, setup, q, shots, drawn, presented, clean, arrivedById);

  const measured = draws.filter((d) => d.id >= range.startId && d.id <= range.endId);
  return {
    name: c.name,
    size: `${q.width}x${q.height}`,
    fps: q.fps,
    askedKbps: c.kbps || q.kbps,
    preview: c.preview,
    view: c.view,
    seconds: o.seconds,
    projectFps: setup.projectFps,
    ffmpegSpeed: S.mean(speeds),
    recorder,
    stream: { ...stream, firstIndex: undefined, lastIndex: undefined },
    bitrate: S.bitrateStats(packets, times[stream.firstIndex], times[stream.lastIndex] + 1 / q.fps),
    drawnSizes: S.sizeShares(measured),
    captured: shots.length,
    matched: found,
    arrived,
    first,
    cleanSelf,
    colour,
    full,
  };
}

async function main() {
  const o = options();
  const project = JSON.parse(await readFile(o.project, 'utf8'));
  if (project.schema !== 'rsmps/graph') throw new Error('--project must be an RSMPS graph (.json).');
  const filters = (await S.run(o.ffmpeg, ['-filters'])).toString();
  if (!/\slibvmaf\s/.test(filters)) throw new Error('This FFmpeg has no libvmaf filter.');
  const electron = o.electron ? resolve(o.electron) : require(join(repo, 'node_modules/electron'));
  const { _electron } = require('playwright');
  await mkdir(o.out, { recursive: true });
  const tmp = await mkdtemp(join(tmpdir(), 'rsmps-live-test-'));
  const state = { app: null, receiver: null };
  let cleaning = null;
  const cleanup = () =>
    (cleaning ??= (async () => {
      state.receiver?.proc.kill();
      if (state.app) {
        const proc = state.app.process();
        await timeout(state.app.close(), 10_000, 'Closing the app').catch(() => proc.kill('SIGKILL'));
      }
      await rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 });
    })());
  for (const signal of ['SIGINT', 'SIGTERM']) process.on(signal, () => void cleanup().finally(() => process.exit(130)));

  const results = [];
  try {
    const bin = await ffmpegFolder(o.ffmpeg, tmp);
    const env = { ...process.env };
    const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH';
    env[pathKey] = bin + (windows ? ';' : ':') + (env[pathKey] ?? '');
    const args = [
      ...(process.platform === 'linux' ? ['--no-sandbox', ...(o['software-gpu'] ? [] : ['--use-angle=vulkan'])] : []),
      // a machine without a graphics card: draw with SwiftShader (without it the app's WebGPU canvas can stay empty)
      ...(o['software-gpu'] ? ['--use-vulkan=swiftshader', '--use-angle=swiftshader', '--enable-features=Vulkan', '--enable-unsafe-webgpu', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] : []),
      ...(o.camera ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-video-capture=${o.camera}`] : []),
      `--user-data-dir=${join(tmp, 'profile')}`,
      o.app,
    ];
    state.app = await _electron.launch({ executablePath: electron, args, env, handleSIGINT: false, handleSIGTERM: false, timeout: 90_000 });
    const page = await state.app.firstWindow();
    page.setDefaultTimeout(30_000);
    await state.app.evaluate(({ BrowserWindow }, [w, h]) => {
      const win = BrowserWindow.getAllWindows()[0];
      win.unmaximize();
      win.setContentSize(w, h);
    }, o.window);
    const hook = await readFile(join(here, 'page-hook.js'), 'utf8');
    await page.addInitScript(`window.__ltStampBits = ${S.stampBits.toString()};\n${hook}`);
    await page.reload();
    await ready(page);

    for (const c of o.cases) {
      let result;
      try {
        result = await runCase(o, page, state.app, c, project, tmp, state);
      } catch (err) {
        result = { name: c.name, failed: String(err?.message ?? err).slice(0, 800) };
        state.receiver?.proc.kill();
        state.receiver = null;
        await mkdir(join(o.out, c.name), { recursive: true });
        await page.screenshot({ path: join(o.out, c.name, 'failed.png') }).catch(() => undefined);
        await page.evaluate(async () => { const i = await window.__rsmpsIo.stream.info(); if (i.current) await window.__rsmpsIo.stream.stop?.(i.current.id); }).catch(() => undefined);
      }
      results.push(result);
      console.log(summaryLine(result));
      await writeReport(o.out, results, { platform: process.platform, softwareGpu: o['software-gpu'], project: basename(o.project), window: o.window.join('x') });
    }
  } finally {
    await cleanup();
  }
  console.log(`Report: ${join(o.out, 'report.md')}`);
  if (results.some((r) => r.failed)) process.exitCode = 1;
}

main().catch((err) => {
  console.error(`live test: ${err?.message ?? err}`);
  process.exitCode = 1;
});
