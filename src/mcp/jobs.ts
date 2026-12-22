/**
 * Pictures that take their time, for the local (stdio) MCP server: a "best" raytraced still, or a clip as an mp4 with a sheet of
 * stills. One job at a time, in this process, on the same graphics card: it renders in short slices through the picture renderer's own
 * queue, so ordinary picture calls get their turn in between. A still goes on adding samples to the same picture (rt-render.ts).
 */
import { mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { CODECS, VideoWriter } from '../cli/encode';
import { BEST_SAMPLES, type Picture, type PictureRenderer } from '../cli/picture';
import type { GraphDoc } from '../engine/types';

/** A still stops here even with samples missing. */
export const STILL_LIMIT_MS = 10 * 60 * 1000;
const CLIP_LIMIT_MS = 30 * 60 * 1000;
/** How long one call waits for a job. */
export const WAIT_MS = 50_000;
/** About how long a still's slice traces before it shows what it has. */
const SLICE_MS = 10_000;
const MAX_FRAMES = 1200;
const STILLS = 8;

export interface ClipOptions {
  seconds?: number;
  fps?: number;
  size?: number;
  raytraced?: boolean;
}

export interface JobAsk {
  graph: GraphDoc;
  /** A still: the moment in seconds. */
  time?: number;
  size?: number;
  clip?: ClipOptions;
  /** A clip: where the mp4 goes (absent: a temporary folder). */
  file?: string;
}

interface Job {
  id: number;
  kind: 'still' | 'clip';
  started: number;
  ended?: number;
  stop: boolean;
  /** Ends the job's process and removes what is half written (the server is going). */
  abort: boolean;
  done: Promise<void>;
  /** Words for where it stands. */
  progress: string;
  picture?: Uint8Array;
  notes: string[];
  error?: string;
}

export interface JobReply {
  text: string;
  png?: Uint8Array;
  error?: boolean;
}

export interface Jobs {
  start(ask: JobAsk): { id: number } | { error: string };
  status(id: number, waitMs?: number): Promise<JobReply>;
  stop(id: number): Promise<JobReply>;
  close(): Promise<void>;
}

/** The graph raytraced or not; a normal view gets what make_scene gives one. */
export function withRaytraced(graph: GraphDoc, on: boolean): GraphDoc {
  return {
    ...graph,
    nodes: graph.nodes.map((n) => {
      if (n.type !== 'scene-3d' || (n.params.raytraced === true) === on) return n;
      return { ...n, params: { ...n.params, raytraced: on, ...(on ? {} : { shadows: true, contactShading: 0.5, skyLight: 'matched' }) } };
    }),
  };
}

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

const took = (job: Job) => `${Math.round(((job.ended ?? Date.now()) - job.started) / 1000)} s`;

export function createJobs(picture: PictureRenderer): Jobs {
  let job: Job | null = null;
  let count = 0;

  const still = async (j: Job, ask: JobAsk) => {
    const graph = withRaytraced(ask.graph, true);
    let slice = SLICE_MS;
    let had = -1;
    while (!j.stop && Date.now() - j.started < STILL_LIMIT_MS) {
      const p: Picture = await picture(graph, { times: [ask.time ?? 0], size: ask.size, quality: 'best', byMs: slice, limitMs: STILL_LIMIT_MS });
      j.picture = p.png;
      j.notes = [p.tone ?? '', ...p.warnings.filter((w) => !/stopped at|no raytraced sample|no time for/.test(w))].filter(Boolean);
      const done = p.samples?.done ?? 0;
      j.progress = p.samples ? `${done} of ${p.samples.asked} samples` : 'drawn';
      if (!p.samples || done >= p.samples.asked) return;
      // no further than last time: the scene takes most of the slice to set up, so give it more
      if (done <= had) {
        if (slice > 120_000) {
          j.notes.push('this computer cannot raytrace it further');
          return;
        }
        slice *= 2;
      }
      had = done;
    }
  };

  const clip = async (j: Job, ask: JobAsk) => {
    const o = ask.clip ?? {};
    const seconds = Math.min(600, Math.max(0.04, o.seconds ?? ask.graph.project.duration));
    const fps = Math.min(60, Math.max(1, o.fps ?? Math.min(24, ask.graph.project.fps)));
    const frames = Math.max(1, Math.min(MAX_FRAMES, Math.round(seconds * fps)));
    const graph = withRaytraced(ask.graph, o.raytraced === true);
    const size = Math.min(1920, Math.max(64, o.size ?? ask.size ?? 640));
    const file = ask.file ?? join(tmpdir(), `rsmps-clip-${process.pid}-${j.id}.mp4`);
    mkdirSync(dirname(file), { recursive: true });
    const picks = new Set(Array.from({ length: STILLS }, (_, i) => Math.round((i * (frames - 1)) / (STILLS - 1))));
    const stills: Buffer[] = [];
    let writer: VideoWriter | null = null;
    let dims = { width: 0, height: 0 };
    let written = 0;
    j.progress = `0 of ${frames} frames`;
    try {
      for (let f = 0; f < frames && !j.stop && Date.now() - j.started < CLIP_LIMIT_MS; f++) {
        const p = await picture(graph, { times: [f / fps], size, quality: 'quick', limitMs: STILL_LIMIT_MS });
        if (!writer) {
          // video wants even sides
          dims = { width: p.width - (p.width % 2), height: p.height - (p.height % 2) };
          writer = await VideoWriter.open({ file, ...dims, fps, codec: CODECS['h264'], bitrateMbps: 8 });
          j.notes = [p.tone ?? '', ...p.warnings].filter(Boolean);
        }
        const rgba = await sharp(p.png).resize(dims.width, dims.height, { fit: 'fill' }).ensureAlpha().raw().toBuffer();
        await writer.write(new Uint8ClampedArray(rgba.buffer, rgba.byteOffset, rgba.byteLength));
        written++;
        j.progress = `${written} of ${frames} frames`;
        if (picks.has(f)) {
          stills.push(await sharp(p.png).resize({ width: 320 }).png().toBuffer());
          j.picture = await sheet(stills);
        }
      }
      if (j.abort) await writer?.abort();
      else {
        await writer?.finish();
        if (writer) j.progress += `, ${(written / fps).toFixed(1)} s of video at ${fps} fps in ${file}`;
      }
    } catch (err) {
      await writer?.abort();
      throw err;
    }
  };

  const reply = (j: Job): JobReply => {
    const over = j.ended !== undefined;
    const head = `Job ${j.id} (${j.kind === 'still' ? 'best picture' : 'clip'}): ${j.error ? `failed: ${j.error}` : `${j.progress} after ${took(j)}`}`;
    const next = over ? (j.stop ? 'Stopped.' : 'Finished.') : `Still going: render_picture {"job": ${j.id}} waits for more, {"job": ${j.id}, "stop": true} ends it.${j.picture ? ' The picture is what there is so far.' : ''}`;
    return { text: [head, j.error ? '' : next, ...j.notes].filter(Boolean).join('\n'), ...(j.picture ? { png: j.picture } : {}), ...(j.error ? { error: true } : {}) };
  };

  const find = (id: number): Job | null => (job?.id === id ? job : null);
  const gone = (id: number): JobReply => ({ text: `There is no job ${id} (only the newest one is kept${job ? `: ${job.id}` : ''}).`, error: true });

  return {
    start(ask) {
      if (job && job.ended === undefined) return { error: `Job ${job.id} is still going (${job.progress}). One at a time: render_picture {"job": ${job.id}, "stop": true} ends it.` };
      const j: Job = { id: ++count, kind: ask.clip ? 'clip' : 'still', started: Date.now(), stop: false, abort: false, done: Promise.resolve(), progress: 'starting', notes: [] };
      job = j;
      j.done = (ask.clip ? clip(j, ask) : still(j, ask))
        .catch((err: unknown) => {
          j.error = err instanceof Error ? err.message : String(err);
        })
        .finally(() => (j.ended = Date.now()));
      return { id: j.id };
    },
    async status(id, waitMs = WAIT_MS) {
      const j = find(id);
      if (!j) return gone(id);
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([j.done, new Promise<void>((r) => (timer = setTimeout(r, waitMs)))]);
      clearTimeout(timer);
      return reply(j);
    },
    async stop(id) {
      const j = find(id);
      if (!j) return gone(id);
      j.stop = true;
      return this.status(id);
    },
    async close() {
      if (!job || job.ended !== undefined) return;
      job.stop = job.abort = true;
      // the slice that is running may take a while: the process does not wait for it
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([job.done, new Promise<void>((r) => (timer = setTimeout(r, 3000)))]);
      clearTimeout(timer);
    },
  };
}
