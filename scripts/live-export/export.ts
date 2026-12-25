/** Node side of scripts/live-export.mjs: files, codecs (sharp) and the bundled program for src/live/export-core.ts. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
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
import { familyName } from '../../src/io/font-face';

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
/**
 * The headless renderer draws no text. The trace only needs a picture of the right kind; the first still wants the real words,
 * which a headless Chromium (Playwright, where it is installed) draws with the raster of the live page itself.
 */
type Bitmap = { data: Uint8ClampedArray; width: number; height: number; pending?: boolean };
const drawn = new Map<string, Bitmap>();
const missing = new Map<string, TextSpec>();
const families = new Map<string, readonly string[]>();
const stand = (spec: TextSpec): Bitmap => {
  const hit = drawn.get(JSON.stringify(spec));
  if (hit) return hit;
  missing.set(JSON.stringify(spec), spec);
  const width = Math.max(1, Math.min(2048, Math.round(spec.sizePx * 0.6 * spec.text.length)));
  const height = Math.max(1, Math.min(2048, Math.round(spec.sizePx * 1.2)));
  return { data: new Uint8ClampedArray(width * height * 4).fill(255), width, height, pending: true };
};
let text: { page: any; close(): Promise<void> } | null | undefined;
async function textPage() {
  if (text !== undefined) return text;
  text = null;
  const spots = [join(job.root, 'package.json'), join(dirname(process.execPath), '../lib/node_modules/x.js')];
  for (const spot of spots) {
    try {
      const { chromium } = createRequire(spot)('playwright');
      const browser = await chromium.launch();
      const page = await browser.newPage();
      const code = await build({ bundle: true, write: false, format: 'iife', platform: 'browser', stdin: { contents: `export * from './src/io/text';`, resolveDir: job.root, loader: 'ts' }, globalName: 'words' });
      // a secure page, so fonts and canvases behave as on a live one
      await page.route('**/*', (r: any) => r.fulfill({ contentType: 'text/html', body: '<!doctype html>' }));
      await page.goto('http://localhost/');
      await page.addScriptTag({ content: code.outputFiles[0].text });
      text = { page, close: () => browser.close() };
      return text;
    } catch {
      // not installed here
    }
  }
  console.log('Note: the first still has no words from Text nodes (Playwright is not installed).');
  return text;
}
async function textPending(): Promise<boolean> {
  if (!missing.size) return false;
  const t = await textPage();
  if (!t) return false;
  const fonts = [...families].map(([family, ids]) => ({ family, files: ids.map((id) => ({ name: nodeHost.assetInfo(id)?.name ?? '', data: readFileSync(id).toString('base64') })) }));
  const specs = [...missing.values()];
  const made = (await t.page.evaluate(
    async ({ fonts, specs }: { fonts: { family: string; files: { name: string; data: string }[] }[]; specs: TextSpec[] }) => {
      const w = (globalThis as any).words;
      for (const f of fonts) {
        for (const file of f.files) {
          const face = new FontFace(f.family, Uint8Array.from(atob(file.data), (c) => c.charCodeAt(0)), { weight: '1 1000', ...(/italic|oblique/i.test(file.name) ? { style: 'italic' } : {}) });
          await face.load();
          (document.fonts as any).add(face);
        }
      }
      return specs.map((s) => {
        const b = w.rasterText(s);
        if (!b) return null;
        let bin = '';
        for (let i = 0; i < b.data.length; i += 0x8000) bin += String.fromCharCode(...b.data.subarray(i, i + 0x8000));
        return { width: b.width, height: b.height, data: btoa(bin) };
      });
    },
    { fonts, specs },
  )) as ({ width: number; height: number; data: string } | null)[];
  specs.forEach((s, i) => {
    const b = made[i];
    if (b) drawn.set(JSON.stringify(s), { width: b.width, height: b.height, data: new Uint8ClampedArray(Buffer.from(b.data, 'base64')) });
  });
  missing.clear();
  return true;
}
const appFiles = new Set<string>();
const newHost = (): Host => {
  const host = Object.create(nodeHost) as Host;
  host.appFile = async (path: string) => {
    appFiles.add(path);
    return nodeHost.appFile(path);
  };
  host.rasterizeText = stand;
  host.fontFamily = async (ids) => {
    const family = familyName(ids);
    families.set(family, ids);
    return family;
  };
  return host;
};

const webp = async (input: Parameters<typeof sharp>[0], side: number, quality: number, raw?: { width: number; height: number }) => {
  const img = raw ? sharp(input as Buffer, { raw: { ...raw, channels: 4 } }) : sharp(input as string).rotate();
  const { data, info } = await img.resize(side, side, { fit: 'inside', withoutEnlargement: true }).webp(quality >= 1 ? { lossless: true } : { quality: Math.round(quality * 100) }).toBuffer({ resolveWithObject: true });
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
    // (a tiny picture is pixel art: every dot and colour stays)
    const made = await webp(Buffer.from(rgba.buffer, rgba.byteOffset, rgba.length), 1920, Math.max(image.width, image.height) <= 256 ? 1 : 0.85, { width: image.width, height: image.height });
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
  textPending,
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
await text?.close();
process.exit(0);
