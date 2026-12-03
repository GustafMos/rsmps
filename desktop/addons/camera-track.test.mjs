import { EventEmitter } from 'node:events';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PassThrough } from 'node:stream';
import { afterAll, describe, expect, it } from 'vitest';
import { cleanTrackSettings, createCameraTrackService, explainTrackFailure, safeTrackFrameName, trackModelJson } from './camera-track.mjs';

/* A binary COLMAP model, as the mapper writes it (the layout colmap.ts reads). */
function writeModel(dir, { images, points, cameras = 1 }) {
  mkdirSync(dir, { recursive: true });
  const cam = Buffer.alloc(8 + cameras * (4 + 4 + 16 + 32));
  cam.writeBigUInt64LE(BigInt(cameras), 0);
  let o = 8;
  for (let c = 0; c < cameras; c++) {
    cam.writeUInt32LE(c + 1, o); o += 4;
    cam.writeInt32LE(2, o); o += 4; // SIMPLE_RADIAL
    cam.writeBigUInt64LE(640n, o); o += 8;
    cam.writeBigUInt64LE(480n, o); o += 8;
    for (const v of [460, 320, 240, -0.01]) { cam.writeDoubleLE(v, o); o += 8; }
  }
  writeFileSync(join(dir, 'cameras.bin'), cam);
  const parts = [Buffer.alloc(8)];
  parts[0].writeBigUInt64LE(BigInt(images.length), 0);
  for (const im of images) {
    const b = Buffer.alloc(4 + 56 + 4);
    b.writeUInt32LE(im.id, 0);
    [1, 0, 0, 0, ...(im.t ?? [0, 0, 0])].forEach((v, i) => b.writeDoubleLE(v, 4 + i * 8));
    b.writeUInt32LE(1, 60);
    const np = Buffer.alloc(8);
    parts.push(b, Buffer.from(`${im.name}\0`), np);
  }
  writeFileSync(join(dir, 'images.bin'), Buffer.concat(parts));
  const pp = [Buffer.alloc(8)];
  pp[0].writeBigUInt64LE(BigInt(points.length), 0);
  for (const p of points) {
    const b = Buffer.alloc(8 + 24 + 3 + 8 + 8 + p.track.length * 8);
    b.writeBigUInt64LE(BigInt(p.id), 0);
    p.xyz.forEach((v, i) => b.writeDoubleLE(v, 8 + i * 8));
    b.writeDoubleLE(p.err ?? 0.5, 35);
    b.writeBigUInt64LE(BigInt(p.track.length), 43);
    p.track.forEach((imageId, i) => { b.writeUInt32LE(imageId, 51 + i * 8); b.writeUInt32LE(i, 55 + i * 8); });
    pp.push(b);
  }
  writeFileSync(join(dir, 'points3D.bin'), Buffer.concat(pp));
}

const MODEL = (n = 6) => ({
  images: Array.from({ length: n }, (_, i) => ({ id: i + 1, name: `frame_${String(i).padStart(5, '0')}.jpg`, t: [0, 0, i] })),
  points: [
    { id: 1, xyz: [1, 2, 3], track: [1, 2, 3, 4], err: 0.2 },
    { id: 2, xyz: [4, 5, 6], track: [3, 4, 5, 6, 2], err: 0.6 },
    { id: 3, xyz: [7, 8, 9], track: [2, 3], err: 1.0 }, // too short: dropped
  ],
});

describe('pure parts', () => {
  it('settings are fixed choices (a solver or an input the renderer asks for is ignored)', () => {
    const s = cleanTrackSettings({ matcher: '--evil', solver: 'global', input: 'photos', threads: 1e9 });
    expect(s).toMatchObject({ input: 'video', matcher: 'auto', solver: 'incremental', singleCamera: true, threads: 64 });
    expect(cleanTrackSettings({ matcher: 'exhaustive' }).matcher).toBe('exhaustive');
  });
  it('frame names are plain', () => {
    expect(safeTrackFrameName('frame_00012.jpg')).toBe('frame_00012.jpg');
    for (const bad of ['../x.jpg', 'frame_1.jpg', 'a.jpg', 'frame_00001.exe', 'frame_00001/../a.jpg']) expect(() => safeTrackFrameName(bad)).toThrow();
  });
  it('failures become plain advice', () => {
    expect(explainTrackFailure('solve', 1, 'No images with matches')).toMatch(/textured footage/);
    expect(explainTrackFailure('solve', 1, 'No good initial image pair found.\nFailed to create any sparse model')).toMatch(/MOVE.*tripod/);
    expect(explainTrackFailure('match', 0, '', { timedOut: 120 * 60000 })).toMatch(/longer than 120 minutes.*Every 2nd frame/);
    expect(explainTrackFailure('extract', -1, '', { spawnError: 'ENOENT' })).toMatch(/COLMAP add-on/);
  });
  it('reads the model: cameras, poses, the best-tracked points with the first and last frame that saw them, the mean error', () => {
    const dir = mkdtempSync(join(tmpdir(), 'rsmps-ct-model-'));
    try {
      writeModel(dir, MODEL());
      const m = trackModelJson(dir);
      expect(m.cameras[0]).toMatchObject({ model: 'SIMPLE_RADIAL', width: 640, height: 480 });
      expect(m.cameras[0].params).toEqual([460, 320, 240, -0.01]);
      expect(m.images.map((i) => i.name)[5]).toBe('frame_00005.jpg');
      expect(m.points).toEqual([4, 5, 6, 1, 2, 3]); // the longest track first; the 2-frame point is dropped
      expect(m.tracks).toEqual([1, 5, 0, 3]); // image ids 2..6 -> frame indices 1..5; ids 1..4 -> 0..3
      expect(m.error).toBeCloseTo((0.2 + 0.6 + 1.0) / 3, 9);
      expect(trackModelJson(dir, 1).points).toEqual([4, 5, 6]);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('service with fake programs', () => {
  const dirs = [];
  afterAll(() => dirs.forEach((d) => rmSync(d, { recursive: true, force: true })));
  const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]);
  /** spawn stand-in: runs `script(args, opts)` (which may write files), prints its lines, exits with its code or hangs. */
  const fakeSpawn = (script, calls) => (bin, args, opts) => {
    calls.push({ bin, args, opts });
    const c = new EventEmitter();
    c.stdout = new PassThrough();
    c.stderr = new PassThrough();
    c.exitCode = null;
    c.pid = 999999;
    c.kill = () => {
      if (c.exitCode === null) {
        c.exitCode = 1;
        c.emit('close', 1);
      }
    };
    const s = script(args, opts) ?? { lines: [], code: 0 };
    setTimeout(() => {
      for (const l of s.lines ?? []) c.stderr.write(l + '\n');
      if (!s.hang) {
        c.exitCode = s.code ?? 0;
        c.emit('close', c.exitCode);
      }
    }, 5);
    return c;
  };
  const make = (script, opts = {}) => {
    const root = mkdtempSync(join(tmpdir(), 'rsmps-ct-svc-'));
    dirs.push(root);
    const calls = [];
    const svc = createCameraTrackService({ root, tools: async () => ({ colmap: opts.noColmap ? null : { path: 'colmap.exe', gpu: false } }), spawnImpl: fakeSpawn(script, calls), free: opts.free });
    return { svc, calls, root };
  };
  const name = (i) => `frame_${String(i).padStart(5, '0')}.jpg`;
  const filled = (svc, n = 6) => {
    const { id } = svc.create();
    for (let i = 0; i < n; i++) svc.addFrame(id, name(i), JPEG);
    return id;
  };
  /** The mapper writes sparse/0 inside the job folder given by its --output_path. */
  const mapperWrites = (model) => (args) => {
    if (args[0] !== 'mapper') return { lines: ['I2026 x.cc:1] Processed file [1/6]'] };
    writeModel(join(args[args.indexOf('--output_path') + 1], '0'), model);
    return { lines: ['I2026 incremental_pipeline.cc:620] Registering image #3 (num_reg_frames=3)'] };
  };

  it('runs feature_extractor, sequential_matcher and mapper only (no undistorter, no Brush) and returns the solved model', async () => {
    const { svc, calls, root } = make(mapperWrites(MODEL(6)));
    const id = filled(svc, 6);
    svc.run(id, { matcher: 'auto' });
    await svc.wait(id);
    const v = svc.get(id);
    expect(v.state).toBe('done');
    expect(v.progress).toBe(1);
    expect(calls.map((c) => c.args[0])).toEqual(['feature_extractor', 'sequential_matcher', 'mapper']);
    expect(calls.every((c) => c.opts.shell === false && c.bin === 'colmap.exe')).toBe(true);
    const ex = calls[0].args.join(' ');
    expect(ex).toContain('--ImageReader.camera_model SIMPLE_RADIAL');
    expect(ex).toContain('--ImageReader.single_camera 1');
    const model = JSON.parse(svc.result(id, 'model'));
    expect(model.images).toHaveLength(6);
    expect(model.points).toEqual([4, 5, 6, 1, 2, 3]);
    expect(JSON.parse(svc.result(id, 'report'))).toMatchObject({ frames: 6, placed: 6, points: 2, matcher: 'sequential', colmapGpu: false });
    // the frames and the database are gone, the logs stay until the job is disposed
    expect(existsSync(join(root, 'jobs', id, 'images'))).toBe(false);
    expect(readdirSync(join(root, 'jobs', id, 'logs'))).toContain('solve.log');
    await svc.dispose(id);
    expect(existsSync(join(root, 'jobs', id))).toBe(false);
  });

  it('exhaustive matching only when asked, with a warning above 150 frames', async () => {
    const { svc, calls } = make(mapperWrites(MODEL(6)));
    const id = filled(svc, 151);
    svc.run(id, { matcher: 'exhaustive' });
    await svc.wait(id);
    expect(calls[1].args[0]).toBe('exhaustive_matcher');
    expect(svc.get(id).warnings.join(' ')).toMatch(/slow/);
  });

  it('a mapper that finds nothing fails with the advice', async () => {
    const { svc, calls } = make((args) => (args[0] === 'mapper' ? { lines: ['W x.cc] No images with matches', 'E x.cc] Failed to create any sparse model'], code: 1 } : {}));
    const id = filled(svc);
    svc.run(id, {});
    await svc.wait(id);
    expect(svc.get(id)).toMatchObject({ state: 'failed', error: expect.stringMatching(/textured footage/) });
    expect(calls).toHaveLength(3);
  });

  it('a mapper that exits cleanly but writes no model, and one that places fewer than 3 frames, are reported', async () => {
    const a = make(() => ({}));
    const ida = filled(a.svc);
    a.svc.run(ida, {});
    await a.svc.wait(ida);
    expect(a.svc.get(ida).error).toMatch(/could not place the camera/);
    const b = make(mapperWrites(MODEL(2)));
    const idb = filled(b.svc);
    b.svc.run(idb, {});
    await b.svc.wait(idb);
    expect(b.svc.get(idb).error).toMatch(/placed only 2 of 6 frames/);
  });

  it('some frames placed: the rest is warned about, the job still succeeds', async () => {
    const { svc } = make(mapperWrites(MODEL(3)));
    const id = filled(svc, 8);
    svc.run(id, {});
    await svc.wait(id);
    expect(svc.get(id).state).toBe('done');
    expect(svc.get(id).warnings.join(' ')).toMatch(/Only 3 of 8 frames/);
  });

  it('progress notes come from the program log', async () => {
    const { svc } = make((args) => (args[0] === 'feature_extractor' ? { lines: ['I x.cc] Processed file [2/6]'], hang: true } : {}));
    const id = filled(svc);
    svc.run(id, {});
    await new Promise((r) => setTimeout(r, 40));
    expect(svc.get(id).note).toBe('Find features: 2 of 6');
    svc.cancel(id);
    await svc.wait(id);
    expect(svc.get(id).state).toBe('cancelled');
  });

  it('refuses a second job, bad frames, too few frames and a full disk', async () => {
    const { svc } = make(() => ({ hang: true }), { free: () => 1e6 });
    const { id } = svc.create();
    expect(() => svc.addFrame(id, 'frame_00000.jpg', Buffer.from('MZ not an image'))).toThrow(/JPEG or PNG/);
    expect(() => svc.addFrame(id, '../x.jpg', JPEG)).toThrow(/Bad frame name/);
    svc.addFrame(id, name(0), JPEG);
    expect(() => svc.addFrame(id, name(0), JPEG)).toThrow(/already/);
    expect(() => svc.run(id, {})).toThrow(/At least 3/);
    svc.addFrame(id, name(1), JPEG);
    svc.addFrame(id, name(2), JPEG);
    expect(() => svc.run(id, {})).toThrow(/disk space/);
    await svc.dispose(id);
  });

  it('a missing COLMAP is named, and the message says Brush is not needed', async () => {
    const { svc } = make(() => ({}), { noColmap: true });
    expect(await svc.status()).toMatchObject({ available: false, missing: ['colmap'] });
    const id = filled(svc);
    svc.run(id, {});
    await svc.wait(id);
    expect(svc.get(id).error).toMatch(/Missing add-on: COLMAP.*either build; Brush is not needed/);
  });

  it('the job folder never leaves the app data folder', async () => {
    const { svc, root } = make(mapperWrites(MODEL(6)));
    const id = filled(svc);
    expect(existsSync(join(root, 'jobs', id, 'images', name(0)))).toBe(true);
    await svc.dispose(id);
  });
});
