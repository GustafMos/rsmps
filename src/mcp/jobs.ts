/**
 * Pictures that take their time, for the local MCP server: a "best" raytraced still, or a clip (made by a `ClipMaker`,
 * ./clip-node.ts on the command line). One job at a time, in this process, on the same graphics card: it renders in short slices through the picture renderer's own
 * queue, so ordinary picture calls get their turn in between. A still goes on adding samples to the same picture (rt-render.ts).
 */
import { rename, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BEST_SAMPLES, MAX_SAVED_SIZE, withRaytraced, type Picture, type PictureRenderer } from '../io/picture-core';
import type { GraphDoc } from '../engine/types';
import type { ToolFiles } from './files';

/** A still stops here even with samples missing. */
export const STILL_LIMIT_MS = 10 * 60 * 1000;
export const CLIP_LIMIT_MS = 30 * 60 * 1000;
/** How long one call waits for a job. */
export const WAIT_MS = 50_000;
/** About how long a still's slice traces before it shows what it has. */
const SLICE_MS = 10_000;
export { MAX_FRAMES, withRaytraced } from '../io/picture-core';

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
  /** Where to keep it: a still is saved when `path` is given; a clip without one goes to a temporary folder (or `files.fallbackName`). */
  save?: { files: ToolFiles; path?: string };
}

export type ClipMaker = (
  ask: { graph: GraphDoc; seconds: number; fps: number; size: number; raytraced: boolean; file: string },
  on: { progress(text: string): void; picture(png: Uint8Array): void; notes(lines: string[]): void; stopped(): boolean; aborted(): boolean },
) => Promise<{ words: string; ext: '.mp4' | '.webm'; /** false: the video is not complete and must not be kept. */ saved?: false }>;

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
  /** Whether clips can be made here. */
  readonly clips: boolean;
  /** Whether one is being made right now. */
  busy(): boolean;
  start(ask: JobAsk): { id: number } | { error: string };
  status(id: number, waitMs?: number): Promise<JobReply>;
  stop(id: number): Promise<JobReply>;
  close(): Promise<void>;
}

const took = (job: Job) => `${Math.round(((job.ended ?? Date.now()) - job.started) / 1000)} s`;

export function createJobs(picture: PictureRenderer, maker?: ClipMaker): Jobs {
  let job: Job | null = null;
  let count = 0;
  let closed = false;

  const still = async (j: Job, ask: JobAsk) => {
    const graph = withRaytraced(ask.graph, true);
    // a saved picture may be larger, and is the project's own size when none is asked
    const saving = ask.save?.path !== undefined;
    const size = saving ? (ask.size ?? Math.min(MAX_SAVED_SIZE, Math.max(graph.project.width, graph.project.height))) : ask.size;
    let slice = SLICE_MS;
    let had = -1;
    /** The picture at its full size; `j.picture` may be a smaller copy of it. */
    let full: Uint8Array | undefined;
    while (!j.stop && Date.now() - j.started < STILL_LIMIT_MS) {
      const p: Picture = await picture(graph, { times: [ask.time ?? 0], size, ...(saving ? { maxSize: MAX_SAVED_SIZE, preview: true } : {}), quality: 'best', byMs: slice, limitMs: STILL_LIMIT_MS });
      full = p.png;
      j.picture = p.preview ?? p.png;
      j.notes = [p.tone ?? '', ...p.warnings.filter((w) => !/stopped at|no raytraced sample|no time for/.test(w))].filter(Boolean);
      const done = p.samples?.done ?? 0;
      j.progress = p.samples ? `${done} of ${p.samples.asked} samples` : 'drawn';
      if (!p.samples || done >= p.samples.asked) break;
      // no further than last time: the scene takes most of the slice to set up, so give it more
      if (done <= had) {
        if (slice > 120_000) {
          j.notes.push('this computer cannot raytrace it further');
          break;
        }
        slice *= 2;
      }
      had = done;
    }
    if (ask.save?.path === undefined || !full || j.abort) return;
    try {
      j.notes.push(`Saved ${await ask.save.files.write(ask.save.path, '.png', full)}`);
    } catch (err) {
      j.notes.push(`Not saved: ${err instanceof Error ? err.message : String(err)}`);
    }
  };

  const clip = async (j: Job, ask: JobAsk) => {
    const o = ask.clip ?? {};
    const seconds = Math.min(600, Math.max(0.04, o.seconds ?? ask.graph.project.duration));
    const fps = Math.min(60, Math.max(1, o.fps ?? Math.min(24, ask.graph.project.fps)));
    const size = Math.min(1920, Math.max(64, o.size ?? ask.size ?? 640));
    const files = ask.save?.files;
    const path = ask.save?.path ?? files?.fallbackName;
    const out = files && path !== undefined ? await files.begin(path, '.mp4') : null;
    const temp = out?.temp ?? join(tmpdir(), `rsmps-clip-${process.pid}-${j.id}.mp4`);
    j.progress = 'starting';
    try {
      if (j.abort) return;
      const made = await maker!(
        { graph: ask.graph, seconds, fps, size, raytraced: o.raytraced === true, file: temp },
        { progress: (t) => (j.progress = t), picture: (png) => (j.picture = png), notes: (lines) => (j.notes = lines), stopped: () => j.stop, aborted: () => j.abort },
      );
      j.progress = made.words;
      const written = await stat(temp).then((s) => s.size, () => 0);
      if (j.abort || made.saved === false || !written) return;
      let file = temp;
      if (files && path !== undefined) {
        if (made.ext === '.mp4') file = await out!.commit();
        else {
          // the maker wrote another kind of video: saved under that ending
          const other = await files.begin(path, made.ext);
          try {
            await rename(temp, other.temp);
            file = await other.commit();
          } finally {
            await other.abort();
          }
        }
      } else if (made.ext !== '.mp4') {
        file = temp.replace(/\.mp4$/, made.ext);
        await rename(temp, file);
      }
      j.progress += ` in ${file}`;
    } finally {
      await out?.abort();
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
    clips: !!maker,
    busy: () => !!job && job.ended === undefined,
    start(ask) {
      if (closed) return { error: 'The assistant connection was switched off.' };
      if (job && job.ended === undefined) return { error: `Job ${job.id} is still going (${job.progress}). One at a time: render_picture {"job": ${job.id}, "stop": true} ends it.` };
      if (ask.clip && !maker) return { error: 'Clips cannot be made here.' };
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
      closed = true;
      if (!job || job.ended !== undefined) return;
      job.stop = job.abort = true;
      // the slice that is running may take a while: the process does not wait for it
      let timer: ReturnType<typeof setTimeout> | undefined;
      await Promise.race([job.done, new Promise<void>((r) => (timer = setTimeout(r, 3000)))]);
      clearTimeout(timer);
    },
  };
}
