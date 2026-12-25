/**
 * The engine's Host on a live page. Pictures come small first and large when they arrive, at the same size either way, so
 * nothing on the page moves when the sharp version lands. Videos play muted. `page.input` signals are what the visitor does.
 */
import { markStill } from '../engine/lib/still-picture';
import { loadFontFamily } from '../io/font-face';
import { rasterText } from '../io/text';
import type { Gpu } from '../engine/gpu/gpu';
import type { AssetInfo, Host, ImageValue, TextSpec } from '../engine/types';
import type { MediaEntry } from './media';

/** What the visitor does, as numbers (the `page.input` signals). */
export interface PageInput {
  scroll: number;
  position: number;
  speed: number;
  pointerX: number;
  pointerY: number;
  /** Where the mouse or finger last was, without the weight Pointer X and Y have (-1..1); it stays when the finger lifts. */
  fingerX: number;
  fingerY: number;
  pointerSpeed: number;
  press: number;
  present: number;
  aspect: number;
  /** Seconds the visitor has been hanging at the rest point. */
  rest: number;
  /** 0..1 while a project is open beside the picture, with a little spring. */
  open: number;
  /** Which project is open (0 = the first); stays while it closes. */
  openItem: number;
  /** Counts up while a project is open: which of its pictures shows. */
  picture: number;
  /** Which clickable thing of the picture is under the pointer (ImageValue.spots), or -1. */
  hover: number;
  /** -1..1: how far the visitor has pulled the picture round sideways. */
  drag: number;
  /** Sideways counts: 0, 1, 2 (also below 0), in between while a finger or the spring moves it. */
  side: number;
  /** -1..1: the lane steered to (Drive). Holding gas / brake: 0 or 1. */
  lane: number;
  gas: number;
  brake: number;
  /** Counts taps on the picture that opened nothing; where the last was (-1..1); the thing tapped last, or -1. */
  taps: number;
  tapX: number;
  tapY: number;
  tapItem: number;
  /** -1..1: the view dragged round, and the picture panned (window heights). Modes that do not drag it leave them at 0. */
  lookX: number;
  /** Which view a disc menu shows: 0 main, 1 scenes, 2 one scene, 3 credits, 4 playing. */
  menuView: number;
  /** 1 while the index or another page (not a project) lies over the picture. */
  pageOver: number;
  /** The height of the window in CSS pixels; 0 = not known. */
  windowHeight: number;
  lookY: number;
  panX: number;
  panY: number;
  /** 0..1: pinched in (Roam: how much closer, -0.25..2). */
  zoom: number;
  /** Roam: the thing being pulled or pressed (-1 none), and whether a mouse or finger is on the picture. */
  grab: number;
  pointing: number;
  /** Seconds since the page started; never wraps. */
  clock: number;
  /** 0..1 as the view goes to the moving picture being watched, and whose it is. */
  watch: number;
  watchItem: number;
  /** The way the mouse or finger went, for a trail: how many places it has recorded so far, and the last MARKS of them as x, y, kind. */
  marks: number;
  path: number[];
}

export const restingInput = (): PageInput => ({ marks: 0, path: [], scroll: 0, position: 0, speed: 0, pointerX: 0, pointerY: 0, fingerX: 0, fingerY: 0, pointerSpeed: 0, press: 0, present: 1, aspect: 1, rest: 0, open: 0, openItem: 0, picture: 0, hover: -1, drag: 0, side: 0, lane: 0, gas: 0, brake: 0, taps: 0, tapX: 0, tapY: 0, tapItem: -1, lookX: 0, lookY: 0, menuView: 0, pageOver: 0, windowHeight: 0, panX: 0, panY: 0, zoom: 0, grab: -1, pointing: 0, clock: 0, watch: 0, watchItem: 0 });

/** How good a held picture is. */
const TINT = -1;
const TINY = 0;
const MEDIUM = 1;
const LARGE = 2;
/** The longest side of the middle file the export writes (export-core.ts). */
const MEDIUM_SIDE = 480;

interface Held {
  image: ImageValue;
  id: string;
  tier: number;
  bytes: number;
  used: number;
  /** Someone drew with it: replacing it changes the picture. */
  seen: boolean;
}

/** Not a picture yet: a flat grey the size of nothing, which Depth Flight reads as "hold the relief flat". */
const FLAT_SIDE = 2;

/** A picture that travels inside the page. Not through `fetch`: some hosts forbid that for data addresses. */
export function blobOfDataUrl(url: string): Blob | null {
  const m = /^data:([\w.+/-]+);base64,/.exec(url);
  if (!m) return null;
  const text = atob(url.slice(m[0].length));
  return new Blob([Uint8Array.from(text, (c) => c.charCodeAt(0))], { type: m[1] });
}

export class LiveHost implements Host {
  readonly input: PageInput;
  private entries = new Map<string, MediaEntry>();
  private blobs = new Map<string, Promise<Blob>>();
  private pictures = new Map<string, Held>();
  private fetched = new Set<string>();
  private loading = new Map<string, Promise<Held | null>>();
  private versions = new Map<string, number>();
  private videos = new Map<string, HTMLVideoElement>();
  private videoFrames = new Map<string, ImageValue>();
  private text = new Map<string, { data: Uint8ClampedArray; width: number; height: number } | null>();
  private flat: ImageValue | null = null;
  private tick = 0;
  private held = 0;
  /** 1..0.3, set by the runtime from its pace (pace.ts): how much of the finer extras nodes should draw. */
  quality = 1;
  /** Depth maps on their way that a flat one stands in for. */
  private awaited = new Set<string>();
  /** Counts pictures decoded and put on the graphics card. */
  arrivals = 0;
  /** Pictures a graph reads as depth maps: never shown from the tiny version. */
  readonly depthIds = new Set<string>();
  /** The last picture asked for, per id, counting up (for plans that cannot know a list's number). */
  readonly askedAt = new Map<string, number>();
  /** Bytes of decoded pictures kept; the least recently used go first. */
  budget = 384 * 1024 * 1024;
  /** Until the first picture is on the page, a depth map that is not here yet is waited for. */
  blocking = true;
  /** The colours of the pictures, decoded ahead so that one can stand in at once. */
  private tints = new Map<string, ImageBitmap>();
  /** A better picture arrived where a worse one was drawn: what was made from it is out of date. */
  onUpgrade: (() => void) | null = null;
  /** May the full file of this picture be fetched now? The runtime holds it back until the first picture shows, and for sections not reached. */
  mayUpgrade: (id: string) => boolean = () => true;
  /** Files that did not arrive: nothing later waits for them. */
  private failed = new Set<string>();

  constructor(
    private gpu: Gpu,
    media: MediaEntry[],
    private base = typeof document !== 'undefined' ? document.baseURI : '',
    /** The visitor's numbers; a page that answers before the graphics are ready already holds them. */
    input: PageInput = restingInput(),
  ) {
    this.input = input;
    for (const m of media) this.entries.set(m.id, m);
    if (typeof createImageBitmap !== 'function') return;
    for (const m of media) {
      const blob = m.tint ? blobOfDataUrl(m.tint) : null;
      if (blob) void createImageBitmap(blob).then((b) => void this.tints.set(m.id, b), () => undefined);
    }
  }

  assetInfo(id: string): AssetInfo | null {
    const m = this.entries.get(id);
    return m ? { id, name: m.name, kind: m.kind, width: m.width, height: m.height, duration: m.duration ?? 0, fps: m.fps ?? (m.kind === 'video' ? 30 : 0), hasAudio: false } : null;
  }

  /** Fetch what the first picture needs side by side: asked one after another they would each wait for the line. */
  prefetch(ids: string[]): void {
    for (const id of ids) {
      const m = this.entries.get(id);
      if (m?.kind === 'image') void this.fetchBlob(m.medium ?? m.large).catch(() => undefined);
    }
  }

  /** Counts the times a picture that was already drawn got better; part of the engine's cache key of the node that shows it. */
  assetVersion(id: string): number {
    return this.versions.get(id) ?? 0;
  }

  async assetBytes(id: string): Promise<ArrayBuffer | null> {
    const m = this.entries.get(id);
    return m ? this.fetchBlob(m.large).then((b) => b.arrayBuffer(), () => null) : null;
  }

  lightness(): number {
    return this.quality;
  }

  signal(node: string, name: string): number {
    if (node !== 'page.input') return 0;
    // (`mark:7` reads one number of the finger's path)
    if (name.startsWith('mark:')) return this.input.path[Number(name.slice(5))] ?? 0;
    const v = this.input[name as keyof PageInput];
    return typeof v === 'number' ? v : 0;
  }

  /** Nothing is being fetched or decoded. */
  get idle(): boolean {
    return this.loading.size === 0;
  }

  /** Loads running now. */
  get busyLoads(): number {
    return this.loading.size;
  }

  /** All tiny pictures that are not inside the page, from their one file; a picture that has not been drawn yet starts from them. */
  async loadSmalls(url: string): Promise<void> {
    try {
      const r = await fetch(new URL(url, this.base || undefined));
      if (!r.ok) return;
      for (const [id, data] of Object.entries((await r.json()) as Record<string, string>)) {
        const m = this.entries.get(id);
        if (m && !m.small) m.small = `data:image/webp;base64,${data}`;
      }
    } catch {
      // the middle pictures do without them
    }
  }

  private fetchBlob(url: string): Promise<Blob> {
    let p = this.blobs.get(url);
    if (!p) {
      const inline = blobOfDataUrl(url);
      p = inline
        ? Promise.resolve(inline)
        : fetch(new URL(url, this.base || undefined)).then((r) => {
            if (!r.ok) throw new Error(`${r.status} for a picture`);
            return r.blob();
          });
      p = p.then((b) => {
        this.fetched.add(url);
        return b;
      });
      p.catch(() => this.blobs.delete(url));
      this.blobs.set(url, p);
    }
    return p;
  }

  private size(m: MediaEntry, maxSide: number): { w: number; h: number } {
    const long = Math.max(m.width, m.height);
    const s = maxSide > 0 && long > maxSide ? maxSide / long : 1;
    return { w: Math.max(1, Math.round(m.width * s)), h: Math.max(1, Math.round(m.height * s)) };
  }

  /** Decode off the main thread, at the size asked for, and put it on the graphics card. */
  private async decode(url: string, w: number, h: number): Promise<ImageValue> {
    const blob = await this.fetchBlob(url);
    const bitmap = await createImageBitmap(blob, { resizeWidth: w, resizeHeight: h, resizeQuality: 'high', premultiplyAlpha: 'premultiply', colorSpaceConversion: 'none' });
    const image = this.gpu.alloc(w, h, 1, 'rgba8unorm');
    this.gpu.device.queue.copyExternalImageToTexture({ source: bitmap }, { texture: image.texture }, [w, h]);
    bitmap.close();
    this.gpu.retain(image.texture);
    markStill(image);
    return image;
  }

  private load(id: string, w: number, h: number, tier: number): Promise<Held | null> {
    const m = this.entries.get(id)!;
    const key = `${id}|${w}x${h}`;
    const running = `${key}|${tier}`;
    let p = this.loading.get(running);
    if (!p) {
      // asked at no more than the middle file's size, that file is all there is to show: the large one is not fetched
      const url = tier === TINY ? m.small! : tier === MEDIUM || (m.medium && Math.max(w, h) <= MEDIUM_SIDE) ? m.medium! : m.large;
      p = this.decode(url, w, h).then(
        (image) => {
          const old = this.pictures.get(key);
          if (old && old.tier >= tier) {
            this.gpu.release(image.texture);
            return old;
          }
          this.arrivals++;
          const bytes = w * h * 4;
          const held: Held = { image, id, tier, bytes, used: ++this.tick, seen: false };
          this.pictures.set(key, held);
          this.held += bytes;
          if (old) {
            this.held -= old.bytes;
            this.gpu.release(old.image.texture);
            if (old.seen) this.upgraded(id);
          }
          this.trim(key);
          return held;
        },
        () => {
          this.failed.add(running);
          return null;
        },
      );
      void p.finally(() => this.loading.delete(running));
      this.loading.set(running, p);
    }
    return p;
  }

  private upgraded(id: string): void {
    this.versions.set(id, this.assetVersion(id) + 1);
    this.onUpgrade?.();
  }

  /** Give back the pictures used longest ago until the rest fit (never the one just made). */
  private trim(keep: string): void {
    if (this.held <= this.budget) return;
    const old = [...this.pictures.entries()].filter(([k]) => k !== keep).sort((a, b) => a[1].used - b[1].used);
    for (const [key, held] of old) {
      if (this.held <= this.budget) return;
      this.gpu.release(held.image.texture);
      this.pictures.delete(key);
      this.held -= held.bytes;
      // drawn, then given back: coming again it may arrive worse first, so what was made from it counts as old
      if (held.seen) this.versions.set(held.id, this.assetVersion(held.id) + 1);
    }
  }

  /** The best tier that can be shown quickly: what is fetched already, else the tiny or middle one. */
  private firstTier(m: MediaEntry, depth: boolean): number {
    if (this.fetched.has(m.large)) return LARGE;
    // the first picture takes the middle size: sharp enough to stand, a fraction of the full file
    if (this.blocking && m.medium) return MEDIUM;
    if (!depth && m.small && (m.small.startsWith('data:') || !m.medium)) return TINY;
    return m.medium ? MEDIUM : LARGE;
  }

  /**
   * Nothing of this picture is here yet and the page already moves: its colours, at its size, at once (nothing is waited for),
   * and the picture itself is asked for.
   */
  private tinted(m: MediaEntry, w: number, h: number): Held | null {
    const bitmap = this.tints.get(m.id);
    if (!bitmap || this.blocking || this.depthIds.has(m.id) || this.fetched.has(m.large) || typeof OffscreenCanvas === 'undefined') return null;
    const canvas = new OffscreenCanvas(w, h);
    canvas.getContext('2d')!.drawImage(bitmap, 0, 0, w, h);
    const image = this.gpu.alloc(w, h, 1, 'rgba8unorm');
    this.gpu.device.queue.copyExternalImageToTexture({ source: canvas }, { texture: image.texture, premultipliedAlpha: true }, [w, h]);
    this.gpu.retain(image.texture);
    markStill(image);
    const key = `${m.id}|${w}x${h}`;
    const held: Held = { image, id: m.id, tier: TINT, bytes: w * h * 4, used: ++this.tick, seen: true };
    this.pictures.set(key, held);
    this.held += held.bytes;
    this.trim(key);
    const tier = this.firstTier(m, false);
    if (!this.failed.has(`${key}|${tier}`)) void this.load(m.id, w, h, tier);
    return held;
  }

  private flatImage(): ImageValue {
    if (!this.flat) {
      this.flat = this.gpu.alloc(FLAT_SIDE, FLAT_SIDE, 1, 'rgba8unorm');
      this.gpu.device.queue.writeTexture({ texture: this.flat.texture }, new Uint8Array(FLAT_SIDE * FLAT_SIDE * 4).fill(150), { bytesPerRow: FLAT_SIDE * 4 }, [FLAT_SIDE, FLAT_SIDE]);
      this.gpu.retain(this.flat.texture);
    }
    return this.flat;
  }

  async assetFrame(id: string, seconds: number, maxSide: number): Promise<ImageValue | null> {
    const m = this.entries.get(id);
    if (!m || (m.kind !== 'image' && m.kind !== 'video')) return null;
    if (m.kind === 'video') return this.videoFrame(m, seconds, maxSide);
    this.askedAt.set(id, ++this.tick);
    const { w, h } = this.size(m, maxSide);
    const key = `${id}|${w}x${h}`;
    const depth = this.depthIds.has(id);
    let held = this.pictures.get(key) ?? this.tinted(m, w, h);
    if (!held) {
      const tier = this.firstTier(m, depth);
      // the page already moves: a depth map is never waited for, the relief stays flat until it is here
      if (depth && !this.blocking) {
        const running = `${key}|${tier}`;
        if (!this.failed.has(running) && !this.awaited.has(running)) {
          this.awaited.add(running);
          void this.load(id, w, h, tier).then((got) => {
            this.awaited.delete(running);
            if (got) this.upgraded(id);
          });
        }
        return this.flatImage();
      }
      held = await this.load(id, w, h, tier);
    }
    if (!held) return null;
    held.used = ++this.tick;
    held.seen = true;
    if (held.tier < LARGE && this.mayUpgrade(id)) void this.load(id, w, h, LARGE);
    return held.image;
  }

  assetFrameNow(id: string, maxSide: number): ImageValue | null {
    const m = this.entries.get(id);
    if (m?.kind !== 'image') return null;
    this.askedAt.set(id, ++this.tick);
    const { w, h } = this.size(m, maxSide);
    const held = this.pictures.get(`${id}|${w}x${h}`) ?? this.tinted(m, w, h);
    if (!held) {
      const tier = this.firstTier(m, false);
      if (!this.failed.has(`${id}|${w}x${h}|${tier}`)) void this.load(id, w, h, tier).then((got) => got && this.upgraded(id));
      return null;
    }
    held.used = ++this.tick;
    held.seen = true;
    if (held.tier < LARGE && this.mayUpgrade(id)) void this.load(id, w, h, LARGE);
    return held.image;
  }

  /** Is the full picture here at this size (or never coming)? */
  ready(id: string, maxSide: number): boolean {
    const m = this.entries.get(id);
    if (m?.kind !== 'image') return true;
    const { w, h } = this.size(m, maxSide);
    const key = `${id}|${w}x${h}`;
    return (this.pictures.get(key)?.tier ?? TINY - 1) >= LARGE || this.failed.has(`${key}|${LARGE}`);
  }

  /** Fetch the full file of every picture that was drawn from a smaller one and may have it now. */
  upgradeDrawn(skip: ReadonlySet<string>): void {
    for (const [key, held] of this.pictures) {
      if (!held.seen || held.tier >= LARGE || skip.has(held.id) || !this.mayUpgrade(held.id)) continue;
      const [w, h] = key.slice(key.lastIndexOf('|') + 1).split('x').map(Number);
      if (!this.failed.has(`${key}|${LARGE}`)) void this.load(held.id, w, h, LARGE);
    }
  }

  /** Fetch and decode one picture ahead of need, at the size it will be asked for. True when something was started. */
  preload(id: string, maxSide: number): boolean {
    const m = this.entries.get(id);
    if (m?.kind !== 'image') return false;
    const { w, h } = this.size(m, maxSide);
    const key = `${id}|${w}x${h}`;
    const held = this.pictures.get(key);
    if (held) {
      held.used = ++this.tick;
      if (held.tier >= LARGE) return false;
    }
    if (this.loading.has(`${key}|${LARGE}`)) return false;
    void this.load(id, w, h, LARGE);
    return true;
  }

  private videoFrame(m: MediaEntry, seconds: number, maxSide: number): ImageValue | null {
    let video = this.videos.get(m.id);
    if (!video) {
      video = document.createElement('video');
      video.muted = true;
      video.loop = true;
      video.playsInline = true;
      video.preload = 'auto';
      video.crossOrigin = 'anonymous';
      video.src = new URL(m.large, this.base || undefined).href;
      void video.play().catch(() => undefined);
      this.videos.set(m.id, video);
    }
    const { w, h } = this.size(m, maxSide);
    let image = this.videoFrames.get(m.id);
    if (!image || image.width !== w || image.height !== h) {
      if (image) this.gpu.release(image.texture);
      image = this.gpu.alloc(w, h, 1, 'rgba8unorm');
      this.gpu.retain(image.texture);
      this.videoFrames.set(m.id, image);
    }
    if (video.readyState >= 2) {
      const c = new OffscreenCanvas(w, h);
      c.getContext('2d')!.drawImage(video, 0, 0, w, h);
      this.gpu.device.queue.copyExternalImageToTexture({ source: c }, { texture: image.texture, premultipliedAlpha: true }, [w, h]);
    }
    return image;
  }

  fontFamily(ids: readonly string[]): Promise<string | null> {
    return loadFontFamily(ids, async (id) => {
      const bytes = await this.assetBytes(id);
      return bytes ? { name: this.entries.get(id)!.name, bytes } : null;
    });
  }

  rasterizeText(spec: TextSpec): { data: Uint8ClampedArray; width: number; height: number } | null {
    const key = JSON.stringify(spec);
    const hit = this.text.get(key);
    if (hit !== undefined) return hit;
    const bitmap = rasterText(spec);
    this.text.set(key, bitmap);
    if (this.text.size > 64) this.text.delete(this.text.keys().next().value as string);
    return bitmap;
  }
}
