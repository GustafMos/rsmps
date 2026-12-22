/**
 * The live picture is uploaded into a texture of the source's own. When the engine (or a feed) still holds that texture, the next picture
 * goes into another one: overwriting in place would make a held picture show the newest one (the mask then trails behind it).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { installCameras, removeCameras } from './fake-cameras';
import { LiveSources, type LiveRequest } from './live';
import { resetCatalogueCache } from './camera-catalogue';

const written = vi.hoisted(() => [] as unknown[]);
vi.mock('./upload', () => ({ uploadExternal: vi.fn(async (_d: unknown, _el: unknown, tex: unknown) => void written.push(tex)) }));

const refs = new Map<object, number>();
const gpu = {
  device: { limits: { maxTextureDimension2D: 8192 } },
  acquire: (width: number, height: number) => ({ width, height }),
  retain: (t: object) => void refs.set(t, (refs.get(t) ?? 0) + 1),
  release: (t: object) => void refs.set(t, (refs.get(t) ?? 0) - 1),
  sharedByOthers: (t: object) => (refs.get(t) ?? 0) > 1,
};

const req: LiveRequest = { kind: 'camera', deviceId: 'front0' };
const tick = (ms: number) => vi.advanceTimersByTimeAsync(ms);
let live: LiveSources;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'performance'] });
  resetCatalogueCache();
  vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => undefined });
  written.length = 0;
  refs.clear();
  installCameras('free');
  live = new LiveSources(gpu as never);
});
afterEach(() => {
  live.closeAll();
  removeCameras();
  vi.useRealTimers();
});

/** The next picture the camera has (asked until it is there). */
async function next() {
  for (let i = 0; i < 40; i++) {
    await tick(50);
    const before = written.length;
    const f = await live.frame(req, 0).catch(() => null);
    if (f && written.length > before) return f.texture;
  }
  throw new Error('no picture');
}

describe('live pictures that are still held', () => {
  it('writes into the same texture while nobody else holds it, and into another one while somebody does', async () => {
    const first = (await next()) as object;
    expect(await next()).toBe(first);
    gpu.retain(first); // the engine keeps this picture
    const second = (await next()) as object;
    expect(second).not.toBe(first);
    expect(written.at(-1)).toBe(second);
    expect(refs.get(first)).toBe(1); // still the holder's, no longer the camera's
    expect(await next()).toBe(second);
  });
});
