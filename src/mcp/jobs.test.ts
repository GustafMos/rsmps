import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { PictureRenderer } from '../cli/picture';
import type { GraphDoc } from '../engine/types';
import { createJobs, withRaytraced } from './jobs';

const graph = { version: 2, project: { width: 64, height: 64, fps: 30, duration: 1, loop: true }, nodes: [{ id: 's', type: 'scene-3d', params: {}, x: 0, y: 0 }], edges: [] } as unknown as GraphDoc;

/** A renderer that adds `step` samples each time it is asked. */
async function fake(step: number, wait = 0): Promise<PictureRenderer> {
  const png = await sharp({ create: { width: 32, height: 32, channels: 3, background: '#000000' } }).png().toBuffer();
  let done = 0;
  return (async () => {
    await new Promise((r) => setTimeout(r, wait));
    done = Math.min(256, done + step);
    return { png, width: 32, height: 32, warnings: [], samples: { done, asked: 256 } };
  }) as unknown as PictureRenderer;
}

describe('pictures that take their time', () => {
  it('turns raytracing on or off, with make_scene lighting for the normal view', () => {
    expect(withRaytraced(graph, true).nodes[0].params).toEqual({ raytraced: true });
    expect(withRaytraced(withRaytraced(graph, true), false).nodes[0].params).toMatchObject({ raytraced: false, shadows: true, skyLight: 'matched' });
    expect(withRaytraced(graph, false).nodes[0]).toBe(graph.nodes[0]);
  });

  it('adds samples until the picture is finished', async () => {
    const jobs = createJobs(await fake(100));
    expect(jobs.start({ graph })).toEqual({ id: 1 });
    const r = await jobs.status(1);
    expect(r.text).toContain('256 of 256 samples');
    expect(r.text).toContain('Finished.');
    expect(r.png).toBeDefined();
    expect((await jobs.status(2)).error).toBe(true);
  });

  it('runs one job at a time and stops on request', async () => {
    const jobs = createJobs(await fake(1, 20));
    jobs.start({ graph });
    expect(jobs.start({ graph })).toHaveProperty('error');
    expect((await jobs.status(1, 50)).text).toContain('Still going');
    expect((await jobs.stop(1)).text).toContain('Stopped.');
    expect(jobs.start({ graph })).toEqual({ id: 2 });
    await jobs.close();
  });
});
