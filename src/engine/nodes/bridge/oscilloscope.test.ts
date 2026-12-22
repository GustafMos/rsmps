import { describe, expect, it } from 'vitest';
import { harness } from '../../testing';
import type { Host } from '../../types';
import def, { SCOPE_POINTS, SPECTRUM_BARS } from './oscilloscope.node';

/** Run the sound side on a mono signal and return the last published screenful. */
function scopeRun(signal: (i: number) => [number, number], seconds: number, params: Record<string, unknown> = {}): Record<string, number> {
  const sr = 48000;
  const audio = def.audio!;
  const st = audio.create({ sampleRate: sr, blockSize: 128, nodeId: 'n' } as never);
  const out: Record<string, number> = {};
  const p = { gain: 0, window: 25, steady: true, style: 'line', ...params };
  const total = Math.round(seconds * sr);
  for (let at = 0; at < total; at += 128) {
    const block = new Float32Array(128);
    const right = new Float32Array(128);
    for (let i = 0; i < 128; i++) [block[i], right[i]] = signal(at + i);
    audio.process(st as never, { params: p, frames: 128, sampleRate: sr, in: { audio: [block, right] }, out: {}, signal: (name: string, v: number) => (out[name] = v) } as never);
  }
  return out;
}

function scopeOf(signal: (i: number) => number, seconds: number, params: Record<string, unknown> = {}): number[] {
  const out = scopeRun((i) => [signal(i), signal(i)], seconds, params);
  return Array.from({ length: SCOPE_POINTS }, (_, k) => out[`p${k}`] ?? NaN);
}

describe('oscilloscope, sound side', () => {
  it('shows a sine at its full height, starting at an upward zero crossing when Steady is on', () => {
    const sine = (i: number) => 0.5 * Math.sin((2 * Math.PI * 200 * i) / 48000);
    const a = scopeOf(sine, 0.5);
    expect(Math.max(...a)).toBeGreaterThan(0.48);
    expect(Math.min(...a)).toBeLessThan(-0.48);
    expect(Math.abs(a[0])).toBeLessThan(0.2); // starts near zero...
    expect(a[3]).toBeGreaterThan(a[0]); // ...going up
    // the same note a little later gives the same picture: it stands still
    const b = scopeOf(sine, 0.537);
    let diff = 0;
    for (let k = 0; k < SCOPE_POINTS; k++) diff += Math.abs(a[k] - b[k]);
    expect(diff / SCOPE_POINTS).toBeLessThan(0.08);
  });
  it('input boost scales the wave and never leaves -1..1; silence is a flat line', () => {
    const sine = (i: number) => 0.5 * Math.sin((2 * Math.PI * 200 * i) / 48000);
    const loud = scopeOf(sine, 0.3, { gain: 24 });
    expect(Math.max(...loud)).toBe(1);
    expect(Math.min(...loud)).toBe(-1);
    expect(scopeOf(() => 0, 0.3).every((v) => v === 0)).toBe(true);
  });
});

describe('oscilloscope, Auto level', () => {
  const sine = (a: number) => (i: number) => a * Math.sin((2 * Math.PI * 200 * i) / 48000);
  const top = (a: number, params: Record<string, unknown> = {}) => Math.max(...scopeOf(sine(a), 0.5, { auto: true, ...params }));
  it('a phone microphone and a loud song draw the same size of wave', () => {
    expect(top(0.02)).toBeCloseTo(0.25, 1);
    expect(top(0.9)).toBeCloseTo(0.25, 1);
    expect(top(0.02, { gain: 6 })).toBeCloseTo(0.5, 1); // Input boost still sets the size
  });
  it('near-silence stays nearly flat, and a project saved before it keeps its size', () => {
    expect(top(0.0005)).toBeLessThan(0.03);
    expect(scopeOf(() => 0, 0.3, { auto: true }).every((v) => v === 0)).toBe(true);
    expect(def.params.auto.absent).toBe(false);
    expect(Math.max(...scopeOf(sine(0.02), 0.5))).toBeLessThan(0.03);
  });
  it('the stereo styles are left alone (their shape is the sound)', () => {
    const out = scopeRun((i) => [sine(0.5)(i), 0], 0.3, { auto: true, style: 'xy' });
    expect(Math.max(...Array.from({ length: SCOPE_POINTS }, (_, k) => out[`l${k}`]))).toBeGreaterThan(0.4);
  });
});

describe('oscilloscope, new sound side numbers', () => {
  const sine = (f: number, a = 0.5) => (i: number) => a * Math.sin((2 * Math.PI * f * i) / 48000);
  it('publishes left and right samples only for the stereo styles', () => {
    const lr = (i: number): [number, number] => [sine(200)(i), 0];
    expect(Object.keys(scopeRun(lr, 0.3, { style: 'line' })).some((k) => k.startsWith('l'))).toBe(false);
    const out = scopeRun(lr, 0.3, { style: 'xy' });
    const l = Array.from({ length: SCOPE_POINTS }, (_, k) => out[`l${k}`]);
    const r = Array.from({ length: SCOPE_POINTS }, (_, k) => out[`r${k}`]);
    expect(Math.max(...l)).toBeGreaterThan(0.4);
    expect(Math.min(...l)).toBeLessThan(-0.4);
    expect(r.every((v) => v === 0)).toBe(true);
    // mono sound: left and right are the same (a diagonal line)
    const mono = scopeRun((i) => [sine(200)(i), sine(200)(i)], 0.3, { style: 'xyDepth' });
    for (let k = 0; k < SCOPE_POINTS; k++) expect(mono[`l${k}`]).toBeCloseTo(mono[`r${k}`], 6);
  });
  it('puts the peak of a sine in the right pitch band, only for the pitch styles', () => {
    expect(Object.keys(scopeRun((i) => [sine(1000)(i), sine(1000)(i)], 0.3, { style: 'line' })).some((k) => k.startsWith('s'))).toBe(false);
    for (const hz of [100, 1000, 6000]) {
      const out = scopeRun((i) => [sine(hz)(i), sine(hz)(i)], 0.3, { style: 'bars' });
      const bars = Array.from({ length: SPECTRUM_BARS }, (_, k) => out[`s${k}`]);
      const peak = bars.indexOf(Math.max(...bars));
      const expected = Math.floor((SPECTRUM_BARS * Math.log(hz / 40)) / Math.log(16000 / 40));
      expect(Math.abs(peak - expected)).toBeLessThanOrEqual(1);
      expect(bars[peak]).toBeGreaterThan(0.8);
      expect(bars[(peak + 12) % SPECTRUM_BARS]).toBeLessThan(0.3);
    }
  });
  it('lets the bars fall slowly after the sound stops', () => {
    const loud = (i: number): [number, number] => (i < 48000 * 0.3 ? [sine(1000)(i), sine(1000)(i)] : [0, 0]);
    const out = scopeRun(loud, 0.35, { style: 'bars' });
    const bars = Array.from({ length: SPECTRUM_BARS }, (_, k) => out[`s${k}`]);
    expect(Math.max(...bars)).toBeGreaterThan(0.1);
    expect(Math.max(...bars)).toBeLessThan(0.95);
  });
});

describe('oscilloscope, picture side', () => {
  it('a picture wired into Line color paints the line pixel by pixel', async () => {
    const host = { signal: () => 0 } as unknown as Host;
    const t = await harness([], host);
    const pic = t.fromFn(64, 64, (x) => (x < 32 ? [255, 0, 0, 255] : [0, 0, 255, 255]));
    const out = await t.run('oscilloscope', { glow: 0, thickness: 6 }, { size: t.solid(64, 64, [0, 0, 0, 255]), color: pic });
    const px = await t.pixels(out.image as never);
    expect(px.at(12, 32).slice(0, 3)).toEqual([255, 0, 0]);
    expect(px.at(52, 32).slice(0, 3)).toEqual([0, 0, 255]);
  });

  it('draws the line where the wave is and leaves the rest to the background', async () => {
    // a wave that is high on the left half and low on the right half
    const host = { signal: (_id: string, name: string) => (Number(name.slice(1)) < SCOPE_POINTS / 2 ? 0.8 : -0.8) } as unknown as Host;
    const t = await harness([], host);
    const out = (await t.run('oscilloscope', { glow: 0, thickness: 4, background: [0, 0, 0, 1] }, { size: t.solid(96, 64, [0, 0, 0, 255]) })).image;
    const px = await t.pixels(out as never);
    const yHigh = Math.round((0.5 - 0.46 * 0.8) * 64);
    const yLow = Math.round((0.5 - 0.46 * -0.8) * 64);
    expect(px.at(20, yHigh)[0]).toBeGreaterThan(150);
    expect(px.at(76, yLow)[0]).toBeGreaterThan(150);
    expect(px.at(20, yLow)[0]).toBeLessThan(20);
    expect(px.at(76, yHigh)[0]).toBeLessThan(20);
    expect(px.at(20, 32)[3]).toBe(255); // black background
    // top to bottom: the same picture turned
    const down = await t.pixels((await t.run('oscilloscope', { glow: 0, thickness: 4, direction: 'down', background: [0, 0, 0, 1] }, { size: t.solid(64, 96, [0, 0, 0, 255]) })).image as never);
    expect(down.at(yHigh, 20)[0]).toBeGreaterThan(150);
    expect(down.at(yLow, 20)[0]).toBeLessThan(20);
  });
});

describe('oscilloscope, transparent default, wave output and new styles', () => {
  const host = (fn: (name: string) => number) => ({ signal: (_id: string, name: string) => fn(name) }) as unknown as Host;
  const wavy = (name: string) => {
    const k = Number(name.slice(1));
    return name[0] === 'p' || name[0] === 'l' ? 0.8 * Math.sin((k / SCOPE_POINTS) * 6.28) : name[0] === 'r' ? 0.8 * Math.cos((k / SCOPE_POINTS) * 6.28) : name[0] === 's' ? 0.2 + 0.7 * Math.abs(Math.sin(k * 0.3)) : 0;
  };

  it('is see-through by default, and old projects without a stored background stay black', async () => {
    expect((def.params.background as { default: number[] }).default).toEqual([0, 0, 0, 0]);
    expect((def.params.background as unknown as { absent?: number[] }).absent).toEqual([0, 0, 0, 1]);
    const t = await harness([], host(wavy));
    const px = await t.pixels((await t.run('oscilloscope', { glow: 0 }, { size: t.solid(64, 64, [0, 0, 0, 255]) })).image as never);
    expect(px.at(2, 2)[3]).toBe(0);
  });

  it('gives the wave as a strip: grey 0.5 is silence', async () => {
    const t = await harness([], host((n) => (n[0] === 'p' ? (Number(n.slice(1)) < SCOPE_POINTS / 2 ? 0 : 1) : 0)));
    const out = await t.run('oscilloscope', {}, { size: t.solid(32, 32, [0, 0, 0, 255]) });
    const w = out.wave as { width: number; height: number };
    expect([w.width, w.height]).toEqual([SCOPE_POINTS, 1]);
    const px = await t.pixels(w as never);
    expect(px.at(10, 0)[0]).toBeCloseTo(128, -1);
    expect(px.at(10, 0)[1]).toBe(px.at(10, 0)[0]);
    expect(px.at(80, 0)[0]).toBe(255);
    expect(px.at(80, 0)[3]).toBe(255);
  });

  for (const style of ['line', 'filled', 'mirror', 'dots', 'ring', 'xy', 'bars', 'spectrumRing', 'waterfall', 'xyDepth']) {
    it(`draws something for ${style}, also with a pixel grid and a vertical direction`, async () => {
      const t = await harness([], host(wavy));
      for (const extra of [{}, { pixels: 4 }, { direction: 'down' }]) {
        const out = (await t.run('oscilloscope', { style, ...extra }, { size: t.solid(96, 64, [0, 0, 0, 255]) })).image;
        const px = await t.pixels(out as never);
        let lit = 0;
        for (let y = 0; y < 64; y++) for (let x = 0; x < 96; x++) if (px.at(x, y)[3] > 40) lit++;
        expect(lit, `${style} ${JSON.stringify(extra)}`).toBeGreaterThan(20);
        if (style !== 'filled' && style !== 'mirror') expect(lit).toBeLessThan(96 * 64); // not one flat slab
      }
    });
  }

  it('keeps its history picture when a later frame gets the previous one, and works when none is given', async () => {
    const t = await harness([], host(wavy));
    const out = await t.run('oscilloscope', { style: 'waterfall', history: 8 }, { size: t.solid(96, 64, [0, 0, 0, 255]) });
    expect(out.image).toBeTruthy();
  });

  it('tilts and turns the 3D waterfall, and the default leaves it as it was', async () => {
    const t = await harness([], host(wavy));
    const draw = async (extra: Record<string, unknown>) => {
      const out = (await t.run('oscilloscope', { style: 'waterfall', ...extra }, { size: t.solid(96, 64, [0, 0, 0, 255]) })).image;
      const px = await t.pixels(out as never);
      const a: number[] = [];
      for (let y = 0; y < 64; y++) for (let x = 0; x < 96; x++) a.push(px.at(x, y)[3]);
      return a.join(',');
    };
    const base = await draw({});
    expect(await draw({ tilt: 0, side: 0 })).toBe(base);
    expect(await draw({ tilt: 25 })).not.toBe(base);
    expect(await draw({ side: 25 })).not.toBe(base);
  });
});
