/** A clip as an mp4 with a sheet of stills, with ffmpeg and sharp: the command line's `ClipMaker` (./jobs.ts). */
import { rename, rm } from 'node:fs/promises';
import sharp from 'sharp';
import { CODECS, VideoWriter } from '../cli/encode';
import type { PictureRenderer } from '../io/picture-core';
import { CLIP_LIMIT_MS, MAX_FRAMES, STILL_LIMIT_MS, withRaytraced, type ClipMaker } from './jobs';

const STILLS = 8;

/** The stills so far, four to a row. */
async function sheet(stills: Buffer[]): Promise<Uint8Array> {
  const { width = 320, height = 200 } = await sharp(stills[0]).metadata();
  const columns = Math.min(4, stills.length);
  const rows = Math.ceil(stills.length / 4);
  return sharp({ create: { width: columns * (width + 4) - 4, height: rows * (height + 4) - 4, channels: 3, background: '#808080' } })
    .composite(stills.map((input, i) => ({ input, left: (i % 4) * (width + 4), top: Math.floor(i / 4) * (height + 4) })))
    .png()
    .toBuffer();
}

export function createClipMaker(picture: PictureRenderer): ClipMaker {
  return async (ask, on) => {
    const { fps, size } = ask;
    const started = Date.now();
    const frames = Math.max(1, Math.min(MAX_FRAMES, Math.round(ask.seconds * fps)));
    const graph = withRaytraced(ask.graph, ask.raytraced);
    // ffmpeg picks the container by the name's ending, which the file asked for may not have
    const file = `${ask.file}.mp4`;
    const picks = new Set(Array.from({ length: STILLS }, (_, i) => Math.round((i * (frames - 1)) / (STILLS - 1))));
    const stills: Buffer[] = [];
    let writer: VideoWriter | null = null;
    let dims = { width: 0, height: 0 };
    let written = 0;
    on.progress(`0 of ${frames} frames`);
    try {
      for (let f = 0; f < frames && !on.stopped() && Date.now() - started < CLIP_LIMIT_MS; f++) {
        const p = await picture(graph, { times: [f / fps], size, quality: 'quick', limitMs: STILL_LIMIT_MS });
        if (!writer) {
          // video wants even sides
          dims = { width: p.width - (p.width % 2), height: p.height - (p.height % 2) };
          writer = await VideoWriter.open({ file, ...dims, fps, codec: CODECS['h264'], bitrateMbps: 8 });
          on.notes([p.tone ?? '', ...p.warnings].filter(Boolean));
        }
        const rgba = await sharp(p.png).resize(dims.width, dims.height, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
        await writer.write(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength));
        written++;
        on.progress(`${written} of ${frames} frames`);
        if (picks.has(f)) {
          stills.push(await sharp(p.png).resize({ width: 320 }).png().toBuffer());
          on.picture(await sheet(stills));
        }
      }
      if (writer && written === frames && !on.aborted()) {
        await writer.finish();
        await rename(file, ask.file);
        return { words: `${written} of ${frames} frames, ${(written / fps).toFixed(1)} s of video at ${fps} fps`, ext: '.mp4' };
      }
      await writer?.abort();
      return { words: `stopped at ${written} of ${frames} frames, so no video was saved`, ext: '.mp4', saved: false };
    } catch (err) {
      await writer?.abort();
      await rm(file, { force: true });
      throw err;
    }
  };
}
