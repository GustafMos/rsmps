// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph, exportCount } from '../engine/graph';
import { abilitiesOf } from '../engine/lib/project-abilities';
import { destinationCount, expandOutput, hasDisplayRow, hasDisplayRowOn, hasLiveRowOn, isLiveKind, liveRows, pickProgramOutput, readDestinations, withLiveRow } from '../engine/lib/output-destinations';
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

  it('live rows hold only id / kind / on, one of each kind, and never make a file', () => {
    const params = { sendTo: [{ id: 'a', kind: 'stream', on: true, key: 'SECRET', url: 'rtmp://x', device: 'cam' }, { id: 'b', kind: 'stream', on: true }, { id: 'c', kind: 'camera', on: false, name: 'x', format: 'png' }] };
    expect(readDestinations(params)).toEqual([{ id: 'a', kind: 'stream', on: true }, { id: 'c', kind: 'camera', on: false }]);
    expect(liveRows(params)).toHaveLength(2);
    expect(JSON.stringify(readDestinations(params))).not.toContain('SECRET');
    expect(isLiveKind('stream') && isLiveKind('camera') && !isLiveKind('video')).toBe(true);
    // the export side: no file job, no count, even with the Save row off
    const node = { params: { enabled: false, sendTo: [{ id: 'a', kind: 'stream', on: true }, { id: 'c', kind: 'camera', on: true }] } };
    expect(expandOutput(node)).toHaveLength(0);
    expect(destinationCount(node)).toBe(0);
    expect(expandOutput({ params: { sendTo: [{ id: 'a', kind: 'stream', on: true }] } })).toHaveLength(1);
  });

  it('an Output with only a live row on is not exported (export count 0)', async () => {
    const { run, g, registry } = await setup({ enabled: false, sendTo: [{ id: 'd1', kind: 'stream', on: true }] });
    expect(exportCount(g, registry)).toBe(0);
    await expect(run()).rejects.toThrow(/no Output/);
  });

  it('withLiveRow adds the row switched on, or switches the old one on, and keeps the other rows', () => {
    expect(withLiveRow({ sendTo: [{ id: 'd1', kind: 'gif', on: true }] }, 'stream')).toEqual([{ id: 'd1', kind: 'gif', on: true }, { id: 'd2', kind: 'stream', on: true }]);
    expect(withLiveRow({ sendTo: [{ id: 'd1', kind: 'stream', on: false }] }, 'stream')).toEqual([{ id: 'd1', kind: 'stream', on: true }]);
    expect(hasLiveRowOn({ sendTo: [{ id: 'd1', kind: 'stream', on: true }] }, 'camera')).toBe(false);
  });
});

describe('Output: Display row', () => {
  it('is a live row of id / kind / on only, at most one per Output, and drops everything else', () => {
    const params = { sendTo: [{ id: 'a', kind: 'display', on: true, display: '2', fit: 'fill', url: 'x' }, { id: 'b', kind: 'display', on: true }, { id: 'c', kind: 'stream', on: false }] };
    expect(readDestinations(params)).toEqual([{ id: 'a', kind: 'display', on: true }, { id: 'c', kind: 'stream', on: false }]);
    expect(isLiveKind('display')).toBe(true);
    expect(hasDisplayRow(params)).toBe(true);
    expect(hasDisplayRowOn(params)).toBe(true);
    expect(hasDisplayRowOn({ sendTo: [{ id: 'a', kind: 'display', on: false }] })).toBe(false);
  });

  it('is never exported, never counted, and never picks the program Output', () => {
    const node = { params: { enabled: false, sendTo: [{ id: 'a', kind: 'display', on: true }] } };
    expect(expandOutput(node)).toHaveLength(0);
    expect(destinationCount(node)).toBe(0);
    const out = (id: string, sendTo: unknown[] = []) => ({ id, type: 'image-out', params: { sendTo } });
    const display = [{ id: 'd1', kind: 'display', on: true }];
    expect(pickProgramOutput([out('a'), out('b', display)], 'a')).toEqual({ id: 'a', several: false, ids: [] });
    expect(pickProgramOutput([out('a'), out('b', display)], 'a', 'stream').id).toBe('a');
  });

  it('an Output with only a Display row on is not exported, but the project counts as live', async () => {
    const { run, g, registry } = await setup({ enabled: false, sendTo: [{ id: 'd1', kind: 'display', on: true }] });
    expect(exportCount(g, registry)).toBe(0);
    await expect(run()).rejects.toThrow(/no Output/);
    expect(abilitiesOf(g, registry)).toMatchObject({ live: true, file: false });
  });
});

describe('the program Output chooser', () => {
  const out = (id: string, sendTo: unknown[] = []) => ({ id, type: 'image-out', params: { sendTo } });
  const stream = [{ id: 'd1', kind: 'stream', on: true }];
  it('none has a row: today\'s choice, as before', () => {
    expect(pickProgramOutput([out('a'), out('b')], 'b')).toEqual({ id: 'b', several: false, ids: [] });
    expect(pickProgramOutput([out('a', [{ id: 'd1', kind: 'stream', on: false }])], 'a', 'stream').id).toBe('a');
  });
  it('exactly one has an ON row: that Output, even when another is active', () => {
    expect(pickProgramOutput([out('a'), out('b', stream)], 'a', 'stream')).toMatchObject({ id: 'b', several: false });
    expect(pickProgramOutput([out('a'), out('b', stream)], 'a')).toMatchObject({ id: 'b' });
    expect(pickProgramOutput([out('a'), out('b', stream)], 'a', 'camera').id).toBe('a');
  });
  it('several: today\'s choice when it is among them, else the first, and it says several', () => {
    const nodes = [out('a', stream), out('b', stream), out('c')];
    expect(pickProgramOutput(nodes, 'b', 'stream')).toMatchObject({ id: 'b', several: true });
    expect(pickProgramOutput(nodes, 'c', 'stream')).toMatchObject({ id: 'a', several: true });
  });
});
