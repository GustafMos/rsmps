/** Node side of scripts/live-export.mjs: trace the graph's shaders, make the still and the media, and say which nodes it needs. */
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, extname, join } from 'node:path';
import sharp from 'sharp';
import { nodeFiles, nodeModules } from '../../src/cli/generated-nodes';
import { NodeHost } from '../../src/cli/host';
import { assignInputs, findNode, inputFlags, loadGraph, nodeFiles as graphFiles } from '../../src/cli/prepare';
import { Engine } from '../../src/engine/engine';
import { Registry } from '../../src/engine/define';
import { createHeadlessDevice, Gpu } from '../../src/engine/gpu/gpu';
import { upstream } from '../../src/engine/graph';
import { groupData, GROUP_TYPE } from '../../src/engine/group';
import type { GraphDoc, Host, ImageValue, NodeInstance, TextSpec } from '../../src/engine/types';
import { traceShaders } from '../../src/live/trace';
import { loadTranslator } from '../../src/live/translate';
import type { MediaEntry } from '../../src/live/media';
import type { LiveData } from '../../src/live/runtime';

export interface ExportJob {
  project: string;
  out: string;
  wasm: string;
  inputs: string[];
  extraNodes: string[];
  output?: string;
  sections?: number;
  autoFall?: number;
}

export interface ExportResult {
  data: LiveData;
  /** Source files of the node types the page needs ('' + index into extraNodes for those given by hand). */
  modules: string[];
  book: unknown;
  still: string;
  stillWidth: number;
  stillHeight: number;
  problems: { node: string; reason: string }[];
  media: string[];
}

const job = JSON.parse(readFileSync(process.argv[2], 'utf8')) as ExportJob;
const registry = new Registry();
const sources = new Map<string, string>();
nodeModules.forEach((m, i) => {
  for (const id of registry.registerModule(m)) sources.set(id, join('src/engine/nodes', nodeFiles[i]));
});
for (const file of job.extraNodes) {
  const mod = (await import(file)) as Record<string, unknown>;
  for (const id of registry.registerModule(mod)) sources.set(id, file);
}

let graph: GraphDoc = loadGraph(job.project);
graph = assignInputs(graph, registry, { positional: [], targeted: inputFlags(job.inputs) }).graph;

// what the page shows: the wire into an Image Out node, or the node asked for
const chosen = job.output ? findNode(graph, job.output) : graph.nodes.find((n) => n.type === 'image-out');
if (!chosen) throw new Error('The graph has no Image Out node. Add one, or name a node with --output.');
let output = chosen.id;
let port: string | undefined;
if (chosen.type === 'image-out') {
  const wire = graph.edges.find((e) => e.to.node === chosen.id);
  if (!wire) throw new Error('Nothing is wired into the Image Out node.');
  output = wire.from.node;
  port = wire.from.port;
}
// only what the picture is made of travels
const keep = new Set([...upstream(graph, output), output]);
graph = { ...graph, nodes: graph.nodes.filter((n) => keep.has(n.id)), edges: graph.edges.filter((e) => keep.has(e.from.node) && keep.has(e.to.node)) };
const pageInput = graph.nodes.find((n) => n.type === 'page-input');
const sections = job.sections ?? Number(pageInput?.params.sections ?? registry.get('page-input')?.params.sections?.default ?? 3);

const device = await createHeadlessDevice();
const gpu = new Gpu(device);
const nodeHost = new NodeHost(gpu, { sequenceFps: 30 });
const files = [...graphFiles(graph.nodes, registry)];
for (const f of files) await nodeHost.register(f);
const appFiles = new Set<string>();
const host = Object.create(nodeHost) as Host;
host.appFile = async (path: string) => {
  appFiles.add(path);
  return nodeHost.appFile(path);
};
/** The headless renderer draws no text; the trace only needs a picture of the right kind. */
const stand = (spec: TextSpec) => {
  const width = Math.max(1, Math.min(2048, Math.round(spec.sizePx * 0.6 * spec.text.length)));
  const height = Math.max(1, Math.min(2048, Math.round(spec.sizePx * 1.2)));
  return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height };
};
const tracing = Object.create(host) as Host;
tracing.rasterizeText = stand;

const translate = await loadTranslator(readFileSync(job.wasm));
const traced = await traceShaders({ device, registry, host: tracing, graph, output, port, translate, sections });

// the still shown first: the top of the page, at the project's own size (text, which the browser draws, is left out)
host.signal = (node, name) => (node === 'page.input' && name === 'present' ? 1 : node === 'page.input' && name === 'aspect' ? graph.project.width / graph.project.height : 0);
const engine = new Engine(gpu, registry, host);
const res = await engine.evaluate({ graph, node: output, port, seconds: 0 });
await gpu.checkErrors();
if (res.errors.size) throw new Error(`The graph does not render: ${[...res.errors.values()].join('; ')}`);
const picture = res.value as ImageValue;
const bytes = await gpu.read(picture);
const still = await sharp(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.length), { raw: { width: picture.width, height: picture.height, channels: 4 } })
  .webp({ quality: 72 })
  .toBuffer();

// media: short names, a small and a large version of each picture
mkdirSync(join(job.out, 'media'), { recursive: true });
const media: MediaEntry[] = [];
const written: string[] = [];
const ids = new Map<string, string>();
let inlined = 0;
for (const [i, file] of files.entries()) {
  const info = nodeHost.assetInfo(file)!;
  const id = `m${i + 1}`;
  ids.set(file, id);
  const entry: MediaEntry = { id, name: `${id}${extname(file).toLowerCase()}`, kind: info.kind, width: info.width, height: info.height, large: '' };
  if (info.kind === 'image') {
    const long = Math.max(info.width, info.height);
    const scale = Math.min(1, 2048 / long);
    entry.width = Math.round(info.width * scale);
    entry.height = Math.round(info.height * scale);
    entry.large = `media/${id}.webp`;
    writeFileSync(join(job.out, entry.large), await sharp(file).rotate().resize(entry.width, entry.height, { fit: 'fill' }).webp({ quality: 82 }).toBuffer());
    const small = await sharp(file).rotate().resize(96, 96, { fit: 'inside' }).webp({ quality: 55 }).toBuffer();
    const url = `data:image/webp;base64,${small.toString('base64')}`;
    // the first small pictures travel inside the page, the rest beside it
    if (inlined + url.length < 60_000) {
      inlined += url.length;
      entry.small = url;
    } else {
      entry.small = `media/${id}-small.webp`;
      writeFileSync(join(job.out, entry.small), small);
      written.push(entry.small);
    }
  } else {
    entry.large = `media/${id}${extname(file).toLowerCase()}`;
    copyFileSync(file, join(job.out, entry.large));
    if (info.kind === 'video') {
      entry.duration = info.duration;
      entry.fps = info.fps;
    }
  }
  written.push(entry.large);
  media.push(entry);
}
for (const path of appFiles) {
  const data = await nodeHost.appFile(path);
  if (!data) continue;
  mkdirSync(dirname(join(job.out, path)), { recursive: true });
  writeFileSync(join(job.out, path), data);
  written.push(path);
}

/** The graph without file paths, editor positions and anything else the page does not read. */
const rename = (n: NodeInstance): NodeInstance => {
  const def = registry.get(n.type);
  const params = { ...n.params };
  for (const [key, p] of Object.entries(def?.params ?? {})) {
    if ((p as { type: string }).type === 'assets' && Array.isArray(params[key])) params[key] = (params[key] as string[]).map((f) => ids.get(f) ?? basename(f));
  }
  if (n.type === GROUP_TYPE) {
    const g = groupData(n);
    params.group = { ...(params.group as object), nodes: g.nodes.map(rename) };
  }
  return { id: n.id, type: n.type, x: 0, y: 0, params, ...(n.bypass ? { bypass: true } : {}), ...(n.label ? { label: n.label } : {}) };
};
const types = new Set(traced.nodeTypes);
const walk = (nodes: GraphDoc['nodes']) => {
  for (const n of nodes) {
    if (n.type === GROUP_TYPE) walk(groupData(n).nodes);
    else if (registry.get(n.type)) types.add(n.type);
  }
};
walk(graph.nodes);
const result: ExportResult = {
  data: {
    graph: { schema: 'rsmps/graph', version: 2, name: graph.name, project: graph.project, nodes: graph.nodes.map(rename), edges: graph.edges, frames: [] } as GraphDoc,
    output,
    ...(port ? { port } : {}),
    sections,
    media,
    ...(job.autoFall !== undefined ? { autoFall: job.autoFall } : {}),
  },
  modules: [...new Set([...types].map((t) => sources.get(t)!).filter(Boolean))].sort(),
  book: traced.book,
  still: `data:image/webp;base64,${still.toString('base64')}`,
  stillWidth: picture.width,
  stillHeight: picture.height,
  problems: traced.problems,
  media: written,
};
writeFileSync(join(dirname(process.argv[2]), 'result.json'), JSON.stringify(result));
process.exit(0);
