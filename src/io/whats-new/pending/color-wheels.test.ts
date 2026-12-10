import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Registry } from '../../../engine/define';
import { registerBuiltins } from '../../../engine/nodes';
import { enabledOutputs, validateGraph } from '../../../engine/graph';
import { ALL_TRIES, TRY_OUTPUT_ID, buildTryProject } from '../index';
import { COLOR_WHEELS_TRY } from './color-wheels';

describe('pending try: color wheels', () => {
  const t = COLOR_WHEELS_TRY;
  beforeAll(() => { ALL_TRIES.push(t); });
  afterAll(() => { ALL_TRIES.splice(ALL_TRIES.indexOf(t), 1); });

  it('follows the try rules', () => {
    expect(t.id).toMatch(/^b\d*-?[a-z0-9-]+$/);
    expect(t.title.length).toBeLessThanOrEqual(40);
    expect(t.steps.length).toBeGreaterThanOrEqual(1);
    expect(t.steps.length).toBeLessThanOrEqual(5);
    expect(t.expect.length).toBeGreaterThan(10);
    expect(t.nodes.map((n) => n.id)).toContain(t.focus);
  });

  it('built alone: valid, only its nodes plus a switched-off Output, nothing runs on open', () => {
    const reg = new Registry();
    registerBuiltins(reg);
    const g = buildTryProject(t.version, t.id, reg);
    expect(g.whatsNew?.single).toBe(t.id);
    expect(validateGraph(g, reg)).toEqual([]);
    for (const n of g.nodes) {
      expect(reg.get(n.type), n.type).toBeTruthy();
      for (const k of Object.keys(n.params)) expect(reg.get(n.type)!.params?.[k], `${n.id}.${k}`).toBeTruthy();
    }
    expect(g.nodes.length).toBe(t.nodes.length + 1);
    expect(g.nodes.some((n) => n.id.endsWith(`_${TRY_OUTPUT_ID}`) && n.type === 'image-out' && n.params.enabled === false)).toBe(true);
    expect(enabledOutputs(g, reg)).toEqual([]);
    const wheels = g.nodes.find((n) => n.type === 'color-wheels')!;
    expect(g.edges.some((e) => e.to.node === wheels.id && e.to.port === 'image')).toBe(true);
  });
});
