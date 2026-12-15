/**
 * Renderer side of "Camera Tracker": implements the engine's `Host.cameraTrack` over the desktop app's `/__rsmps/camera-track` endpoints
 * (desktop/addons/camera-track.mjs). Frames are encoded to JPEG here (quality 0.92), sent one by one, the job is polled once a second and the
 * solved model is read back. In the web version there is no client (`createCameraTrackHost` returns null), so the node says "desktop app only".
 */
import type { CameraTrackHost, CameraTrackOutput, CameraTrackRequest } from '../engine/types';
import { trackFrameName } from '../engine/lib/camera-track';
import { DESKTOP_BASE, desktopUrl, errorText, isDesktop, type FetchLike } from './desktop';
import { canvasJpeg, parseJobView, POLL_MS, type JpegEncoder, type SplatJobView } from './splat-train';

const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

const sleep = (ms: number, signal: AbortSignal) =>
  new Promise<void>((ok) => {
    const t = setTimeout(ok, ms);
    signal.addEventListener('abort', () => (clearTimeout(t), ok()), { once: true });
  });

export class CameraTrackClient implements CameraTrackHost {
  constructor(
    private fetchFn: FetchLike = (u, i) => fetch(u, i),
    private base: string = DESKTOP_BASE,
    private encode: JpegEncoder = canvasJpeg,
    private poll: number = POLL_MS,
  ) {}

  private async call(path: string, init: RequestInit = {}, fallback = 'The desktop app could not do that.'): Promise<unknown> {
    const res = await this.fetchFn(desktopUrl(`camera-track${path}`, this.base), { cache: 'no-store', ...init });
    let body: unknown = null;
    const raw = res.headers?.get?.('content-type') ?? '';
    if (raw.includes('json') || !raw) body = await res.json().catch(() => null);
    if (res.status < 200 || res.status >= 300) throw new Error(errorText(body, res.status, fallback));
    return body;
  }

  async status(): Promise<{ available: boolean; missing: string[] }> {
    const o = obj(await this.call(''));
    return { available: o.available === true, missing: Array.isArray(o.missing) ? o.missing.filter((m): m is string => typeof m === 'string') : [] };
  }

  async track(req: CameraTrackRequest): Promise<CameraTrackOutput> {
    const { signal } = req;
    const start = parseJobView(await this.call('/start', { method: 'POST' }, 'The camera track could not start.'));
    const id = encodeURIComponent(start.id);
    try {
      for (let i = 0; i < req.frameCount; i++) {
        if (signal.aborted) throw new DOMException('Cancelled.', 'AbortError');
        const f = await req.frame(i);
        const jpeg = await this.encode(f.pixels, f.width, f.height);
        await this.call(`/${id}/frame?name=${encodeURIComponent(trackFrameName(i))}`, { method: 'POST', headers: { 'content-type': 'image/jpeg' }, body: jpeg as BodyInit }, 'The desktop app did not accept a frame.');
        req.onProgress((0.1 * (i + 1)) / req.frameCount, `Sending frames: ${i + 1} of ${req.frameCount}`);
      }
      await this.call(`/${id}/run`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(req.settings) }, 'The camera track could not start.');
      let v: SplatJobView;
      for (;;) {
        await sleep(this.poll, signal);
        if (signal.aborted) throw new DOMException('Cancelled.', 'AbortError');
        v = parseJobView(await this.call(`/${id}`));
        req.onProgress(0.1 + 0.9 * v.progress, v.note || v.stepLabel);
        if (v.state === 'done') break;
        if (v.state === 'failed' || v.state === 'cancelled') throw new Error(v.error || 'The camera track stopped.');
      }
      const [model, report] = [obj(await this.call(`/${id}/result/model`)), obj(await this.call(`/${id}/result/report`))];
      return { model: model as unknown as CameraTrackOutput['model'], report: { ...report, warnings: v.warnings } };
    } finally {
      if (signal.aborted) await this.call(`/${id}/cancel`, { method: 'POST' }).catch(() => undefined);
      await this.call(`/${id}/dispose`, { method: 'POST' }).catch(() => undefined);
    }
  }
}

/** The client in the desktop app, null everywhere else. */
export function createCameraTrackHost(): CameraTrackHost | null {
  return isDesktop() ? new CameraTrackClient() : null;
}
