import { markAdvanced } from '../../lib/advanced';
import { defineNode } from '../../define';
import { isScanData, normalizeScan, scanModeOf, type ScanData } from '../../lib/scan-data';
import { roomCoverageOf } from '../../lib/scan-room';
import { SPLAT_LOOK_PARAMS, SPLAT_XFORM, type SplatSceneParams } from '../../lib/splat-scene';
import { renderSplatResult, runSplatJob } from '../../lib/splat-train-job';
import { stableStringify } from '../../lib/stable-json';
import { PROCESS_PARAM } from '../../process';
import type { ImageValue } from '../../types';
import { spinPhase } from '../../lib/gen-common';

/**
 * 3D Scan: holds the photos of a scan taken with the phone's AR view (the hidden `scan` param, see lib/scan-data.ts) and shows them.
 * The photos live in Media; this node only READS params and assets. Its Picture is a deterministic slideshow of the photos spread
 * over the project's loop (the first photo is on screen at the start of the loop and the slideshow wraps with it), or one chosen photo.
 * A scan with no photos gives a plain dark picture with a ring, never an error.
 *
 * Process "Make 3D": the same COLMAP + Brush job as Splat from Video (lib/splat-train-job.ts) on the node's own scan, with the camera
 * positions the phone saved. Until it has run (and while it is stale) the Picture is the slideshow; afterwards it is the 3D scene, drawn by
 * Gaussian Splat's view / look code, a room scan starting inside the room. The process needs the desktop app: it says so plainly when run
 * elsewhere, but the node itself loads and scans on the phone and the web (so it does not declare `requires: ['desktop']`).
 */

const NOT_DESKTOP = 'Making the 3D model runs in the RSMPS desktop app on a computer. Send this scan to it with Scan with a linked phone, or press Save scan for a computer and open the file there with Load scan file.';

/** The scan as far as the result depends on it (no depth maps, which the job does not use). */
const scanKey = (scan: ScanData) => ({ mode: scanModeOf(scan), shots: scan.shots.map(({ depth: _depth, ...rest }) => rest) });
/** Refine: Automatic = on for a room (phone tracking drifts across a room), off for an object. */
const refineOn = (p: { refine: string }, scan: ScanData) => p.refine === 'on' || (p.refine === 'auto' && scanModeOf(scan) === 'room');
const signatureOf = (p: { scan: unknown; trainQuality: string; refine: string }) => {
  const scan = isScanData(p.scan) ? normalizeScan(p.scan) : null;
  return stableStringify({ scan: scan ? scanKey(scan) : null, refine: scan ? refineOn(p, scan) : false, q: p.trainQuality });
};

/** Sockets that only matter for a 3D scene show once there is a scan (Camera) or Make 3D has run (Depth, Solved camera); a wire always shows its socket. */
const hasPhotos = (p: Record<string, unknown>) => normalizeScan(p.scan).shots.length >= 3;
const isMade = (p: Record<string, unknown>) => !!(p[PROCESS_PARAM] as { signature?: string } | undefined)?.signature;

export default defineNode({
  id: 'scan-3d',
  title: '3D Scan',
  category: 'input',
  description:
    'Experimental. Holds a 3D scan taken with the phone\'s AR view (Android Chrome): either an object (you walk round it) or a whole room (you stand inside, turn round, look up and down, and move a few steps), with where the phone was for each photo and how much is covered. Press Make 3D (desktop app) to turn the scan into a 3D Gaussian splat model you can fly through; until then the picture is a slideshow of the photos. Open the inspector and press Scan an object or Scan a room.',
  keywords: ['3d scan', 'scan', 'photogrammetry', 'capture', 'photos', 'ar', 'webxr', 'coverage', 'object', 'reconstruction', 'turntable', 'phone', 'room', 'scan a room', 'interior', 'space', 'splat', 'gaussian', 'gaussian splat', '3d model', 'make 3d', 'brush'],
  inputs: { camera: { type: 'camera', label: 'Camera', visibleIf: (p) => hasPhotos(p) } },
  outputs: {
    image: { type: 'image', label: 'Picture' },
    shots: { type: 'number', label: 'Shots' },
    depth: { type: 'image', label: 'Depth', visibleIf: (p) => isMade(p) },
    camera: { type: 'camera', label: 'Solved camera', visibleIf: (p) => isMade(p) },
  },
  optionalOutputs: ['depth', 'camera'],
  defaultPins: [],
  params: {
    scan: { type: 'json', default: null, label: 'Scan', visibleIf: () => false },
    show: {
      type: 'enum',
      default: 'slideshow',
      label: 'Show',
      group: 'Photos',
      hint: 'Before Make 3D has run: the slideshow plays every photo once per loop of the project. One photo holds the chosen photo still.',
      options: [
        { value: 'slideshow', label: 'Slideshow of the photos' },
        { value: 'one', label: 'One photo' },
      ],
    },
    photo: { type: 'number', default: 1, min: 1, max: 9999, step: 1, integer: true, label: 'Photo number', group: 'Photos', hint: 'Which photo to show (1 is the first taken).', visibleIf: (p) => p.show === 'one' },
    trainQuality: {
      type: 'enum',
      default: 'normal',
      label: 'Quality',
      group: 'Make 3D',
      hint: 'Training length and resolution. Draft: 3,000 steps (a minute or two on a recent graphics card). Normal: 10,000 steps. High: 30,000 steps (several times longer).',
      options: [
        { value: 'draft', label: 'Draft' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    refine: { advanced: true,
      type: 'enum',
      default: 'auto',
      label: 'Refine cameras',
      group: 'Make 3D',
      hint: 'Also correct small errors in the phone\'s saved camera positions before training (slower). Automatic: on for a room scan, because phone tracking drifts across a room; off for an object. Try On when an object looks doubled or soft.',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'on', label: 'On' },
        { value: 'off', label: 'Off' },
      ],
    },
    autoFit: { advanced: true, type: 'bool', default: true, label: 'Fit to view', group: 'Object', hint: 'Center the 3D scene and scale it (ignoring stray floaters) to fill the same space as the 3D Object shapes. Off = the units COLMAP chose.' },
    ...SPLAT_XFORM,
    ...SPLAT_LOOK_PARAMS,
    ...markAdvanced(SPLAT_LOOK_PARAMS, ['splatSize']),
    // trained scenes carry their sky and background as many faint splats: Gaussian Splat's 0.02 cut punched holes in them
    minOpacity: { ...SPLAT_LOOK_PARAMS.minOpacity, default: 0 },
  },
  guide: {
    does: 'Holds the photos of a 3D scan taken with your phone and says how well they cover the object or room. Press Make 3D on a computer and the node shows the 3D scene you can fly through.',
    steps: [
      'Select this node, open its inspector on the Android phone (Chrome) and press Scan an object, or Scan a room. Or press Load scan file to open a scan saved from a phone.',
      'Object: tap the floor next to it, fit the ring round it, press Start and walk slowly round. Room: stand near the middle, press Start, turn slowly all the way round, look up at the ceiling and down at the floor, then step sideways about a metre and turn all the way round again, three times. Photos are taken by themselves; the red patches and the percentage show what is still missing. When it says Good, press Done.',
      'On a computer with the RSMPS desktop app, press Make 3D in the inspector. It takes minutes. Afterwards the node shows the 3D scene: drag it in the viewer, and wire a Camera into this node to look through your own camera. Too many long streaks? Render style Clean (the default) tames them; Streaky shows it exactly.',
      'On a phone, send the scan to the computer first: Scan with a linked phone, or Save scan for a computer and then Load scan file there.',
    ],
    seeAlso: ['phone-link', 'world-ar', 'splat-3d'],
  },
  summary: (p) => {
    const scan = normalizeScan(p.scan);
    const n = scan.shots.length;
    if (!n) return 'Scan in the inspector';
    const handle = (p as Record<string, unknown>)[PROCESS_PARAM] as { signature?: string } | undefined;
    const state = n < 3 ? 'scan first' : handle?.signature ? (handle.signature === signatureOf(p as never) ? '3D ready' : 'scan changed · press Make 3D again') : 'press Make 3D';
    if (scanModeOf(scan) === 'room') {
      const r = roomCoverageOf(scan.shots);
      return `room · ${Math.min(r.spotsDone, r.spotsNeeded)} of ${r.spotsNeeded} spots · ${state}`;
    }
    return `${n} photo${n === 1 ? '' : 's'} · ${state}`;
  },
  process: {
    title: 'Make 3D',
    description: 'Turn this scan into a 3D model: COLMAP places the photos with the phone\'s saved camera positions and Brush trains the splats, once, on this computer. Takes minutes; the slideshow shows meanwhile.',
    standIn: 'bypass',
    required: 'once-run',
    gpu: true,
    signature: (p) => signatureOf(p),
    estimate: (p) => ({ frames: isScanData(p.scan) ? normalizeScan(p.scan).shots.length : 0, note: 'COLMAP + Brush run on this computer; minutes to an hour' }),
    async run(job) {
      const p = job.params;
      const scan = isScanData(p.scan) ? normalizeScan(p.scan) : null;
      if (!scan || scan.shots.length < 3) throw new Error('Scan first: Make 3D needs a scan of at least 3 photos. Press Scan an object or Scan a room, or Load scan file.');
      if (!job.host.splatTrain) throw new Error(NOT_DESKTOP);
      return runSplatJob(job, {
        p: { photos: [], frames: 80, maxSide: 1280, rangeStart: 0, rangeEnd: 0, trainQuality: p.trainQuality, matcher: 'auto', solver: 'auto', keepPoses: true, refine: refineOn(p, scan) },
        scan,
        needsDesktop: NOT_DESKTOP,
        fewScanPhotos: 'Scan first: Make 3D needs a scan of at least 3 photos.',
      });
    },
  },
  async render(ctx) {
    const scan = normalizeScan(ctx.params.scan);
    const n = scan.shots.length;
    const ps = ctx.process;
    if (n >= 3 && ps?.servable && ps.result) {
      // Make 3D has run for this scan: the picture is the 3D scene (the slideshow below is what shows before, and while it is stale)
      const r = await renderSplatResult({
        gpu: ctx.gpu,
        size: ctx.canvas,
        ps,
        p: ctx.params as unknown as SplatSceneParams & { spinX: number; spinY: number; spinZ: number },
        seconds: ctx.time.seconds,
        phase: spinPhase(ctx.time, ctx.params),
        camera: ctx.in.camera,
        wantDepth: ctx.wants('depth'),
        wantCamera: ctx.wants('camera'),
        final: ctx.quality === 'final',
        proxy: ctx.proxy,
        missingText: 'The 3D model of this scan is missing from this project (cleared storage or another computer). Press Make 3D again.',
      });
      return { image: r.image, shots: n, depth: r.depth, camera: r.camera };
    }
    if (n === 0) {
      // no photos yet: a plain dark picture with a ring, so the viewer shows something clear instead of an error
      const image = ctx.gpu.pass({
        label: 'scan-empty',
        size: ctx.canvas,
        wgsl: /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = (uv - vec2f(0.5)) * vec2f(u.size.x / max(u.size.y, 1.0), 1.0);
  let r = length(c);
  let ring = smoothstep(0.205, 0.215, r) * (1.0 - smoothstep(0.225, 0.235, r));
  let base = vec3f(0.11, 0.12, 0.14);
  return vec4f(mix(base, vec3f(0.42, 0.45, 0.5), ring), 1.0);
}`,
      });
      return { image, shots: 0, depth: null, camera: null };
    }
    const index = ctx.params.show === 'one' ? Math.min(n, Math.max(1, Math.round(ctx.params.photo))) - 1 : Math.min(n - 1, Math.floor(ctx.time.phase * n));
    const shot = scan.shots[index];
    const info = ctx.host.assetInfo(shot.asset);
    if (!info) throw new Error('A photo of this scan is missing from Media. Scan again, or bring the photos back into Media.');
    const long = Math.max(info.width, info.height);
    const maxSide = ctx.proxy < 0.999 ? Math.ceil(long * ctx.proxy) : 0;
    const frame = await ctx.host.assetFrame(shot.asset, 0, maxSide);
    if (!frame) throw new Error(`Could not read a photo of the scan (${info.name}).`);
    const image: ImageValue = { kind: 'image', texture: frame.texture, width: frame.width, height: frame.height, unit: ctx.unitFor(frame.width, frame.height) };
    return { image, shots: n, depth: null, camera: null };
  },
});
