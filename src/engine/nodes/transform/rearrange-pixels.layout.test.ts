import { describe, expect, it } from 'vitest';
import node, { layoutKey } from './rearrange-pixels.node';

const grid = { cols: 96, rows: 54 } as never;

describe('rearrange-pixels video layout', () => {
  it('uses one key for every frame of a video, and a new one when the match frame, grid or graph changes', () => {
    const k = layoutKey('sig', 0, grid, [0, 0, 0, 1]);
    expect(layoutKey('sig', 0, grid, [0, 0, 0, 1])).toBe(k);
    expect(layoutKey('sig', 12, grid, [0, 0, 0, 1])).not.toBe(k);
    expect(layoutKey('other', 0, grid, [0, 0, 0, 1])).not.toBe(k);
    expect(layoutKey('sig', 0, { cols: 64, rows: 36 } as never, [0, 0, 0, 1])).not.toBe(k);
  });

  it('defaults to matching once and hides the frame when matching every frame', () => {
    expect(node.params.videoMatch.default).toBe('once');
    const vis = node.params.matchFrame.visibleIf!;
    expect(vis({ videoMatch: 'once' })).toBe(true);
    expect(vis({ videoMatch: 'every' })).toBe(false);
  });
});
