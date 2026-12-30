import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { addNode, createGraph, setParam } from '../graph';
import { ONLY_AFFECT_PARAM_KEYS, ONLY_KEYS, onlyAffectChip } from '../lib/only-affect';
import { registerBuiltins } from '../nodes';
import { harness } from '../testing';

/** Nodes that look like picture effects (an `image` input and output in a group that takes Only affect) but opted out with `limitable: false`. Change this list on purpose only. */
export const ONLY_AFFECT_OPTED_OUT = [
  'array', 'autotile', 'cache', 'corner-pin', 'crop', 'datamosh-real', 'depth-flight', 'edge-blend', 'frame-array', 'freeze', 'hold-frame', 'loop', 'loop-sync', 'mesh-warp', 'mesh-warp-3d', 'match-cut', 'match-move', 'normal-map', 'pad', 'pixel-upscale', 'projection-map', 'recorder',
  'repeat', 'resize', 'retime', 'scope', 'screen-wall', 'split-channels', 'stabilize', 'time-offset', 'track-camera', 'turning-discs', 'upscale-smart',
];

const src = (t: Awaited<ReturnType<typeof harness>>) => t.solid(8, 8, [100, 150, 200, 255]);
// the Invert node (mode rgb, amount 1) turns (100, 150, 200) into (155, 105, 55)
const near = (a: number, b: number, tol = 3) => Math.abs(a - b) <= tol;

describe('Only affect: which nodes get it', () => {
  const reg = new Registry();
  registerBuiltins(reg);
  const limited = reg.list().filter((d) => d.onlyAffect);

  it('every opted-out node is listed here, and the count is deliberate', () => {
    const cats = ['color', 'filter', 'stylize', 'pixel', 'transform', 'time', 'layers'];
    const candidates = reg.list().filter((d) => cats.includes(d.category) && Object.values(d.inputs as Record<string, { type: string }>).some((i) => i.type === 'image') && Object.values(d.outputs as Record<string, { type: string }>).some((o) => o.type === 'image'));
    const optedOut = candidates.filter((d) => !d.onlyAffect && (d as { limitable?: false }).limitable === false).map((d) => d.id).sort();
    expect(optedOut).toEqual([...ONLY_AFFECT_OPTED_OUT].sort());
    expect(limited.length).toBe(LIMITED_COUNT);
  });

  it('adds the section, the mask socket and the summary chip', () => {
    for (const d of limited) {
      for (const k of ONLY_AFFECT_PARAM_KEYS) expect(d.params[k], `${d.id}.${k}`).toBeTruthy();
      for (const k of ONLY_KEYS) expect(d.params[k].group).toBe('Only affect');
      expect(d.params.mix.group).toBe('Only affect');
      expect(d.inputs.mask?.type).toBe('mask');
    }
  });

  it('the mask socket is out of sight on nodes that newly get Only affect, and as before on nodes that were maskable', () => {
    const flip = reg.get('flip')!;
    expect(flip.onlyAffect).toBe(true);
    expect(flip.inputs.mask.visibleIf).toBeTypeOf('function');
    expect(flip.inputs.mask.visibleIf!({})).toBe(false);
    expect(flip.inputs.mask.visibleIf!({ __expanded: true })).toBe(true);
    expect(flip.inputs.mask.visibleIf!({ __pinned: ['mask'] })).toBe(true);
    expect(reg.get('invert')!.inputs.mask.visibleIf).toBeUndefined();
    // a node that declares its own mask or mix keeps it
    expect(reg.get('scatter')!.onlyAffect).toBeUndefined();
    expect(reg.get('render-scale')!.onlyAffect).toBeUndefined();
  });

  it('the node face stays quiet until something is set', () => {
    expect(onlyAffectChip({})).toBe('');
    expect(onlyAffectChip({ onlyG: false, onlyB: false, onlyA: false })).toBe('Red only');
    expect(onlyAffectChip({ onlyG: false, onlyA: false })).toBe('Red + blue only');
    expect(onlyAffectChip({ onlyFrom: 0, onlyTo: 0.3 })).toBe('Shadows only');
    expect(onlyAffectChip({ onlyFrom: 0.7, onlyTo: 1 })).toBe('Highlights only');
    expect(onlyAffectChip({ onlyFrom: 0.2, onlyTo: 0.6 })).toBe('Brightness 0.2-0.6');
    expect(onlyAffectChip({}, true)).toBe('Masked');
    expect(onlyAffectChip({ mix: 0.5 })).toBe('Mix 50%');
    expect(onlyAffectChip({ onlyB: false, onlyG: false, onlyA: false, onlyInvert: true })).toBe('Red only (inverted)');
    const flip = reg.get('flip')!;
    expect(flip.summary!({ ...Object.fromEntries(Object.entries(flip.params).map(([k, p]) => [k, (p as { default: unknown }).default])), onlyG: false, onlyB: false, onlyA: false } as never)).toContain('Red only');
  });
});

// set after the first run of this file; the test above pins it
const LIMITED_COUNT = 115;

describe('Only affect: the kernel', () => {
  it('does no extra pass while nothing is limited', async () => {
    const t = await harness();
    const labels: string[] = [];
    const orig = t.gpu.pass.bind(t.gpu);
    t.gpu.pass = ((o: Parameters<typeof orig>[0]) => {
      labels.push(o.label ?? '');
      return orig(o);
    }) as typeof t.gpu.pass;
    await t.run('invert', {}, { image: src(t) });
    expect(labels.filter((l) => l === 'effect-mask')).toHaveLength(0);
    await t.run('invert', { onlyG: false }, { image: src(t) });
    expect(labels.filter((l) => l === 'effect-mask')).toHaveLength(1);
  });

  it('moving a number of the section compiles no new shader (they are uniforms)', async () => {
    const t = await harness();
    const run = (params: Record<string, unknown>) => t.run('invert', params, { image: src(t) });
    await run({ onlyFrom: 0.1, onlyTo: 0.9 }); // first use of the shader
    const before = t.gpu.stats().objects.pipelinesCreated;
    for (const params of [{ onlyFrom: 0.2, onlyTo: 0.8 }, { onlyFrom: 0.3, onlyTo: 0.7, onlySoft: 0.2 }, { onlyFrom: 0, onlyTo: 0.5, mix: 0.4 }, { onlyFrom: 0.1, onlyTo: 0.9, onlyR: false }, { onlyFrom: 0.1, onlyTo: 0.9, onlyInvert: true }]) await run(params);
    expect(t.gpu.stats().objects.pipelinesCreated).toBe(before);
  });

  it('each channel alone', async () => {
    const t = await harness();
    const flags = { R: 'onlyR', G: 'onlyG', B: 'onlyB' } as const;
    const was = [100, 150, 200];
    const now = [155, 105, 55];
    for (const [i, only] of (['R', 'G', 'B'] as const).entries()) {
      const params = { onlyR: false, onlyG: false, onlyB: false, onlyA: false, [flags[only]]: true };
      const px = await t.pixels((await t.run('invert', params, { image: src(t) })).image as never);
      const got = px.at(3, 3);
      for (let c = 0; c < 3; c++) expect(near(got[c], c === i ? now[c] : was[c]), `${only}: channel ${c} = ${got[c]}`).toBe(true);
      expect(got[3]).toBe(255);
    }
  });

  it('alpha alone changes only alpha', async () => {
    const t = await harness();
    // an effect that changes alpha: Threshold-like behaviour is node specific, so use a half transparent picture and unticked alpha instead
    const half = t.solid(8, 8, [200, 100, 50, 128]);
    const keepAlpha = await t.pixels((await t.run('invert', { onlyA: false }, { image: half })).image as never);
    expect(keepAlpha.at(3, 3)[3]).toBe(128);
    // premultiplied pictures: colour is picked on straight values, so a half transparent edge keeps its colour
    const [r, g, b] = keepAlpha.at(3, 3);
    expect(near(r, 55, 4) && near(g, 155, 4) && near(b, 205, 4), `${r},${g},${b}`).toBe(true);
    const redOnly = await t.pixels((await t.run('invert', { onlyG: false, onlyB: false, onlyA: false }, { image: half })).image as never);
    const [r2, g2, b2, a2] = redOnly.at(3, 3);
    expect(near(r2, 55, 4) && near(g2, 100, 4) && near(b2, 50, 4) && a2 === 128, `${r2},${g2},${b2},${a2}`).toBe(true);
  });

  it('a brightness range limits by the ORIGINAL brightness, and invert flips it', async () => {
    const t = await harness();
    const two = t.fromFn(8, 8, (x) => (x < 4 ? [30, 30, 30, 255] : [220, 220, 220, 255]));
    const dark = await t.pixels((await t.run('invert', { onlyFrom: 0, onlyTo: 0.3, onlySoft: 0.01 }, { image: two })).image as never);
    expect(dark.at(1, 4)[0]).toBeGreaterThan(215); // the shadow was inverted
    expect(dark.at(6, 4)[0]).toBe(220); // the highlight was left alone
    const flipped = await t.pixels((await t.run('invert', { onlyFrom: 0, onlyTo: 0.3, onlySoft: 0.01, onlyInvert: true }, { image: two })).image as never);
    expect(flipped.at(1, 4)[0]).toBe(30);
    expect(flipped.at(6, 4)[0]).toBeLessThan(40);
    const lights = await t.pixels((await t.run('invert', { onlyFrom: 0.7, onlyTo: 1, onlySoft: 0.01 }, { image: two })).image as never);
    expect(lights.at(1, 4)[0]).toBe(30);
    expect(lights.at(6, 4)[0]).toBeLessThan(40);
  });

  it('a mask, the mask with Invert, and Mix combine with the channels', async () => {
    const t = await harness();
    const mask = t.maskFn(8, 8, (x) => (x < 4 ? 1 : 0));
    const base = { onlyG: false, onlyB: false, onlyA: false };
    const m = await t.pixels((await t.run('invert', base, { image: src(t), mask })).image as never);
    expect(near(m.at(1, 4)[0], 155)).toBe(true);
    expect(m.at(6, 4)[0]).toBe(100);
    expect(m.at(1, 4)[1]).toBe(150);
    const mi = await t.pixels((await t.run('invert', { ...base, onlyInvert: true }, { image: src(t), mask })).image as never);
    expect(mi.at(1, 4)[0]).toBe(100);
    expect(near(mi.at(6, 4)[0], 155)).toBe(true);
    const half = await t.pixels((await t.run('invert', { ...base, mix: 0.5 }, { image: src(t) })).image as never);
    expect(near(half.at(3, 3)[0], 128, 4)).toBe(true);
    expect(half.at(3, 3)[1]).toBe(150);
  });

  it('with every channel on it is the same blend as before (mask and mix on their own)', async () => {
    const t = await harness();
    const mask = t.maskFn(8, 8, (x) => x / 8);
    const a = await t.pixels((await t.run('invert', { mix: 0.5 }, { image: src(t), mask })).image as never);
    // Invert (rgb, amount 1) gives (155, 105, 55); the blend is mask * mix between the original and that
    const k = 0.5 * (3.5 / 8);
    expect(near(a.at(3, 3)[0], 100 + 55 * k, 4)).toBe(true);
  });

  it('a project saved without the new settings renders exactly as with their defaults', async () => {
    const t = await harness();
    const s = src(t);
    const id = t.source(s);
    let g = createGraph('old');
    const a = addNode(g, t.registry, id, { x: 0, y: 0 });
    g = a.graph;
    const b = addNode(g, t.registry, 'invert', { x: 0, y: 0 });
    g = b.graph;
    const { connect } = await import('../graph');
    g = connect(g, t.registry, { node: a.node.id, port: 'out' }, { node: b.node.id, port: 'image' });
    const fresh = await t.pixels((await t.evalGraph(g, b.node.id)) as never);
    const node = g.nodes.find((n) => n.id === b.node.id)!;
    for (const k of [...ONLY_KEYS, 'mix']) delete node.params[k];
    const old = await t.pixels((await t.evalGraph(g, b.node.id, {})) as never);
    expect([...old.data]).toEqual([...fresh.data]);
  });

  it('changing a setting renders again (it is part of the settings signature)', async () => {
    const t = await harness();
    const s = t.source(src(t));
    let g = createGraph('cache');
    const a = addNode(g, t.registry, s, { x: 0, y: 0 });
    g = a.graph;
    const b = addNode(g, t.registry, 'invert', { x: 0, y: 0 });
    g = b.graph;
    const { connect } = await import('../graph');
    g = connect(g, t.registry, { node: a.node.id, port: 'out' }, { node: b.node.id, port: 'image' });
    const first = await t.pixels((await t.evalGraph(g, b.node.id)) as never);
    g = setParam(g, b.node.id, 'onlyR', false);
    const second = await t.pixels((await t.evalGraph(g, b.node.id)) as never);
    expect(first.at(3, 3)[0]).toBe(155);
    expect(second.at(3, 3)[0]).toBe(100);
  });
});

describe('Only affect: a picture wired into the Mask socket (phase 5a)', () => {
  it('a Gradient-like picture limits the effect by its brightness', async () => {
    const t = await harness();
    const picture = t.fromFn(8, 8, (x) => { const v = Math.round((x / 7) * 255); return [v, v, v, 255]; });
    const out = await t.pixels((await t.run('invert', {}, { image: src(t), mask: picture })).image as never);
    expect(out.at(0, 3)[0]).toBe(100); // black part of the picture: untouched
    expect(out.at(7, 3)[0]).toBe(155); // white part: fully inverted
  });
  it('Image Math takes Only affect from the kernel (it is a color effect with one picture input)', () => {
    const reg = new Registry();
    registerBuiltins(reg);
    expect(reg.get('picture-math')!.onlyAffect).toBe(true);
    expect(reg.get('compare-pictures')!.onlyAffect).toBeUndefined();
  });
});
