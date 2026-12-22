import { describe, expect, it } from 'vitest';
import { LOOP_SEAM_OK, harness } from '../../testing';
import { movingBarSource, timeChain } from '../../lib/fx-testutil';
import { tubeFrame } from '../../lib/tube-testutil';
import { tubeMotion } from '../../lib/tube-motion';
import type { TimeInfo } from '../../types';

const OFF = { glow: 0, halation: 0, vignette: 0, convergence: 0, curveX: 0, curveY: 0, cornerRadius: 0, maskType: 'none', blackLevel: 0, saturation: 1, motion: 0 };

describe('crt-display', () => {
  it('Auto output size enlarges small pixel art by a whole number', async () => {
    const t = await harness();
    const out = await t.run('crt-display', {}, { image: t.solid(16, 12, [120, 120, 120, 255]) });
    const img = out.image as { width: number; height: number; unit: number };
    expect(img.width / 16).toBe(img.height / 12);
    expect(img.width).toBeGreaterThan(64);
    const same = await t.run('crt-display', { outputScale: 'same' }, { image: t.solid(16, 12, [120, 120, 120, 255]) });
    expect((same.image as { width: number }).width).toBe(16);
  });

  it('one scan line per picture row: dark gaps between rows, locked to the art pixels', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('crt-display', { ...OFF, outputScale: '8', scanStrength: 1, beamWidth: 0.2 }, { image: t.solid(8, 8, [180, 180, 180, 255]) })).image as never);
    const col = Array.from({ length: 8 }, (_, y) => px.at(32, 24 + y)[1]);
    expect(Math.max(...col)).toBeGreaterThan(Math.min(...col) + 60);
    expect(px.at(32, 24)[1]).toBe(px.at(32, 32)[1]); // period = 8 output px = one picture row
    const flat = await t.pixels((await t.run('crt-display', { ...OFF, outputScale: '8', scanStrength: 0 }, { image: t.solid(8, 8, [180, 180, 180, 255]) })).image as never);
    expect(Math.abs(flat.at(32, 24)[1] - flat.at(32, 28)[1])).toBeLessThan(3);
  });

  it('bright lines grow fatter than dark ones', async () => {
    const t = await harness();
    const run = async (v: number) => {
      const px = await t.pixels((await t.run('crt-display', { ...OFF, outputScale: '8', scanStrength: 1, beamWidth: 0.2, beamBloom: 0.4 }, { image: t.solid(8, 8, [v, v, v, 255]) })).image as never);
      const col = Array.from({ length: 8 }, (_, y) => px.at(32, 24 + y)[1] / 255);
      return Math.min(...col) / Math.max(...col);
    };
    expect(await run(250)).toBeGreaterThan(await run(90));
  });

  it('aperture grille splits the picture into red, green and blue stripes without darkening it much', async () => {
    const t = await harness();
    const src = t.solid(8, 8, [140, 140, 140, 255]);
    const base = { ...OFF, outputScale: '4', scanStrength: 0 };
    const on = await t.pixels((await t.run('crt-display', { ...base, maskType: 'aperture', maskStrength: 1, maskPitch: 0.75 }, { image: src })).image as never);
    const off = await t.pixels((await t.run('crt-display', base, { image: src })).image as never);
    const row = Array.from({ length: 12 }, (_, x) => on.at(8 + x, 16));
    const dominant = new Set(row.map((c) => c.indexOf(Math.max(c[0], c[1], c[2]))));
    expect(dominant.size).toBe(3);
    let mOn = 0;
    let mOff = 0;
    for (let x = 8; x < 20; x++) for (let c = 0; c < 3; c++) { mOn += on.at(x, 16)[c]; mOff += off.at(x, 16)[c]; }
    expect(mOn / mOff).toBeGreaterThan(0.75);
    expect(mOn / mOff).toBeLessThan(1.3);
  });

  it('every mask type renders (slot, shadow, fine)', async () => {
    const t = await harness();
    for (const maskType of ['slot', 'shadow', 'pvm']) {
      const px = await t.pixels((await t.run('crt-display', { ...OFF, outputScale: '4', maskType, maskStrength: 1 }, { image: t.solid(8, 8, [140, 140, 140, 255]) })).image as never);
      const vals = new Set<number>();
      for (let x = 0; x < 32; x++) vals.add(px.at(x, 5)[0] + px.at(x, 5)[1] * 256);
      expect(vals.size, maskType).toBeGreaterThan(2);
    }
  });

  it('blend dither smooths a one-pixel checkerboard', async () => {
    const t = await harness();
    const checker = t.checker(16, 16, 1);
    const spread = async (blendDither: number) => {
      const px = await t.pixels((await t.run('crt-display', { ...OFF, outputScale: '4', scanStrength: 0, blendDither, colorBleed: 0 }, { image: checker })).image as never);
      const row = Array.from({ length: 16 }, (_, x) => px.at(24 + x, 32)[1]);
      return Math.max(...row) - Math.min(...row);
    };
    expect(await spread(1)).toBeLessThan((await spread(0)) * 0.6);
  });

  it('curvature rounds the screen: black corners, or transparent when asked', async () => {
    const t = await harness();
    const src = t.solid(16, 16, [200, 200, 200, 255]);
    const px = await t.pixels((await t.run('crt-display', { ...OFF, outputScale: '4', curveX: 1, curveY: 1, cornerRadius: 0.2 }, { image: src })).image as never);
    expect(px.at(0, 0).slice(0, 4)).toEqual([0, 0, 0, 255]);
    expect(px.at(32, 32)[0]).toBeGreaterThan(120);
    const open = await t.pixels((await t.run('crt-display', { ...OFF, outputScale: '4', curveX: 1, curveY: 1, cornerRadius: 0.2, blackOutside: false }, { image: src })).image as never);
    expect(open.at(0, 0)[3]).toBe(0);
  });

  it('transparent input shows a dark tube, never a hole', async () => {
    const t = await harness();
    const px = await t.pixels((await t.run('crt-display', { ...OFF, outputScale: '4' }, { image: t.solid(8, 8, [0, 0, 0, 0]) })).image as never);
    expect(px.at(16, 16)[3]).toBe(255);
    expect(px.at(16, 16)[0]).toBeLessThan(12);
  });

  it('glow spreads light into dark neighbours; presets change the picture', async () => {
    const t = await harness();
    const src = t.fromFn(16, 16, (x, y) => (Math.hypot(x - 8, y - 8) < 2 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const base = { ...OFF, outputScale: '4', scanStrength: 0 };
    const a = await t.pixels((await t.run('crt-display', { ...base, glow: 1 }, { image: src })).image as never);
    const b = await t.pixels((await t.run('crt-display', base, { image: src })).image as never);
    expect(a.at(32 + 14, 32)[0]).toBeGreaterThan(b.at(32 + 14, 32)[0] + 5);
    const outs = new Set<string>();
    for (const preset of ['arcade', 'consumer', 'trinitron', 'portable', 'terminal', 'lcd']) {
      const px = await t.pixels((await t.run('crt-display', { preset, motion: 0 }, { image: src })).image as never);
      outs.add(Array.from(px.at(30, 20)).join());
    }
    expect(outs.size).toBeGreaterThan(3);
    const term = await t.pixels((await t.run('crt-display', { preset: 'terminal', motion: 0 }, { image: t.solid(16, 16, [200, 100, 200, 255]) })).image as never);
    const c = term.at(60, 60);
    expect(c[1]).toBeGreaterThan(c[0]);
    expect(c[1]).toBeGreaterThan(c[2]);
  });

  it('phosphor persistence leaves a ghost of the previous frames and wraps with the loop', async () => {
    const t = await harness([movingBarSource()]);
    const params = { ...OFF, outputScale: 'same', scanStrength: 0, blendDither: 0, colorBleed: 0, brightness: 1 };
    const ghost = async (persistence: number, seconds: number) => {
      const { graph, node } = timeChain(t, 'fx-moving-bar', 'crt-display', { ...params, persistence });
      return t.pixels((await t.evalGraph(graph, node, { seconds })) as never);
    };
    const off = await ghost(0, 1);
    const on = await ghost(2, 1);
    expect(on.at(17, 10)[0]).toBeGreaterThan(off.at(17, 10)[0] + 40);
    // frame 0 pulls frames 19 and 18 (bar at 38%32=6 and 4): the ghost joins the loop
    const first = await ghost(2, 0);
    expect(first.at(5, 10)[0]).toBeGreaterThan(60);
  });

  it('static noise and the hum bar animate and loop', async () => {
    const t = await harness();
    const src = t.solid(16, 16, [120, 120, 120, 255]);
    const n = await t.loopCheck('crt-display', { ...OFF, outputScale: 'same', noise: 0.8 }, { image: src });
    expect(n.seam).toBeLessThan(LOOP_SEAM_OK);
    expect(n.motion).toBeGreaterThan(0.5);
    const h = await t.loopCheck('crt-display', { ...OFF, outputScale: 'same', hum: 1, humCycles: 1 }, { image: src });
    expect(h.seam).toBeLessThan(LOOP_SEAM_OK);
    expect(h.motion).toBeGreaterThan(0.2);
    const still = await t.loopCheck('crt-display', { ...OFF, outputScale: 'same' }, { image: src });
    expect(still.motion).toBe(0);
  });
});

describe('crt-display refresh roll', () => {
  it('at 0 there is no band and the rest still moves; raised, the band moves down', async () => {
    const t = await harness();
    const src = t.solid(32, 32, [140, 140, 140, 255]);
    const base = { ...OFF, motion: 1, flicker: 0, jitter: 0, grain: 0, scanStrength: 0, outputScale: 'same' };
    expect((await t.loopCheck('crt-display', { ...base, roll: 0 }, { image: src })).motion).toBe(0);
    expect((await t.loopCheck('crt-display', { ...base, roll: 0, grain: 1 }, { image: src })).motion).toBeGreaterThan(0.5);
    const brightest = async (seconds: number) => {
      const px = await t.pixels((await t.run('crt-display', { ...base, roll: 1, rollCycles: 1 }, { image: src }, { seconds, project: { duration: 4 } })).image as never);
      const col = Array.from({ length: 32 }, (_, y) => px.at(16, y)[1]);
      return col.indexOf(Math.max(...col));
    };
    expect(await brightest(3)).toBeGreaterThan((await brightest(1.5)) + 6);
  });
});

describe('crt-display flat screen', () => {
  it('Curved screen off fills the frame to the corners with any preset; on, the corners are cut out', async () => {
    const t = await harness();
    const src = t.solid(160, 120, [200, 200, 200, 255]);
    for (const preset of ['arcade', 'portable', 'consumer']) {
      const curved = await t.pixels((await t.run('crt-display', { preset, outputScale: 'same', motion: 0 }, { image: src })).image as never);
      const flat = await t.pixels((await t.run('crt-display', { preset, outputScale: 'same', curved: false, motion: 0 }, { image: src })).image as never);
      const lum = (c: number[]) => c[0] + c[1] + c[2];
      expect(lum(flat.at(1, 1)) + lum(flat.at(158, 118))).toBeGreaterThan(lum(curved.at(1, 1)) + lum(curved.at(158, 118)) + 60);
      expect(flat.at(0, 0)[3]).toBe(255);
    }
  });
});

describe('crt-display glow quality', () => {
  const picture = (w: number, h: number) => (t: Awaited<ReturnType<typeof harness>>) =>
    t.fromFn(w, h, (x, y) => (Math.hypot(x - w / 2, y - h / 2) < h / 4 ? [255, 230, 200, 255] : [(x * 7) % 256, (y * 5) % 256, ((x >> 3) + (y >> 3)) % 2 ? 250 : 10, 255]));

  it('Fast (the default) looks almost the same as Precise', async () => {
    const t = await harness();
    // The last case is wide (over 16 px on screen), where the shared blur used by Precise is narrower sideways than up and down
    // (it takes its sideways steps in full-size pixels on a shrunk picture); Fast is even in both directions, so they differ more.
    const cases: [string, Record<string, unknown>, [number, number], number][] = [
      ['default', {}, [160, 120], 3],
      ['arcade preset', { preset: 'arcade' }, [160, 120], 3],
      ['odd size, wide glow', { glow: 1.5, halation: 0.8, glowRadius: 12, outputScale: '2' }, [97, 73], 7],
    ];
    for (const [name, params, [w, h], bound] of cases) {
      const src = picture(w, h)(t);
      const fast = await t.pixels((await t.run('crt-display', { ...params, motion: 0 }, { image: src })).image as never);
      const precise = await t.pixels((await t.run('crt-display', { ...params, motion: 0, glowQuality: 'precise' }, { image: src })).image as never);
      let sum = 0;
      for (let i = 0; i < fast.data.length; i++) sum += Math.abs(fast.data[i] - precise.data[i]);
      const mean = sum / fast.data.length;
      console.log(`glow fast vs precise, ${name}: mean difference ${mean.toFixed(3)} / 255`);
      expect(mean, name).toBeLessThan(bound);
    }
  });

  it('a Fast glow reaches as far on screen as a Precise one, the same in both directions', async () => {
    const t = await harness();
    const src = t.fromFn(64, 64, (x, y) => (Math.hypot(x - 32, y - 32) < 6 ? [255, 255, 255, 255] : [0, 0, 0, 255]));
    const base = { ...OFF, outputScale: '2', scanStrength: 0, blendDither: 0, colorBleed: 0, glow: 1.5, glowRadius: 6 };
    const fast = await t.pixels((await t.run('crt-display', base, { image: src })).image as never);
    const precise = await t.pixels((await t.run('crt-display', { ...base, glowQuality: 'precise' }, { image: src })).image as never);
    for (const d of [14, 18, 24]) {
      expect(Math.abs(fast.at(64 + d, 64)[0] - precise.at(64 + d, 64)[0]), `x +${d}`).toBeLessThan(10);
      expect(Math.abs(fast.at(64 + d, 64)[0] - fast.at(64, 64 + d)[0]), `even +${d}`).toBeLessThan(6);
    }
    expect(precise.at(64 + 14, 64)[0]).toBeGreaterThan(20);
  });
});

describe('crt-display movement', () => {
  const means = async (t: Awaited<ReturnType<typeof harness>>, type: string, params: Record<string, unknown>) => {
    const src = t.solid(32, 32, [150, 150, 150, 255]);
    const project = { fps: 10, duration: 2, loop: true };
    const out: number[] = [];
    for (let f = 0; f < 20; f++) {
      const px = await t.pixels((await t.run(type, params, { image: src }, { seconds: f / 10, project })).image as never);
      let sum = 0;
      for (let i = 0; i < px.data.length; i += 4) sum += px.data[i] + px.data[i + 1] + px.data[i + 2];
      out.push(sum / (px.data.length / 4));
    }
    return out;
  };

  it('moves over a solid picture, loops, and never changes the mean brightness by more than 10%', async () => {
    const t = await harness();
    const src = t.solid(32, 32, [150, 150, 150, 255]);
    const r = await t.loopCheck('crt-display', { outputScale: '2', motion: 0.5 }, { image: src });
    expect(r.seam).toBeLessThan(LOOP_SEAM_OK);
    expect(r.motion).toBeGreaterThan(0.5);
    // Line jitter 0.6: the most shake without glitches (a roll shows its black bar, which is not a flash of the whole screen)
    for (const motion of [0.5, 1]) {
      const m = await means(t, 'crt-display', { outputScale: '2', motion, roll: 1, flicker: 1, jitter: 0.6, grain: 1 });
      expect(Math.max(...m) / Math.min(...m), `movement ${motion}`).toBeLessThan(1.1);
    }
  });

  it('a node saved before Movement stays still, and so does the Clean LCD look', async () => {
    const t = await harness();
    const src = t.fromFn(16, 16, (x, y) => [x * 16, y * 16, 128, 255]);
    const old = await tubeFrame(t, 'crt-display', src, { outputScale: 'same' });
    expect(old).toEqual(await tubeFrame(t, 'crt-display', src, { outputScale: 'same' }, 0));
    expect(old).not.toEqual(await tubeFrame(t, 'crt-display', src, { outputScale: 'same' }, 0.5));
    const lcd = await t.loopCheck('crt-display', { preset: 'lcd', outputScale: 'same', motion: 1 }, { image: src });
    expect(lcd.motion).toBe(0);
  });
});

describe('crt-display glitches', () => {
  const project = { fps: 10, duration: 4, loop: true };
  const GLITCHES = ['tear', 'flagging', 'hold', 'colorSlip', 'dropout'] as const;
  const BASE = { outputScale: 'same', motion: 0.5, jitter: 0.5 };
  const stripes = (t: Awaited<ReturnType<typeof harness>>) => t.fromFn(64, 64, (x, y) => ((x >> 3) % 2 ? [220, 210, 200, 255] : [60, 70, 80 + y, 255]));
  const frames = async (t: Awaited<ReturnType<typeof harness>>, params: Record<string, unknown>) => {
    const src = stripes(t);
    const out: Uint8ClampedArray[] = [];
    for (let f = 0; f < 40; f++) out.push((await t.pixels((await t.run('crt-display', params, { image: src }, { seconds: f / 10, project })).image as never)).data);
    return out;
  };

  it('each glitch changes some frames of the loop; all together they still loop', async () => {
    const t = await harness();
    const calm = await frames(t, BASE);
    for (const key of GLITCHES) {
      const on = await frames(t, { ...BASE, [key]: 1 });
      const changed = on.filter((d, f) => d.some((v, i) => Math.abs(v - calm[f][i]) > 8)).length;
      expect(changed, key).toBeGreaterThan(2);
    }
    const all = Object.fromEntries(GLITCHES.map((k) => [k, 1]));
    const r = await t.loopCheck('crt-display', { ...BASE, ...all }, { image: stripes(t) }, { frames: 40, fps: 10 });
    expect(r.seam, r.text).toBeLessThan(LOOP_SEAM_OK);
  });

  it('Vertical hold rolls one way through whole turns, catches with a small swing, and is locked at the loop seam', () => {
    for (const L of [1, 2, 4, 10]) {
      const settings = { motion: 0.5, roll: 0, flicker: 0, jitter: 0.5, grain: 0, rollCycles: 3, hold: 1 };
      const n = L * 60;
      const shift = Array.from({ length: n + 1 }, (_, f) => {
        const seconds = Math.min(L - 1e-6, f / 60);
        return tubeMotion({ seconds, phase: seconds / L, loopSeconds: L, fps: 60, loopFrames: n } as TimeInfo, settings)!.glitch!.holdShift;
      });
      expect(Math.abs(shift[0])).toBeLessThan(0.001);
      expect(Math.abs(shift[n])).toBeLessThan(0.001);
      expect(Math.max(...shift), `loop of ${L} s`).toBeGreaterThan(0.9);
      for (let f = 1; f <= n; f++) {
        // on the circle: whole turns are the same place. Backwards only in the small swing of the lock.
        const step = shift[f] - shift[f - 1] - Math.round(shift[f] - shift[f - 1]);
        expect(step, `loop of ${L} s, frame ${f}`).toBeGreaterThan(-0.01);
        expect(step).toBeLessThan(0.08);
      }
    }
  });

  it('high Line jitter brings glitches by itself and no frame jumps in brightness', async () => {
    const at = (seconds: number) => ({ seconds, phase: seconds / 4, loopSeconds: 4, fps: 10, frame: Math.round(seconds * 10) }) as TimeInfo;
    const settings = { motion: 0.5, roll: 0.2, flicker: 0.5, jitter: 0.5, grain: 0.5, rollCycles: 3, tear: 0, flagging: 0, hold: 0, colorSlip: 0, dropout: 0 };
    const seen = new Set<string>();
    for (let f = 0; f < 40; f++) {
      expect(tubeMotion(at(f / 10), settings)!.glitch).toBeNull();
      const g = tubeMotion(at(f / 10), { ...settings, jitter: 1 })!.glitch!;
      for (const k of ['tear', 'flagging', 'holdShift', 'colorSlip', 'dropout'] as const) if (g[k] !== 0) seen.add(k);
    }
    expect(seen.size).toBe(5);
    // every event is over at the edges of its half-second slot
    for (let s = 0; s < 8; s++) {
      for (const edge of [s / 2, s / 2 + 0.49999]) {
        const g = tubeMotion(at(edge), { ...settings, jitter: 1 })!.glitch!;
        for (const k of ['tear', 'colorSlip', 'dropout'] as const) expect(Math.abs(g[k]), `${k} at ${edge}`).toBeLessThan(0.001);
      }
    }
    const t = await harness();
    const all = { outputScale: 'same', motion: 1, roll: 1, flicker: 1, jitter: 1, grain: 1, ...Object.fromEntries(GLITCHES.map((k) => [k, 1])) };
    const means = (await frames(t, all)).map((d) => d.reduce((a, b) => a + b, 0) / d.length);
    expect(Math.max(...means) / Math.min(...means)).toBeLessThan(1.12);
  });
});
