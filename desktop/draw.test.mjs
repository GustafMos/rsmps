import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { MAX_SIZE, TIME_LIMIT_MS } from '../src/io/picture-core';
import { CLIP_LIMIT_MS as JOB_CLIP_LIMIT_MS } from '../src/mcp/jobs';
import { CLIP_LIMIT_MS, PICTURE_LIMIT_MS, createDrawWindow } from './draw.mjs';

const dir = mkdtempSync(join(tmpdir(), 'rsmps-draw-test-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

/** A stand-in for Electron's window whose page is `page(kind, id, send, win)`. */
function setup(page, limits) {
  const made = [];
  let draw;
  const request = (rel, name, body, method = body === undefined ? 'GET' : 'POST') => {
    const url = new URL(`app://rsmps${rel}${name ? `?name=${name}` : ''}`);
    return draw.handle(new Request(url, { method, ...(body === undefined ? {} : { body, duplex: 'half' }) }), url.pathname, url);
  };
  const cancelled = [];
  function BrowserWindow(opts) {
    const handlers = {};
    const win = {
      opts,
      destroyed: false,
      handlers,
      loadURL: async (u) => void (win.url = u),
      on: (n, f) => (handlers[n] = f),
      isDestroyed: () => win.destroyed,
      rtc: null,
      destroy: () => (win.destroyed = true),
      webContents: {
        on: (n, f) => (handlers[n] = f),
        setWebRTCIPHandlingPolicy: (p) => (win.rtc = p),
        async executeJavaScript(js) {
          if (js.startsWith('window.__rsmpsDraw ?')) return 'ready';
          const [, fn, id] = /__rsmpsDraw\.(\w+)\("([^"]+)"\)/.exec(js);
          if (fn === 'progress') return '3 of 24 frames';
          if (fn === 'cancel') return void cancelled.push(id);
          return page(fn, id, request, win, cancelled);
        },
      },
    };
    made.push(win);
    return win;
  }
  draw = createDrawWindow({ BrowserWindow, getSession: () => 'ses', url: 'app://rsmps/draw.html', limits });
  return { draw, made, request, cancelled };
}

const drawsPicture = async (kind, id, request) => {
  const input = await (await request(`/__draw/job/${id}`)).json();
  expect((await request(`/__draw/out/${id}`, 'picture', 'PNG')).status).toBe(200);
  return { width: input.opts.size ?? 512, height: 9, warnings: ['w'] };
};

const on = (over = {}) => {
  const got = { progress: [], notes: [], pictures: [] };
  return { got, on: { progress: (t) => got.progress.push(t), picture: (p) => got.pictures.push(p), notes: (n) => got.notes.push(...n), stopped: () => false, aborted: () => false, ...over } };
};

describe('the drawing window', () => {
  it('has the same limits as the command line', () => {
    expect(PICTURE_LIMIT_MS).toBe(TIME_LIMIT_MS);
    expect(CLIP_LIMIT_MS).toBe(JOB_CLIP_LIMIT_MS);
    expect(MAX_SIZE).toBeGreaterThan(0);
  });

  it('is made on first use, hidden and locked down, and reused', async () => {
    const { draw, made } = setup(drawsPicture);
    expect(made).toHaveLength(0);
    const p = await draw.picture({ nodes: [] }, { size: 64 });
    expect(Buffer.from(p.png).toString()).toBe('PNG');
    expect(p).toMatchObject({ width: 64, warnings: ['w'] });
    await draw.picture({ nodes: [] }, {});
    expect(made).toHaveLength(1);
    expect(made[0].opts.show).toBe(false);
    expect(made[0].opts.webPreferences).toMatchObject({ sandbox: true, contextIsolation: true, nodeIntegration: false, backgroundThrottling: false, session: 'ses' });
    expect(made[0].url).toBe('app://rsmps/draw.html');
    expect(made[0].rtc).toBe('disable_non_proxied_udp');
    draw.close();
    expect(made[0].destroyed).toBe(true);
  });

  it('closes when idle and after dispose draws no more', async () => {
    const { draw, made } = setup(drawsPicture, { idle: 20 });
    await draw.picture({}, {});
    await wait(60);
    expect(made[0].destroyed).toBe(true);
    await draw.picture({}, {});
    expect(made).toHaveLength(2);
    draw.dispose();
    await expect(draw.picture({}, {})).rejects.toThrow(/closed/);
  });

  it('gives up a call that hangs, or whose page crashes, and makes a new window next time', async () => {
    let mode = 'hang';
    const { draw, made } = setup((kind, id, request, win) => {
      if (mode === 'ok') return drawsPicture(kind, id, request);
      if (mode === 'crash') setTimeout(() => win.handlers['render-process-gone'](), 5);
      return new Promise(() => undefined);
    }, { grace: 10 });
    await expect(draw.picture({}, { limitMs: 10 })).rejects.toThrow(/too long/);
    expect(made[0].destroyed).toBe(true);
    mode = 'crash';
    await expect(draw.picture({}, {})).rejects.toThrow(/crashed/);
    mode = 'ok';
    await draw.picture({}, {});
    expect(made).toHaveLength(3);
  });

  it("passes the page's own words on", async () => {
    const { draw } = setup(async () => ({ error: 'This graph has no Output node.' }));
    await expect(draw.picture({}, {})).rejects.toThrow(/no Output node/);
  });

  it('writes a clip into the file main was given, never one the page names', async () => {
    const file = join(dir, 'clip.part');
    writeFileSync(file, '');
    const { draw, request } = setup(async (kind, id, send) => {
      const input = await (await send(`/__draw/job/${id}`)).json();
      expect(input.file).toBeUndefined();
      expect((await send(`/__draw/out/${id}`, '../../evil', 'x')).status).toBe(400);
      expect((await send(`/__draw/out/${id}/more`, 'video', 'x')).status).toBe(404);
      expect((await send(`/__draw/out/${id}`, 'video', 'VIDEO')).status).toBe(200);
      expect((await send(`/__draw/out/${id}`, 'video', 'AGAIN')).status).toBe(409);
      expect((await send(`/__draw/out/${id}`, 'sheet', 'SHEET')).status).toBe(200);
      return { ext: '.webm', words: 'done', notes: ['n'] };
    });
    const { got, on: hooks } = on();
    expect(await draw.clip({ graph: {}, seconds: 1, fps: 24, size: 64, raytraced: false, file }, hooks)).toEqual({ words: 'done', ext: '.webm' });
    expect(readFileSync(file, 'utf8')).toBe('VIDEO');
    expect(got.notes).toEqual(['n']);
    expect(got.pictures).toHaveLength(1);
    // nothing is answered for a job that is not running
    expect((await request('/__draw/job/abc')).status).toBe(404);
    expect((await request('/__draw/out/abc', 'video', 'x')).status).toBe(404);
  });

  it('refuses bytes over the limit and leaves none of them', async () => {
    const file = join(dir, 'big.part');
    writeFileSync(file, '');
    const statuses = [];
    const { draw } = setup(async (kind, id, send) => {
      statuses.push((await send(`/__draw/out/${id}`, kind === 'clip' ? 'video' : 'picture', 'x'.repeat(20))).status);
      return kind === 'clip' ? { error: 'too big' } : { width: 1, height: 1, warnings: [] };
    }, { picture: 10, video: 10 });
    await expect(draw.picture({}, {})).rejects.toThrow(/No picture came back/);
    await expect(draw.clip({ file }, on().on)).rejects.toThrow(/too big/);
    expect(statuses).toEqual([413, 413]);
    expect(readFileSync(file, 'utf8')).toBe('');
  });

  it('cancels a clip that is stopped and keeps no video', async () => {
    const { draw, cancelled } = setup(async (kind, id, send, win, stopped) => {
      while (!stopped.length) await wait(5);
      return { stopped: true };
    }, { poll: 5 });
    const { got, on: hooks } = on({ stopped: () => true });
    const made = await draw.clip({ file: join(dir, 'none') }, hooks);
    expect(made).toMatchObject({ words: expect.stringMatching(/no video was saved/), saved: false });
    expect(cancelled).toHaveLength(1);
    expect(got.progress).toContain('starting');
  });

  it('throws the window away when a stopped clip does not stop, and at once when the server is going', async () => {
    const { draw, made } = setup(() => new Promise(() => undefined), { poll: 5, grace: 30 });
    expect((await draw.clip({ file: join(dir, 'x') }, on({ stopped: () => true }).on)).words).toMatch(/no video/);
    expect(made[0].destroyed).toBe(true);
    expect((await draw.clip({ file: join(dir, 'x') }, on({ aborted: () => true }).on)).words).toMatch(/no video/);
    expect(made[1].destroyed).toBe(true);
  });

  it('counts a clip as saved once the whole video is here, however the stills end', async () => {
    const file = join(dir, 'late.part');
    for (const end of ['stopped', 'hangs', 'crashes']) {
      const { draw } = setup(async (kind, id, send, win) => {
        expect((await send(`/__draw/out/${id}`, 'video&size=5&ext=.webm', 'VIDEO')).status).toBe(200);
        if (end === 'stopped') return { stopped: true };
        if (end === 'crashes') setTimeout(() => win.handlers['render-process-gone'](), 5);
        return new Promise(() => undefined);
      }, { poll: 5, grace: 30 });
      const made = await draw.clip({ file }, on({ stopped: () => end === 'hangs' }).on);
      expect(made, end).toEqual({ words: 'the video was finished', ext: '.webm' });
    }
  });

  it('says a video that is cut short or still arriving is not saved', async () => {
    const file = join(dir, 'cut.part');
    const { draw } = setup(async (kind, id, send) => {
      expect((await send(`/__draw/out/${id}`, 'video&size=9', 'VIDEO')).status).toBe(400);
      return { stopped: true };
    });
    expect(await draw.clip({ file }, on().on)).toMatchObject({ saved: false });
    // the window is thrown away while the body is still coming
    const slow = setup((kind, id, send) => {
      void send(`/__draw/out/${id}`, 'video', new ReadableStream({ start: (c) => c.enqueue(new TextEncoder().encode('HALF')) }));
      return new Promise(() => undefined);
    }, { poll: 5, grace: 30 });
    expect(await slow.draw.clip({ file }, on({ stopped: () => true }).on)).toMatchObject({ saved: false });
  });

  it('draws a picture while a clip runs, each in its own window', async () => {
    let finish;
    const finished = new Promise((r) => (finish = r));
    const { draw, made } = setup(async (kind, id, request) => {
      if (kind !== 'clip') return drawsPicture(kind, id, request);
      await request(`/__draw/out/${id}`, 'video', 'VIDEO');
      return finished;
    });
    const clip = draw.clip({ file: join(dir, 'x') }, on().on);
    await draw.picture({}, {});
    expect(made).toHaveLength(2);
    finish({ words: 'done', ext: '.mp4' });
    await clip;
  });

  it('hands a job its own files by number, and no other', async () => {
    const part = (text) => ({ name: 'a.png', read: async () => Buffer.from(text) });
    const media = [{ id: 'local_1', name: 'a.png', parts: [part('ONE')] }, { id: 'local_2', name: 'gone.png', parts: [{ name: 'gone.png', read: async () => Promise.reject(new Error('outside the chosen folder')) }] }];
    let first;
    let release;
    const held = new Promise((r) => (release = r));
    const { draw, request } = setup(async (kind, id, send) => {
      if (kind === 'clip') {
        first = id;
        await held;
        return { stopped: true };
      }
      const input = await (await send(`/__draw/job/${id}`)).json();
      expect(input.media).toEqual([{ id: 'local_1', name: 'a.png', parts: ['a.png'] }, { id: 'local_2', name: 'gone.png', parts: ['gone.png'] }]);
      expect(await (await send(`/__draw/media/${id}/0/0`)).text()).toBe('ONE');
      expect((await send(`/__draw/media/${id}/1/0`)).status).toBe(500);
      for (const bad of ['2/0', '0/1', '0', '0/0/0', 'a/0', '-1/0', '%2Fetc%2Fpasswd', '__proto__/0', 'constructor/0']) expect((await send(`/__draw/media/${id}/${bad}`)).status, bad).toBe(404);
      expect((await send(`/__draw/media/${id}/0/0`, undefined, 'x')).status).toBe(405);
      // the clip's job has no files: this job's numbers name nothing there
      expect((await send(`/__draw/media/${first}/0/0`)).status).toBe(404);
      return drawsPicture(kind, id, send);
    });
    const clip = draw.clip({ file: join(dir, 'x') }, on().on);
    while (!first) await wait(5);
    await draw.picture({}, {}, media);
    release();
    await clip;
    expect((await request(`/__draw/media/${first}/0/0`)).status).toBe(404);
  });

  it('writes a website zip into the file it was given, whole and within the limit', async () => {
    const file = join(dir, 'site.zip');
    const page = (body, about = '&size=3') => setup(async (kind, id, send) => {
      const input = await (await send(`/__draw/job/${id}`)).json();
      expect(input).toEqual({ graph: {}, pageId: 'p' });
      expect((await send(`/__draw/out/${id}`, 'video', 'x')).status).toBe(400);
      const res = await send(`/__draw/out/${id}`, `site${about}`, body);
      return res.ok ? { programBytes: 3, baked: [], notes: ['n'] } : { error: await res.text() };
    }, { zip: 5 }).draw;
    expect(await page('ZIP').site({ graph: {}, pageId: 'p', file })).toEqual({ programBytes: 3, baked: [], notes: ['n'] });
    expect(readFileSync(file, 'utf8')).toBe('ZIP');
    await expect(page('ZIPZIP', '').site({ graph: {}, pageId: 'p', file })).rejects.toThrow(/too large/);
    await expect(page('ZI').site({ graph: {}, pageId: 'p', file })).rejects.toThrow(/did not arrive whole/);
  });
});
