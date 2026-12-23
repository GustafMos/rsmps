import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import type { Gpu } from '../../engine/gpu/gpu';
import { testGpu } from '../../engine/testing';
import { probe } from '../ffmpeg';
import { NodeHost } from '../host';
import { ffmpegBin, ffmpegSync, tempDir } from './testkit';

let ffmpeg: string | null = null;
let gpu: Gpu;
beforeAll(async () => {
  ffmpeg = await ffmpegBin();
  gpu = await testGpu();
}, 60_000);

const make = (args: string[]) => expect(ffmpegSync(ffmpeg!, ['-y', '-v', 'error', ...args]).status).toBe(0);
const clip = (file: string, size: string, filter = '') => make(['-f', 'lavfi', '-i', `testsrc=size=${size}:rate=5:duration=0.4${filter}`, '-c:v', 'libx264', '-pix_fmt', 'yuv420p', file]);

describe('the size of a video', () => {
  it.each(['1920x1080', '1280x720', '640x360', '854x480'])('reads %s (a width ending in 0 is not a hex code)', async (size) => {
    if (!ffmpeg) return;
    const file = join(tempDir(), 'v.mp4');
    clip(file, size);
    const p = await probe(file);
    expect(`${p.width}x${p.height}`).toBe(size);
    expect(p.fps).toBe(5);
  });

  it('a video filmed upright on a phone (turned by a note in the file) is upright, with its pixels in place', async () => {
    if (!ffmpeg) return;
    const dir = tempDir();
    const flat = join(dir, 'flat.mp4');
    const turned = join(dir, 'turned.mp4');
    // left half red, right half blue; turned a quarter it is red and blue one above the other
    clip(flat, '96x64', ',drawbox=0:0:48:64:red:fill,drawbox=48:0:48:64:blue:fill');
    // ffmpeg 6 and later write the turn with -display_rotation, older ones with a rotate tag (and they print it differently)
    if (ffmpegSync(ffmpeg, ['-y', '-v', 'error', '-display_rotation', '90', '-i', flat, '-c', 'copy', turned]).status !== 0) make(['-i', flat, '-c', 'copy', '-metadata:s:v', 'rotate=90', turned]);
    const host = new NodeHost(gpu, { sequenceFps: 5 });
    expect(await host.register(turned)).toMatchObject({ width: 64, height: 96 });
    const f = await host.assetFrame(turned, 0, 0);
    gpu.retain(f!.texture);
    const px = await gpu.read(f!);
    gpu.release(f!.texture);
    const redder = (x: number, y: number) => Number(px[(y * 64 + x) * 4]) > Number(px[(y * 64 + x) * 4 + 2]);
    const rows = [16, 80].map((y) => [8, 32, 56].map((x) => redder(x, y)));
    expect(rows[0]).toEqual([rows[0][0], rows[0][0], rows[0][0]]);
    expect(rows[1]).toEqual([!rows[0][0], !rows[0][0], !rows[0][0]]);
    host.close();
  }, 60_000);
});
