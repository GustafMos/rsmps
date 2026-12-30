import { afterEach, describe, expect, it } from 'vitest';
import { setHandService } from '../../lib/hands-bridge';
import { HAND_POINT_COUNT, HAND_HOLD_SECONDS, INDEX_TIP, THUMB_TIP, createHandSmoother, fingerFrame, type Hand, type Pt } from '../../lib/hands';
import { harness } from '../../testing';
import { clearGridShare } from '../../lib/track-grid';

/** A hand with every point at the wrist, except the thumb and index tips. */
function hand(wrist: Pt, thumb: Pt, index: Pt): Hand {
  const image: Pt[] = Array.from({ length: HAND_POINT_COUNT }, () => wrist);
  image[THUMB_TIP] = thumb;
  image[INDEX_TIP] = index;
  return { image };
}
const left = hand([0.2, 0.9], [0.25, 0.75], [0.25, 0.25]);
const right = hand([0.8, 0.9], [0.75, 0.75], [0.75, 0.25]);

afterEach(() => {
  setHandService(null);
  clearGridShare();
});

describe('finger frame', () => {
  it('needs both hands, and its outline never crosses whatever order they come in', () => {
    expect(fingerFrame([left], 'two')).toBeNull();
    const square = [[0.25, 0.25], [0.75, 0.25], [0.75, 0.75], [0.25, 0.75]];
    expect(fingerFrame([left, right], 'two')).toEqual(square);
    expect(fingerFrame([right, left], 'two')).toEqual(square);
  });

  it('follows the hand while project time stands still (a camera with playback stopped)', () => {
    const s = createHandSmoother();
    s.apply([left], 0, 0.5, 2);
    const moved = hand([0.25, 0.9], [0.3, 0.75], [0.3, 0.25]);
    expect(s.apply([moved], 0, 0.5, 2)).toEqual([moved]);
  });

  it('holds a hand the finder misses for a moment, then drops it', () => {
    const s = createHandSmoother();
    expect(s.apply([left, right], 0, 0, 2)).toHaveLength(2);
    expect(s.apply([left], HAND_HOLD_SECONDS / 2, 0, 2)).toHaveLength(2);
    expect(s.apply([left], HAND_HOLD_SECONDS * 2, 0, 2)).toEqual([left]);
  });
});

describe('hand-track', () => {
  const picture = async (found: Hand[], params: Record<string, unknown> = {}) => {
    setHandService({ open: async () => ({ provider: 'fake', detect: async () => found }) });
    const t = await harness();
    const out = await t.run('hand-track', { frameFrom: 'two', feather: 1, smoothing: 0, draw: true, hands: 2, ...params }, { image: t.solid(100, 100, [10, 10, 10, 255]) });
    const read = async (v: unknown) => {
      const { data, width, height } = await t.pixels(v as never);
      return (x: number, y: number) => data[(Math.round(y * (height - 1)) * width + Math.round(x * (width - 1))) * 4];
    };
    return { mask: await read(out.mask), image: await read(out.image) };
  };

  it('the finger frame is white between the four tips and black outside', async () => {
    const { mask, image } = await picture([left, right]);
    expect(mask(0.5, 0.5)).toBeGreaterThan(250);
    expect(mask(0.1, 0.5)).toBeLessThan(5);
    expect(mask(0.5, 0.1)).toBeLessThan(5);
    expect(image(0.5, 0.25)).toBeGreaterThan(200); // the frame's top edge is drawn
    expect(image(0.5, 0.5)).toBeLessThan(30);
  });

  it('without both hands the frame is empty', async () => {
    const { mask } = await picture([left]);
    expect(mask(0.5, 0.5)).toBeLessThan(5);
  });
});
