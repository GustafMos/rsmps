/** The texture makers: every kind wraps on all four sides (also at its most bent and chipped), and evolution loops exactly. */
import { expect, it } from 'vitest';
import { harness } from '../../testing';

const T = { timeout: 600_000 };
let shared: ReturnType<typeof harness> | null = null;
const H = () => (shared ??= harness());

async function render(type: string, params: Record<string, unknown>, port = 'image', seconds = 0): Promise<{ data: Uint8ClampedArray; width: number; height: number }> {
  const t = await H();
  const out = await t.run(type, { size: '512', ...params }, {}, { seconds, project: { width: 64, height: 64, fps: 10, duration: 2, loop: true } });
  return t.pixels(out[port] as never);
}

/** The step across the wrap seam against the largest step between two neighbouring inner columns (or rows): at most 1. */
function seam(px: { data: Uint8ClampedArray; width: number; height: number }): number {
  const { data, width: w, height: h } = px;
  let worst = 0;
  for (const column of [true, false]) {
    const n = column ? w : h;
    const m = column ? h : w;
    const step = (a: number, b: number) => {
      let sum = 0;
      for (let i = 0; i < m; i++) {
        const [p, q] = column ? [i * w + a, i * w + b] : [a * w + i, b * w + i];
        for (let c = 0; c < 3; c++) sum += Math.abs(data[p * 4 + c] - data[q * 4 + c]);
      }
      return sum / (m * 3);
    };
    let inner = 0;
    for (let k = 0; k < n - 1; k++) inner = Math.max(inner, step(k, k + 1));
    worst = Math.max(worst, step(n - 1, 0) / Math.max(inner, 1e-6));
  }
  return worst;
}

async function wraps(type: string, rows: Record<string, unknown>[], ports: string[] = ['image']) {
  let worst = 0;
  let where = '';
  for (const params of rows) {
    for (const port of ports) {
      const s = seam(await render(type, params, port));
      if (s > worst) [worst, where] = [s, `${JSON.stringify(params)} ${port}`];
    }
  }
  console.log(`${type}: worst seam / inner step ${worst.toFixed(2)} at ${where}`);
  expect(worst).toBeLessThanOrEqual(1);
}

it('Texture Noise wraps, every kind, odd counts and full distortion', T, async () => {
  const kinds = ['soft', 'ridged', 'billow', 'cells', 'cracks', 'grain'];
  await wraps('texture-noise', kinds.flatMap((kind) => [{ kind }, { kind, scale: 7, stretchX: 3, stretchY: 5, distortion: 1, detail: 10, roughness: 1, contrast: 2 }]));
});

it('Texture Wave wraps, every kind, odd counts and full distortion', T, async () => {
  const kinds = ['bands', 'rings', 'wood', 'marble'];
  await wraps('texture-wave', kinds.flatMap((kind) => [{ kind }, { kind, count: 7, distortion: 1, detail: 8, sharpness: 1, pores: 1, seed: 5 }]));
});

it('Texture Tiles wraps, every layout and output, odd counts and chips at maximum', T, async () => {
  const layouts = ['brick', 'stack', 'planks', 'herringbone', 'hexagon', 'roof', 'cobbles'];
  await wraps('texture-tiles', layouts.flatMap((layout) => [{ layout }, { layout, columns: 3, rows: 5, length: 3, offset: 0.37, chips: 1, uneven: 1, rounded: 1, seed: 9 }]), ['image', 'mask', 'random']);
});

it('Texture Weave wraps, every weave and output, odd thread counts and full fuzz', T, async () => {
  const weaves = ['plain', 'twill', 'satin', 'knit'];
  await wraps('texture-weave', weaves.flatMap((weave) => [{ weave }, { weave, threadsX: 13, threadsY: 17, fuzz: 1, thickness: 1 }]), ['image', 'mask']);
});

it('Texture Scratches wraps, short and long', T, async () => {
  await wraps('texture-scratches', [{}, { count: 37, length: 0.75, width: 8, curve: 1 }, { count: 2000, length: 0.02 }, { count: 9, length: 0.4, spread: 0, direction: 0 }]);
});

it('evolution: the frame after the last is frame 0, and it moves in between', T, async () => {
  for (const [type, params] of [['texture-noise', { kind: 'soft' }], ['texture-noise', { kind: 'cells' }], ['texture-wave', { kind: 'wood' }]] as const) {
    const a = await render(type, { ...params, evolution: 1 });
    const mid = await render(type, { ...params, evolution: 1 }, 'image', 0.7);
    const end = await render(type, { ...params, evolution: 1 }, 'image', 2);
    expect(Buffer.from(end.data).equals(Buffer.from(a.data)), type).toBe(true);
    expect(Buffer.from(mid.data).equals(Buffer.from(a.data)), type).toBe(false);
  }
});

it('every slider is a number to the shader: changing one compiles nothing', T, async () => {
  const t = await H();
  await render('texture-tiles', { layout: 'brick' });
  const before = t.gpu.stats().objects.shaderModulesCreated;
  await render('texture-tiles', { layout: 'cobbles', columns: 9, gap: 0.2, chips: 0.7 });
  expect(t.gpu.stats().objects.shaderModulesCreated).toBe(before);
});
