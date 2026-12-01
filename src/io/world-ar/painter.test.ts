// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { Quat, Vec3 } from '../../engine/lib/motion-math';
import { CardSet, INSTANCE_FLOATS, type Thumb } from '../../engine/lib/scan-cards';
import { GlPainter } from './painter';

/** A WebGL context that only records the calls the photo cards make. Constants are numbers, every call answers "fine". */
function fakeGl(o: { gl2: boolean; ext: boolean }) {
  const calls: { name: string; args: unknown[] }[] = [];
  let next = 1;
  const ext = {
    vertexAttribDivisorANGLE: (...a: unknown[]) => void calls.push({ name: 'divisor', args: a }),
    drawArraysInstancedANGLE: (...a: unknown[]) => void calls.push({ name: 'drawInstanced', args: a }),
  };
  class Gl2 {}
  if (o.gl2) vi.stubGlobal('WebGL2RenderingContext', Gl2);
  const target = o.gl2 ? new Gl2() : {};
  const consts = new Map<string, number>();
  const gl: Record<string, unknown> = new Proxy(target as Record<string, unknown>, {
    get(_t, key) {
      if (typeof key !== 'string') return undefined;
      if (/^[A-Z][A-Z0-9_]+$/.test(key)) {
        if (!consts.has(key)) consts.set(key, 1000 + consts.size);
        return consts.get(key);
      }
      if (key === 'isContextLost') return () => false;
      if (key === 'getShaderParameter' || key === 'getProgramParameter') return () => true;
      if (key === 'getExtension') return (n: string) => (o.ext && n === 'ANGLE_instanced_arrays' ? ext : null);
      if (key === 'vertexAttribDivisor' && o.gl2) return (...a: unknown[]) => void calls.push({ name: 'divisor', args: a });
      if (key === 'drawArraysInstanced' && o.gl2) return (...a: unknown[]) => void calls.push({ name: 'drawInstanced', args: a });
      if (key === 'getAttribLocation' || key === 'getUniformLocation') return () => next++;
      if (key === 'canvas') return {};
      return (...a: unknown[]) => {
        calls.push({ name: key, args: a });
        return /^create/.test(key) ? { id: next++ } : undefined;
      };
    },
  });
  const count = (n: string) => calls.filter((c) => c.name === n).length;
  return { gl: gl as never, calls, count };
}

const thumb = (w = 54, h = 96): Thumb => ({ w, h, data: new Uint8ClampedArray(w * h * 4).fill(200) });
const shot = (i: number) => ({ pos: [i * 0.1, 1.4, 0] as Vec3, quat: [0, 0, 0, 1] as Quat, w: 1080, h: 1920 });
const VP = new Float32Array(16).fill(0);
const EYE: Vec3 = [0, 1.4, 0];

afterEach(() => vi.unstubAllGlobals());

describe('drawing the photo cards', () => {
  it('150 cards are 3 instanced draws (one per atlas page), never one per card, and the instance data is one buffer upload each', () => {
    const f = fakeGl({ gl2: true, ext: false });
    const p = new GlPainter(f.gl);
    const set = new CardSet();
    for (let i = 0; i < 150; i++) set.add(shot(i), thumb());
    p.photoCards(set, VP, EYE);
    expect(f.count('drawInstanced')).toBe(3); // 64 + 64 + 22 photos; no plain cards, so no fourth draw
    const draws = f.calls.filter((c) => c.name === 'drawInstanced').map((c) => c.args[3]);
    expect(draws).toEqual([64, 64, 22]);
    expect(p.cardBytes).toBe(150 * INSTANCE_FLOATS * 4);
    // three textures of 768 x 768 made for the pages, and four thumbnails uploaded this frame (the rest follow in the next frames)
    expect(f.calls.filter((c) => c.name === 'texImage2D' && c.args[3] === 768).length).toBe(3);
    expect(f.count('texSubImage2D')).toBe(4);
    p.photoCards(set, VP, EYE);
    expect(f.count('texSubImage2D')).toBe(8);
  });

  it('every thumbnail ends up in its cell after enough frames, four at a time', () => {
    const f = fakeGl({ gl2: true, ext: false });
    const p = new GlPainter(f.gl);
    const set = new CardSet();
    for (let i = 0; i < 10; i++) set.add(shot(i), thumb());
    for (let k = 0; k < 3; k++) p.photoCards(set, VP, EYE);
    expect(f.count('texSubImage2D')).toBe(10);
    expect(set.pendingUploads).toBe(0);
  });

  it('plain cards (no picture) are drawn in a draw of their own, and without a texture of their own', () => {
    const f = fakeGl({ gl2: true, ext: false });
    const p = new GlPainter(f.gl);
    const set = new CardSet(2);
    for (let i = 0; i < 5; i++) set.add(shot(i), thumb());
    p.photoCards(set, VP, EYE);
    expect(f.calls.filter((c) => c.name === 'drawInstanced').map((c) => c.args[3])).toEqual([2, 3]);
    expect(f.calls.filter((c) => c.name === 'texImage2D' && c.args[3] === 768).length).toBe(1);
  });

  it('leaves the attributes as it found them (divisor 0, arrays off) so the other draws are not broken', () => {
    const f = fakeGl({ gl2: true, ext: false });
    const p = new GlPainter(f.gl);
    const set = new CardSet();
    set.add(shot(0), thumb());
    p.photoCards(set, VP, EYE);
    const divisors = f.calls.filter((c) => c.name === 'divisor');
    const last = new Map<unknown, unknown>();
    for (const d of divisors) last.set(d.args[0], d.args[1]);
    expect([...last.values()].every((v) => v === 0)).toBe(true);
    const on = new Set<unknown>();
    for (const c of f.calls) {
      if (c.name === 'enableVertexAttribArray') on.add(c.args[0]);
      if (c.name === 'disableVertexAttribArray') on.delete(c.args[0]);
    }
    expect(on.size).toBe(0);
  });

  it('works on a WebGL 1 phone through the instancing extension', () => {
    const f = fakeGl({ gl2: false, ext: true });
    const p = new GlPainter(f.gl);
    const set = new CardSet();
    for (let i = 0; i < 70; i++) set.add(shot(i), thumb());
    p.photoCards(set, VP, EYE);
    expect(f.calls.filter((c) => c.name === 'drawInstanced').map((c) => c.args[3])).toEqual([64, 6]);
  });

  it('on a phone that cannot instance the cards are simply not drawn, and nothing throws', () => {
    const f = fakeGl({ gl2: false, ext: false });
    const p = new GlPainter(f.gl);
    const set = new CardSet();
    set.add(shot(0), thumb());
    expect(() => p.photoCards(set, VP, EYE)).not.toThrow();
    expect(f.count('drawInstanced')).toBe(0);
    expect(set.pendingUploads).toBe(0); // the thumbnails are let go, not kept for ever
  });

  it('gives its textures and buffers back when the view closes', () => {
    const f = fakeGl({ gl2: true, ext: false });
    const p = new GlPainter(f.gl);
    const set = new CardSet();
    for (let i = 0; i < 70; i++) set.add(shot(i), thumb());
    p.photoCards(set, VP, EYE);
    const before = f.count('deleteTexture');
    p.dispose();
    expect(f.count('deleteTexture') - before).toBe(2 + 1); // the picture texture and the two pages
  });
});

describe('drawing the coloured guide meshes', () => {
  const mesh = (n: number) => ({ tris: new Float32Array(n * 21), lines: new Float32Array(n * 14) });

  it('sends a mesh to the GPU once and only draws it on the frames after (the scan hands the same arrays back until they change)', () => {
    const f = fakeGl({ gl2: true, ext: false });
    const p = new GlPainter(f.gl);
    const m = mesh(10);
    for (let i = 0; i < 5; i++) p.mesh(m, VP);
    expect(f.count('bufferData')).toBe(2); // triangles and lines, once
    expect(f.count('drawArrays')).toBe(10); // but drawn every frame
    p.mesh(mesh(10), VP); // a rebuilt mesh is new data
    expect(f.count('bufferData')).toBe(4);
  });

  it('two meshes drawn every frame (the surfaces and the ring) cost nothing after the first frame', () => {
    const f = fakeGl({ gl2: true, ext: false });
    const p = new GlPainter(f.gl);
    const a = mesh(20);
    const b = mesh(5);
    for (let i = 0; i < 4; i++) {
      p.mesh(a, VP);
      p.mesh(b, VP);
    }
    expect(f.count('bufferData')).toBe(4);
  });

  it('keeps no more than a dozen buffers, giving the oldest back', () => {
    const f = fakeGl({ gl2: true, ext: false });
    const p = new GlPainter(f.gl);
    for (let i = 0; i < 20; i++) p.mesh(mesh(2), VP);
    const made = f.count('createBuffer');
    const deleted = f.count('deleteBuffer');
    expect(made - deleted).toBeLessThanOrEqual(12 + 1); // plus the picture's own buffer
    p.dispose();
    expect(f.count('deleteBuffer')).toBe(made);
  });
});
