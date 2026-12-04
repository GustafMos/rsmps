import { describe, expect, it, vi } from 'vitest';

type Fake = { state: string; fire: Array<() => void> };
const fake: Fake = { state: 'suspended', fire: [] };

vi.mock('../engine/audio', () => ({
  createAudioEngine: () => ({
    start: async () => void (fake.state = 'running'),
    stop: () => void (fake.state = 'suspended'),
    isRunning: () => fake.state === 'running',
    onStateChange: (l: () => void) => (fake.fire.push(l), () => undefined),
  }),
}));

import { createAudioBridge } from './audio-bridge';

describe('audio bridge running state', () => {
  it('is not running until started, and tells "paused by the system" from "never on"', async () => {
    const b = createAudioBridge();
    const seen: number[] = [];
    b.onStateChange(() => seen.push(1));
    expect(b.running).toBe(false);
    expect(b.wasStarted).toBe(false);
    await b.start();
    expect(b.running).toBe(true);
    expect(b.wasStarted).toBe(true);
    fake.state = 'interrupted'; // the system paused the sound
    fake.fire.forEach((f) => f());
    expect(seen).toHaveLength(1);
    expect(b.running).toBe(false);
    expect(b.wasStarted).toBe(true);
    await b.start();
    expect(b.running).toBe(true);
    b.stop();
    expect(b.running).toBe(false);
    expect(b.wasStarted).toBe(false);
  });
});
