import { describe, expect, it } from 'vitest';
import { Registry } from '../define';
import { snapshotParamDef } from '../group';
import { registerBuiltins } from '../nodes';
import { ONLY_AFFECT_PARAM_KEYS } from './only-affect';
import type { AnyNodeDef, ParamDef } from '../types';
import { changedAdvanced, hasAdvanced, isAdvancedParam, markAdvanced } from './advanced';

const num = (extra: object = {}): ParamDef => ({ type: 'number', default: 1, ...extra }) as ParamDef;
const def = (params: Record<string, ParamDef>) => ({ params }) as unknown as AnyNodeDef;

describe('advanced settings helper', () => {
  it('knows the flag and the old "Advanced" group', () => {
    expect(isAdvancedParam(num())).toBe(false);
    expect(isAdvancedParam(num({ advanced: true }))).toBe(true);
    expect(isAdvancedParam(num({ group: 'Advanced' }))).toBe(true);
    expect(isAdvancedParam(num({ group: 'Look' }))).toBe(false);
    expect(isAdvancedParam(undefined)).toBe(false);
  });

  it('hasAdvanced is true only when the node has an advanced setting', () => {
    expect(hasAdvanced(def({ a: num() }))).toBe(false);
    expect(hasAdvanced(def({ a: num(), b: num({ advanced: true }) }))).toBe(true);
  });

  it('counts only the advanced settings that differ from their default', () => {
    const d = def({ a: num(), b: num({ advanced: true }), c: num({ advanced: true }), d: num({ group: 'Advanced' }) });
    expect(changedAdvanced(d, {})).toEqual([]);
    expect(changedAdvanced(d, { a: 5, b: 1, c: 2 })).toEqual(['c']);
    expect(changedAdvanced(d, { b: 3, c: 2, d: 0 })).toEqual(['b', 'c', 'd']);
  });

  it('markAdvanced flags copies and leaves the shared set alone', () => {
    const shared = { x: num(), y: num() };
    const m = markAdvanced(shared, ['y']);
    expect(m.y.advanced).toBe(true);
    expect((shared.y as { advanced?: boolean }).advanced).toBeUndefined();
    expect(Object.keys(markAdvanced(shared))).toEqual(['x', 'y']);
  });

  it('a group-exposed snapshot keeps a setting advanced, also when it was advanced by its group heading', () => {
    expect(snapshotParamDef(num({ advanced: true, group: 'Quality' })).advanced).toBe(true);
    const snap = snapshotParamDef(num({ group: 'Advanced' }));
    expect(snap.group).toBeUndefined();
    expect(isAdvancedParam(snap)).toBe(true);
    expect(isAdvancedParam(snapshotParamDef(num({ group: 'Look' })))).toBe(false);
  });
});

/** Nodes that had 15 or more settings before the Advanced settings box existed. Their main list must stay short. */
const BIG_NODES = 'object-3d image-to-3d boolean-3d model-3d sdf-render splat-3d scan-3d splat-train image-to-splats character-3d liquid-3d camera array array-3d ascii-art hypercube depth-estimate fm-synth material drum-machine sprite-sheet-in frame-array material-2d glass pixel-reveal specks glitch water-surface phone-link region-fx color-wheels synth fluid-2d physics phone-motion camera-in sampler chip-synth chroma-smear droste transition-auto mandelbulb contour-lines depth-scan feedback-trail line-modulation fractal pixel-outline film-gauge organ sweep-360 region-overlay oscilloscope recolor displace-map pixel-sort wave-warp walk-controls bass infinite-zoom image-out subtitles analog-video crt-display sdf-3d'.split(' ');
/**
 * Documented exceptions to "at most 12 main settings". SDF 3D has eight shape slots (one pick each), then Move, Scale and Rotate.
 * Material has eleven kinds with settings of their own: no kind shows more than 10 (the test below).
 */
const MAX_MAIN: Record<string, number> = { 'sdf-3d': 16, material: 16 };

describe('every big node has a short main list', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  // the same settings the inspector never lists
  const listed = (d: AnyNodeDef) => Object.entries(d.params as Record<string, ParamDef>).filter(([k, p]) => p.type !== 'json' && p.rateOf === undefined && k !== 'liveTick' && !(k === 'session' && p.type === 'string'));

  for (const id of BIG_NODES) {
    it(id, () => {
      const d = registry.get(id)!;
      expect(d, `${id} is registered`).toBeTruthy();
      // the kernel's Only affect settings (a folded section on every picture effect) do not count toward the cap
      const main = listed(d).filter(([k, p]) => !isAdvancedParam(p) && !ONLY_AFFECT_PARAM_KEYS.includes(k));
      expect(hasAdvanced(d)).toBe(true);
      expect(main.length, `${id} main settings: ${main.map(([k]) => k).join(', ')}`).toBeLessThanOrEqual(MAX_MAIN[id] ?? 12);
      // what a node pins on its face, and what its guide tells the user to set, must not hide behind the box
      for (const pin of d.defaultPins ?? []) expect(isAdvancedParam(d.params[pin as keyof typeof d.params] as ParamDef), `${id}: pinned ${pin}`).toBe(false);
      // "Orbit view" is the viewer's button, not a setting of that name
      const steps = (d.guide?.steps ?? []).join(' ').toLowerCase().replaceAll('orbit view', '');
      for (const [k, p] of listed(d)) if (isAdvancedParam(p) && p.label && p.label.length > 4) expect(steps.includes(p.label.toLowerCase()), `${id}: the guide names "${p.label}" (${k}) but it is advanced`).toBe(false);
    });
  }
});

it('Material: every kind shows a short main list, also with everything wired', () => {
  const registry = new Registry();
  registerBuiltins(registry);
  const params = registry.get('material')!.params as Record<string, ParamDef>;
  const kinds = (params.model as unknown as { options: { value: string }[] }).options.map((o) => o.value);
  expect(kinds.length).toBeGreaterThan(8);
  const defaults = Object.fromEntries(Object.entries(params).map(([k, p]) => [k, (p as { default?: unknown }).default]));
  for (const model of kinds) {
    const main = Object.entries(params).filter(([, p]) => !isAdvancedParam(p) && (p.visibleIf?.({ ...defaults, model } as never) ?? true)).map(([k]) => k);
    expect(main.length, `${model}: ${main.join(', ')}`).toBeLessThanOrEqual(10);
  }
});

describe('settings that visibly change the picture by default stay findable', () => {
  // The owner found Pixel Reveal's 6% Margin (it shrank the picture) hidden behind Advanced settings. A hidden setting must have a
  // neutral default, or be in the main list when its default visibly changes the result.
  it('Pixel Reveal: no margin by default, mosaic and crosshatch in the main list, old projects keep 6%', () => {
    const r = new Registry();
    registerBuiltins(r);
    const p = r.get('pixel-reveal')!.params as Record<string, ParamDef>;
    expect((p.margin as { default: number }).default).toBe(0);
    expect((p.margin as { absent?: unknown }).absent).toBe(6);
    for (const k of ['margin', 'mosaic', 'texture']) expect(isAdvancedParam(p[k])).toBe(false);
  });
  it('timed Transition shows its edge color', () => {
    const r = new Registry();
    registerBuiltins(r);
    expect(isAdvancedParam((r.get('transition-auto')!.params as Record<string, ParamDef>).edgeColor)).toBe(false);
  });
});
