/** Node side of scripts/live-export.mjs: files, codecs (sharp) and the bundled program for src/live/export-core.ts. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import sharp from 'sharp';
import { build } from 'esbuild';
import { nodeFiles, nodeModules } from '../../src/cli/generated-nodes';
import { NodeHost } from '../../src/cli/host';
import { assignInputs, findNode, inputFlags, loadGraph, nodeFiles as graphFiles } from '../../src/cli/prepare';
import { Engine } from '../../src/engine/engine';
import { Registry } from '../../src/engine/define';
import { createHeadlessDevice, Gpu } from '../../src/engine/gpu/gpu';
import { PAGE_TYPE } from '../../src/engine/lib/page-blocks';
import type { GraphDoc, Host, ImageValue, TextSpec } from '../../src/engine/types';
import { exportLive, type ExportEnv } from '../../src/live/export-core';
import { loadTranslator } from '../../src/live/translate';

export interface ExportJob {
  root: string;
  project: string;
  out: string;
  wasm: string;
  inputs: string[];
  extraNodes: { source: string; built: string }[];
  output?: string;
  sections?: number;
  autoFall?: number;
  words?: string;
  title?: string;
}

const job = JSON.parse(readFileSync(process.argv[2], 'utf8')) as ExportJob;
const registry = new Registry();
const sources = new Map<string, string>();
nodeModules.forEach((m, i) => {
  for (const id of registry.registerModule(m)) sources.set(id, join(job.root, 'src/engine/nodes', nodeFiles[i]));
});
for (const { source, built } of job.extraNodes) {
  const mod = (await import(built)) as Record<string, unknown>;
  for (const id of registry.registerModule(mod)) sources.set(id, source);
}

let graph: GraphDoc = loadGraph(job.project);
graph = assignInputs(graph, registry, { positional: [], targeted: inputFlags(job.inputs) }).graph;

// a Page node with a live layout is the whole page; otherwise the wire into an Image Out node, or the node asked for
const page = job.output ? undefined : graph.nodes.find((n) => n.type === PAGE_TYPE && n.params.layout === 'live');
let output: { node: string; port?: string } | undefined;
if (!page) {
  const chosen = job.output ? findNode(graph, job.output) : graph.nodes.find((n) => n.type === 'image-out');
  if (!chosen) throw new Error('The graph has no live Page node and no Image Out node. Add one, or name a node with --output.');
  output = { node: chosen.id };
  if (chosen.type === 'image-out') {
    const wire = graph.edges.find((e) => e.to.node === chosen.id);
    if (!wire) throw new Error('Nothing is wired into the Image Out node.');
    output = { node: wire.from.node, port: wire.from.port };
  }
}

const device = await createHeadlessDevice();
const gpu = new Gpu(device);
const nodeHost = new NodeHost(gpu, { sequenceFps: 30 });
for (const f of graphFiles(graph.nodes, registry)) await nodeHost.register(f);
/** The headless renderer draws no text; the trace only needs a picture of the right kind. */
const stand = (spec: TextSpec) => {
  const width = Math.max(1, Math.min(2048, Math.round(spec.sizePx * 0.6 * spec.text.length)));
  const height = Math.max(1, Math.min(2048, Math.round(spec.sizePx * 1.2)));
  return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
};
const appFiles = new Set<string>();
const newHost = (): Host => {
  const host = Object.create(nodeHost) as Host;
  host.appFile = async (path: string) => {
    appFiles.add(path);
    return nodeHost.appFile(path);
  };
  host.rasterizeText = stand;
  return host;
};

const webp = async (input: Parameters<typeof sharp>[0], side: number, quality: number, raw?: { width: number; height: number }) => {
  const img = raw ? sharp(input as Buffer, { raw: { ...raw, channels: 4 } }) : sharp(input as string).rotate();
  const { data, info } = await img.resize(side, side, { fit: 'inside', withoutEnlargement: true }).webp({ quality: Math.round(quality * 100) }).toBuffer({ resolveWithObject: true });
  return { data: new Uint8Array(data), width: info.width, height: info.height };
};
const bakedDir = join(dirname(process.argv[2]), 'baked');

async function program(types: readonly string[]) {
  const files = [...new Set(types.map((t) => sources.get(t)).filter((f): f is string => !!f))].sort();
  const entry = [
    ...files.map((f, i) => `import * as n${i} from ${JSON.stringify(f)};`),
    `import { boot } from ${JSON.stringify(join(job.root, 'src/live/main.ts'))};`,
    `import { startPageUi } from ${JSON.stringify(join(job.root, 'src/live/page-ui.ts'))};`,
    `boot([${files.map((_, i) => `n${i}`).join(', ')}]);`,
    'startPageUi();',
  ].join('\n');
  const { globPlugin } = (await import(join(job.root, 'scripts/build-cli.mjs'))) as { globPlugin: import('esbuild').Plugin };
  const { liveSlim } = (await import(join(job.root, 'scripts/live-slim.mjs'))) as { liveSlim: import('esbuild').Plugin };
  const made = await build({
    bundle: true,
    write: false,
    logLevel: 'error',
    plugins: [liveSlim, globPlugin],
    stdin: { contents: entry, resolveDir: job.root, loader: 'ts' },
    platform: 'browser',
    format: 'iife',
    target: 'es2022',
    minify: true,
    legalComments: 'none',
    nodePaths: [join(job.root, 'node_modules')],
    define: { 'import.meta.env': 'undefined', 'import.meta.url': '__liveBase', 'process.env.NODE_ENV': '"production"' },
    banner: { js: 'var __liveBase=document.baseURI;' },
    external: ['node:*', 'module', 'fs', 'path', 'url'],
  });
  return { files: { 'live.js': made.outputFiles[0].contents }, src: 'live.js', module: false };
}

const env: ExportEnv = {
  registry,
  device,
  translate: await loadTranslator(readFileSync(job.wasm)),
  host: async () => newHost(),
  info: (id) => nodeHost.assetInfo(id),
  bytes: async (id) => new Uint8Array(readFileSync(id)),
  picture: (id, side, quality) => webp(id, side, quality),
  encode: async (rgba, width, height, quality, side) => (await webp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length), side ?? Math.max(width, height), quality, { width, height })).data,
  // only stills here: a moving branch is baked by the app, which can write video
  bake: async (g, source, name) => {
    const engine = new Engine(gpu, registry, newHost());
    const at = { graph: g, node: source.node, port: source.port };
    const res = await engine.evaluate({ ...at, seconds: 0 });
    if (res.errors.size) throw new Error(`${name} does not render: ${[...res.errors.values()].join('; ')}`);
    if (!engine.isStill(g, source.node)) throw new Error(`A branch that cannot run live moves (${name}). Export this page from the app, which can turn it into a video.`);
    const image = res.value as ImageValue;
    const rgba = await gpu.read(image);
    const made = await webp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length), 1920, 0.85, { width: image.width, height: image.height });
    engine.clear();
    return { kind: 'image' as const, data: made.data, ext: 'webp', width: made.width, height: made.height, duration: 0, fps: 0 };
  },
  addAsset: async (name, baked) => {
    mkdirSync(bakedDir, { recursive: true });
    const file = join(bakedDir, name);
    writeFileSync(file, baked.data);
    await nodeHost.register(file);
    return file;
  },
  program,
};

const result = await exportLive(env, graph, { pageId: page?.id ?? null, output, sections: job.sections, autoFall: job.autoFall, words: job.words, title: job.title });
for (const path of appFiles) {
  const data = await nodeHost.appFile(path);
  if (data) result.files[path] = data;
}
for (const [path, data] of Object.entries(result.files)) {
  mkdirSync(dirname(join(job.out, path)), { recursive: true });
  writeFileSync(join(job.out, path), data);
}
writeFileSync(join(dirname(process.argv[2]), 'result.json'), JSON.stringify({ files: Object.keys(result.files), modules: result.modules, baked: result.baked, notes: result.notes }));
process.exit(0);
