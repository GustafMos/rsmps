// "Track Camera" pipeline for the desktop app: COLMAP only (find features, match neighbouring frames, solve the cameras), run as child
// processes. No undistorting, no Brush, no splat training. Runs in the Electron main process; no Electron imports, so the whole pipeline can
// be tested with plain Node and fake programs.
//
// It reuses the safe parts of the Splat from Video service (desktop/addons/splat-train.mjs: argument arrays only, never a shell; process
// trees killed on cancel; per-step timeouts; log parsing) and its COLMAP argument sets (feature_extractor with ONE SIMPLE_RADIAL camera,
// sequential_matcher, mapper). The renderer sends frames one by one, starts the job, polls it, and reads the solved model back.
// Result: the solved cameras (world-to-camera poses), the best-tracked sparse points with the first and last frame that saw each, and the
// mean reprojection error.
import { randomBytes } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, statfsSync, writeFileSync } from 'node:fs';
import { spawn } from 'node:child_process';
import { join } from 'node:path';
import { parseCamerasBin, parseImagesBin } from '../../src/engine/lib/colmap.ts';
import { cleanSettings, colmapArgs, inside, matcherFor, overall, parseProgress, pickModel, runTool } from './splat-train.mjs';

export class CameraTrackError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

/** Frames at most (COLMAP is slow above ~600; the node warns first). */
export const MAX_FRAMES = 1500;
export const MAX_FRAME_BYTES = 24 * 1024 * 1024;
/** The sparse points handed back at most: the best-tracked ones. */
export const MAX_POINTS = 3000;
/** Exhaustive matching (every pair) is quadratic: above this many frames the job says it will be slow. */
export const EXHAUSTIVE_SLOW = 150;

const NAME_RE = /^frame_\d{5}\.(jpg|png)$/;
export function safeTrackFrameName(name) {
  if (typeof name !== 'string' || !NAME_RE.test(name)) throw new CameraTrackError('Bad frame name.');
  return name;
}

/** Settings from the renderer, reduced to fixed choices and clamped numbers (nothing else ever reaches a command line). */
export function cleanTrackSettings(raw = {}) {
  const s = cleanSettings({ input: 'video', matcher: raw.matcher, solver: 'incremental', singleCamera: true, threads: raw.threads, quality: 'normal' });
  return { ...s, input: 'video', solver: 'incremental', singleCamera: true };
}

/** Where each step sits in the overall bar, and its name for the panel. */
export const TRACK_STEPS = [
  { id: 'extract', label: 'Find features', from: 0, to: 0.15 },
  { id: 'match', label: 'Match frames', from: 0.15, to: 0.4 },
  { id: 'solve', label: 'Solve cameras', from: 0.4, to: 1 },
];

const MIN = 60_000;
export const TRACK_TIMEOUTS = { extract: 60 * MIN, match: 120 * MIN, solve: 240 * MIN };

/** A readable message for a failed step, from its exit code and the end of its log. Pure. */
export function explainTrackFailure(step, code, log, extra = {}) {
  const tail = String(log ?? '').slice(-6000);
  const label = TRACK_STEPS.find((s) => s.id === step)?.label ?? step;
  if (extra.timedOut) return `${label} took longer than ${Math.round(extra.timedOut / MIN)} minutes and was stopped. Try Every 2nd frame, a shorter part of the clip (Use from / Use until) or a smaller Max side.`;
  if (extra.spawnError) return `The program could not be started (${extra.spawnError}). Check the COLMAP add-on in Plugins > Official add-ons.`;
  if (step === 'extract') return /No images found|could not read|Failed to read image/i.test(tail) ? 'COLMAP could not read the frames.' : `COLMAP could not find features in the frames (exit code ${code}).`;
  if (step === 'match') return `COLMAP could not match the frames (exit code ${code}).`;
  if (step === 'solve') {
    if (/No images with matches/.test(tail)) return 'No two frames share recognisable detail, so no camera could be placed. Tracking needs sharp, textured footage (plain walls, sky, water and motion blur do not work).';
    if (/No good initial image pair|initial image pair/i.test(tail) && /Failed to create|No (sparse )?model/i.test(tail)) return 'COLMAP found no good starting point: the camera has to MOVE (not only turn on the spot, as on a tripod) and the footage needs sharp texture.';
    if (/Failed to create any sparse model/.test(tail)) return 'COLMAP could not place the camera. Use footage where the camera moves, keep it sharp and textured, and avoid large moving objects.';
    return `COLMAP could not solve the cameras (exit code ${code}).`;
  }
  return `${step} failed (exit code ${code}).`;
}

const ab = (b) => b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength);

/**
 * The solved model as the renderer wants it: cameras, placed images (world-to-camera), the best-tracked sparse points as x y z with the first
 * and last frame INDEX (among the frames sent) that saw each, and the mean reprojection error. Reads COLMAP's binary model (points3D.bin: id u64,
 * xyz f64 x 3, rgb u8 x 3, error f64, track length u64, then (image id u32, point2D index u32) per observation). Pure apart from reading files.
 */
export function trackModelJson(modelDir, maxPoints = MAX_POINTS) {
  const cameras = [...parseCamerasBin(ab(readFileSync(join(modelDir, 'cameras.bin')))).values()];
  const images = parseImagesBin(ab(readFileSync(join(modelDir, 'images.bin'))));
  const indexOfId = new Map();
  for (const im of images) {
    const m = /(\d+)\.\w+$/.exec(im.name);
    if (m) indexOfId.set(im.id, Number(m[1]));
  }
  const raw = readFileSync(join(modelDir, 'points3D.bin'));
  const dv = new DataView(raw.buffer, raw.byteOffset, raw.byteLength);
  let o = 0;
  const u64 = () => {
    const v = dv.getUint32(o, true) + dv.getUint32(o + 4, true) * 2 ** 32;
    o += 8;
    return v;
  };
  const n = u64();
  const pts = [];
  let errSum = 0;
  for (let i = 0; i < n; i++) {
    u64();
    const x = dv.getFloat64(o, true), y = dv.getFloat64(o + 8, true), z = dv.getFloat64(o + 16, true);
    o += 24 + 3;
    const err = dv.getFloat64(o, true);
    o += 8;
    const len = u64();
    let first = Infinity, last = -Infinity;
    for (let k = 0; k < len; k++) {
      const idx = indexOfId.get(dv.getUint32(o, true));
      o += 8;
      if (idx !== undefined) {
        if (idx < first) first = idx;
        if (idx > last) last = idx;
      }
    }
    errSum += err;
    if (len >= 3 && first <= last) pts.push({ x, y, z, len, first, last });
  }
  // the points that more frames agree on are the most reliable ones
  pts.sort((a, b) => b.len - a.len);
  const keep = pts.slice(0, maxPoints);
  const round = (v) => Math.round(v * 1e5) / 1e5;
  return {
    cameras,
    images: images.map((i) => ({ name: i.name, q: i.q, t: i.t, cameraId: i.cameraId })),
    points: keep.flatMap((p) => [round(p.x), round(p.y), round(p.z)]),
    tracks: keep.flatMap((p) => [p.first, p.last]),
    error: n ? errSum / n : 0,
  };
}

function freeBytes(dir) {
  try {
    const s = statfsSync(dir);
    return Number(s.bavail) * Number(s.bsize);
  } catch {
    return Infinity; // unknown: do not block
  }
}

const JOB_TTL_MS = 24 * 60 * MIN;

/**
 * @param {{ root: string, tools: () => Promise<{ colmap: { path: string, gpu: boolean } | null }>, free?: (dir: string) => number, spawnImpl?: typeof spawn }} cfg
 */
export function createCameraTrackService({ root, tools, free = freeBytes, spawnImpl = spawn }) {
  const jobsDir = join(root, 'jobs');
  mkdirSync(jobsDir, { recursive: true });
  // forget jobs of earlier sessions
  for (const d of readdirSync(jobsDir)) {
    try {
      if (Date.now() - statSync(join(jobsDir, d)).mtimeMs > JOB_TTL_MS || !/^[0-9a-f]{16}$/.test(d)) rmSync(join(jobsDir, d), { recursive: true, force: true });
    } catch {
      /* in use or gone */
    }
  }
  /** @type {Map<string, any>} */
  const jobs = new Map();
  const need = (id) => {
    const j = typeof id === 'string' && /^[0-9a-f]{16}$/.test(id) ? jobs.get(id) : null;
    if (!j) throw new CameraTrackError('Unknown or finished tracking job.', 404);
    return j;
  };
  const view = (j) => ({
    id: j.id,
    state: j.state,
    step: j.step,
    stepLabel: TRACK_STEPS.find((s) => s.id === j.step)?.label ?? '',
    progress: j.progress,
    note: j.note,
    frames: j.frames.length,
    ...(j.error ? { error: j.error } : {}),
    warnings: j.warnings,
    ...(j.report ? { report: j.report } : {}),
  });

  async function status() {
    const t = await tools();
    return { available: !!t.colmap, missing: t.colmap ? [] : ['colmap'], colmapGpu: !!t.colmap?.gpu, active: [...jobs.values()].some((j) => j.state === 'running') };
  }

  function create() {
    if ([...jobs.values()].some((j) => j.state === 'running')) throw new CameraTrackError('A camera track is already running. Wait for it or cancel it.', 409);
    const id = randomBytes(8).toString('hex');
    const dir = join(jobsDir, id);
    mkdirSync(join(dir, 'images'), { recursive: true });
    mkdirSync(join(dir, 'logs'), { recursive: true });
    const j = { id, dir, state: 'receiving', step: '', progress: 0, note: '', frames: [], bytes: 0, warnings: [], error: '', report: null, abort: new AbortController() };
    jobs.set(id, j);
    return view(j);
  }

  function addFrame(id, name, bytes) {
    const j = need(id);
    if (j.state !== 'receiving') throw new CameraTrackError('This job is no longer accepting frames.', 409);
    safeTrackFrameName(name);
    if (j.frames.includes(name)) throw new CameraTrackError('That frame was already sent.', 409);
    if (j.frames.length >= MAX_FRAMES) throw new CameraTrackError(`At most ${MAX_FRAMES} frames. Use Every 2nd frame or a shorter part of the clip.`);
    if (!bytes?.length || bytes.length > MAX_FRAME_BYTES) throw new CameraTrackError('A frame must be a JPEG or PNG of at most 24 MB.');
    const jpeg = bytes[0] === 0xff && bytes[1] === 0xd8;
    const png = bytes[0] === 0x89 && bytes[1] === 0x50;
    if (!jpeg && !png) throw new CameraTrackError('A frame must be a JPEG or PNG file.');
    const file = join(j.dir, 'images', name);
    if (!inside(join(j.dir, 'images'), file)) throw new CameraTrackError('Bad frame name.');
    writeFileSync(file, bytes);
    j.frames.push(name);
    j.bytes += bytes.length;
    return { frames: j.frames.length };
  }

  async function step(j, id, bin, args) {
    if (j.abort.signal.aborted) throw new CameraTrackError('Cancelled.', 499);
    j.step = id;
    j.progress = overall(id, 0, 1, TRACK_STEPS);
    j.note = TRACK_STEPS.find((s) => s.id === id)?.label ?? id;
    const started = Date.now();
    const r = await runTool(bin, args, {
      cwd: j.dir,
      timeoutMs: TRACK_TIMEOUTS[id],
      signal: j.abort.signal,
      logFile: join(j.dir, 'logs', `${id}.log`),
      spawnImpl,
      onLine: (line) => {
        const p = parseProgress(id, line, { frames: j.frames.length });
        if (!p) return;
        j.progress = overall(id, p.done, p.total, TRACK_STEPS);
        j.note = `${TRACK_STEPS.find((s) => s.id === id)?.label}: ${p.done} of ${p.total}`;
      },
    });
    j.timings[id] = (Date.now() - started) / 1000;
    if (j.abort.signal.aborted) throw new CameraTrackError('Cancelled.', 499);
    if (r.code !== 0) throw new CameraTrackError(explainTrackFailure(id, r.code, r.log, r), 500);
    return r;
  }

  async function pipeline(j, s) {
    const t = await tools();
    if (!t.colmap) throw new CameraTrackError('Missing add-on: COLMAP. Install it in Plugins > Official add-ons (either build; Brush is not needed).', 409);
    const p = { db: join(j.dir, 'database.db'), images: join(j.dir, 'images'), sparse: join(j.dir, 'sparse') };
    for (const v of Object.values(p)) if (!inside(j.dir, v)) throw new CameraTrackError('Bad work folder.', 500);
    mkdirSync(p.sparse, { recursive: true });
    const matcher = matcherFor(s, j.frames.length);
    if (matcher === 'exhaustive' && j.frames.length > EXHAUSTIVE_SLOW) j.warnings.push(`Matching every frame with every other (${j.frames.length} frames) is slow. Leave Matching on Automatic unless the camera comes back to places it has been.`);
    await step(j, 'extract', t.colmap.path, colmapArgs('extract', p, s, { gpu: t.colmap.gpu }));
    await step(j, 'match', t.colmap.path, colmapArgs('match', p, s, { gpu: t.colmap.gpu, frames: j.frames.length }));
    const solve = await step(j, 'solve', t.colmap.path, colmapArgs('solve', p, s));
    const best = pickModel(p.sparse);
    if (!best) throw new CameraTrackError(explainTrackFailure('solve', 0, `${solve.log}\nFailed to create any sparse model`), 500);
    const model = trackModelJson(best.dir);
    const placed = model.images.length;
    if (placed < 3) throw new CameraTrackError(`COLMAP placed only ${placed} of ${j.frames.length} frames. The camera needs to move, with sharp, textured footage and overlap between frames.`, 500);
    if (placed < j.frames.length * 0.5) j.warnings.push(`Only ${placed} of ${j.frames.length} frames could be placed; the rest are filled in from the frames around them.`);
    mkdirSync(join(j.dir, 'result'), { recursive: true });
    writeFileSync(join(j.dir, 'result', 'model.json'), JSON.stringify(model));
    j.report = { frames: j.frames.length, placed, points: model.points.length / 3, error: +model.error.toFixed(3), matcher, colmapGpu: t.colmap.gpu, timings: j.timings, warnings: j.warnings };
    writeFileSync(join(j.dir, 'result', 'report.json'), JSON.stringify(j.report, null, 1));
    // the frames and the database are no longer needed
    for (const d of ['images', 'database.db', 'sparse']) rmSync(join(j.dir, d), { recursive: true, force: true });
  }

  function run(id, rawSettings) {
    const j = need(id);
    if (j.state !== 'receiving') throw new CameraTrackError('This job was already started.', 409);
    if (j.frames.length < 3) throw new CameraTrackError('At least 3 frames are needed.');
    const s = cleanTrackSettings(rawSettings);
    const needBytes = 5e8 + j.bytes * 6;
    const have = free(root);
    if (have < needBytes) throw new CameraTrackError(`Not enough free disk space: about ${(needBytes / 1e9).toFixed(1)} GB is needed in the app data folder, ${(have / 1e9).toFixed(1)} GB is free.`, 507);
    j.settings = s;
    j.timings = {};
    j.state = 'running';
    j.started = Date.now();
    j.done = pipeline(j, s).then(
      () => {
        j.state = 'done';
        j.progress = 1;
        j.note = 'Done';
      },
      (err) => {
        j.state = j.abort.signal.aborted ? 'cancelled' : 'failed';
        j.error = j.state === 'cancelled' ? 'Cancelled.' : String(err?.message ?? err);
        // keep the logs of a failed job (they are small), drop the bulky parts
        for (const d of ['images', 'database.db', 'sparse']) rmSync(join(j.dir, d), { recursive: true, force: true });
      },
    );
    return view(j);
  }

  function result(id, what) {
    const j = need(id);
    if (j.state !== 'done') throw new CameraTrackError('The camera track is not finished.', 409);
    const file = { model: 'model.json', report: 'report.json' }[what];
    if (!file) throw new CameraTrackError('Unknown result.', 404);
    return readFileSync(join(j.dir, 'result', file));
  }

  function cancel(id) {
    const j = jobs.get(id);
    if (!j) return { cancelled: true };
    j.abort.abort();
    if (j.state === 'receiving') {
      j.state = 'cancelled';
      rmSync(j.dir, { recursive: true, force: true });
    }
    return view(j);
  }

  async function dispose(id) {
    const j = jobs.get(id);
    if (!j) return { disposed: true };
    j.abort.abort();
    await j.done?.catch(() => undefined);
    rmSync(j.dir, { recursive: true, force: true });
    jobs.delete(id);
    return { disposed: true };
  }

  return {
    root,
    jobs,
    status,
    create,
    addFrame,
    run,
    get: (id) => view(need(id)),
    result,
    cancel,
    dispose,
    async disposeAll() {
      for (const id of [...jobs.keys()]) await dispose(id);
    },
    /** For tests: wait for a running job. */
    wait: (id) => need(id).done,
  };
}
