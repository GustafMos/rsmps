/** Changing the project fps (25 -> 120 -> 25) must leave the player exactly as a plain 25-fps session: same timers, same interval, same proxy level. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PlayerImpl } from './player';
import { PROXY_LEVELS } from './clock';
import type { GraphDoc } from '../engine/types';

function graphAt(fps: number): GraphDoc {
  return {
    nodes: [{ id: 'cam', type: 'live-src', params: { liveTick: 0 }, pos: { x: 0, y: 0 } }, { id: 'out', type: 'out-t', params: {}, pos: { x: 0, y: 0 } }],
    edges: [{ id: 'e', from: { node: 'cam', port: 'image' }, to: { node: 'out', port: 'image' } }],
    project: { fps, duration: 10, width: 64, height: 64, loop: true } as never,
  } as never;
}

function make() {
  const audio = { running: false, wasStarted: false, onStateChange: () => () => undefined, setAssets() {}, hasSignals: () => false, hasAudio: () => false, setGraph() {}, setTransport() {}, start: async () => undefined, stop() {} };
  const registry = { get: (t: string) => (t === 'live-src' ? { params: { liveTick: {} }, category: 'source', inputs: {}, outputs: {} } : t === 'out-t' ? { params: {}, category: 'output', inputs: {}, outputs: {} } : undefined) };
  const deps = { gpu: {}, gate: {}, registry, audio, library: { version: 1, playing: false }, router: { fps: 0 }, phoneAudio: undefined };
  const player = new PlayerImpl(deps as never);
  const inner = player as unknown as { program: { on: boolean } };
  inner.program.on = true;
  return { player, inner };
}

afterEach(() => vi.useRealTimers());

describe('project fps switch', () => {
  it('25 -> 120 -> 25 leaves one timer of each kind, both at the 25-fps interval', () => {
    vi.useFakeTimers();
    const spy = vi.spyOn(globalThis, 'setInterval');
    const { player } = make();
    const view = (fps: number) => ({ graph: graphAt(fps), node: 'cam', port: 'image', item: 0, itemCount: 1, activeOutput: 'out' });
    player.setView(view(25));
    const base = vi.getTimerCount();
    expect(base).toBe(2); // the viewer's timer and the Output window's timer
    const baseDelays = spy.mock.calls.map((c) => c[1]);
    player.setView(view(120));
    expect(spy.mock.calls.slice(-base).map((c) => c[1])).toEqual(baseDelays.map(() => 16)); // every timer follows the new fps
    player.setView(view(25));
    expect(vi.getTimerCount()).toBe(base);
    const last = spy.mock.calls.slice(-base).map((c) => c[1]);
    expect(last).toEqual(baseDelays);
    expect(Math.max(...last as number[])).toBe(40);
  });

  it('25 -> 120 -> 25 gives the playback quality back (no stuck low proxy)', () => {
    const { player } = make();
    const ctl = (player as unknown as { ctl: { report(a: number, b: number, c: number): number; proxy: number } }).ctl;
    const view = (fps: number) => ({ graph: graphAt(fps), node: 'cam', port: 'image', item: 0, itemCount: 1, activeOutput: 'out' });
    player.setView(view(25));
    player.setView(view(120));
    let t = 0;
    for (let i = 0; i < 400; i++) ctl.report(30 * ctl.proxy * ctl.proxy, 1000 / 120, (t += 8)); // too slow for 120 fps, and a smaller picture is faster: steps down
    expect(ctl.proxy).toBeLessThan(PROXY_LEVELS[0]);
    player.setView(view(25));
    expect(ctl.proxy).toBe(PROXY_LEVELS[0]);
  });
});
