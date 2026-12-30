import { markAdvanced } from '../../lib/advanced';
import { defineNode } from '../../define';
import { isScanData, normalizeScan, scanModeOf } from '../../lib/scan-data';
import { clearSplatFrame, SPLAT_LOOK_PARAMS, SPLAT_XFORM, type SplatSceneParams } from '../../lib/splat-scene';
import { renderSplatResult, runSplatJob } from '../../lib/splat-train-job';
import { stableStringify } from '../../lib/stable-json';
import type { ImageValue } from '../../types';
import { spinPhase } from '../../lib/gen-common';

// kept here so existing imports of the node module keep working; the code lives in lib/splat-train-job.ts (shared with 3D Scan)
export { frameName, roomStartCamera, toolFrameResult, type SolveRecord } from '../../lib/splat-train-job';

/**
 * Splat from Video: a clip (or a photo set) in, a moving 3D Gaussian splat scene out. DESKTOP ONLY: its process drives two optional
 * add-on programs through the desktop app (COLMAP finds the cameras, Brush trains the splats; desktop/addons/splat-train.mjs,
 * docs/SPLATS.md). Until the process has run the clip passes through (stand-in 'bypass'), so the graph keeps playing.
 *
 * Process: choose frames (lib/frame-select.ts: spaced along the camera motion, sharpest in each window) -> pull them through the graph
 * (anything upstream applies) -> host.splatTrain (encode, run COLMAP + Brush, read back) -> the cloud is moved into this tool's frame
 * (lib/colmap.ts: y up, the mirror convention) and stored as a standard .ply with `comment up +y` (the splat asset rule) -> the solved
 * cameras are stored as a camera path keyed by clip time.
 * Render: exactly Gaussian Splat's view / look code (lib/splat-scene.ts) on the stored cloud. The `camera` OUTPUT is the solved camera at
 * the current time, carried through the same object transform, so wiring it into this node's own Camera input shows the original shot
 * (match-moving).
 */

export default defineNode({
  id: 'splat-train',
  title: 'Splat from Video',
  category: 'generate',
  description:
    'Turns a clip (or a set of photos) into a 3D Gaussian splat scene you can fly through, and gives back the camera move of the original shot. Desktop app only: it runs two optional add-on programs on your computer, COLMAP (finds where the camera was) and Brush (trains the splats). Works best on a sharp, steady 20 to 60 second walk around a still, textured subject. Until you press Reconstruct the clip passes through.',
  keywords: ['reconstruct', 'photogrammetry', '3dgs', 'train', 'scan', 'nerf', 'capture', 'brush', 'gaussian splatting', 'splat', 'structure from motion', 'match move', 'camera track'],
  guide: {
    does: 'Builds a 3D scene from a walk-around clip or photos, then shows it as a 3D object you can move, turn and resize.',
    steps: [
      'Wire your clip in (or choose photos) and press Reconstruct. It takes minutes and runs on this computer.',
      'When it is done, drag the scene in the viewer: Move, Rotate and Scale work exactly as on a 3D Object. Use Pivot to turn it about another spot.',
      'To see it in your room, open its Camera section and press Show in AR.',
    ],
    seeAlso: ['splat-3d', 'world-ar', 'camera'],
  },
  requires: ['desktop'],
  inputs: { image: { type: 'image', lazy: true, label: 'Clip' }, camera: { type: 'camera', label: 'Camera' } },
  outputs: { image: { type: 'image', label: 'Image' }, depth: { type: 'image', label: 'Depth' }, camera: { type: 'camera', label: 'Solved camera' } },
  optionalOutputs: ['depth', 'camera'],
  params: {
    photos: { type: 'assets', default: [], accept: 'image-video', batch: false, label: 'Photos', group: 'Source', hint: 'A photo set instead of the clip: pictures taken while walking around the subject, all used (in this order). Leave empty to use the Clip input. A 3D Scan chosen below is used instead of both.' },
    scan: { type: 'json', default: null, label: 'Scan', visibleIf: () => false },
    refine: { type: 'bool', default: false, label: 'Refine cameras', group: 'Source', hint: 'Only with a 3D Scan: also correct small errors in the phone\'s saved camera positions before training. Slower; try it when the result looks doubled or soft.', visibleIf: (p) => isScanData(p.scan) },
    frames: { type: 'number', default: 80, min: 10, max: 300, step: 1, integer: true, label: 'Frames', group: 'Source', hint: 'How many frames of the clip to use. They are spread along the camera movement (a stretch where the camera stands still gives none) and the sharpest frame of each stretch is taken.' },
    maxSide: { advanced: true, type: 'number', default: 1280, min: 480, max: 2560, step: 16, integer: true, label: 'Max side', group: 'Source', hint: 'Frames are made at most this many pixels on their long side before solving and training.' },
    rangeStart: { advanced: true, type: 'number', moment: true, default: 0, min: 0, max: 3600, step: 0.1, unit: 's', label: 'Use from', group: 'Source', hint: 'Start of the part of the clip to use.' },
    rangeEnd: { advanced: true, type: 'number', moment: true, default: 0, min: 0, max: 3600, step: 0.1, unit: 's', label: 'Use until', group: 'Source', hint: 'End of the part of the clip to use. 0 = to the end.' },
    trainQuality: {
      type: 'enum',
      default: 'normal',
      label: 'Quality preset',
      group: 'Reconstruction',
      hint: 'Training length and resolution. Draft: 3,000 steps at up to 960 px (a minute or two on a recent graphics card). Normal: 10,000 steps at up to 1280 px. High: 30,000 steps at up to 1600 px (several times longer).',
      options: [
        { value: 'draft', label: 'Draft' },
        { value: 'normal', label: 'Normal' },
        { value: 'high', label: 'High' },
      ],
    },
    matcher: { advanced: true,
      type: 'enum',
      default: 'auto',
      label: 'Matcher',
      group: 'Reconstruction',
      hint: 'How COLMAP pairs frames. Sequential compares each frame with its neighbors (video). Exhaustive compares every pair (photo sets; slow above about 150). Automatic picks by the source.',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'sequential', label: 'Sequential' },
        { value: 'exhaustive', label: 'Exhaustive' },
      ],
    },
    solver: { advanced: true,
      type: 'enum',
      default: 'auto',
      label: 'Camera solver',
      group: 'Reconstruction',
      hint: 'Incremental adds one frame at a time (robust, the default). Global solves all frames at once (often faster on long clips).',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'incremental', label: 'Incremental' },
        { value: 'global', label: 'Global' },
      ],
    },
    keepPoses: { advanced: true, type: 'bool', default: true, label: 'Keep poses', group: 'Reconstruction', hint: 'Keep the solved cameras (in the app data folder, the last 3 frame sets) so training again with another quality skips the camera solving.' },
    autoFit: { advanced: true, type: 'bool', default: true, label: 'Fit to view', group: 'Object', hint: 'Center the scene and scale it (ignoring stray floaters) to fill the same space as the 3D Object shapes. Off = the units COLMAP chose.' },
    ...SPLAT_XFORM,
    ...SPLAT_LOOK_PARAMS,
    ...markAdvanced(SPLAT_LOOK_PARAMS, ['splatSize', 'renderStyle']),
    // trained scenes carry their sky and background as many faint splats: Gaussian Splat's 0.02 cut punched holes in them (stage 0: 21.2 -> 24.4 dB)
    minOpacity: { ...SPLAT_LOOK_PARAMS.minOpacity, default: 0 },
  },
  summary: (p, wired) => {
    const n = isScanData(p.scan) ? normalizeScan(p.scan).shots.length : 0;
    if (n) return `3D Scan${scanModeOf(normalizeScan(p.scan)) === 'room' ? ' of a room' : ''}, ${n} photos · ${p.trainQuality}`;
    const src = (p.photos as string[]).length ? `${(p.photos as string[]).length} photos` : wired && !wired.has('image') ? 'no clip' : `${p.frames} frames`;
    return `${src} · ${p.trainQuality}`;
  },
  process: {
    title: 'Reconstruct',
    description: 'Solve the cameras (COLMAP) and train the splats (Brush) once, on this computer. Takes minutes; the clip plays on meanwhile.',
    standIn: 'bypass',
    required: 'always',
    gpu: true,
    signature: (p, sigs) => `${stableStringify({ scan: isScanData(p.scan) ? p.scan : null, refine: p.refine, photos: p.photos, frames: p.frames, maxSide: p.maxSide, rangeStart: p.rangeStart, rangeEnd: p.rangeEnd, q: p.trainQuality, m: p.matcher, s: p.solver })}|${(p.photos as string[]).length || isScanData(p.scan) ? '' : sigs.image}`,
    estimate: (p) => ({ frames: (isScanData(p.scan) ? normalizeScan(p.scan).shots.length : 0) || (p.photos as string[]).length || p.frames, note: 'COLMAP + Brush run on this computer; minutes to an hour' }),
    async run(job) {
      const p = job.params;
      const scan = isScanData(p.scan) ? normalizeScan(p.scan) : null;
      return runSplatJob(job, { p: p as never, scan, needsDesktop: 'Splat from Video runs only in the RSMPS desktop app: it starts COLMAP and Brush on your computer.', fewScanPhotos: 'The chosen 3D Scan has fewer than 3 photos.' });
    },
  },
  async render(ctx) {
    const p = ctx.params;
    const ps = ctx.process;
    const size = ctx.canvas;
    const wantDepth = ctx.wants('depth');
    if (!ps?.servable || !ps.result) {
      const s = await ps!.standIn();
      return { image: (s.image as ImageValue | null) ?? clearSplatFrame(ctx.gpu, size, p.background, false).image, depth: null, camera: null };
    }
    return renderSplatResult({ gpu: ctx.gpu, size, ps, p: p as unknown as SplatSceneParams & { spinX: number; spinY: number; spinZ: number }, seconds: ctx.time.seconds, phase: spinPhase(ctx.time, p), camera: ctx.in.camera, wantDepth, wantCamera: ctx.wants('camera'), final: ctx.quality === 'final', proxy: ctx.proxy, missingText: 'The trained splats are missing from this project (cleared storage or another computer). Press Reconstruct again.' });
  },
});
