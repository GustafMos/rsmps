import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Gpu, nudgeCount, settleGpu } from './gpu';

/** A queue like Firefox's: "done" is reported on a 100 ms timer, unless a submit arrives, which makes it poll right away. */
function fakeDevice(pollMs = 100, throws = false) {
  const submits: unknown[][] = [];
  let waiting: (() => void)[] = [];
  let timer: ReturnType<typeof setTimeout> | null = null;
  const finish = () => {
    timer = null;
    const w = waiting;
    waiting = [];
    w.forEach((r) => r());
  };
  const queue = {
    submit: (b: Iterable<unknown>) => {
      if (throws) {
        submits.push(['threw']);
        throw new Error('lost');
      }
      submits.push([...b]);
      if (waiting.length) finish();
    },
    writeBuffer: () => undefined,
    writeTexture: () => undefined,
    onSubmittedWorkDone: () =>
      new Promise<void>((r) => {
        waiting.push(r);
        if (!timer) timer = setTimeout(finish, pollMs);
      }),
  };
  const device = { createSampler: () => ({}), destroy: () => undefined, queue } as unknown as GPUDevice;
  return { device, submits };
}

describe('Firefox poll nudge', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    Gpu.nudge = 'auto';
    Object.defineProperty(globalThis, 'document', { value: { hidden: false }, configurable: true, writable: true });
  });
  afterEach(() => {
    vi.useRealTimers();
    Gpu.nudge = 'auto';
    delete (globalThis as { document?: unknown }).document;
  });

  const never = () => new Promise<void>(() => undefined);

  it('does not nudge before the grace and not at all when the promise settles quickly', async () => {
    const { device, submits } = fakeDevice();
    const gpu = new Gpu(device);
    let res!: () => void;
    const p = settleGpu(device, new Promise<void>((r) => (res = r)));
    vi.advanceTimersByTime(2);
    res();
    await p;
    vi.advanceTimersByTime(50);
    expect(submits.length).toBe(0);
    expect(nudgeCount(device)).toBe(0);
    expect(gpu.queueSubmits).toBe(0);
  });

  it('sends empty raw submits after the grace, without counting them', () => {
    const { device, submits } = fakeDevice();
    const gpu = new Gpu(device);
    settleGpu(device, never());
    vi.advanceTimersByTime(20);
    expect(submits.length).toBeGreaterThan(3);
    expect(submits.every((s) => s.length === 0)).toBe(true);
    expect(gpu.queueSubmits).toBe(0);
  });

  it('stops when the promise settles', async () => {
    const { device, submits } = fakeDevice();
    new Gpu(device);
    let res!: () => void;
    const p = settleGpu(device, new Promise<void>((r) => (res = r)));
    vi.advanceTimersByTime(20);
    res();
    await p;
    vi.advanceTimersByTime(10);
    const n = submits.length;
    vi.advanceTimersByTime(100);
    expect(submits.length).toBe(n);
  });

  it('stops at the safety cap', () => {
    const { device, submits } = fakeDevice();
    new Gpu(device);
    settleGpu(device, never());
    vi.advanceTimersByTime(400);
    const n = submits.length;
    expect(n).toBeGreaterThan(10);
    vi.advanceTimersByTime(400);
    expect(submits.length).toBe(n);
  });

  it('does not nudge in a hidden tab', () => {
    const { device, submits } = fakeDevice();
    new Gpu(device);
    (document as { hidden: boolean }).hidden = true;
    settleGpu(device, never());
    vi.advanceTimersByTime(100);
    expect(submits.length).toBe(0);
  });

  it('shares one loop between two pending promises', () => {
    const a = fakeDevice();
    new Gpu(a.device);
    settleGpu(a.device, never());
    settleGpu(a.device, never());
    vi.advanceTimersByTime(23);
    const two = nudgeCount(a.device);
    const b = fakeDevice();
    new Gpu(b.device);
    settleGpu(b.device, never());
    vi.advanceTimersByTime(23);
    expect(two).toBe(nudgeCount(b.device));
  });

  it("'off' does nothing", () => {
    const { device, submits } = fakeDevice();
    new Gpu(device);
    Gpu.nudge = 'off';
    settleGpu(device, never());
    vi.advanceTimersByTime(100);
    expect(submits.length).toBe(0);
  });

  it('stops for a replaced device and after a throwing submit', () => {
    const a = fakeDevice();
    const gpu = new Gpu(a.device);
    settleGpu(a.device, never());
    vi.advanceTimersByTime(10);
    gpu.replaceDevice(fakeDevice().device);
    const n = a.submits.length;
    vi.advanceTimersByTime(50);
    expect(a.submits.length).toBe(n);
    const b = fakeDevice(100, true);
    new Gpu(b.device);
    settleGpu(b.device, never());
    expect(() => vi.advanceTimersByTime(100)).not.toThrow();
    expect(b.submits.length).toBe(1); // stopped after the first error
  });

  it('a 100 ms poll queue finishes in a few ms with the nudge and in about 100 ms without', async () => {
    const run = async (mode: 'auto' | 'off') => {
      Gpu.nudge = mode;
      const { device } = fakeDevice();
      new Gpu(device);
      const t0 = Date.now();
      let done = false;
      void device.queue.onSubmittedWorkDone().then(() => (done = true));
      while (!done && Date.now() - t0 < 500) {
        vi.advanceTimersByTime(1);
        await Promise.resolve();
      }
      return Date.now() - t0;
    };
    const fast = await run('auto');
    const slow = await run('off');
    expect(fast).toBeLessThan(15);
    expect(slow).toBeGreaterThanOrEqual(100);
  });
});
