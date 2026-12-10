/**
 * Simulate Materials: "Cache simulation". Same storage as Simulate Points (12 bytes a particle a frame, pieces of about 24 MB, played by
 * showCachedFrame), so a long fall plays smoothly with no simulation. The node passes a function that builds the particles and settings
 * (the same one its live path uses), so the cache and the live run can never disagree about what is simulated.
 */
import type { ProcessCtx } from '../../types';
import { POINTS_CACHE_MAX_BYTES, cacheLayout, type PointsCacheMeta } from '../points-sim/cache';
import { slotLayout } from '../points-sim/solver';
import { MpmSolver, type MpmParticles } from './solver';
import type { MpmSpec } from './spec';

export interface MpmSetup {
  particles: MpmParticles;
  spec: MpmSpec;
}

export function mpmCacheEstimate(count: number, frames: number): { frames: number; bytes: number; note: string } {
  const l = cacheLayout(slotLayout(Math.max(1, count)).cap, frames);
  return { frames, bytes: l.total, note: `${count.toLocaleString('en-US')} points, 12 bytes each per frame` };
}

export async function runMpmCache(job: ProcessCtx, setup: MpmSetup, sig: string): Promise<{ meta: Record<string, unknown> }> {
  const frames = Math.max(1, job.frames);
  const count = Math.max(1, setup.particles.count);
  const l = cacheLayout(slotLayout(count).cap, frames);
  if (l.total > POINTS_CACHE_MAX_BYTES) {
    throw new Error(
      `This cache would take about ${Math.round(l.total / 1048576)} MB (${frames} frames of ${count.toLocaleString('en-US')} points), more than the ${Math.round(POINTS_CACHE_MAX_BYTES / 1048576)} MB limit. Use fewer points or a shorter project.`,
    );
  }
  const solver = new MpmSolver(job.gpu.device, setup.spec, setup.particles);
  const cap = solver.cap;
  try {
    let chunk = new Uint32Array(Math.min(l.perChunk, frames) * cap * 3);
    let inChunk = 0;
    let ci = 0;
    for (let f = 0; f < frames; f++) {
      await job.yield();
      if (f > 0) await solver.advance(solver.substepsPerFrame);
      chunk.set(await solver.readPacked(), inChunk * cap * 3);
      inChunk++;
      if (inChunk === l.perChunk || f === frames - 1) {
        job.store.array(`c${ci++}`, chunk.slice(0, inChunk * cap * 3));
        chunk = new Uint32Array(Math.min(l.perChunk, frames) * cap * 3);
        inChunk = 0;
      }
      job.progress((f + 1) / frames, `Frame ${f + 1} of ${frames}`, { frame: f + 1, frames, bytes: (f + 1) * l.frameBytes });
    }
  } finally {
    solver.dispose();
  }
  const meta: PointsCacheMeta = { sig, frames, perChunk: l.perChunk, chunks: l.chunks, cap };
  return { meta: meta as unknown as Record<string, unknown> };
}
