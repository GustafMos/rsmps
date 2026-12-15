/**
 * Browser Source node, page side (desktop app only). The desktop app draws each page in a hidden window (desktop/webpage.mjs) and keeps its latest
 * picture; this class asks for it over `app://rsmps/__rsmps/webpage/*`, one request at a time and no faster than the page's frame rate,
 * and hands the picture to `LiveSources`. The page's sound comes as a tab-capture stream (the hidden window is muted on the speakers), and
 * the Sound output of the node carries it into the audio engine (`WebPageAudioRouter`).
 *
 * A page runs while something keeps asking for it (the node renders every frame). A few seconds after the last ask the window is closed.
 */
import { desktopUrl } from './desktop';
import type { GraphDoc } from '../engine/types';

import { WEBPAGE_NODE } from '../engine/lib/live-source';

export { WEBPAGE_NODE };

/** What a page node asks for. `id` is the node's id (one window per node). */
export interface WebPageRequest {
  id: string;
  url: string;
  width: number;
  height: number;
  fps: number;
  transparent: boolean;
  css: string;
  zoom: number;
}

/** One picture of a page: straight from the window, BGRA with premultiplied alpha. */
export interface WebPagePicture {
  data: Uint8Array;
  width: number;
  height: number;
  version: number;
}

export interface WebPageView {
  /** A sentence when the page cannot be shown (does not open, crashed), else ''. */
  error: string;
  picture: WebPagePicture | null;
}

/** What the live sources need from the page manager (see live.ts). */
export interface WebPageProvider {
  /** Ask for the page (starts it, or updates it) and get what is known now. Counts as a use. */
  ask(req: WebPageRequest): WebPageView;
}

/** The window id the desktop app accepts (letters, digits, - and _). */
export function pageIdOf(nodeId: string): string {
  return nodeId.replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 64) || 'page';
}

/** Same address and settings: nothing to send again. */
export function requestKey(r: WebPageRequest): string {
  return JSON.stringify([r.url, r.width, r.height, r.fps, r.transparent, r.css, r.zoom]);
}

/** BGRA (the window's order) to RGBA, both premultiplied. `out` is reused when it is big enough. */
export function bgraToRgba(src: Uint8Array, out?: Uint8Array): Uint8Array {
  const n = src.length >> 2;
  const dst = out && out.length >= src.length ? out : new Uint8Array(src.length);
  const a = new Uint32Array(src.buffer, src.byteOffset, n);
  const b = new Uint32Array(dst.buffer, dst.byteOffset, n);
  // little endian: a pixel word is 0xAARRGGBB; the texture wants 0xAABBGGRR
  for (let i = 0; i < n; i++) {
    const v = a[i]!;
    b[i] = (v & 0xff00ff00) | ((v & 0xff) << 16) | ((v >>> 16) & 0xff);
  }
  return dst.length === src.length ? dst : dst.subarray(0, src.length);
}

/** How long a page may go unasked before its window is closed. */
export const PAGE_IDLE_MS = 4000;

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

interface Running {
  req: WebPageRequest;
  sentKey: string;
  picture: WebPagePicture | null;
  error: string;
  lastAsked: number;
  stopped: boolean;
  mediaSourceId: string;
  stream: MediaStream | null;
  streaming: boolean;
  /** Why the page's sound could not be taken ('' = no problem). */
  soundError: string;
  wantSound: boolean;
  /** Set to make the next round send the open request again (the settings changed). */
  dirty: boolean;
}

export class WebPages implements WebPageProvider {
  private pages = new Map<string, Running>();
  private listeners = new Set<() => void>();
  private soundWanted = new Set<string>();
  private reloadWanted = new Set<string>();

  constructor(
    private doFetch: Fetch = (u, i) => fetch(u, i),
    private mediaDevices: () => MediaDevices | undefined = () => (typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined),
    private now: () => number = () => performance.now(),
  ) {}

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private changed(): void {
    for (const l of [...this.listeners]) l();
  }

  ask(req: WebPageRequest): WebPageView {
    const id = pageIdOf(req.id);
    let p = this.pages.get(id);
    if (!p) {
      p = { req, sentKey: '', picture: null, error: '', lastAsked: this.now(), stopped: false, mediaSourceId: '', stream: null, streaming: false, soundError: '', wantSound: this.soundWanted.has(req.id), dirty: true };
      this.pages.set(id, p);
      void this.run(id, p);
    } else {
      if (requestKey(p.req) !== requestKey(req)) p.dirty = true;
      p.req = req;
    }
    p.lastAsked = this.now();
    return { error: p.error, picture: p.picture };
  }

  /** The Reload page button: the node's window loads its address again. */
  async reload(nodeId: string): Promise<void> {
    const id = pageIdOf(nodeId);
    if (!this.pages.has(id)) return;
    try {
      await this.doFetch(desktopUrl('webpage/reload'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) });
    } catch {
      /* the next round shows the problem */
    }
  }

  /** The nodes whose Sound output is wired (set by the audio router): their pages are also captured for sound. */
  setSoundWanted(nodeIds: Set<string>): void {
    this.soundWanted = nodeIds;
    for (const p of this.pages.values()) {
      p.wantSound = nodeIds.has(p.req.id);
      if (p.wantSound) void this.startSound(p);
      else this.stopSound(p);
    }
  }

  /** The page's sound as a stream (null: none yet, or not wanted). */
  streamOf(nodeId: string): MediaStream | null {
    return this.pages.get(pageIdOf(nodeId))?.stream ?? null;
  }

  /** Close every window (the page is closing). */
  closeAll(): void {
    for (const [id, p] of [...this.pages]) this.stop(id, p);
  }

  private stopSound(p: Running): void {
    if (p.stream) {
      p.stream.getTracks().forEach((t) => t.stop());
      p.stream = null;
      this.changed();
    }
  }

  private async startSound(p: Running): Promise<void> {
    if (!p.wantSound || p.stream || p.streaming || !p.mediaSourceId || p.stopped) return;
    const md = this.mediaDevices();
    if (!md?.getUserMedia) return;
    p.streaming = true;
    p.soundError = '';
    try {
      const stream = await md.getUserMedia({ audio: { mandatory: { chromeMediaSource: 'tab', chromeMediaSourceId: p.mediaSourceId } }, video: false } as unknown as MediaStreamConstraints);
      if (p.stopped || !p.wantSound) stream.getTracks().forEach((t) => t.stop());
      else {
        p.stream = stream;
        this.changed();
      }
    } catch (err) {
      p.soundError = (err as Error)?.message ?? String(err); // the picture still works

    } finally {
      p.streaming = false;
    }
  }

  private stop(id: string, p: Running): void {
    if (p.stopped) return;
    p.stopped = true;
    this.pages.delete(id);
    this.stopSound(p);
    void this.doFetch(desktopUrl('webpage/close'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id }) }).catch(() => undefined);
  }

  /** The loop of one page: update the window when the settings changed, take newer pictures, one request at a time. */
  private async run(id: string, p: Running): Promise<void> {
    let lastState = 0;
    while (!p.stopped) {
      if (this.now() - p.lastAsked > PAGE_IDLE_MS) {
        this.stop(id, p);
        return;
      }
      const t0 = this.now();
      try {
        if (p.dirty) {
          p.dirty = false;
          const r = p.req;
          const res = await this.doFetch(desktopUrl('webpage/open'), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ ...r, id }) });
          const body = (await res.json()) as { ok?: boolean; error?: string; mediaSourceId?: string };
          if (!body.ok) {
            p.error = body.error || 'The page could not be opened.';
            await sleep(1000);
            p.dirty = true;
            continue;
          }
          if (body.mediaSourceId) p.mediaSourceId = body.mediaSourceId;
          p.error = '';
          if (p.wantSound) void this.startSound(p);
        }
        const res = await this.doFetch(desktopUrl(`webpage/frame?id=${encodeURIComponent(id)}&since=${p.picture?.version ?? -1}`));
        if (res.status === 200) {
          const data = new Uint8Array(await res.arrayBuffer());
          const width = Number(res.headers.get('x-width'));
          const height = Number(res.headers.get('x-height'));
          const version = Number(res.headers.get('x-version'));
          if (width > 0 && height > 0 && data.length >= width * height * 4) p.picture = { data, width, height, version };
        } else if (res.status === 404 || res.status === 403) {
          p.error = 'The desktop app could not provide the page.';
        }
        // the window's own state (a load error) about once a second
        if (this.now() - lastState > 1000) {
          lastState = this.now();
          const sr = await this.doFetch(desktopUrl(`webpage/state?id=${encodeURIComponent(id)}`));
          const st = (await sr.json()) as { open?: boolean; state?: string; error?: string };
          if (st.open === false) p.dirty = true; // the window was closed meanwhile (idle, or a crash): open it again
          else p.error = st.state === 'error' ? st.error || 'Could not open the page.' : '';
        }
      } catch (err) {
        p.error = `The desktop app did not answer (${(err as Error)?.message ?? String(err)}).`;
        await sleep(1000);
        continue;
      }
      const wait = 1000 / Math.max(1, Math.min(60, p.req.fps)) - (this.now() - t0);
      await sleep(Math.max(4, wait));
    }
  }
}

const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));

/* ------------------------------------------- sound ------------------------------------------- */

/** Browser Source nodes whose Sound output is wired to something (not bypassed). */
export function webpageSoundNodes(graph: GraphDoc): Set<string> {
  const out = new Set<string>();
  for (const n of graph.nodes) {
    if (n.type === WEBPAGE_NODE && !n.bypass && graph.edges.some((e) => e.from.node === n.id && e.from.port === 'audio')) out.add(n.id);
  }
  return out;
}

/** True when some Browser Source sound is wired: the audio engine must run (the Enable audio prompt). */
export function webpageAudioWired(graph: GraphDoc): boolean {
  return webpageSoundNodes(graph).size > 0;
}

/** Gives each Browser Source node whose Sound is wired the sound stream of its page (as `ScreenAudioRouter` does for Screen Capture). */
export class WebPageAudioRouter {
  private graph: GraphDoc | null = null;
  private attached = new Map<string, MediaStream>();

  constructor(
    private setLiveStream: (nodeId: string, stream: MediaStream | null) => void,
    private pages: Pick<WebPages, 'setSoundWanted' | 'streamOf'>,
  ) {}

  setGraph(graph: GraphDoc): void {
    this.graph = graph;
    this.pages.setSoundWanted(webpageSoundNodes(graph));
    this.sync();
  }

  refresh(): void {
    this.sync();
  }

  private sync(): void {
    const want = new Map<string, MediaStream>();
    if (this.graph) {
      for (const id of webpageSoundNodes(this.graph)) {
        const s = this.pages.streamOf(id);
        if (s && s.getAudioTracks().length > 0) want.set(id, s);
      }
    }
    for (const id of [...this.attached.keys()]) {
      if (!want.has(id)) {
        this.setLiveStream(id, null);
        this.attached.delete(id);
      }
    }
    for (const [id, stream] of want) {
      if (this.attached.get(id) === stream) continue;
      this.setLiveStream(id, stream);
      this.attached.set(id, stream);
    }
  }
}
