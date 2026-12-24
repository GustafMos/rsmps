/**
 * The engine's Host on a live page. Pictures come small first and large when they arrive, at the same size either way, so
 * nothing on the page moves when the sharp version lands. Videos play muted. `page.input` signals are what the visitor does.
 */
import { wrapLines, cssFont } from '../io/text';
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
  pointerSpeed: number;
  press: number;
  present: number;
  aspect: number;
}

export const restingInput = (): PageInput => ({ scroll: 0, position: 0, speed: 0, pointerX: 0, pointerY: 0, pointerSpeed: 0, press: 0, present: 1, aspect: 1 });

interface Held {
  image: ImageValue;
  large: boolean;
}

export class LiveHost implements Host {
  readonly input: PageInput = restingInput();
  private entries = new Map<string, MediaEntry>();
  private blobs = new Map<string, Promise<Blob>>();
  private pictures = new Map<string, Held>();
  private fetched = new Set<string>();
  private loading = new Map<string, Promise<Held | null>>();
  private videos = new Map<string, HTMLVideoElement>();
  private videoFrames = new Map<string, ImageValue>();
  private text = new Map<string, { data: Uint8ClampedArray; width: number; height: number } | null>();
  /** A large picture arrived: what was drawn with the small one is out of date. */
  onUpgrade: (() => void) | null = null;

  constructor(
    private gpu: Gpu,
    media: MediaEntry[],
    private base = typeof document !== 'undefined' ? document.baseURI : '',
  ) {
    for (const m of media) this.entries.set(m.id, m);
  }

  assetInfo(id: string): AssetInfo | null {
    const m = this.entries.get(id);
    return m ? { id, name: m.name, kind: m.kind, width: m.width, height: m.height, duration: m.duration ?? 0, fps: m.fps ?? (m.kind === 'video' ? 30 : 0), hasAudio: false } : null;
  }

  async assetBytes(id: string): Promise<ArrayBuffer | null> {
    const m = this.entries.get(id);
    return m ? this.fetchBlob(m.large).then((b) => b.arrayBuffer(), () => null) : null;
  }

  signal(node: string, name: string): number {
    return node === 'page.input' ? (this.input[name as keyof PageInput] ?? 0) : 0;
  }

  private fetchBlob(url: string): Promise<Blob> {
    let p = this.blobs.get(url);
    if (!p) {
      p = fetch(new URL(url, this.base || undefined)).then((r) => {
        if (!r.ok) throw new Error(`${r.status} for a picture`);
        return r.blob().then((b) => {
          this.fetched.add(url);
          return b;
        });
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
    return image;
  }

  private load(id: string, maxSide: number, large: boolean): Promise<Held | null> {
    const m = this.entries.get(id)!;
    const { w, h } = this.size(m, maxSide);
    const key = `${id}|${w}x${h}`;
    const running = `${key}|${large}`;
    let p = this.loading.get(running);
    if (!p) {
      p = this.decode(large || !m.small ? m.large : m.small, w, h).then(
        (image) => {
          const old = this.pictures.get(key);
          if (old?.large && !large) {
            this.gpu.release(image.texture);
            return old;
          }
          const held = { image, large: large || !m.small };
          this.pictures.set(key, held);
          if (old) {
            this.onUpgrade?.();
            this.gpu.release(old.image.texture);
          }
          // the page changes size now and then: two sizes of a picture are kept, older ones are given back
          const sizes = [...this.pictures.keys()].filter((k) => k.startsWith(`${id}|`));
          for (const k of sizes.slice(0, -2)) {
            this.gpu.release(this.pictures.get(k)!.image.texture);
            this.pictures.delete(k);
          }
          return held;
        },
        () => null,
      );
      p.finally(() => this.loading.delete(running));
      this.loading.set(running, p);
    }
    return p;
  }

  async assetFrame(id: string, seconds: number, maxSide: number): Promise<ImageValue | null> {
    const m = this.entries.get(id);
    if (!m || (m.kind !== 'image' && m.kind !== 'video')) return null;
    if (m.kind === 'video') return this.videoFrame(m, seconds, maxSide);
    const { w, h } = this.size(m, maxSide);
    const key = `${id}|${w}x${h}`;
    let held = this.pictures.get(key) ?? null;
    // once the large file is here (another size was asked before), a new size is decoded from it straight away
    if (!held) held = await this.load(id, maxSide, !m.small || this.fetched.has(m.large));
    if (held && !held.large) void this.load(id, maxSide, true);
    return held?.image ?? null;
  }

  /** Fetch and decode ahead of need (the pictures of the sections that come next). */
  preload(ids: string[], maxSide: number): void {
    for (const id of ids) {
      const m = this.entries.get(id);
      if (m?.kind === 'image') void this.assetFrame(id, 0, maxSide);
    }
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

  rasterizeText(spec: TextSpec): { data: Uint8ClampedArray; width: number; height: number } | null {
    if (typeof OffscreenCanvas === 'undefined') return null;
    const key = JSON.stringify(spec);
    const hit = this.text.get(key);
    if (hit !== undefined) return hit;
    const probe = new OffscreenCanvas(8, 8).getContext('2d')!;
    probe.font = cssFont(spec);
    const measure = (s: string) => probe.measureText(s).width;
    const lines = wrapLines(spec.text, Math.max(0, spec.maxWidthPx), measure);
    const lineHeight = Math.max(1, spec.sizePx * (spec.lineHeight > 0 ? spec.lineHeight : 1.2));
    const pad = Math.ceil(spec.sizePx * 0.15) + 2;
    const textWidth = lines.reduce((w, l) => Math.max(w, measure(l)), 0);
    const width = Math.max(1, Math.ceil(Math.max(spec.maxWidthPx, textWidth) + pad * 2));
    const height = Math.max(1, Math.ceil(lines.length * lineHeight + pad * 2));
    let bitmap = null;
    if (width <= 4096 && height <= 4096) {
      const ctx = new OffscreenCanvas(width, height).getContext('2d', { willReadFrequently: true })!;
      ctx.font = probe.font;
      ctx.fillStyle = '#ffffff';
      ctx.textBaseline = 'middle';
      ctx.textAlign = spec.align;
      const x = spec.align === 'left' ? pad : spec.align === 'center' ? width / 2 : width - pad;
      lines.forEach((line, i) => ctx.fillText(line, x, pad + lineHeight * (i + 0.5)));
      bitmap = { data: ctx.getImageData(0, 0, width, height).data, width, height };
    }
    this.text.set(key, bitmap);
    if (this.text.size > 64) this.text.delete(this.text.keys().next().value as string);
    return bitmap;
  }
}
