// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { browserScanEnv, makeThumb, type CanvasGrab } from './scan-grab';

/** Just enough of OffscreenCanvas for the thumbnail and the encode: sizes, a 2D context that records its draws, and convertToBlob. */
class FakeCanvas {
  static made: FakeCanvas[] = [];
  static failRead = false;
  draws: [number, number][] = [];
  constructor(
    public width: number,
    public height: number,
  ) {
    FakeCanvas.made.push(this);
  }
  getContext() {
    return {
      imageSmoothingQuality: '',
      drawImage: (_src: unknown, _x: number, _y: number, w?: number, h?: number) => void this.draws.push([w ?? this.width, h ?? this.height]),
      getImageData: (_x: number, _y: number, w: number, h: number) => {
        if (FakeCanvas.failRead && w === 54) throw new Error('tainted');
        return { width: w, height: h, data: new Uint8ClampedArray(w * h * 4).fill(90) };
      },
    };
  }
  convertToBlob() {
    return Promise.resolve(new Blob(['jpeg'], { type: 'image/jpeg' }));
  }
}

afterEach(() => {
  vi.unstubAllGlobals();
  FakeCanvas.made = [];
  FakeCanvas.failRead = false;
});

describe('the small copy of a photo for its card', () => {
  it('is 96 pixels on the long side, in the photo\'s shape, as RGBA bytes', () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    const t = makeThumb(new FakeCanvas(1080, 1920) as never)!;
    expect(t.w).toBe(54);
    expect(t.h).toBe(96);
    expect(t.data.length).toBe(54 * 96 * 4);
    const wide = makeThumb(new FakeCanvas(1920, 1080) as never)!;
    expect([wide.w, wide.h]).toEqual([96, 54]);
  });

  it('is made after the photo is encoded, from the same copy, which is then given back; a failing thumbnail never loses the photo', async () => {
    vi.stubGlobal('OffscreenCanvas', FakeCanvas);
    const canvas = new FakeCanvas(1080, 1920);
    const out = await browserScanEnv().encode({ width: 1080, height: 1920, canvas } as unknown as CanvasGrab);
    expect(out.blob.size).toBeGreaterThan(0);
    expect(out.thumb).toMatchObject({ w: 54, h: 96 });
    expect([canvas.width, canvas.height]).toEqual([1, 1]); // the big copy is let go
    FakeCanvas.failRead = true;
    const again = await browserScanEnv().encode({ width: 1080, height: 1920, canvas: new FakeCanvas(1080, 1920) } as unknown as CanvasGrab);
    expect(again.blob.size).toBeGreaterThan(0);
    expect(again.thumb).toBeNull();
  });
});
