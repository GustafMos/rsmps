import { describe, expect, it } from 'vitest';
import type { OutlinePathData } from '../engine/audio/types';
import { PathRouter } from './picture-tap';

const path = (v: number): OutlinePathData => ({ points: new Float32Array([v, v]), jump: new Uint8Array(1), drawLength: 0, jumpLength: 0 });

describe('PathRouter', () => {
  it('live: sends each drawing straight to the audio engine and remembers the newest', () => {
    const r = new PathRouter();
    const sent: unknown[] = [];
    r.live = (id, p) => sent.push([id, p?.points[0] ?? null]);
    r.publish('a', path(1), 0);
    r.publish('a', path(2), 0.04);
    expect(sent).toEqual([['a', 1], ['a', 2]]);
    expect(r.current('a')!.points[0]).toBe(2);
    r.forget('a');
    expect(sent[2]).toEqual(['a', null]);
    expect(r.current('a')).toBeNull();
  });

  it('export: keeps one drawing per frame, holds it until the next, and sends nothing live', () => {
    const r = new PathRouter();
    let live = 0;
    r.live = () => live++;
    r.beginExport(10);
    expect(r.exporting).toBe(true);
    r.publish('a', path(1), 0);
    r.publish('a', path(2), 0.1);
    r.publish('a', path(3), 0.3);
    expect(live).toBe(0);
    expect(r.lookup('a', 0)!.points[0]).toBe(1);
    expect(r.lookup('a', 2)!.points[0]).toBe(2);
    expect(r.lookup('a', 2)!.points[0]).toBe(2); // frame 2 holds the drawing of frame 1
    expect(r.lookup('a', 5)!.points[0]).toBe(3); // frame 3 brought a new one, held after it
    expect(r.lookup('a', 99)!.points[0]).toBe(3);
    expect(r.lookup('missing', 0)).toBeNull();
    r.endExport();
    expect(r.exporting).toBe(false);
    expect(r.lookup('a', 0)).toBeNull();
  });
});
