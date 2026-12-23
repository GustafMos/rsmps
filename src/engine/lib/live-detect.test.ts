import { describe, expect, it } from 'vitest';
import { createLiveTracker } from './live-detect';

const defer = <T>() => {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((a, b) => ((resolve = a), (reject = b)));
  return { promise, resolve, reject };
};
const tick = () => new Promise((r) => setTimeout(r, 0));

/** A clock that moves with the frame times we feed it (live playback: project time follows the wall clock). */
function setup() {
  let wall = 1000;
  const tracker = createLiveTracker<string>({ now: () => wall });
  return { tracker, advance: (ms: number) => (wall += ms) };
}

describe('live tracker', () => {
  it('live frames return at once with the newest finished result while a slow job runs, and take the next result up', async () => {
    const { tracker, advance } = setup();
    const jobs: ReturnType<typeof defer<string>>[] = [];
    const started: number[] = [];
    const frame = (t: number, exact = false) =>
      tracker.run('n', { timeMs: t, exact, job: () => { started.push(t); const d = defer<string>(); jobs.push(d); return d.promise; } });

    // first frame: nothing to show yet, waits for its own result
    const first = frame(0);
    jobs[0].resolve('A');
    expect(await first).toBe('A');
    advance(33);
    // second frame starts a job but does not wait for it
    let got: string | null = null;
    void frame(33).then((v) => (got = v));
    await tick();
    expect(got).toBe('A');
    expect(started).toEqual([0, 33]);
    // the finder is busy: further frames do not start anything and still return at once
    advance(33);
    expect(await frame(66)).toBe('A');
    advance(33);
    expect(await frame(99)).toBe('A');
    expect(started).toEqual([0, 33]);
    // the job finishes: the next frame shows it and starts a new job on its own picture
    jobs[1].resolve('B');
    await tick();
    advance(33);
    expect(await frame(132)).toBe('B');
    expect(started).toEqual([0, 33, 132]);
  });

  it('final quality waits for this frame, even with a slow job in flight', async () => {
    const { tracker, advance } = setup();
    const a = defer<string>();
    const first = tracker.run('n', { timeMs: 0, exact: false, job: () => a.promise });
    a.resolve('A');
    await first;
    advance(33);
    const slow = defer<string>();
    void tracker.run('n', { timeMs: 33, exact: false, job: () => slow.promise });
    advance(33);
    const fin = defer<string>();
    let done: string | null = null;
    void tracker.run('n', { timeMs: 66, exact: true, job: () => fin.promise }).then((v) => (done = v));
    await tick();
    expect(done).toBeNull(); // waits for the one in flight, then for its own
    slow.resolve('B');
    await tick();
    expect(done).toBeNull();
    fin.resolve('C');
    await tick();
    expect(done).toBe('C');
  });

  it('a jump in time (scrubbing, rewinding) is exact, not stale', async () => {
    const { tracker, advance } = setup();
    const run = (t: number, v: string) => tracker.run('n', { timeMs: t, exact: false, job: async () => v });
    expect(await run(0, 'A')).toBe('A');
    advance(33);
    expect(await run(33, 'B')).toBe('A'); // playing: stale by one job
    await tick();
    advance(33);
    expect(await run(5000, 'C')).toBe('C'); // jumped ahead
    advance(33);
    expect(await run(100, 'D')).toBe('D'); // jumped back
  });

  it('the loop restarting behind a live source is not a jump: no waiting', async () => {
    const { tracker, advance } = setup();
    let n = 0;
    const run = (t: number, v: string) => tracker.run('n', { timeMs: t, exact: false, stamp: String(++n), job: async () => v });
    expect(await run(14900, 'A')).toBe('A');
    advance(33);
    expect(await run(14933, 'B')).toBe('A');
    await tick();
    advance(33);
    expect(await run(0, 'C')).not.toBe('C'); // project time wrapped, the camera did not: a finished result at once
    advance(2000);
    expect(await run(33, 'D')).toBe('D'); // a long gap is still exact
  });

  it('shows a failure of a background job on the next frame, once', async () => {
    const { tracker, advance } = setup();
    const ok = (t: number) => tracker.run('n', { timeMs: t, exact: false, job: async () => 'A' });
    await ok(0);
    advance(33);
    await tracker.run('n', { timeMs: 33, exact: false, job: async () => { throw new Error('boom'); } });
    await tick();
    advance(33);
    await expect(ok(66)).rejects.toThrow('boom');
    advance(33);
    expect(await ok(99)).toBe('A');
  });

  it('keeps nodes apart', async () => {
    const { tracker } = setup();
    expect(await tracker.run('a', { timeMs: 0, exact: false, job: async () => 'A' })).toBe('A');
    expect(await tracker.run('b', { timeMs: 0, exact: false, job: async () => 'B' })).toBe('B');
  });

  it('a live camera while the project is paused (same time every frame) keeps finding, still without waiting', async () => {
    const { tracker, advance } = setup();
    let n = 0;
    const frame = () => tracker.run('n', { timeMs: 0, exact: false, job: async () => `r${n++}` });
    expect(await frame()).toBe('r0');
    advance(40);
    expect(await frame()).toBe('r0'); // newest finished result; a job for this picture is under way
    await tick();
    advance(40);
    expect(await frame()).toBe('r1');
  });

  it('a changed setting, or a long pause since the last frame, is exact', async () => {
    const { tracker, advance } = setup();
    const run = (t: number, sig: string, v: string) => tracker.run('n', { timeMs: t, exact: false, signature: sig, job: async () => v });
    await run(0, 'one', 'A');
    advance(33);
    expect(await run(33, 'one', 'B')).toBe('A');
    await tick();
    advance(33);
    expect(await run(66, 'two', 'C')).toBe('C'); // People changed
    await tick();
    advance(2000);
    expect(await run(99, 'two', 'D')).toBe('D'); // nothing for two seconds: someone is editing, not playing
  });

  it('a finder slower than 250 ms does not keep playback exact for good', async () => {
    const { tracker, advance } = setup();
    // the exact call itself takes 400 ms of wall clock
    const first = tracker.run('n', { timeMs: 0, exact: false, job: async () => { advance(400); return 'A'; } });
    expect(await first).toBe('A');
    advance(33); // the player drew the next picture 33 ms later
    let jobs = 0;
    const v = await tracker.run('n', { timeMs: 33, exact: false, job: async () => { jobs++; advance(400); return 'B'; } });
    expect(v).toBe('A'); // the first call's own 400 ms are not counted: this is live, it does not wait
    expect(jobs).toBe(1);
  });
});

describe('live tracker, a job per picture (held sources)', () => {
  /** Plays `n` pictures; `done(i, picture)` says at which picture job i finishes. Returns the jobs in flight at each picture. */
  async function play(n: number, done: (i: number, picture: number) => number) {
    let wall = 0;
    let picture = 0;
    const tracker = createLiveTracker<number>({ now: () => wall });
    let open: { due: number; resolve: () => void }[] = [];
    let jobs = 0;
    const flying: number[] = [];
    let started = 0;
    for (picture = 0; picture < n; picture++) {
      wall += 33;
      await tracker.run('n', {
        timeMs: picture * 33,
        exact: false,
        stamp: String(picture + 1),
        pipeline: true,
        job: () => {
          const i = jobs++;
          const due = i === 0 ? picture : done(i, picture);
          started++;
          const p = new Promise<number>((r) => open.push({ due, resolve: () => r(picture) }));
          if (i === 0) open.shift()!.resolve(), void 0;
          return p;
        },
      });
      for (const o of open.filter((x) => x.due <= picture)) o.resolve();
      open = open.filter((x) => x.due > picture);
      await new Promise((r) => setTimeout(r, 0));
      flying.push(open.length);
    }
    return { flying, started, lag: tracker.lag('n') };
  }

  it('a finder that takes a while but keeps up gets every picture', async () => {
    const r = await play(100, (_i, picture) => picture + 2);
    expect(r.started).toBeGreaterThan(95);
    expect(r.lag).toBe(3);
  });

  it('a finder that cannot keep up is not piled up with jobs', async () => {
    let free = 0;
    // one job after the other, 2.5 pictures each
    const r = await play(200, (_i, picture) => Math.floor((free = Math.max(free, picture) + 2.5)));
    expect(Math.max(...r.flying)).toBeLessThanOrEqual(8);
    expect(Math.max(...r.flying.slice(60, 140))).toBeLessThanOrEqual(1);
  });

  it('a very slow finder never has more than one job', async () => {
    const r = await play(60, (_i, picture) => picture + 20);
    expect(Math.max(...r.flying)).toBe(1);
  });
});

describe('live tracker with a rest (weak devices)', () => {
  it('runs one job at a time and draws pictures with the finder idle between two, also when asked to pipeline', async () => {
    const { tracker, advance } = setup();
    const jobs: ReturnType<typeof defer<string>>[] = [];
    let n = 0;
    const frame = () => {
      const stamp = String(++n);
      advance(33);
      return tracker.run('n', { timeMs: n * 33, exact: false, rest: 50, pipeline: true, stamp, shownStamp: stamp, job: () => { const d = defer<string>(); jobs.push(d); return d.promise; } });
    };
    const first = frame();
    jobs[0].resolve('A');
    await first;
    await frame(); // the finder is idle: noted, nothing started
    await frame(); // 33 ms later: still resting
    expect(jobs).toHaveLength(1);
    await frame(); // 66 ms
    expect(jobs).toHaveLength(2);
    for (let i = 0; i < 5; i++) await frame();
    expect(jobs).toHaveLength(2); // one at a time
    jobs[1].resolve('B');
    await tick();
    expect(await frame()).toBe('B');
    expect(jobs).toHaveLength(2);
    await frame();
    await frame();
    expect(jobs).toHaveLength(3);
  });
});
