// The hidden windows that draw pictures, clips and websites for an AI assistant (draw.html, src/draw/main.ts).
//
// Nothing here imports Electron: main.mjs passes BrowserWindow and the session in, so the rules (when a window is made and thrown
// away, what may be handed back, how large) can be tested. Pictures and clips each have their own window: they share no graphics
// state, so a clip can run while a picture is drawn, and a window that hangs is thrown away without losing the other's work.
import { randomUUID } from 'node:crypto';
import { open } from 'node:fs/promises';

export const IDLE_MS = 3 * 60_000;
/** A call that is this long over its own limit is given up and its window thrown away. */
export const GRACE_MS = 15_000;
/** Starting the drawing page: the whole app core loads and asks for the graphics card. */
export const BOOT_MS = 90_000;
/** The same limits as src/io/picture-core.ts and src/mcp/jobs.ts (a test keeps them equal). */
export const PICTURE_LIMIT_MS = 55_000;
export const CLIP_LIMIT_MS = 30 * 60_000;
export const MAX_PICTURE_BYTES = 64 * 1024 * 1024;
export const MAX_VIDEO_BYTES = 4 * 1024 * 1024 * 1024;
/** A website export: one that takes longer is given up, one larger is refused. */
export const SITE_LIMIT_MS = 5 * 60_000;
export const MAX_SITE_BYTES = 1024 * 1024 * 1024;
const POLL_MS = 500;
const NAMES = { picture: ['picture', 'preview'], clip: ['sheet', 'video'], site: ['site'] };
const NO_PAGE = 'No picture: the drawing window could not start. This computer may have no usable graphics (WebGPU).';
const CRASHED = 'Drawing stopped: the graphics part of RSMPS crashed. Try a smaller size.';
const TOO_SLOW = 'Drawing took too long and was given up.';
const CLOSED = 'Drawing stopped: RSMPS closed the drawing window.';

const later = (ms, fn) => {
  const t = setTimeout(fn, ms);
  t.unref?.();
  return t;
};

/** What `handle` answers for a request of the drawing page. */
const answer = (status, body = '', type = 'text/plain; charset=utf-8') => new Response(body, { status, headers: { 'content-type': type, 'cache-control': 'no-store' } });

export function createDrawWindow({ BrowserWindow, getSession, url, log = () => undefined, limits = {} }) {
  const max = { idle: IDLE_MS, grace: GRACE_MS, boot: BOOT_MS, picture: MAX_PICTURE_BYTES, video: MAX_VIDEO_BYTES, clip: CLIP_LIMIT_MS, site: SITE_LIMIT_MS, zip: MAX_SITE_BYTES, poll: POLL_MS, ...limits };
  /** The jobs that are running now; the page may only ask about and answer these. */
  const jobs = new Map();
  /** One window per kind of work. */
  const slots = new Map();
  let siteQueue = Promise.resolve();
  let disposed = false;

  function destroy(slot, why) {
    if (slots.get(slot.kind) === slot) slots.delete(slot.kind);
    clearTimeout(slot.idle);
    slot.fail(new Error(why));
    try {
      if (!slot.win.isDestroyed()) slot.win.destroy();
    } catch (err) {
      log('close failed', err);
    }
  }

  async function booted(slot) {
    await slot.win.loadURL(url);
    const probe = 'window.__rsmpsDraw ? "ready" : window.__rsmpsDrawFailed ? "failed: " + window.__rsmpsDrawFailed : ""';
    for (;;) {
      const state = await slot.win.webContents.executeJavaScript(probe);
      if (state === 'ready') return;
      if (state) throw new Error(state);
      if (slot.over) throw new Error(CLOSED);
      await new Promise((r) => later(50, r));
    }
  }

  function make(kind) {
    const win = new BrowserWindow({
      show: false,
      width: 640,
      height: 480,
      skipTaskbar: true,
      focusable: false,
      webPreferences: { sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, session: getSession(), spellcheck: false },
    });
    // no connection of the page may go around the session's rules
    win.webContents.setWebRTCIPHandlingPolicy('disable_non_proxied_udp');
    let reject;
    const slot = { kind, win, busy: 0, idle: null, over: false };
    /** Rejects when this window is gone, so that no call waits for it. */
    slot.gone = new Promise((_ok, no) => (reject = no));
    slot.gone.catch(() => undefined);
    slot.fail = (err) => {
      slot.over = true;
      reject(err);
    };
    win.webContents.on('render-process-gone', () => destroy(slot, CRASHED));
    win.on('closed', () => destroy(slot, CLOSED));
    slots.set(kind, slot);
    slot.ready = Promise.race([booted(slot), slot.gone, new Promise((_ok, no) => later(max.boot, () => no(new Error('start timeout'))))]).catch((err) => {
      log('the drawing page did not start', err?.message ?? err);
      destroy(slot, NO_PAGE);
      throw new Error(NO_PAGE);
    });
    return slot;
  }

  /** Runs `__rsmpsDraw[kind](id)` in the kind's window. `work(run)` may poll while it goes. */
  async function call(kind, input, limitMs, file, work, media = []) {
    if (disposed) throw new Error(CLOSED);
    const slot = slots.get(kind) ?? make(kind);
    slot.busy++;
    clearTimeout(slot.idle);
    const id = randomUUID();
    // the page gets what the files are called and how many parts each has; their bytes it asks for by number (`/__draw/media`)
    const job = { kind, input: media.length ? { ...input, media: media.map((m) => ({ ...m, parts: m.parts.map((p) => p.name) })) } : input, media, file, out: {} };
    let timer = null;
    try {
      await slot.ready;
      jobs.set(id, job);
      const page = (expr) => slot.win.webContents.executeJavaScript(expr);
      const done = Promise.race([
        page(`window.__rsmpsDraw.${kind}(${JSON.stringify(id)})`),
        slot.gone,
        new Promise((_ok, no) => (timer = later(limitMs + max.grace, () => no(new Error(TOO_SLOW))))),
      ]).catch((err) => {
        const why = slot.over || err?.message === TOO_SLOW ? err.message : `Drawing failed: ${err?.message ?? err}`;
        destroy(slot, why);
        throw new Error(why);
      });
      done.catch(() => undefined); // also when `work` has stopped waiting for it
      const result = work ? await work(done, id, page, () => destroy(slot, CLOSED)) : await done;
      if (result?.error) throw new Error(result.error);
      return { result, out: job.out };
    } finally {
      clearTimeout(timer);
      jobs.delete(id);
      slot.busy--;
      if (!slot.busy && !slot.over) slot.idle = later(max.idle, () => destroy(slot, CLOSED));
    }
  }

  /** `media`: the person's files the graph names, each `{ id, name, fps?, sequence?, parts: [{ name, read() }] }`. */
  async function picture(graph, opts = {}, media = []) {
    const { result, out } = await call('picture', { graph, opts }, opts.limitMs ?? PICTURE_LIMIT_MS, undefined, undefined, media);
    if (!out.picture) throw new Error('No picture came back from the drawing window.');
    const { width, height, warnings, tone, samples } = result;
    return { png: out.picture, ...(out.preview ? { preview: out.preview } : {}), width, height, warnings, ...(tone ? { tone } : {}), ...(samples ? { samples } : {}) };
  }

  /** The `ClipMaker` of src/mcp/jobs.ts: the video is written to `ask.file`. A stopped clip leaves no video. */
  async function clip(ask, on, media = []) {
    const { file, ...input } = ask;
    on.progress('starting');
    const { result, out } = await call('clip', input, max.clip, file, async (done, id, page, drop) => {
      const job = jobs.get(id);
      const started = Date.now();
      let asked = 0;
      let busy = false;
      let giveUp;
      const gaveUp = new Promise((ok) => (giveUp = ok));
      /** The page stops between frames: one that is in a very long frame, or whose server is going, is thrown away with its window. */
      const abandon = () => {
        giveUp({ stopped: true });
        drop();
      };
      const timer = setInterval(async () => {
        if (on.aborted() || (asked && Date.now() - asked > max.grace)) return abandon();
        if (busy) return;
        busy = true;
        try {
          if (!asked && (on.stopped() || Date.now() - started > max.clip)) {
            asked = Date.now();
            await page(`window.__rsmpsDraw.cancel(${JSON.stringify(id)})`);
          }
          const text = await page(`window.__rsmpsDraw.progress(${JSON.stringify(id)})`);
          if (text) on.progress(text);
        } catch {
          /* the call itself says what is wrong */
        } finally {
          busy = false;
        }
      }, max.poll);
      try {
        // once the whole video is here, nothing that happens to the stills afterwards loses it
        const whole = () => job.out.video === true;
        const r = await Promise.race([gaveUp, done]).catch((err) => {
          if (!whole()) throw err;
          return { error: err.message };
        });
        return whole() && (r.stopped || r.error) ? { ext: job.ext, words: 'the video was finished', notes: [] } : r;
      } finally {
        clearInterval(timer);
      }
    }, media);
    if (result.stopped) return { words: 'stopped before the video was finished, so no video was saved', ext: '.mp4', saved: false };
    if (out.video !== true) throw new Error('No video came back from the drawing window.');
    if (out.sheet) on.picture(out.sheet);
    on.notes(result.notes ?? []);
    return { words: result.words, ext: result.ext === '.webm' ? '.webm' : '.mp4' };
  }

  /** The live page of `graph`'s Page node `pageId` as a zip, written to `file`: what the export said. */
  async function site({ graph, pageId, file }, media = []) {
    // one export at a time: the page has one exporter
    const turn = siteQueue.then(() => call('site', { graph, pageId }, max.site, file, undefined, media));
    siteQueue = turn.catch(() => undefined);
    const { result, out } = await turn;
    if (out.site !== true) throw new Error('No website came back from the drawing window.');
    const { programBytes, baked, notes } = result;
    return { programBytes, baked, notes };
  }

  /** The body in memory, or null when it is larger than `limit`. */
  async function bytes(request, limit) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request.body ?? []) {
      size += chunk.byteLength;
      if (size > limit) return null;
      chunks.push(chunk);
    }
    return Buffer.concat(chunks);
  }

  /** The body into the job's own file: its size, or null when it is larger than `limit` (nothing of it is left). */
  async function toFile(request, file, limit) {
    const handle = await open(file, 'w');
    try {
      let size = 0;
      for await (const chunk of request.body ?? []) {
        size += chunk.byteLength;
        if (size > limit) {
          await handle.truncate(0);
          return null;
        }
        for (let at = 0; at < chunk.byteLength; ) at += (await handle.write(chunk, at)).bytesWritten;
      }
      return size;
    } finally {
      await handle.close();
    }
  }

  /** One part of one file of the job, by its numbers: the page never names a path. */
  async function mediaPart(job, numbers) {
    const [file, part] = numbers.map((n) => (/^\d{1,6}$/.test(n) ? Number(n) : -1));
    const found = numbers.length === 2 ? job.media[file]?.parts[part] : undefined;
    if (!found) return answer(404, 'No such file in this job');
    try {
      return answer(200, await found.read(), 'application/octet-stream');
    } catch (err) {
      return answer(500, err?.message ?? String(err));
    }
  }

  /** `/__draw/*` of the drawing page's session: the input and files of a running job, and the bytes it made. */
  async function handle(request, rel, parsed) {
    const [, , what, id, ...rest] = rel.split('/');
    const job = rest.length && what !== 'media' ? undefined : jobs.get(id);
    if (!job) return answer(404, 'No such job');
    if (what === 'media') return request.method === 'GET' ? mediaPart(job, rest) : answer(405, 'Method not allowed');
    if (what === 'job') return request.method === 'GET' ? answer(200, JSON.stringify(job.input), 'application/json; charset=utf-8') : answer(405, 'Method not allowed');
    if (what !== 'out') return answer(404, 'Not found');
    if (request.method !== 'POST') return answer(405, 'Method not allowed');
    const name = parsed.searchParams.get('name');
    if (!NAMES[job.kind].includes(name)) return answer(400, 'That is not something this job makes.');
    if (name in job.out) return answer(409, 'Already received.');
    job.out[name] = null; // taken, also while it is still arriving
    try {
      if (name === 'video' || name === 'site') {
        const what = name === 'video' ? 'video' : 'website';
        const size = await toFile(request, job.file, name === 'video' ? max.video : max.zip);
        if (size === null) return answer(413, `The ${what} is too large.`);
        // the page says how long it is: a body cut short is not one
        const meant = parsed.searchParams.get('size');
        if (meant !== null && Number(meant) !== size) return answer(400, `The ${what} did not arrive whole.`);
        job.ext = parsed.searchParams.get('ext') === '.webm' ? '.webm' : '.mp4';
        job.out[name] = true;
      } else {
        const data = await bytes(request, max.picture);
        if (!data) return answer(413, 'The picture is too large.');
        job.out[name] = data;
      }
    } catch (err) {
      log('saving what was drawn failed', err?.message ?? err);
      return answer(500, `The file could not be written: ${err?.message ?? err}`);
    }
    return answer(200);
  }

  function close() {
    for (const slot of [...slots.values()]) destroy(slot, CLOSED);
  }

  return {
    picture,
    clip,
    site,
    handle,
    close,
    dispose() {
      disposed = true;
      close();
    },
    windows: () => slots.size,
  };
}
