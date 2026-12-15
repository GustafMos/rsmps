/**
 * Track Camera: finds where the camera was in a clip (camera tracking, "match moving") so a 3D object can be added that stays put in the shot.
 * DESKTOP ONLY: its process runs the COLMAP add-on through the desktop app (desktop/addons/camera-track.mjs; no Brush, no splats). Until the
 * clip has been tracked the picture passes through unchanged and the Camera output is empty.
 *
 * Process (docs/CAMERA_TRACK.md): every frame of the clip (or every 2nd; or the part chosen with Use from / Use until) is pulled through the
 * graph, so anything upstream applies, made at most Max side pixels, and sent to COLMAP (features -> neighbouring frames -> solve). The solved
 * cameras and the best-tracked sparse points are moved into this tool's frame (lib/camera-track.ts: y up, the floor found and put at y = 0, the
 * camera 1.5 above it) and stored as one small JSON. Render: the Camera output is the solved camera at the current time (frames COLMAP could not
 * place are filled in by slerp / lerp), with the user's Adjust settings (floor height, turn, scale) applied; the Picture is the footage with the
 * tracked points drawn as dots when "Show track points" is on.
 */
import { defineNode } from '../../define';
import { adjustOf, missingText, SLOW_FRAMES, solveTrack, roomPointsAt, trackCameraAt, projectTrack, type TrackRecord } from '../../lib/camera-track';
import { buildDotGrid, DOT_SLOTS } from '../../lib/camera-track-dots';
import { stableStringify } from '../../lib/stable-json';
import type { ImageValue, ProcessResult } from '../../types';

export const MISSING_COLMAP = 'Missing add-on: COLMAP. Install it in Plugins > Official add-ons (either build; Brush is not needed; nothing is downloaded until you press Install there).';

const isResult = (v: unknown): v is ProcessResult => !!v && typeof v === 'object' && typeof (v as ProcessResult).signature === 'string' && !!(v as ProcessResult).items;

/** The facts the node reports after a run (kept in the stored result's meta). */
export interface TrackMeta {
  tracked: number;
  sent: number;
  error: number;
  step: number;
  floor: boolean;
  missing: number;
}
const metaOf = (v: unknown): TrackMeta | null => {
  const m = isResult(v) ? (v.meta as Partial<TrackMeta>) : null;
  return m && typeof m.tracked === 'number' && typeof m.sent === 'number' ? (m as TrackMeta) : null;
};

/** Which frames a run uses: the clip seconds of the first and the last, the step between sent frames and how many are sent. Pure. */
export function trackPlan(p: { rangeStart: number; rangeEnd: number; everyOther: boolean }, duration: number, fps: number): { start: number; end: number; step: number; sent: number; total: number } {
  const end = p.rangeEnd > p.rangeStart ? Math.min(p.rangeEnd, duration) : duration;
  const start = Math.min(Math.max(0, p.rangeStart), Math.max(0, end - 1 / fps));
  const step = p.everyOther ? 2 : 1;
  const total = Math.max(1, Math.floor((end - start) * fps + 1e-6));
  return { start, end, step, sent: Math.ceil(total / step), total };
}

/** The sentence for a long clip, or null. */
export function longClipNote(sent: number, everyOther: boolean): string | null {
  if (sent <= SLOW_FRAMES) return null;
  return `${sent} frames is slow (COLMAP can take an hour or more). ${everyOther ? 'Use a shorter part of the clip (Use from / Use until).' : 'Try Every 2nd frame, or a shorter part of the clip (Use from / Use until).'}`;
}

const DOTS_WGSL = /* wgsl */ `
fn fx(uv: vec2f, px: vec2f) -> vec4f {
  let c = textureSampleLevel(src, smp, uv, 0.0);
  let cc = vec2i(floor(px / u.cell));
  var fill = 0.0;
  var ring = 0.0;
  for (var dy = -1; dy <= 1; dy++) {
    for (var dx = -1; dx <= 1; dx++) {
      let g = cc + vec2i(dx, dy);
      if (g.x < 0 || g.y < 0 || g.x >= i32(u.gx) || g.y >= i32(u.gy)) { continue; }
      for (var k = 0; k < ${DOT_SLOTS}; k++) {
        let d = textureLoad(dots, vec2i(g.x * ${DOT_SLOTS} + k, g.y), 0);
        if (d.z > 0.5) {
          let dist = distance(px, d.xy);
          fill = max(fill, clamp(u.radius + 0.5 - dist, 0.0, 1.0));
          ring = max(ring, clamp(u.radius + 1.3 - dist, 0.0, 1.0));
        }
      }
    }
  }
  // premultiplied: a dark ring under a bright fill, so the dots read on light and dark footage
  var rgb = c.rgb;
  rgb = mix(rgb, vec3f(0.0), ring * 0.8);
  rgb = mix(rgb, vec3f(0.25, 1.0, 0.55), fill);
  return vec4f(rgb, max(c.a, ring));
}`;

export default defineNode({
  id: 'track-camera',
  limitable: false, // no Only affect: see ONLY_AFFECT_OPTED_OUT in only-affect.test.ts
  title: 'Track Camera',
  category: 'transform',
  description:
    'Finds where the camera was in a clip (camera tracking, match moving) so you can add a 3D object that stays put in the shot. Press Track once: it runs on your computer with the COLMAP add-on (desktop app only), solves a camera for every frame and finds the floor. The Camera output moves with the footage: wire it into a 3D Object, or press Put a 3D object in this shot. Save for Blender writes the camera and the tracked points as a .glb file. The camera has to move: a tripod pan cannot be tracked. Until you press Track the clip passes through.',
  keywords: ['camera track', 'match move', 'matchmove', 'match moving', 'solve', 'colmap', 'vfx', 'blender', 'tracker', 'tracking', 'camera solve', 'sfm', 'structure from motion', '3d tracking', 'add 3d object', 'composite 3d', 'glb', 'gltf'],
  guide: {
    does: 'Follows the camera in your footage, so a 3D object you add stays in place on the floor of the shot.',
    steps: [
      'Wire your clip in and press Track. It runs on this computer (the COLMAP add-on) and takes a few minutes.',
      'Turn on Show track points to see what it locked on to: small dots that should stick to the scene. Then press Put a 3D object in this shot.',
      'Do more > Show room as points adds a Draw Points that draws the tracked spots in the room: dots that stay stuck to it (the Room points output).',
      'To use the camera in Blender, press Save for Blender and open the .glb file there.',
      'Playing choppy once the 3D is in? Press Cache this shot in Do more on the Stack Layers node it made.',
    ],
    needs: [{ input: 'image', hint: 'The clip to follow. The camera has to move through the scene (walking, a slider, a drone); a camera that only turns on a tripod cannot be tracked.' }],
    seeAlso: ['splat-train', 'object-3d'],
  },
  requires: ['desktop'],
  inputs: { image: { type: 'image', label: 'Clip' } },
  outputs: { image: { type: 'image', label: 'Picture' }, camera: { type: 'camera', label: 'Camera' }, points: { type: 'points', label: 'Room points', hint: 'The spots the tracker locked on to, as points that stay stuck to the room. Wire it into Draw Points (with the Camera) to see them in 3D.' } },
  optionalOutputs: ['camera', 'points'],
  defaultPins: [],
  params: {
    showPoints: { type: 'bool', default: true, label: 'Show track points', hint: 'Draws the points the tracker locked on to as small dots over the footage. They should stay stuck to the scene as the camera moves. If they slide around, the track is not good.' },
    everyOther: { type: 'bool', default: false, label: 'Every 2nd frame', hint: 'Tracks every other frame and fills in the frames between. Twice as fast: use it for long clips.' },
    floorHeight: { type: 'number', default: 0, min: -5, max: 5, step: 0.01, scrubSpan: 2, label: 'Floor height', group: 'Adjust', hint: 'Raise or lower the floor the 3D objects stand on. If an object floats above the ground in the footage, make this lower; if it sinks into it, make it higher.' },
    turn: { type: 'number', default: 0, min: -180, max: 180, step: 0.5, scrubSpan: 360, unit: 'deg', label: 'Turn', group: 'Adjust', hint: 'Turns the whole scene round the floor, to change which way is forward for the objects you add.' },
    scale: { type: 'number', default: 1, min: 0.05, max: 20, softMax: 5, step: 0.01, scrubSpan: 2, label: 'Scale', group: 'Adjust', hint: 'How big the scene is. 1 is the size the tracker guessed: the camera about 1.5 units above the floor. Raise it to make objects look smaller in the shot, lower it to make them look bigger.' },
    maxSide: { type: 'number', default: 1280, min: 480, max: 2560, step: 16, integer: true, label: 'Max side', group: 'Advanced', hint: 'Frames are made at most this many pixels on their long side before they are tracked. Smaller is faster; bigger can be more exact.' },
    matcher: {
      type: 'enum',
      default: 'auto',
      label: 'Matching',
      group: 'Advanced',
      hint: 'How frames are paired. Automatic compares each frame with the ones around it (right for video). Compare every pair is slow and only helps when the camera comes back to places it has been.',
      options: [
        { value: 'auto', label: 'Automatic' },
        { value: 'sequential', label: 'Neighbouring frames' },
        { value: 'exhaustive', label: 'Compare every pair' },
      ],
    },
    rangeStart: { type: 'number', default: 0, min: 0, max: 3600, step: 0.1, unit: 's', label: 'Use from', group: 'Advanced', hint: 'Start of the part of the clip to track.' },
    rangeEnd: { type: 'number', default: 0, min: 0, max: 3600, step: 0.1, unit: 's', label: 'Use until', group: 'Advanced', hint: 'End of the part of the clip to track. 0 = to the end.' },
    // the stored result (see `process.handle`): kept in a hidden setting so the node's own line can say what was found
    tracked: { type: 'json', default: null, label: 'Tracked', visibleIf: () => false },
  },
  summary: (p, wired) => {
    if (wired && !wired.has('image')) return 'Wire a clip, then press Track';
    const m = metaOf(p.tracked);
    if (!m) return 'Press Track';
    return `${m.tracked}/${m.sent} frames · ${m.error.toFixed(1)} px`;
  },
  process: {
    title: 'Track',
    description: 'Solve the camera of the whole clip once, on this computer, and store it.',
    // until it has run the picture passes through; once it has, the old track stays in use while the clip is edited (the badge says stale)
    standIn: 'last',
    required: 'always',
    auto: false,
    gpu: true,
    // Adjust and Show track points are applied afterwards, when the camera is asked for: they never need a new track
    signature: (p, sigs) => `track-camera1|${stableStringify({ e: p.everyOther, m: p.maxSide, mt: p.matcher, a: p.rangeStart, b: p.rangeEnd })}|${sigs.image ?? ''}`,
    estimate: (p, project) => {
      const plan = trackPlan(p, project.duration, project.fps);
      return { frames: plan.sent, note: longClipNote(plan.sent, p.everyOther) ?? 'COLMAP runs on this computer: a few minutes for a short clip' };
    },
    handle: {
      read: (p) => (isResult(p.tracked) ? p.tracked : null),
      write: (result) => ({ tracked: result }),
      clear: () => ({ tracked: null }),
    },
    async run(job) {
      const p = job.params;
      const host = job.host.cameraTrack;
      if (!host) throw new Error('Track Camera runs only in the RSMPS desktop app: it starts COLMAP on your computer.');
      const st = await host.status();
      if (!st.available) throw new Error(MISSING_COLMAP);
      const plan = trackPlan(p, job.duration, job.fps);
      if (plan.sent < 3) throw new Error('The clip (or the part chosen with Use from / Use until) is too short to track: it needs at least 3 frames.');
      if (plan.sent > 1500) throw new Error(`${plan.sent} frames is too many to track at once. ${longClipNote(plan.sent, p.everyOther) ?? ''}`);
      const longCanvas = Math.max(job.canvas.width, job.canvas.height);
      const proxy = Math.min(1, p.maxSide / longCanvas);
      const frame = async (i: number) => {
        await job.yield();
        const pulled = await job.pull('image', { seconds: plan.start + (i * plan.step) / job.fps, proxy, quality: 'final' });
        try {
          const err = [...pulled.errors.values()][0];
          if (err) throw new Error(err);
          const img = pulled.value as ImageValue | null;
          if (!img || img.kind !== 'image') throw new Error('Wire a clip into the Clip input first.');
          return { pixels: await job.gpu.read(img, true), width: img.width, height: img.height };
        } finally {
          pulled.release();
        }
      };
      const out = await host.track({
        settings: { matcher: p.matcher as 'auto' },
        frameCount: plan.sent,
        frame,
        signal: job.signal,
        onProgress: (f, note) => job.progress(0.98 * f, note),
      });
      job.progress(0.99, 'Finding the floor');
      const rec = solveTrack(out.model, { fps: job.fps, start: plan.start, end: plan.end, step: plan.step, sent: plan.sent });
      job.store.json('track', rec);
      const meta: TrackMeta & Record<string, unknown> = { tracked: rec.tracked, sent: rec.sent, error: rec.error, step: rec.step, floor: rec.floor.found, missing: rec.missing.length };
      return { meta: { ...meta, gaps: missingText(rec), fps: job.fps, warnings: Array.isArray(out.report.warnings) ? out.report.warnings : [] } };
    },
  },
  async render(ctx) {
    const src = ctx.in.image;
    if (!src) return { image: null, camera: null, points: null };
    const p = ctx.params;
    const ps = ctx.process!;
    const result = ps.servable ? ps.result : null;
    const rec = result ? await ps.json<TrackRecord>('track') : null;
    if (!rec || !Array.isArray(rec.path?.keys) || !rec.path.keys.length) return { image: src, camera: null, points: null };
    const wantCamera = ctx.wants('camera');
    const wantPoints = ctx.wants('points');
    // the clock is read only when something follows it
    if (!wantCamera && !wantPoints && !p.showPoints) return { image: src, camera: null, points: null };
    const seconds = ctx.time.seconds;
    const adj = adjustOf(p);
    const camera = wantCamera ? trackCameraAt(rec, adj, seconds) : null;
    const points = wantPoints ? roomPointsAt(rec, adj, seconds) : null;
    if (!p.showPoints) return { image: src, camera, points };
    const short = Math.min(src.width, src.height);
    const radius = Math.max(1.5, short * 0.0028);
    const grid = buildDotGrid(projectTrack(rec, adj, seconds, src.width, src.height), src.width, src.height, radius + 2);
    if (!grid.placed) return { image: src, camera, points };
    const dots = ctx.gpu.dataTexture(grid.data, grid.width, grid.height);
    const image = ctx.gpu.pass({
      label: 'track-camera dots',
      size: src,
      textures: { src, dots },
      uniforms: { cell: grid.cell, gx: grid.gx, gy: grid.gy, radius },
      wgsl: DOTS_WGSL,
    });
    return { image, camera, points };
  },
});
