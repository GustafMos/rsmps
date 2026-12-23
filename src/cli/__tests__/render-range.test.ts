import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { beforeAll, describe, expect, it } from 'vitest';
import { testGpu } from '../../engine/testing';
import type { Gpu } from '../../engine/gpu/gpu';
import type { GraphDoc } from '../../engine/types';
import { audioRow } from '../../io/export-codecs';
import { parseTimeRange } from '../args';
import { rangeFrames, renderGraphBatch, type RenderOptions } from '../render';
import { addNode, builtinRegistry, chain, connect, tempDir } from './testkit';

const registry = builtinRegistry();
let gpu: Gpu;

beforeAll(async () => {
  gpu = await testGpu();
}, 60_000);

/** A dot moving across a 1 s, 12 fps clip, optionally with a trail that builds on earlier frames. */
function moving(trail: boolean): GraphDoc {
  const c = chain(registry, [{ type: 'shape', params: { kind: 'ellipse', width: 0.3, height: 0.4, fill: [1, 0, 0, 1] } }, ...(trail ? [{ type: 'feedback' }] : [])], {}, { kind: 'sequence' });
  const added = addNode(c.graph, registry, 'animate', { x: 0, y: 0 }, { from: 0.2, to: 0.8, wave: 'sine' });
  return connect(added.graph, registry, { node: added.node.id, port: 'value' }, { node: c.ids[0], port: 'x' });
}

async function frames(graph: GraphDoc, extra: Partial<RenderOptions> = {}): Promise<Map<string, Buffer>> {
  const outDir = tempDir();
  const s = await renderGraphBatch({ graph, registry, outDir, sequenceFps: 12, gpu, ...extra });
  expect(s.errors).toEqual([]);
  return new Map(s.files.map((f) => [f, readFileSync(join(outDir, f))]));
}

describe('--range', () => {
  it('reads from-to with either side left out', () => {
    expect(parseTimeRange('23.5-36')).toEqual({ from: 23.5, to: 36 });
    expect(parseTimeRange('23.5-')).toEqual({ from: 23.5 });
    expect(parseTimeRange('-7')).toEqual({ to: 7 });
    for (const bad of ['-', '7', '9-3', 'a-b', '']) expect(() => parseTimeRange(bad)).toThrow(/--range/);
    expect(rangeFrames({ from: 0.5 }, 12, 12)).toEqual({ first: 6, end: 12 });
    expect(rangeFrames({ to: 99 }, 12, 12)).toEqual({ first: 0, end: 12 });
    expect(() => rangeFrames({ from: 2 }, 12, 12)).toThrow(/1 s long/);
  });

  it.each([
    ['a plain animation', false],
    ['a graph that builds on earlier frames', true],
  ])('writes the same frames a full render writes: %s', async (_name, trail) => {
    const graph = moving(trail);
    const full = await frames(graph);
    const part = await frames(graph, { range: { from: 0.5, to: 0.75 } });
    expect(full.size).toBe(12);
    expect([...part.keys()]).toEqual([...full.keys()].slice(6, 9));
    for (const [name, bytes] of part) expect(bytes.equals(full.get(name)!)).toBe(true);
    expect(new Set([...part.values()].map((b) => b.toString('base64'))).size).toBe(3);
  });

  it('cuts a sprite sheet and the plan to the same frames', async () => {
    const graph = moving(false);
    const sheet = await frames(graph, { range: { from: 0.75 }, overrides: { kind: 'spritesheet' } });
    const meta = [...sheet.entries()].find(([n]) => n.endsWith('.json'))![1];
    expect(Object.keys(JSON.parse(meta.toString()).frames)).toHaveLength(3);
    const dir = tempDir();
    const dry = await renderGraphBatch({ graph, registry, outDir: dir, sequenceFps: 12, dryRun: true, range: { to: 0.25 } });
    expect(dry.plan[0].frames).toBe(3);
    expect(readdirSync(dir)).toEqual([]);
  });

  it('cuts the sound to the same range', async () => {
    let graph = moving(false);
    const osc = addNode(graph, registry, 'oscillator', { x: 0, y: 0 });
    const out = addNode(osc.graph, registry, 'audio-out', { x: 0, y: 0 });
    graph = connect(out.graph, registry, { node: osc.node.id, port: 'audio' }, { node: out.node.id, port: 'audio' });
    const sound = async (range?: { from: number; to: number }) => [...(await frames(graph, { range, overrides: { sound: audioRow('wav')! } })).values()][0].subarray(44);
    const full = await sound();
    const part = await sound({ from: 0.5, to: 0.75 });
    const half = full.length / 2;
    expect(part.length).toBe(full.length / 4);
    expect(part.equals(full.subarray(half, half + part.length))).toBe(true);
  });
});
