import { describe, expect, it } from 'vitest';
import { MemoryGovernor, defaultBudget, pressureOf, splitBudget, type GovernorTargets } from './memory';

const MB = 1024 * 1024;

describe('budget defaults and split', () => {
  it('chooses 2 GB for a discrete GPU and 384 MB for integrated or unknown', () => {
    expect(defaultBudget({ vendor: 'nvidia', description: 'NVIDIA GeForce RTX 3060' })).toBe(2048 * MB);
    expect(defaultBudget({ vendor: 'amd', description: 'AMD Radeon RX 6700' })).toBe(2048 * MB);
    expect(defaultBudget({ vendor: 'intel', architecture: 'gen-12lp', description: 'Intel(R) UHD Graphics' })).toBe(384 * MB);
    expect(defaultBudget({ vendor: 'apple' })).toBe(384 * MB);
    expect(defaultBudget({})).toBe(384 * MB);
  });
  it('gives a desktop 1 GB when the adapter info is hidden altogether, phones and weak devices 384 MB', () => {
    const empty = { vendor: '', architecture: '', description: '', maxBufferSize: 2048 * MB };
    expect(defaultBudget({ ...empty, mobile: false })).toBe(1024 * MB);
    expect(defaultBudget({ maxBufferSize: 1024 * MB })).toBe(1024 * MB);
    expect(defaultBudget({ ...empty, mobile: true })).toBe(384 * MB);
    expect(defaultBudget({ ...empty, maxBufferSize: 256 * MB })).toBe(384 * MB);
    // info that names something is judged by the name alone
    expect(defaultBudget({ ...empty, vendor: 'intel', description: 'Intel(R) UHD Graphics' })).toBe(384 * MB);
    expect(defaultBudget({ ...empty, vendor: 'apple' })).toBe(384 * MB);
    expect(defaultBudget({ ...empty, vendor: 'nvidia', mobile: false })).toBe(2048 * MB);
  });
  it('ignores the reported RAM (Brave says 4 GB on a 32 GB machine)', () => {
    expect(defaultBudget({ vendor: 'nvidia', description: 'GeForce RTX', deviceMemoryGB: 4 })).toBe(2048 * MB);
    expect(defaultBudget({ vendor: 'intel', description: 'Intel(R) Iris', deviceMemoryGB: 8 })).toBe(384 * MB);
  });
  it('never hands out more than the total and shifts memory by mode', () => {
    for (const mode of ['paused', 'playing', 'export'] as const) {
      const s = splitBudget(800 * MB, mode);
      expect(s.engine + s.player + s.media + s.idle).toBeLessThan(800 * MB * 0.8); // the rest is the reserve for working textures
    }
    expect(splitBudget(800 * MB, 'playing').player).toBeGreaterThan(splitBudget(800 * MB, 'export').player);
    expect(splitBudget(800 * MB, 'paused').engine).toBeGreaterThan(splitBudget(800 * MB, 'playing').engine);
  });
  it('rates pressure', () => {
    expect(pressureOf(100, 1000)).toBe('ok');
    expect(pressureOf(800, 1000)).toBe('high');
    expect(pressureOf(1000, 1000)).toBe('critical');
  });
});

describe('MemoryGovernor', () => {
  function fake(allocated: { value: number }, idle: { value: number }) {
    const calls: string[] = [];
    const t = {
      gpu: {
        get allocatedBytes() {
          return allocated.value;
        },
        stats: () => ({ idleBytes: idle.value }),
        trimIdleTo: () => {
          allocated.value -= idle.value;
          idle.value = 0;
          calls.push('trim');
        },
        trim: () => calls.push('trimAll'),
      },
      exclusive: async (fn: () => unknown) => fn(),
      setEngineBudget: (b: number) => calls.push(`engine:${Math.round(b / MB)}`),
      clearEngine: async () => {
        calls.push('clearEngine');
        allocated.value -= 100 * MB;
      },
      setPlayerBudget: (b: number) => calls.push(`player:${Math.round(b / MB)}`),
      dropPlayerFrames: () => {
        calls.push('dropPlayer');
        allocated.value -= 50 * MB;
      },
      setMediaBudget: (b: number) => calls.push(`media:${Math.round(b / MB)}`),
      dropMediaFrames: () => {
        calls.push('dropMedia');
        allocated.value -= 50 * MB;
      },
      isPlaying: () => false,
    } as unknown as GovernorTargets;
    return { t, calls };
  }
  const noStorage = { getItem: () => null, setItem: () => undefined, removeItem: () => undefined } as unknown as Storage;

  it('applies a split on creation and re-applies it when the total changes', () => {
    const { t, calls } = fake({ value: 0 }, { value: 0 });
    const g = new MemoryGovernor(t, 400 * MB, noStorage);
    expect(calls).toContain('engine:160');
    g.set(200 * MB);
    expect(g.get()).toBe(200 * MB);
    expect(calls).toContain('engine:80');
    g.auto();
    expect(g.get()).toBe(400 * MB);
  });

  it('enforces in order: idle textures, then frame caches, then media, then the engine cache', async () => {
    const allocated = { value: 600 * MB };
    const idle = { value: 100 * MB };
    const { t, calls } = fake(allocated, idle);
    const g = new MemoryGovernor(t, 300 * MB, noStorage);
    calls.length = 0;
    await g.enforce(); // 600 -> trim idle -> 500, still over: first step
    expect(calls.filter((c) => !c.includes(':'))).toEqual(['trim', 'trim', 'dropPlayer', 'trim']);
    await g.enforce();
    expect(calls).toContain('dropMedia');
    await g.enforce();
    expect(calls).toContain('clearEngine');
    expect(allocated.value).toBeLessThanOrEqual(300 * MB); // back within the budget
  });

  it('stops dropping caches every second when the project itself is over the budget', async () => {
    const allocated = { value: 350 * MB }; // e.g. 2 million points: more than the card's budget, and nothing a cache clear can free
    const { t, calls } = fake(allocated, { value: 0 });
    (t as unknown as { clearEngine(): Promise<void> }).clearEngine = async () => void calls.push('clearEngine'); // the sim comes right back
    (t as unknown as { dropPlayerFrames(): void }).dropPlayerFrames = () => void calls.push('dropPlayer');
    (t as unknown as { dropMediaFrames(): void }).dropMediaFrames = () => void calls.push('dropMedia');
    const g = new MemoryGovernor(t, 300 * MB, noStorage);
    calls.length = 0;
    for (let i = 0; i < 4; i++) await g.enforce(); // the three steps, then the floor is learned
    expect(calls.filter((c) => c === 'dropPlayer')).toHaveLength(1);
    calls.length = 0;
    for (let i = 0; i < 10; i++) await g.enforce();
    expect(calls.filter((c) => c === 'dropPlayer' || c === 'clearEngine')).toEqual([]);
    allocated.value = 100 * MB; // under the budget again: normal rules return
    await g.enforce();
    allocated.value = 350 * MB;
    await g.enforce();
    expect(calls).toContain('dropPlayer');
  });

  function floorGov(value: number) {
    const allocated = { value };
    const { t, calls } = fake(allocated, { value: 0 });
    (t as unknown as { clearEngine(): Promise<void> }).clearEngine = async () => void calls.push('clearEngine');
    (t as unknown as { dropPlayerFrames(): void }).dropPlayerFrames = () => void calls.push('dropPlayer');
    (t as unknown as { dropMediaFrames(): void }).dropMediaFrames = () => void calls.push('dropMedia');
    const g = new MemoryGovernor(t, 300 * MB, noStorage);
    return { allocated, calls, g };
  }
  const learn = async (g: MemoryGovernor, calls: string[]) => {
    for (let i = 0; i < 4; i++) await g.enforce();
    calls.length = 0;
  };

  it('the floor clears when usage drops by 20%, then caches are dropped again', async () => {
    const { allocated, calls, g } = floorGov(350 * MB);
    await learn(g, calls);
    await g.enforce();
    expect(calls).toEqual([]);
    allocated.value = 270 * MB; // below 80% of the floor: it clears (and 270 MB is under the 300 MB budget)
    await g.enforce();
    allocated.value = 350 * MB; // the same size as before is now handled by the normal steps again
    await g.enforce();
    expect(calls).toContain('dropPlayer');
  });

  it('growth past the cap is not allowed, even with a floor', async () => {
    const { allocated, calls, g } = floorGov(350 * MB);
    await learn(g, calls);
    allocated.value = 380 * MB; // above min(floor * 1.05, budget * 1.25) = 367.5 MB
    await g.enforce();
    expect(calls).toContain('clearEngine');
  });

  it('freeMemory and a project change clear the floor', async () => {
    for (const how of ['free', 'change'] as const) {
      const { calls, g } = floorGov(350 * MB);
      await learn(g, calls);
      if (how === 'free') await g.freeMemory();
      else g.clearFloor();
      calls.length = 0;
      await g.enforce();
      expect(calls).toContain('dropPlayer');
    }
  });

  it('a requested mode (export) shifts the split and restores it afterwards', () => {
    const { t, calls } = fake({ value: 0 }, { value: 0 });
    const g = new MemoryGovernor(t, 1000 * MB, noStorage);
    calls.length = 0;
    const leave = g.enter('export');
    expect(calls).toContain('player:0');
    leave();
    expect(calls.at(-3)).toBe('engine:400');
  });

  function lender(start = { allocated: 200 * MB, engine: 50 * MB, idle: 0 }) {
    const state = { ...start, drops: 0, playing: true, budget: 0 };
    const { t, calls } = fake({ value: 0 }, { value: 0 });
    Object.assign(t, {
      gpu: {
        get allocatedBytes() {
          return state.allocated;
        },
        stats: () => ({ idleBytes: state.idle }),
        trimIdleTo: () => {
          state.allocated -= state.idle;
          state.idle = 0;
        },
        trim: () => undefined,
      },
      setEngineBudget: (b: number) => (state.budget = Math.round(b / MB)),
      engineBytes: () => state.engine,
      workingDrops: () => state.drops,
      isPlaying: () => state.playing,
    });
    const g = new MemoryGovernor(t, 1000 * MB, noStorage);
    g.enter('playing');
    return { state, calls, g };
  }

  it('lends the engine what the others do not hold, less the working reserve', async () => {
    const { state, g } = lender();
    expect(state.budget).toBe(700); // 1000 - 150 reserve - 150 held outside the cache
    state.allocated += 300 * MB; // media grows: the loan shrinks
    await g.enforce();
    expect(state.budget).toBe(400);
    state.allocated += 400 * MB; // the others need nearly everything: down to the share
    await g.enforce();
    expect(state.budget).toBe(250);
    state.allocated = 300 * MB;
    state.idle = 100 * MB; // idle textures are not held by anyone
    await g.enforce();
    expect(state.budget).toBe(700);
  });

  it('calls the loan in before dropping any cache when the budget is exceeded', async () => {
    const { state, calls, g } = lender();
    state.allocated = 1100 * MB;
    calls.length = 0;
    await g.enforce();
    expect(state.budget).toBe(250);
    expect(calls).not.toContain('dropPlayer');
    await g.enforce(); // still over: the usual steps
    expect(calls).toContain('dropPlayer');
  });

  it('reports a full budget after three seconds of dropping what the picture needs, only while playing', async () => {
    const { state, g } = lender();
    for (let i = 0; i < 3; i++) {
      state.drops += 5;
      await g.enforce();
    }
    expect(g.snapshot().full).toBe(true);
    state.playing = false;
    await g.enforce();
    expect(g.snapshot().full).toBe(true); // paused: nothing is learned
    g.set(2000 * MB);
    expect(g.snapshot().full).toBe(false);
  });

  it('keeps to the share after the card ran out of memory, until a budget is chosen', () => {
    const { state, g } = lender();
    g.relieve();
    expect(state.budget).toBe(250);
    g.auto();
    expect(state.budget).toBeGreaterThan(250);
  });
});
