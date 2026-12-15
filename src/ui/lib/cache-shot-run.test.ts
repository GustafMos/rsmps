import { describe, expect, it } from 'vitest';
import { runShotSteps, shotFailureText, shotProgressLine, type ShotStep } from './cache-shot-run';

const steps: ShotStep[] = [
  { id: 'fire', label: 'Smoke & Fire 3D', what: 'Cache simulation' },
  { id: 'boom', label: 'Explosion 3D', what: 'Cache simulation' },
  { id: 'cache', label: 'the Cache / Bake node', what: 'Bake' },
];

describe('runShotSteps', () => {
  it('runs the simulations first and the bake last, one at a time, reporting each step', async () => {
    const log: string[] = [];
    const out = await runShotSteps(steps, {
      cancelled: () => false,
      onStep: (i, n, s) => log.push(`start ${i + 1}/${n} ${s.id}`),
      run: async (s) => { log.push(`run ${s.id}`); return true; },
    });
    expect(out).toEqual({ ok: true });
    expect(log).toEqual(['start 1/3 fire', 'run fire', 'start 2/3 boom', 'run boom', 'start 3/3 cache', 'run cache']);
  });

  it('stops at the first step that fails and says which one', async () => {
    const ran: string[] = [];
    const out = await runShotSteps(steps, { cancelled: () => false, onStep: () => {}, run: async (s) => { ran.push(s.id); return s.id !== 'boom'; } });
    expect(ran).toEqual(['fire', 'boom']);
    expect(out).toEqual({ ok: false, cancelled: false, at: steps[1] });
    expect(shotFailureText(steps[1], false, 'Out of memory.')).toBe('Caching stopped: Explosion 3D could not finish its cache simulation. Out of memory. Fix it, then press Cache this shot again.');
  });

  it('cancel stops the run, also between steps, and is reported as canceled', async () => {
    let stop = false;
    const ran: string[] = [];
    const out = await runShotSteps(steps, { cancelled: () => stop, onStep: () => {}, run: async (s) => { ran.push(s.id); stop = true; return true; } });
    expect(ran).toEqual(['fire']);
    expect(out).toMatchObject({ ok: false, cancelled: true, at: steps[1] });
    expect(shotFailureText(steps[1], true)).toMatch(/canceled/);
  });
});

describe('shotProgressLine', () => {
  it('reads like the brief', () => {
    expect(shotProgressLine(1, 3, 0.4)).toBe('Caching the shot · step 2 of 3 · 40%');
    expect(shotProgressLine(0, 1, 0)).toBe('Caching the shot · 0%');
  });
});
