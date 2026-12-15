// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph, exportCount } from '../engine/graph';
import { destinationCount, expandOutput, readDestinations } from '../engine/lib/output-destinations';
import { harness } from '../engine/testing';
import type { GraphDoc } from '../engine/types';
import type { ExportRequest } from './api';
import { ExporterImpl } from './exporter';
import { EvalGate } from './gate';

async function setup(outParams: Record<string, unknown>) {
  const t = await harness();
  let g: GraphDoc = createGraph('hero');
  g = { ...g, project: { ...g.project, width: 16, height: 12, fps: 4, duration: 0.5, loop: true, lengthMode: 'absolute' } };
  const shape = addNode(g, t.registry, 'shape', { x: 0, y: 0 }, { kind: 'ellipse', width: 0.5, height: 0.5, fill: [1, 0, 0, 1] });
  const out = addNode(shape.graph, t.registry, 'image-out', { x: 0, y: 0 }, { name: 'pic', kind: 'image', imageFormat: 'qoi', ...outParams });
  g = connect(out.graph, t.registry, { node: shape.node.id, port: 'image' }, { node: out.node.id, port: 'image' });
  const library = { exact: false, setFrameBudget: () => 0, assetInfo: () => null };
  const exporter = new ExporterImpl({ gpu: t.gpu, gate: new EvalGate(t.engine), registry: t.registry, library, audio: { hasSignals: () => false } } as never);
  const run = (req: Partial<ExportRequest> = {}) => (exporter as unknown as { run(r: ExportRequest): Promise<{ name: string }[]> }).run({ graph: g, outputs: [], items: 'current', item: 0, zip: false, ...req });
  return { run, g, registry: t.registry, id: out.node.id };
}

describe('Output: Send to list', () => {
  it('an old Output (no list) exports exactly one file, as before', async () => {
    const { run, g, registry } = await setup({});
    expect((await run()).map((f) => f.name)).toEqual(['pic.qoi']);
    expect(exportCount(g, registry)).toBe(1);
  });

  it('two destinations make two files and the count says 2', async () => {
    const sendTo = [{ id: 'd1', kind: 'image', on: true, format: 'bmp', name: 'pic-small' }];
    const { run, g, registry } = await setup({ sendTo });
    const names = (await run()).map((f) => f.name).sort();
    expect(names).toEqual(['pic-small.bmp', 'pic.qoi']);
    expect(exportCount(g, registry)).toBe(2);
  });

  it('a switched-off row makes no file; the Save row can be off while another row is on', async () => {
    const off = await setup({ sendTo: [{ id: 'd1', kind: 'image', on: false, format: 'tga' }] });
    expect((await off.run()).map((f) => f.name)).toEqual(['pic.qoi']);
    const only = await setup({ enabled: false, sendTo: [{ id: 'd1', kind: 'image', on: true, format: 'tga' }] });
    expect((await only.run()).map((f) => f.name)).toEqual(['pic.tga']);
    expect(exportCount(only.g, only.registry)).toBe(1);
  });

  it('same file names get a number instead of overwriting', async () => {
    const { run } = await setup({ sendTo: [{ id: 'd1', kind: 'image', on: true }] });
    expect((await run()).map((f) => f.name).sort()).toEqual(['pic-2.qoi', 'pic.qoi']);
  });

  it('pure helpers: unknown rows are dropped, rows map onto Output settings', () => {
    const node = { params: { sendTo: [{ kind: 'nope' }, { id: 'a', kind: 'gif', on: true }, 5] } };
    expect(readDestinations(node.params)).toHaveLength(1);
    expect(destinationCount(node)).toBe(2);
    const rows = expandOutput(node);
    expect(rows[1].params).toMatchObject({ kind: 'video', codec: 'gif' });
    expect(expandOutput({ params: {} })).toHaveLength(1);
  });
});
