import { cameraAt, pathKeyOf, poseOf, sceneFrame, toTool, transformCloud, mulMV, intrinsicsOf, type CameraPath, type ColmapCamera, type ColmapImage } from './colmap';
import { candidateTimes, lumaThumb, selectFrames, sharpnessOf, type FrameCandidate } from './frame-select';
import { parsePly, SplatError, writeSplatPly } from './splat-ply';
import { colmapTextForSizes } from './scan-export';
import { scanModeOf, type ScanData } from './scan-data';
import { cameraThroughXform, clearSplatFrame, renderSplatScene, sceneXform, type SplatSceneParams } from './splat-scene';
import type { SplatCloud } from './splat-cloud';
import type { V3 } from './gen-camera';
import type { CameraValue, ImageValue, ProcessCtx, ProcessView, SplatTrainOutput, NodeGpu } from '../types';
import type { SpinPhase } from './gen-common';

/**
 * The job and the picture shared by every node that turns frames into a trained 3D splat scene: Splat from Video (a clip or photos or an old
 * chosen scan) and 3D Scan (its own scan, "Make 3D"). One implementation, so both give the same result for the same photos.
 *
 * Job: choose frames (lib/frame-select.ts) or take the photos -> host.splatTrain (encode, run COLMAP + Brush, read back) -> the cloud is
 * moved into this tool's frame (lib/colmap.ts: y up, the mirror convention) and stored as a standard .ply with `comment up +y` -> the solved
 * cameras are stored as a camera path keyed by time.
 * Picture: exactly Gaussian Splat's view / look code (lib/splat-scene.ts) on the stored cloud.
 */

const parsedPly = new WeakMap<ArrayBuffer, SplatCloud | { error: string }>();
export function cloudOf(bytes: ArrayBuffer): SplatCloud {
  let hit = parsedPly.get(bytes);
  if (!hit) {
    try {
      hit = parsePly(bytes);
    } catch (e) {
      hit = { error: e instanceof SplatError ? e.message : `Could not read the trained splats: ${e instanceof Error ? e.message : String(e)}` };
    }
    parsedPly.set(bytes, hit);
  }
  if ('error' in hit) throw new Error(hit.error);
  return hit;
}

export interface SolveRecord {
  /** 'room' when the scan was taken inside a room: the view starts at a capture spot instead of looking at a ball from outside. */
  scene?: 'room';
  path: CameraPath;
  report: Record<string, unknown>;
  frames: { name: string; seconds: number }[];
  registered: number;
}

export const ADDON_NAMES: Record<string, string> = { colmap: 'COLMAP', brush: 'Brush' };

/** What the job reads from a node's params. */
export interface SplatJobParams {
  photos: string[];
  frames: number;
  maxSide: number;
  rangeStart: number;
  rangeEnd: number;
  trainQuality: string;
  matcher: string;
  solver: string;
  keepPoses: boolean;
  /** Only with a scan: correct the phone's saved camera positions first. */
  refine: boolean;
}

/** Frames for the job: straight RGBA at most `maxSide` on the long side, plus their clip times. */
async function chooseFrames(job: ProcessCtx, p: { frames: number; maxSide: number; rangeStart: number; rangeEnd: number }, phase: (f: number, note: string) => void) {
  const longCanvas = Math.max(job.canvas.width, job.canvas.height);
  const end = p.rangeEnd > p.rangeStart ? Math.min(p.rangeEnd, job.duration) : job.duration;
  const start = Math.min(Math.max(0, p.rangeStart), Math.max(0, end - 1 / job.fps));
  const times = candidateTimes(start, end, job.fps, Math.min(600, p.frames * 4));
  const scan = Math.min(1, 256 / longCanvas);
  const cands: FrameCandidate[] = [];
  for (let i = 0; i < times.length; i++) {
    await job.yield();
    const pulled = await job.pull('image', { seconds: times[i], proxy: scan, quality: 'preview' });
    try {
      const err = [...pulled.errors.values()][0];
      if (err) throw new Error(err);
      const img = pulled.value as ImageValue | null;
      if (!img || img.kind !== 'image') throw new Error('Wire a clip into the Clip input, or choose photos.');
      const px = await job.gpu.read(img, true);
      const luma = lumaThumb(px, img.width, img.height, img.width, img.height);
      const tw = 48;
      const th = Math.max(8, Math.round((48 * img.height) / img.width));
      cands.push({ seconds: times[i], sharpness: sharpnessOf(luma, img.width, img.height), thumb: lumaThumb(px, img.width, img.height, tw, th) });
    } finally {
      pulled.release();
    }
    phase((i + 1) / times.length, `Looking at the clip: ${i + 1} of ${times.length}`);
  }
  // pick: evenly along the motion, at least ~1% of the picture changed between two picks, sharpest in each window
  const sel = selectFrames(cands, p.frames, 0.01);
  return { seconds: sel.picks.map((i) => cands[i].seconds), proxy: Math.min(1, p.maxSide / longCanvas), candidates: cands.length };
}

/**
 * The whole job. `scan` (already normalized) wins over `photos`, which win over the clip wired to the node's `image` input.
 * `needsDesktop` is the sentence shown when the app has no desktop add-on service (the web version, the phone).
 */
export async function runSplatJob(job: ProcessCtx, a: { p: SplatJobParams; scan: ScanData | null; needsDesktop: string; fewScanPhotos: string }): Promise<{ meta: Record<string, unknown> }> {
  const { p, scan } = a;
  const host = job.host.splatTrain;
  if (!host) throw new Error(a.needsDesktop);
  const st = await host.status();
  if (!st.available) throw new Error(`Missing add-on${st.missing.length > 1 ? 's' : ''}: ${st.missing.map((m) => ADDON_NAMES[m] ?? m).join(' and ')}. Install ${st.missing.length > 1 ? 'them' : 'it'} in Plugins > Official add-ons (nothing is downloaded until you press Install there).`);
  if (scan && scan.shots.length < 3) throw new Error(a.fewScanPhotos);
  // a 3D Scan brings its photos AND where the phone was for each; it wins over Photos and the Clip
  const photos = scan ? scan.shots.map((s) => s.asset) : p.photos;
  let frameTimes: number[];
  let proxy = 1;
  const pick = (f: number, note: string) => job.progress(0.08 * f, note);
  if (photos.length) {
    if (photos.length < 3) throw new Error('Choose at least 3 photos.');
    frameTimes = photos.map((_, i) => i / job.fps);
  } else {
    const ch = await chooseFrames(job, p, pick);
    frameTimes = ch.seconds;
    proxy = ch.proxy;
    if (frameTimes.length < 3) throw new Error('The clip hardly changes from frame to frame: there is no camera movement to reconstruct from.');
  }
  const frame = async (i: number) => {
    await job.yield();
    if (photos.length) {
      const f = await job.host.assetFrame(photos[i], 0, p.maxSide);
      if (!f) throw new Error(`Photo ${i + 1} could not be read.`);
      return { pixels: await job.gpu.read({ kind: 'image', texture: f.texture, width: f.width, height: f.height, unit: 1 }, true), width: f.width, height: f.height };
    }
    const pulled = await job.pull('image', { seconds: frameTimes[i], proxy, quality: 'final' });
    try {
      const err = [...pulled.errors.values()][0];
      if (err) throw new Error(err);
      const img = pulled.value as ImageValue;
      return { pixels: await job.gpu.read(img, true), width: img.width, height: img.height };
    } finally {
      pulled.release();
    }
  };
  const out = await host.train({
    settings: { input: scan ? 'scan' : photos.length ? 'photos' : 'video', quality: p.trainQuality as 'draft', matcher: p.matcher as 'auto', solver: p.solver as 'auto', keepPoses: p.keepPoses, refine: !!scan && p.refine, scene: scan && scanModeOf(scan) === 'room' ? 'room' : 'object' },
    frameCount: frameTimes.length,
    frame,
    ...(scan ? { known: (sizes: { width: number; height: number }[]) => colmapTextForSizes(scan, sizes, sizes.map((_, i) => frameName(i))) } : {}),
    signal: job.signal,
    onProgress: (f, note) => job.progress(0.08 + 0.9 * f, note),
  });
  job.progress(0.98, 'Storing the splats');
  const rec = toolFrameResult(out, frameTimes, scan && scanModeOf(scan) === 'room' ? 'room' : undefined);
  job.store.blob('splat', new Uint8Array(writeSplatPly(rec.cloud, '+y')), 'application/x-ply');
  job.store.json('solve', rec.solve);
  return { meta: { splats: rec.cloud.count, registered: rec.solve.registered, frames: frameTimes.length } };
}

/**
 * The picture (and the solved camera) of a finished job. `ps` must be servable with a result. A room scan with no camera wired starts
 * INSIDE the room, at the first photo's place, looking the way that photo looked.
 */
export async function renderSplatResult(a: {
  gpu: NodeGpu;
  size: { width: number; height: number; unit?: number };
  ps: ProcessView;
  p: SplatSceneParams & { spinX: number; spinY: number; spinZ: number };
  seconds: number;
  phase: SpinPhase;
  camera: CameraValue | null | undefined;
  wantDepth: boolean;
  wantCamera: boolean;
  final: boolean;
  proxy: number;
  missingText: string;
}): Promise<{ image: ImageValue; depth: ImageValue | null; camera: CameraValue | null }> {
  const { ps, p } = a;
  const bytes = await ps.bytes('splat');
  if (!bytes) throw new Error(a.missingText);
  const full = cloudOf(bytes);
  const spinning = p.spinX !== 0 || p.spinY !== 0 || p.spinZ !== 0;
  const phase = spinning ? a.phase : 0;
  let camera: CameraValue | null = null;
  if (a.wantCamera) {
    const solve = await ps.json<SolveRecord>('solve');
    const at = solve ? cameraAt(solve.path, a.seconds) : null;
    if (solve && at) camera = cameraThroughXform(sceneXform(full, p, phase), at, { kind: 'camera', projection: 'perspective', fov: solve.path.fov, orthoSize: 2, shift: solve.path.shift });
  }
  let camIn = a.camera ?? null;
  if (!camIn) {
    const solve = await ps.json<SolveRecord>('solve');
    const start = solve?.scene === 'room' ? roomStartCamera(solve.path) : null;
    if (start) camIn = cameraThroughXform(sceneXform(full, p, phase), start, { kind: 'camera', projection: 'perspective', fov: solve!.path.fov, orthoSize: 2, shift: solve!.path.shift });
  }
  const r = await renderSplatScene({ gpu: a.gpu, full, p, size: a.size, camera: camIn, phase, final: a.final, proxy: a.proxy, wantDepth: a.wantDepth });
  return { image: r.image, depth: r.depth, camera };
}

export { clearSplatFrame };

/** The trained cloud and the solved cameras in this tool's frame (pure: tested with the stage-0 model). */
export function toolFrameResult(out: SplatTrainOutput, frameTimes: number[], scene?: 'room'): { cloud: SplatCloud; solve: SolveRecord } {
  const images: ColmapImage[] = out.model.images.map((im, i) => ({ id: i + 1, q: im.q, t: im.t, cameraId: im.cameraId, name: im.name }));
  const poses = images.map(poseOf);
  const fr = sceneFrame(poses, Float64Array.from(out.model.points));
  const cloud = transformCloud(parsePly(out.ply), fr);
  const cam = out.model.cameras[0] as ColmapCamera;
  const { fx, fy, cx, cy } = intrinsicsOf(cam);
  const short = Math.min(cam.width, cam.height);
  const timeOf = (name: string) => {
    const m = /(\d+)\.\w+$/.exec(name);
    return m ? (frameTimes[Number(m[1])] ?? 0) : 0;
  };
  const keys = poses
    .map((ps) => pathKeyOf(timeOf(ps.name), toTool(fr, ps.centre), norm(mulMV(fr.M, ps.forward)), norm(mulMV(fr.M, ps.right))))
    .sort((a, b) => a.seconds - b.seconds);
  return {
    cloud,
    solve: {
      ...(scene ? { scene } : {}),
      path: { keys, width: cam.width, height: cam.height, fov: (2 * Math.atan(short / 2 / ((fx + fy) / 2)) * 180) / Math.PI, shift: [(cx - cam.width / 2) / short, -(cy - cam.height / 2) / short] },
      report: out.report,
      frames: frameTimes.map((seconds, i) => ({ name: frameName(i), seconds })),
      registered: images.length,
    },
  };
}

/** Where a room scan's viewer starts: the first photo's place and direction (a spot the phone really stood at, so inside the room). */
export function roomStartCamera(path: CameraPath): { position: V3; forward: V3; right: V3 } | null {
  return path.keys.length ? cameraAt({ ...path, keys: [path.keys[0]] }, 0) : null;
}

const norm = (a: V3): V3 => {
  const l = Math.hypot(a[0], a[1], a[2]) || 1;
  return [a[0] / l, a[1] / l, a[2] / l];
};

/** Name of frame `i` as sent to the desktop app (the index is read back from it). */
export const frameName = (i: number) => `frame_${String(i).padStart(4, '0')}.jpg`;
