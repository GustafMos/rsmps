import { mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import type { PictureRenderer } from '../io/picture-core';
import type { GraphDoc } from '../engine/types';
import { findFfmpeg } from '../cli/ffmpeg';
import { createClipMaker } from './clip-node';
import { folderFiles } from './files';
import { createJobs, withRaytraced } from './jobs';

const graph = { version: 2, project: { width: 64, height: 64, fps: 30, duration: 1, loop: true }, nodes: [{ id: 's', type: 'scene-3d', params: {}, x: 0, y: 0 }], edges: [] } as unknown as GraphDoc;

const ffmpeg = await findFfmpeg();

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

  it('saves a finished picture and a clip through the files given', async () => {
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'rsmps-jobs-')));
    const files = folderFiles(() => dir);
    const jobs = createJobs(await fake(256), async (ask) => (writeFileSync(ask.file, 'video'), { words: 'done', ext: '.webm' }));
    jobs.start({ graph, save: { files, path: 'still' } });
    expect((await jobs.status(1)).text).toContain(`Saved ${join(dir, 'still.png')}`);
    jobs.start({ graph, clip: {}, save: { files } });
    expect((await jobs.status(2)).text).toContain(`done in ${join(dir, 'clip.webm')}`);
    expect(readFileSync(join(dir, 'clip.webm'), 'utf8')).toBe('video');
    expect(createJobs(await fake(1)).start({ graph, clip: {} })).toHaveProperty('error');
    rmSync(dir, { recursive: true, force: true });
  });

  it('keeps the earlier video when a clip is not complete', async () => {
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'rsmps-jobs-')));
    const files = folderFiles(() => dir);
    await files.write('clip', '.mp4', 'good');
    const jobs = createJobs(await fake(1), async (ask) => (writeFileSync(ask.file, 'half'), { words: 'stopped', ext: '.mp4', saved: false }));
    jobs.start({ graph, clip: {}, save: { files } });
    expect((await jobs.status(1)).text).toContain('stopped');
    expect(readFileSync(join(dir, 'clip.mp4'), 'utf8')).toBe('good');
    expect(readdirSync(dir)).toEqual(['clip.mp4']);
    rmSync(dir, { recursive: true, force: true });
  });

  it.runIf(ffmpeg)('the command line makes no video from a clip that was stopped half way', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rsmps-clipnode-'));
    let frames = 0;
    const file = join(dir, 'a.part');
    const on = { progress: () => frames++, picture: () => undefined, notes: () => undefined, stopped: () => frames > 2, aborted: () => false };
    const made = await createClipMaker(await fake(256))({ graph, seconds: 1, fps: 8, size: 32, raytraced: false, file }, on);
    expect(made).toMatchObject({ saved: false });
    expect(readdirSync(dir)).toEqual([]);
    rmSync(dir, { recursive: true, force: true });
  });

  it('starts and saves nothing after close', async () => {
    const dir = realpathSync.native(mkdtempSync(join(tmpdir(), 'rsmps-jobs-')));
    const files = folderFiles(() => dir);
    let made = 0;
    const jobs = createJobs(await fake(256, 30), async (ask) => (made++, writeFileSync(ask.file, 'video'), { words: 'done', ext: '.mp4' }));
    jobs.start({ graph, save: { files, path: 'still' } });
    await jobs.close();
    expect(jobs.start({ graph, clip: {}, save: { files } })).toHaveProperty('error');
    expect(made).toBe(0);
    expect(readdirSync(dir)).toEqual([]);
    // closed before anything ran: nothing starts either
    const idle = createJobs(await fake(256));
    await idle.close();
    expect(idle.start({ graph })).toHaveProperty('error');
    rmSync(dir, { recursive: true, force: true });
  });
});
