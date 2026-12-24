// Init script for the live test (run.mjs puts `window.__ltStampBits` in front of it). It watches the picture on its way into the
// stream without reading it back while live: stamps a frame number on the hidden stage canvas, notes what was drawn, keeps a few
// bitmaps of the stamped stage and every piece of the app's own recording.
(() => {
  const P = (window.__lt = { draws: [], shots: [], pieces: [], nextId: 1, win: null, burst: 0, left: 0, recorder: null, startSeen: false, videos: 0, frames: [] });
  const STRIP = 16;

  const watch = (video) => {
    if (video.__ltKey !== undefined) return;
    video.__ltKey = ++P.videos;
    video.__ltPresented = null;
    const next = () =>
      video.requestVideoFrameCallback((_now, meta) => {
        video.__ltPresented = meta.presentedFrames;
        next();
      });
    if (video.requestVideoFrameCallback) next();
  };

  const hook = (canvas) => {
    if (canvas.__ltHooked) return;
    canvas.__ltHooked = true;
    const ctx = canvas.getContext('2d');
    const draw = ctx.drawImage.bind(ctx);
    ctx.drawImage = (source, ...rest) => {
      draw(source, ...rest);
      const isVideo = source instanceof HTMLVideoElement;
      if (isVideo) watch(source);
      const id = P.nextId++ & 0xffff;
      const cell = canvas.width / 24;
      const bits = window.__ltStampBits(id);
      for (let i = 0; i < 24; i++) {
        ctx.fillStyle = bits[i] ? '#fff' : '#000';
        ctx.fillRect(Math.round(i * cell), 0, Math.round((i + 1) * cell) - Math.round(i * cell), STRIP);
      }
      const t = performance.now();
      const presented = isVideo ? source.__ltPresented : null;
      P.draws.push({
        id,
        t,
        size: `${source.videoWidth || source.width}x${source.videoHeight || source.height}`,
        source: presented === null ? null : `${source.__ltKey}:${presented}`,
        presented: P.frames.length, // how many pictures the app had put on the captured canvas by now
      });
      const w = P.win;
      if (w && t < w.end) {
        if (!P.left && P.burst < w.bursts && t >= w.start + ((P.burst + 0.4) * (w.end - w.start)) / w.bursts) {
          P.left = w.length;
          P.burst++;
        }
        if (P.left) {
          P.left--;
          P.shots.push({ id, burst: P.burst - 1, bitmap: createImageBitmap(canvas) });
        }
      }
    };
  };

  const capture = HTMLCanvasElement.prototype.captureStream;
  HTMLCanvasElement.prototype.captureStream = function (fps) {
    if (fps !== undefined) hook(this); // the stage is captured with a frame rate, the player's canvas without
    return capture.apply(this, arguments);
  };

  const Recorder = window.MediaRecorder;
  window.MediaRecorder = class extends Recorder {
    constructor(stream, options) {
      super(stream, options);
      P.recorder = { mimeType: options?.mimeType, videoBitsPerSecond: options?.videoBitsPerSecond };
      this.addEventListener('dataavailable', (e) => e.data?.size && P.pieces.push(e.data));
    }
  };

  // never stream anywhere but this computer
  const fetchReal = window.fetch.bind(window);
  window.fetch = (input, init) => {
    const url = String(input?.url ?? input);
    if (url.includes('__rsmps/live/start')) {
      const body = JSON.parse(init.body);
      const list = body.destinations ?? [body];
      if (!list.every((d) => d.service === 'custom' && /^rtmp:\/\/127\.0\.0\.1:\d+\//.test(d.url))) return Promise.reject(new Error('live test: refused an address that is not 127.0.0.1'));
      P.startSeen = true;
    }
    return fetchReal(input, init);
  };

  const base64 = (blob) =>
    new Promise((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result).split(',')[1]);
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
  const png = (canvas) => canvas.toDataURL('image/png').split(',')[1];

  /** Notes the project frame of every picture the app puts on the captured canvas (private player methods; --full needs them). */
  P.follow = (output, viewIsOutput) => {
    const player = window.__rsmpsIo.player;
    if (viewIsOutput) {
      const show = player.show;
      player.show = function (image, job, ...rest) {
        const result = show.call(this, image, job, ...rest);
        if (job.node === output && !job.port) P.frames.push(job.frame);
        return result;
      };
    } else {
      const runFeed = player.runFeed;
      player.runFeed = async function (feed) {
        const before = feed.done;
        await runFeed.call(this, feed);
        if (feed === this.program && feed.done && feed.done !== before) P.frames.push(feed.done.frame);
      };
    }
  };
  P.arm = (ms, bursts, length) => {
    P.shots = [];
    P.burst = 0;
    P.left = 0;
    P.win = { start: performance.now(), end: performance.now() + ms, bursts, length, startId: P.nextId };
  };
  P.disarm = () => {
    const { startId } = P.win;
    P.win = null;
    return { startId, endId: P.nextId - 1 };
  };
  P.shotPng = async (i) => {
    const bitmap = await P.shots[i].bitmap;
    const c = document.createElement('canvas');
    c.width = bitmap.width;
    c.height = bitmap.height;
    c.getContext('2d').drawImage(bitmap, 0, 0);
    return png(c);
  };
  P.recordingSize = () => (P.recording = new Blob(P.pieces)).size;
  P.recordingPart = (from, to) => base64(P.recording.slice(from, to));
  const fitted = async (blob, width, height) => {
    const bitmap = await createImageBitmap(blob);
    const c = document.createElement('canvas');
    c.width = width;
    c.height = height;
    const ctx = c.getContext('2d', { alpha: false });
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, width, height);
    const k = Math.min(width / bitmap.width, height / bitmap.height);
    const w = Math.round(bitmap.width * k);
    const h = Math.round(bitmap.height * k);
    ctx.drawImage(bitmap, Math.round((width - w) / 2), Math.round((height - h) / 2), w, h);
    return { png: png(c), size: `${bitmap.width}x${bitmap.height}` };
  };
  const seek = (frame) => {
    const player = window.__rsmpsIo.player;
    const total = player.getState().totalFrames;
    const f = ((frame % total) + total) % total;
    player.seek(f / window.__rsmps.ed.state.graph.project.fps);
    return f;
  };
  /**
   * After the stream, with the Output in the viewer: the Output at a project frame, fitted into the stream's size the way the stage
   * does it. `proxy` null = full size (rendered for export), else the preview at that scale, rendered by the player itself.
   */
  P.renderFrame = async (node, frame, proxy, width, height) => {
    const player = window.__rsmpsIo.player;
    if (proxy === null) {
      seek(frame);
      const blob = await player.grabNode(node, undefined, 0);
      if (!blob) throw new Error('the Output could not be rendered at full size');
      return fitted(blob, width, height);
    }
    if (player.proxyMode !== proxy) player.setProxy(proxy);
    player.cache.clear(); // a sharper picture kept from playing would be shown instead
    const f = seek(frame);
    for (let i = 0; player.shownFrame !== f || player.dirty || player.running || Math.abs(player.shownProxy - proxy) > 1e-6; i++) {
      if (i > 600) throw new Error(`the preview of frame ${f} was not drawn (shown ${player.shownFrame} at ${player.shownProxy}, asked ${proxy}, dirty ${player.dirty}, running ${player.running})`);
      await new Promise((r) => setTimeout(r, 25));
    }
    const blob = await player.snapshot();
    if (!blob) throw new Error('the preview could not be read');
    return fitted(blob, width, height);
  };
})();
