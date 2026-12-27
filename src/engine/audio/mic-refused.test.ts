import { afterEach, expect, it, vi } from 'vitest';
import { createAudioEngine } from './engine';

afterEach(() => vi.unstubAllGlobals());

it('asks once for a refused microphone, not again on every graph or device change', async () => {
  const getUserMedia = vi.fn(async () => {
    throw Object.assign(new Error('no'), { name: 'NotAllowedError' });
  });
  vi.stubGlobal('navigator', { mediaDevices: { getUserMedia } });
  const engine = createAudioEngine() as unknown as Record<string, unknown> & { acquireMic(): Promise<void> };
  engine.ctx = {};
  engine.node = { port: { postMessage: () => undefined } };
  engine.graph = { nodes: [{ id: 'm', type: 'microphone', params: {} }], edges: [] };
  engine.registry = { get: () => ({ audio: {} }) };
  await engine.acquireMic();
  await engine.acquireMic();
  expect(getUserMedia).toHaveBeenCalledTimes(1);
});
