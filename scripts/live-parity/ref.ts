/** Node side of the parity run: traces each case's shaders and draws the reference picture with WebGPU. */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { nodeModules } from '../../src/cli/generated-nodes';
import { NodeHost } from '../../src/cli/host';
import { Engine } from '../../src/engine/engine';
import { Registry } from '../../src/engine/define';
import { createHeadlessDevice, Gpu } from '../../src/engine/gpu/gpu';
import type { Host, ImageValue } from '../../src/engine/types';
import { traceShaders } from '../../src/live/trace';
import { loadTranslator } from '../../src/live/translate';
import { blockText, cases, everyNode } from './cases';

const [dir, wasm, filter, all] = process.argv.slice(2);
const registry = new Registry();
for (const m of nodeModules) registry.registerModule(m);
const translate = await loadTranslator(readFileSync(wasm));
const files = ['pic.png', 'pic2.png', 'alpha.png'].map((f) => join(dir, f));
const out: unknown[] = [];
for (const c of all ? everyNode(registry, files[0], files[1]) : cases(files[0], files[1], files[2])) {
  if (filter && !new RegExp(filter).test(c.name)) continue;
  const row: Record<string, unknown> = { name: c.name, graph: c.graph, output: c.output, seconds: c.seconds, allow: c.allow ?? 1 };
  process.stderr.write(`ref ${c.name}\n`);
  try {
    const device = await createHeadlessDevice();
    const gpu = new Gpu(device);
    const nodeHost = new NodeHost(gpu, { sequenceFps: 30 });
    for (const f of files) await nodeHost.register(f);
    const host = Object.create(nodeHost) as Host;
    host.rasterizeText = blockText;
    const { width, height } = c.graph.project;
    const traced = await traceShaders({ device, registry, host, graph: c.graph, output: c.output, translate, samples: [{ seconds: c.seconds, input: {}, canvas: { width, height }, light: false }] });
    row.book = traced.book;
    row.problems = traced.problems;
    const engine = new Engine(gpu, registry, host);
    const res = await engine.evaluate({ graph: c.graph, node: c.output, seconds: c.seconds });
    await gpu.checkErrors();
    if (res.errors.size) throw new Error([...res.errors.values()].join('; '));
    const v = res.value as ImageValue;
    const raw = await gpu.read(v, false);
    writeFileSync(join(dir, `ref-${out.length}.bin`), raw);
    row.ref = `ref-${out.length}.bin`;
    row.width = v.width;
    row.height = v.height;
  } catch (e) {
    row.error = (e as Error).message;
  }
  out.push(row);
}
writeFileSync(join(dir, 'cases.json'), JSON.stringify(out));
process.exit(0);
