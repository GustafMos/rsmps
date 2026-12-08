import { describe, expect, it, vi } from 'vitest';
import { finishMessage, toggleLiveRecord } from './liveRecord';

function setup(params: Record<string, unknown>) {
  const track = { kind: 'audio' } as unknown as MediaStreamTrack;
  const start = vi.fn();
  const io = {
    registry: { get: () => ({ params: [] }) },
    liveRecorder: { state: 'idle', start },
    screen: { source: (id: string) => (id === 'c1' ? { stream: { getAudioTracks: () => [track] } } : null) },
  };
  const node = { id: 'n', type: 'screen-in', params: { captureId: 'c1', ...params } };
  const ed = { state: { graph: { nodes: [node], project: { fps: 30 } } }, toast: vi.fn() };
  return { app: { io, ed } as never, start, track };
}

describe('toggleLiveRecord (screen capture sound)', () => {
  it('passes an audio getter when sound is on', () => {
    const { app, start, track } = setup({ sound: true });
    toggleLiveRecord(app, 'n');
    expect(start).toHaveBeenCalledTimes(1);
    expect(start.mock.calls[0][0].audio()).toBe(track);
  });
  it('passes none when sound is off', () => {
    const { app, start } = setup({ sound: false });
    toggleLiveRecord(app, 'n');
    expect(start.mock.calls[0][0].audio).toBeUndefined();
  });
  it('adds ", with sound" to the toast', () => {
    const r = { asset: {}, name: 'a', seconds: 1, frames: 1, width: 1, height: 1, hasAudio: true };
    expect(finishMessage({ reason: 'stop', nodeId: 'n', result: r as never }).text).toContain(', with sound');
  });
});
