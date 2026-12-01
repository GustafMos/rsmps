// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { lookAtQuat } from '../../engine/lib/scan-coverage';
import { emptyScan, type ScanData } from '../../engine/lib/scan-data';
import type { WorldArScanOutcome } from '../../io/world-ar/controller';

vi.mock('../worldAr/overlay', () => ({
  createArOverlay: () => ({ root: {}, attach: () => undefined, update: () => undefined, remove: () => undefined }),
}));
vi.stubGlobal('document', {});

const { openScan, scanMessage } = await import('./worldArScan');

const shots = (n: number): ScanData['shots'] =>
  Array.from({ length: n }, (_, i) => ({ asset: `a${i}`, t: i, pos: [i * 0.01, 1.4, 0] as [number, number, number], quat: lookAtQuat([0, 0, 0], [Math.sin(i), 0, -Math.cos(i)]), w: 10, h: 10, fx: 10, fy: 10, cx: 5, cy: 5, sharp: 0.9 }));
const outcome = (scan: ScanData | null, error: string | null = null): WorldArScanOutcome => ({ scan, assets: [], summary: null, rejected: 0, depth: false, error });

describe('the 3D Scan buttons', () => {
  it('the toast after a room scan says room scan and talks about spots, an object scan keeps its words', () => {
    const room = scanMessage(outcome({ ...emptyScan(), mode: 'room', shots: shots(5) }));
    expect(room.text).toMatch(/^Room scan saved: 5 photos, coverage \d+%\./);
    expect(room.kind).toBe('info'); // 5 photos is not a good room scan
    expect(room.text).toMatch(/Too few photos/);
    const obj = scanMessage(outcome({ ...emptyScan(), shots: shots(5) }));
    expect(obj.text).toMatch(/^Scan saved: 5 photos, coverage \d+%\./);
    expect(scanMessage(outcome(null)).kind).toBe('error');
  });

  it('Scan a room opens the AR view in room mode, Scan an object (and old callers) in object mode', () => {
    const calls: { scan?: { mode?: string } }[] = [];
    const app = {
      io: { worldAr: { active: null, open: (o: { scan?: { mode?: string } }) => (calls.push(o), new Promise(() => undefined)) } },
      ed: { toast: () => undefined, state: { graph: {} }, beginHold: () => undefined, endHold: () => undefined, setParam: () => undefined },
    };
    openScan(app as never, 'n1', 'room');
    openScan(app as never, 'n1', 'object');
    openScan(app as never, 'n1');
    expect(calls.map((c) => c.scan?.mode)).toEqual(['room', 'object', 'object']);
  });
});
