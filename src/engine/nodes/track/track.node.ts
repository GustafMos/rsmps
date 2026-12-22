/**
 * Track — gives regions an identity that survives from frame to frame.
 *
 * HOW IT WORKS (and the honest limitation): nodes are stateless, so this node cannot remember last frame.
 * Instead, for every frame it renders it pulls the incoming regions at the frames BEFORE this one (from a
 * "starting point" up to now), matches them forward frame by frame (nearest predicted centre / overlap,
 * greedy, same label), and gives every object that starts a chain an id derived deterministically from where
 * and when it first appeared. Same inputs always give the same ids, so playback, scrubbing and export agree.
 *
 * LIMITATIONS
 *  - Ids are stable inside the look-back window, not globally. The starting point is the last multiple of
 *    "Keep ids for (frames)" minus the "Look-back window"; an object that lives longer than that gets a new id
 *    when the window moves (every `history` frames). Raise "Keep ids for" to cover the whole clip for exports;
 *    the cost is one regions evaluation per window frame (cached, but not free).
 *  - Objects that touch, cross at similar speeds, or vanish for longer than "Hold" frames can swap or lose ids.
 *  - In a looping project the window wraps around the loop, so ids are consistent across the loop seam.
 *
 * LIVE PATH: in a project set to Live (`ctx.workMode === 'live'`) the node keeps its tracks between frames (`keepsState` + `ctx.lastState()`) and
 * pulls the regions ONCE per frame, so a live camera upstream is not re-detected ~100 times a frame. Ids are then global from the start of the
 * run: a loop wrapping back to frame 0 carries on (`keepsStateAcrossLoop`, the tracker counts its own steps), a real scrub back or a restart begins
 * fresh. Nodes that pull Track at earlier frames (Region Trails) are answered from the engine's short ring of kept results, not by re-running it. Other work modes keep the windowed tracker above, so exports and old projects do not change.
 *
 * PROCESS MODE ("Analyse clip"): the limitation above goes away once the user runs the node's process. The job pulls the regions of
 * every frame of the clip once, runs the tracker over the WHOLE clip in one pass (ids are global, from frame 0) and stores the tracked
 * regions of every frame. Afterwards the node serves them straight from the store: the detection upstream is not evaluated at all
 * (the input is `lazy`), tracking is instant, and an export gives exactly what the viewer showed. Until then (and while stale) the
 * windowed tracker above is the stand-in ('preview'), so nothing changes for projects that never run it.
 */
import { defineNode } from '../../define';
import { validRegions } from '../../lib/track-core';
import { packRegions, unpackRegions, type PackedShape } from '../../lib/region-shape';
import { runTracker, runTrackerAll, stepTracker, type TrackerState } from '../../lib/track-tracker';
import { stableStringify } from '../../lib/stable-json';
import { wrapSeconds } from '../../lib/util-time';
import type { Region, RegionShape } from '../../types';

interface StoredTracks {
  frames: number;
  /** shapes by key (stores made before shapes were deduplicated have none: each region carries its own) */
  shapes?: Record<string, PackedShape>;
  regions: unknown[][];
}
const unpacked = new WeakMap<object, { shapes: Map<string, RegionShape | undefined>; frames: Map<number, Region[]> }>();

export default defineNode({
  id: 'track',
  title: 'Tracker',
  category: 'track',
  description:
    'Gives every detected region a stable id that follows it from frame to frame, with optional smoothing and hold-over when a detection blinks out. In Live projects ids last from the start of the run; otherwise they are stable within a look-back window.',
  keywords: ['track', 'id', 'follow', 'identity', 'smooth', 'stabilise', 'stabilize', 'hold'],
  cpu: true,
  keepsState: true,
  keepsStateIf: (project) => project.workMode === 'live',
  keepsStateAcrossLoop: true,
  guide: {
    does: 'Makes each region keep the same id from frame to frame, so one thing stays one thing (and its box moves smoothly).',
    steps: [
      'Wire the Regions of a Detect node into Regions to follow.',
      'Wire Tracked regions into Effects On Regions, Region Overlay or any other region node.',
      'For a long clip press Analyze clip once so it is instant and the same in the export.',
    ],
    needs: [
      { input: 'regions', hint: 'The regions to follow: they come from a Detect node.' },
    ],
    seeAlso: ['detect-motion', 'detect-blobs', 'region-fx'],
  },
  inputs: { regions: { type: 'regions', required: true, lazy: true, label: 'Regions to follow' } },
  outputs: { regions: { type: 'regions', label: 'Tracked regions' } },
  params: {
    memory: { type: 'number', perFrame: 'count', default: 8, min: 1, max: 60, step: 1, integer: true, label: 'Look-back', hint: 'Extra frames looked at before the start of the id window, so matching and smoothing are warmed up.' },
    history: { type: 'number', perFrame: 'count', default: 120, min: 0, max: 2000, step: 10, integer: true, label: 'Keep ids', hint: 'How long an object keeps the same id. Longer is steadier but evaluates more frames per render.' },
    maxMove: { type: 'number', default: 0.12, min: 0.005, max: 1, step: 0.005, unit: 'norm', label: 'Max move', hint: 'Fraction of the frame an object may travel between frames and still be the same object.' },
    smooth: { type: 'number', default: 0.35, min: 0, max: 0.95, step: 0.05, label: 'Smoothing', hint: '0 follows the detections exactly; higher values calm jitter but lag a little.' },
    hold: { type: 'number', default: 4, min: 0, max: 60, step: 1, integer: true, label: 'Hold', hint: 'Keep showing a region this long after its detection disappears, fading its score.' },
    matchLabels: { type: 'bool', default: true, label: 'Match labels', hint: 'Only match detections with the same label.' },
  },
  summary: (p) => `smooth ${p.smooth} · hold ${p.hold}f`,
  process: {
    title: 'Analyze clip',
    description: 'Detect and track through the whole clip once. Afterwards tracking is instant and identical in the export.',
    standIn: 'preview',
    required: 'once-run',
    gpu: false,
    signature: (p, sigs) => `${stableStringify({ maxMove: p.maxMove, smooth: p.smooth, hold: p.hold, matchLabels: p.matchLabels })}|${sigs.regions}`,
    estimate: (_p, project) => ({ frames: Math.max(1, Math.round(project.duration * project.fps)), note: 'one detection per frame, then a single tracking pass' }),
    async run(job) {
      const p = job.params;
      const total = job.frames;
      const seq: Region[][] = [];
      for (let f = 0; f < total; f++) {
        await job.yield();
        const pulled = await job.pull('regions', { frame: f, quality: 'final' });
        try {
          const err = [...pulled.errors.values()][0];
          if (err) throw new Error(err);
          seq.push(validRegions((pulled.value as { items?: Region[] } | null)?.items));
        } finally {
          pulled.release();
        }
        job.progress((f + 1) / (total + 1), `Detecting frame ${f + 1} of ${total}`, { frame: f + 1, frames: total });
      }
      job.progress(total / (total + 1), 'Tracking');
      const regions = runTrackerAll(seq, 0, { maxMove: p.maxMove, smooth: p.smooth, hold: p.hold, matchLabels: p.matchLabels, loopFrames: job.loop ? total : 0 });
      const shapes: Record<string, PackedShape> = {};
      job.store.json('tracks', { frames: total, shapes, regions: regions.map((f) => packRegions(f, shapes)) });
      return { meta: { frames: total, item: job.item.index } };
    },
  },
  async render(ctx) {
    const p = ctx.params;
    const { frame, fps, duration, loop } = ctx.time;
    const total = Math.max(1, Math.round(duration * fps));
    const ps = ctx.process;
    if (ps?.servable && ps.result) {
      const raw = await ps.json<StoredTracks>('tracks');
      if (raw && Array.isArray(raw.regions) && raw.regions.length > 0 && (ps.result.meta.item === undefined || ps.result.meta.item === ctx.item.index)) {
        const n = raw.regions.length;
        const idx = loop ? ((frame % n) + n) % n : Math.min(n - 1, Math.max(0, frame));
        // only this frame is unpacked, and a frame comes back as the same objects every time (so the shader tables stay cached)
        let hit = unpacked.get(raw);
        if (!hit) unpacked.set(raw, (hit = { shapes: new Map(), frames: new Map() }));
        let items = hit.frames.get(idx);
        if (!items) hit.frames.set(idx, (items = unpackRegions(raw.regions[idx] ?? [], raw.shapes, hit.shapes)));
        return { regions: { kind: 'regions', items } };
      }
    }
    if (ctx.workMode === 'live') {
      const v = await ctx.pull('regions');
      const last = ctx.lastState<TrackerState>();
      // The tracker runs on its own step counter, not the frame number: when a looping preview wraps back to frame 0 the tracks carry on.
      const g = last ? (last.state.step ?? last.frame) + (frame > last.frame ? frame - last.frame : 1) : frame;
      const r = stepTracker(last ? last.state : null, validRegions(v?.items), g, { maxMove: p.maxMove, smooth: p.smooth, hold: p.hold, matchLabels: p.matchLabels, loopFrames: 0 });
      return { regions: { kind: 'regions', items: r.regions }, state: { ...r.state, step: g } };
    }
    const span = Math.max(p.history, p.memory, 1);
    let start = Math.floor(frame / span) * span - p.memory;
    if (!loop) start = Math.max(0, start);
    const seq: Region[][] = [];
    for (let g = start; g <= frame; g++) {
      const seconds = loop ? wrapSeconds(g / fps, duration, fps) : Math.max(0, g) / fps;
      const v = await ctx.pull('regions', { seconds });
      seq.push(validRegions(v?.items));
    }
    const items = runTracker(seq, start, {
      maxMove: p.maxMove,
      smooth: p.smooth,
      hold: p.hold,
      matchLabels: p.matchLabels,
      loopFrames: loop ? total : 0,
    });
    return { regions: { kind: 'regions', items } };
  },
});
