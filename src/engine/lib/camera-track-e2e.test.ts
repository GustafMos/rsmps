/**
 * OPT-IN end to end with the REAL COLMAP program on a synthetic clip whose cameras are known (camera-track-synth.ts): frames -> the real client
 * (src/io/camera-track.ts) -> the real main-process service (desktop/addons/camera-track.mjs, behind a tiny in-test router standing in for
 * desktop/main.mjs) -> COLMAP (feature_extractor, sequential_matcher, mapper) -> solveTrack. The solved cameras and points are then compared with
 * the truth after the best similarity transform (nothing else is known about the scale and heading COLMAP chose).
 *
 * Run: RSMPS_CAMERA_TRACK_E2E=1 RSMPS_COLMAP=/path/to/colmap npx vitest run src/engine/lib/camera-track-e2e.test.ts
 * (RSMPS_E2E_FRAMES, default 48; RSMPS_E2E_OUT = a folder to also write the frames and the solved record into.)
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
// @ts-expect-error the main-process module is plain JavaScript without type declarations
import { createCameraTrackService } from '../../../desktop/addons/camera-track.mjs';
import { CameraTrackClient } from '../../io/camera-track';
import { solveTrack } from './camera-track';
import { renderSynthFrame, distanceToScene, SYNTH, synthCameraAt } from './camera-track-synth';
import { fitSimilarity, mulMV, quatToMat } from './colmap';
import type { V3 } from './gen-camera';

const ON = process.env.RSMPS_CAMERA_TRACK_E2E;
const COLMAP = process.env.RSMPS_COLMAP;
const N = Number(process.env.RSMPS_E2E_FRAMES ?? 48);

// eslint-disable-next-line @typescript-eslint/no-explicit-any
function router(svc: any) {
  return async (url: string, init: RequestInit = {}): Promise<Response> => {
    const u = new URL(url);
    const parts = u.pathname.split('/').filter(Boolean).slice(2); // after __rsmps/camera-track
    const ok = (v: unknown) => new Response(JSON.stringify(v), { headers: { 'content-type': 'application/json' } });
    try {
      if (!parts.length) return ok(await svc.status());
      if (parts[0] === 'start') return ok(svc.create());
      const [id, action, what] = parts;
      if (!action) return ok(svc.get(id));
      if (action === 'result') return new Response(svc.result(id, what), { headers: { 'content-type': 'application/json' } });
      if (action === 'frame') return ok(svc.addFrame(id, u.searchParams.get('name') ?? '', Buffer.from(init.body as Uint8Array)));
      if (action === 'run') return ok(svc.run(id, JSON.parse(String(init.body))));
      if (action === 'cancel') return ok(svc.cancel(id));
      if (action === 'dispose') return ok(await svc.dispose(id));
    } catch (err) {
      return new Response(JSON.stringify({ error: String((err as Error).message) }), { status: 500, headers: { 'content-type': 'application/json' } });
    }
    return new Response('Not found', { status: 404 });
  };
}

const S = (p: V3): V3 => [p[0], p[1], -p[2]];
const angle = (a: V3, b: V3) => (Math.acos(Math.min(1, Math.max(-1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]))) * 180) / Math.PI;

describe.skipIf(!ON || !COLMAP)('Camera Tracker with the real COLMAP on a synthetic clip', () => {
  it('solves every frame and matches the known cameras', async () => {
    const root = mkdtempSync(join(tmpdir(), 'rsmps-ct-e2e-'));
    try {
      const svc = createCameraTrackService({ root, tools: async () => ({ colmap: { path: COLMAP, gpu: false } }) });
      const client = new CameraTrackClient(router(svc) as never, 'http://x/__rsmps', async (px, w, h) => new Uint8Array(await sharp(Buffer.from(px.buffer, px.byteOffset, px.byteLength), { raw: { width: w, height: h, channels: 4 } }).jpeg({ quality: 92 }).toBuffer()), 500);
      const out = process.env.RSMPS_E2E_OUT;
      if (out) mkdirSync(out, { recursive: true });
      const notes: string[] = [];
      const t0 = Date.now();
      const model = await client.track({
        settings: { matcher: 'auto' },
        frameCount: N,
        frame: async (i) => {
          const pixels = renderSynthFrame(i / (N - 1));
          if (out) writeFileSync(join(out, `frame_${String(i).padStart(5, '0')}.jpg`), await sharp(Buffer.from(pixels.buffer), { raw: { width: SYNTH.width, height: SYNTH.height, channels: 4 } }).jpeg({ quality: 92 }).toBuffer());
          return { pixels, width: SYNTH.width, height: SYNTH.height };
        },
        signal: new AbortController().signal,
        onProgress: (_f, note) => notes.push(note),
      });
      const seconds = (Date.now() - t0) / 1000;
      const rec = solveTrack(model.model, { fps: 24, start: 0, end: N / 24, step: 1, sent: N });
      if (out) {
        writeFileSync(join(out, 'track.json'), JSON.stringify(rec));
        writeFileSync(join(out, 'model.json'), JSON.stringify(model.model)); // what COLMAP solved, as the desktop app returns it
      }
      // truth in the tool's handedness (a mirror of the right-handed truth world: z negated), then the best similarity
      const keyIndex = rec.path.keys.map((k) => Math.round(k.seconds * 24));
      const truth = keyIndex.map((i) => synthCameraAt(i / (N - 1)));
      const X = rec.path.keys.map((k) => k.position);
      const Y = truth.map((c) => S(c.position));
      const fit = fitSimilarity(X, Y);
      const pathLen = Y.slice(1).reduce((s, y, i) => s + Math.hypot(y[0] - Y[i][0], y[1] - Y[i][1], y[2] - Y[i][2]), 0);
      const posErr = X.map((x, i) => { const m = mulMV(fit.R, x); return Math.hypot(fit.s * m[0] + fit.t[0] - Y[i][0], fit.s * m[1] + fit.t[1] - Y[i][1], fit.s * m[2] + fit.t[2] - Y[i][2]); });
      // rotations: the solved axes (rotated by the fit) against the truth axes in the tool's handedness
      const rotErr: number[] = [];
      rec.path.keys.forEach((k, i) => {
        const R = quatToMat(k.q);
        const solved: V3[] = [[R[0], R[3], R[6]], [R[1], R[4], R[7]], [R[2], R[5], R[8]]];
        const t = truth[i];
        const want: V3[] = [t.right, t.up, t.forward].map((a) => S(a));
        rotErr.push(Math.max(...solved.map((s, a) => angle(mulMV(fit.R, s) as V3, want[a]))));
      });
      // points: back into the truth world, distance to the nearest real surface
      const pd: number[] = [];
      for (let i = 0; i < rec.points.length / 3; i++) {
        const p = mulMV(fit.R, [rec.points[i * 3], rec.points[i * 3 + 1], rec.points[i * 3 + 2]]);
        pd.push(distanceToScene(S([fit.s * p[0] + fit.t[0], fit.s * p[1] + fit.t[1], fit.s * p[2] + fit.t[2]])));
      }
      pd.sort((a, b) => a - b);
      const heights = rec.path.keys.map((k) => k.position[1]);
      const mean = heights.reduce((s, v) => s + v, 0) / heights.length;
      const hstd = Math.sqrt(heights.reduce((s, v) => s + (v - mean) ** 2, 0) / heights.length);
      const report = {
        frames: N,
        tracked: rec.tracked,
        seconds: Math.round(seconds),
        colmapReprojectionPx: rec.error,
        similarityScale: +fit.s.toFixed(4),
        cameraPositionRmsPercentOfPath: +((100 * Math.sqrt(posErr.reduce((s, v) => s + v * v, 0) / posErr.length)) / pathLen).toFixed(3),
        cameraPositionMaxPercentOfPath: +((100 * Math.max(...posErr)) / pathLen).toFixed(3),
        rotationErrorDegMean: +(rotErr.reduce((s, v) => s + v, 0) / rotErr.length).toFixed(3),
        rotationErrorDegMax: +Math.max(...rotErr).toFixed(3),
        floorFound: rec.floor.found,
        floorInlierShare: rec.floor.share,
        cameraHeightMeanAfterFloor: +mean.toFixed(3),
        cameraHeightStd: +hstd.toFixed(3),
        pointsKept: pd.length,
        pointToSurfaceMedianMetres: +pd[pd.length >> 1].toFixed(4),
        pointToSurface90thMetres: +pd[Math.floor(pd.length * 0.9)].toFixed(4),
        fovDeg: +rec.path.fov.toFixed(3),
        fovTrueDeg: SYNTH.fovShortDeg,
        k: +rec.k.toFixed(4),
      };
      console.log('CAMERA_TRACK_E2E ' + JSON.stringify(report));
      if (out) writeFileSync(join(out, 'report.json'), JSON.stringify(report, null, 1));
      expect(rec.tracked).toBeGreaterThanOrEqual(Math.floor(N * 0.9));
      expect(report.cameraPositionRmsPercentOfPath).toBeLessThan(3);
      expect(report.rotationErrorDegMax).toBeLessThan(3);
      expect(report.floorFound).toBe(true);
      expect(Math.abs(report.fovDeg - SYNTH.fovShortDeg)).toBeLessThan(3);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  }, 900_000);
});
