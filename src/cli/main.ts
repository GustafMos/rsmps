/**
 * rsmps: headless renderer for RSMPS v2 graphs (WebGPU through the `webgpu` package, ffmpeg for video).
 *
 *   rsmps render <graph.rsmps.json> [inputs...] --out <dir> [options]
 *   rsmps nodes [--json]
 *   rsmps check <graph.rsmps.json> [--plugin file.js]
 *   rsmps mcp [--http <port>] [--app-url <url>]
 *
 * Run `rsmps --help` or see docs/CLI.md.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, resolve } from 'node:path';
import { parseArgs, parseForFlag, parseTimeRange, numberOpt, one, type OptionSpec } from './args';
import { CODEC_NAMES, CODECS, availableEncoders, requireEncoder, parseCodec } from './encode';
import { audioRow, stillRow, STILL_ROWS, AUDIO_ROWS } from '../io/export-codecs';
import { formatText, listFormats } from './formats';
import { findFfmpeg } from './ffmpeg';
import { missingEncoderMessage } from '../io/ffmpeg-encoders';
import { createRegistry, loadPlugins } from './nodes';
import { applyOverrides, assignInputs, loadGraph, parseItemRange } from './prepare';
import { renderGraphBatch, selectOutputs, type Kind, type Overrides, type Reporter } from './render';
import { batchCount, validateGraph } from '../engine/graph';
import { cmdPrintBlank } from './print-blank';
import type { Registry } from '../engine/define';
import type { ParamDef } from '../engine/types';

const HELP = `rsmps - headless renderer for RSMPS graphs

Usage
  rsmps render <graph.rsmps.json> [inputs...] --out <dir> [options]
  rsmps check  <graph.rsmps.json> [--plugin file.js]
  rsmps nodes  [--json] [--plugin file.js]
  rsmps mcp    [--http <port>] [--app-url <url>]    MCP server: an AI assistant builds graphs and hands back a link (docs/MCP.md)
  rsmps model  check <file.recipe...> [--gap a,b] [--preview out.png] [--view iso|four] [--size n]
                                               measure 3D shapes written as recipes ("rsmps model help": the language)
  rsmps model  scene <spec.json> --out <file.rsmps.json> [--picture out.png]
                                               parts with recipes and looks -> a finished 3D project (the make_scene tool; docs/CLI.md)
  rsmps model  save <project.rsmps.json> --out <file.glb> [--node <label or id>] [--time <s>] [--still] [--scale <metres per unit>]
                                               a project's 3D as one .glb file with its look and movement (docs/CLI.md)
  rsmps formats [--json]                       every output format, who writes it, and whether it works on this machine
  rsmps print-blank --out <dir> (--frames <n> | --seconds <s>) [options]   blank sheets for paper animation (--help)

Inputs (render)
  Files, folders and globs (quote globs on cmd.exe). By default they all go to the first Media In
  node (one batch item per file). Put positional inputs before options.
  --input <node>=<path...>   assign to a specific node (label or id); repeatable
  --recursive, -r            descend into sub-folders of folder inputs
  --sequence                 treat folder inputs as image sequences (frame_0001.png ...), see --fps

Options (render)
  --out, -o <dir>            output folder (default ./out)
  --outputs <a,b>            only these Output nodes (ids or labels)
  --items <range>            batch items, 1-based: 1-5,8,10-
  --range <from>-<to>        write only this part of the timeline, in seconds: 23.5-36, 23.5- or -7 (video, sequence, sprite sheet,
                             print and sound). The frames equal those of a full render. A graph that builds on earlier frames
                             (Feedback, game state) is drawn from 0 without writing, so it starts no sooner.
  --set <node>.<param>=<json>  override a param; repeatable. Output params work too: --set Out.columns=8
  --fps <n>                  project fps (and the fps of image-sequence inputs)
  --duration <s|auto>        project duration in seconds; 'auto' = length of each item's source video
  --loop / --no-loop         project loop mode
  --size WxH                 project canvas size
  --format <x>               a picture format (${STILL_ROWS.map((r) => r.value).join('|')}),
                             a sound format (${AUDIO_ROWS.map((r) => r.id).join('|')}: sound only),
                             image|sequence|spritesheet|video, or a codec name. "rsmps formats" lists them with their route
  --kind <image|sequence|spritesheet|video|print>   force the export kind of every output
  --codec <name>             video codec (implies --kind video): ${CODEC_NAMES}
  --quality <0.1-1>          still image quality (webp/jpeg)
  --render-quality <proxy|high>  high (default): heavy nodes (liquid, smoke, cloth...) use their best settings for this render only;
                             proxy: the settings as saved. (--quality proxy / --quality high mean the same)
  --bitrate <Mbps>           lossy video bitrate
  Formats the app writes itself (HAP, Motion JPEG, PNG and uncompressed MOV, GIF, APNG, QOI, TIFF, TGA, BMP, ICO, PPM, OpenEXR, Radiance HDR, WAV, AIFF, FLAC)
  need no FFmpeg. Their options are Output params: --set Out.hapQuality=better  --set Out.hapSnappy=false  --set Out.gifDither=floyd ...
  --plugin <file.js>         load node definitions from a module; repeatable
  --quiet, -q                no progress output
  --json                     machine-readable progress, one JSON object per line
  --dry-run                  validate and list what would be written, render nothing
  Game assets (apply to every sprite sheet Output; the same as the Output node's params, which --set can also reach)
  --for <preset>             generic|godot|unity|gamemaker|rpgmaker|web: a starting point for that engine (sprite sheets);
                             vj|editing|web: video presets (DXV-compatible or ProRes-compatible for VJ software, ProRes for editing, H.264 for the web)
  --sheet-layout <x>         grid|row|column|pack      --columns <n>   --sheet-padding <n>   --extrude <n>
  --trim                     trim transparent borders (offsets go into the metadata)
  --pot                      power-of-two sheet sizes   --max-sheet <n>  largest page, more pages when needed
  --sheet-meta <x>           json|aseprite|texturepacker|css|none
  --sheet-from <clip|batch>  batch = ONE sheet from every item, one animation tag per item
  --anim-name <name>         animation tag name (default: the source file name)
  --pivot <x,y>              write this pivot (0..1 of the frame, y down) into the metadata
  --bleed                    color under transparent pixels = nearest opaque color (PNG, no dark fringes when filtered)
  --report <json|text>       write export-report.json / .txt: size, distinct colors, off-palette fraction, frames per file
  --process                  run the processes an Output needs (clip analysis...) before rendering, in memory.
                             Without it, a render that would export a stand-in fails and lists them.

Exit status: 0 success, 1 some item failed, 2 bad usage.
`;

const RENDER_SPEC: Record<string, OptionSpec> = {
  out: { value: true, alias: 'o' },
  outputs: { value: true },
  items: { value: true },
  range: { value: true },
  set: { value: true, repeat: true },
  input: { value: true, repeat: true, greedy: true },
  fps: { value: true },
  duration: { value: true },
  loop: {},
  'no-loop': {},
  size: { value: true },
  format: { value: true },
  kind: { value: true },
  codec: { value: true },
  quality: { value: true },
  'render-quality': { value: true },
  bitrate: { value: true },
  plugin: { value: true, repeat: true },
  quiet: { alias: 'q' },
  json: {},
  'dry-run': {},
  process: {},
  for: { value: true },
  'sheet-layout': { value: true },
  columns: { value: true },
  'sheet-padding': { value: true },
  extrude: { value: true },
  trim: {},
  pot: {},
  'max-sheet': { value: true },
  'sheet-meta': { value: true },
  'sheet-from': { value: true },
  'anim-name': { value: true },
  pivot: { value: true },
  bleed: {},
  report: { value: true },
  recursive: { alias: 'r' },
  sequence: {},
  help: { alias: 'h' },
};

function makeReporter(quiet: boolean, json: boolean): Reporter {
  const tty = process.stderr.isTTY && !json && !quiet;
  let lastLen = 0;
  let lastPrint = 0;
  const clearLine = () => {
    if (tty && lastLen) process.stderr.write('\r' + ' '.repeat(lastLen) + '\r');
    lastLen = 0;
  };
  return {
    info(msg) {
      if (quiet || json) return;
      clearLine();
      console.log(msg);
    },
    warn(msg) {
      if (json) return;
      clearLine();
      console.error(`warning: ${msg}`);
    },
    event(e) {
      if (json) console.log(JSON.stringify(e));
    },
    progress(label, done, total) {
      if (json) {
        console.log(JSON.stringify({ event: 'progress', output: label, frame: done, frames: total }));
        return;
      }
      if (quiet || !tty) return;
      const now = Date.now();
      if (done < total && now - lastPrint < 100) return;
      lastPrint = now;
      const line = `  ${label}: frame ${done}/${total}`;
      process.stderr.write('\r' + line.padEnd(lastLen));
      lastLen = line.length;
    },
  };
}

async function setup(plugins: string[]): Promise<Registry> {
  const registry = createRegistry();
  if (plugins.length) await loadPlugins(registry, plugins);
  return registry;
}

function describeParam(p: ParamDef): string {
  switch (p.type) {
    case 'number':
      return `number ${JSON.stringify(p.default)}${p.min !== undefined || p.max !== undefined ? ` [${p.min ?? ''}..${p.max ?? ''}]` : ''}${p.unit ? ` ${p.unit}` : ''}`;
    case 'enum':
      return `enum ${JSON.stringify(p.default)} of ${p.options.map((o) => o.value).join('|')}`;
    default:
      return `${p.type} ${JSON.stringify(p.default)}`;
  }
}

async function cmdNodes(argv: string[]): Promise<number> {
  const p = parseArgs(argv, { json: {}, plugin: { value: true, repeat: true } });
  const registry = await setup(p.values.get('plugin') ?? []);
  const defs = registry.list().sort((a, b) => a.category.localeCompare(b.category) || a.id.localeCompare(b.id));
  if (p.flags.has('json')) {
    console.log(
      JSON.stringify(
        defs.map((d) => ({
          id: d.id,
          title: d.title,
          category: d.category,
          description: d.description,
          inputs: Object.fromEntries(Object.entries(d.inputs).map(([k, v]) => [k, (v as { type: string }).type])),
          outputs: Object.fromEntries(Object.entries(d.outputs).map(([k, v]) => [k, (v as { type: string }).type])),
          params: Object.fromEntries(Object.entries(d.params).map(([k, v]) => [k, v])),
        })),
        (_k, v) => (typeof v === 'function' ? undefined : v),
        2,
      ),
    );
    return 0;
  }
  let cat = '';
  for (const d of defs) {
    if (d.category !== cat) {
      cat = d.category;
      console.log(`\n[${cat}]`);
    }
    const ins = Object.entries(d.inputs).map(([k, v]) => `${k}:${(v as { type: string }).type}`).join(', ');
    const outs = Object.entries(d.outputs).map(([k, v]) => `${k}:${(v as { type: string }).type}`).join(', ');
    console.log(`  ${d.id} - ${d.description}`);
    console.log(`      in: ${ins || '-'}   out: ${outs || '-'}`);
    for (const [k, v] of Object.entries(d.params)) console.log(`      ${k}: ${describeParam(v as ParamDef)}`);
  }
  console.log(`\n${defs.length} nodes.`);
  return 0;
}

async function cmdMcp(argv: string[]): Promise<number> {
  const p = parseArgs(argv, { http: { value: true }, 'app-url': { value: true }, host: { value: true } });
  const { startStdio, startHttp, DEFAULT_APP_URL } = await import('../mcp/server');
  const http = one(p, 'http');
  const picture = http === undefined ? (await import('./picture')).createPictureRenderer(createRegistry()) : undefined;
  // files and "last" only for one person on this computer, not for a server reached over HTTP
  const files = http === undefined ? (await import('../mcp/files')).anyFiles() : undefined;
  const opts = { appUrl: one(p, 'app-url') ?? DEFAULT_APP_URL, files, local: http === undefined, picture };
  if (http !== undefined) {
    const port = Number(http);
    if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('--http needs a port number, for example: rsmps mcp --http 8787');
    await startHttp(port, opts, one(p, 'host') ?? '127.0.0.1');
  } else await startStdio(opts);
  return await new Promise<number>(() => {}); // runs until the connection closes
}

async function cmdModel(argv: string[]): Promise<number> {
  const [sub, ...rest] = argv;
  if (sub === 'help') {
    const { recipeReference } = await import('../engine/lib/recipe');
    console.log(recipeReference());
    return 0;
  }
  if (sub === 'scene') return cmdScene(rest);
  if (sub === 'save') return (await import('./model-save')).cmdModelSave(rest);
  const p = parseArgs(rest, { gap: { value: true, repeat: true }, preview: { value: true }, view: { value: true }, size: { value: true } });
  if (sub !== 'check' || !p.positionals.length) throw new Error('Usage: rsmps model check <file.recipe...> [--gap a,b] [--preview out.png] [--view iso|four] [--size n]  (or: model scene, model save, model help)');
  const view = one(p, 'view') ?? 'four';
  if (view !== 'iso' && view !== 'four') throw new Error('--view expects iso or four.');
  const parts: Record<string, string> = {};
  for (const file of p.positionals) {
    const name = basename(file).replace(/\.[^.]*$/, '');
    if (name in parts) throw new Error(`Two parts are called "${name}"; rename one of the files.`);
    parts[name] = readFileSync(file, 'utf8');
  }
  const out = one(p, 'preview');
  const { checkModelTool } = await import('../mcp/model-tool');
  const r = await checkModelTool({ parts, gaps: (p.values.get('gap') ?? []).map((g) => g.split(',')), preview: out ? view : 'none', size: numberOpt(p, 'size', 64) });
  console.log(r.text);
  if (out && r.png) writeFileSync(out, r.png);
  return r.ok ? 0 : 1;
}

/** `rsmps model scene <spec.json>`: the make_scene tool without MCP. */
async function cmdScene(argv: string[]): Promise<number> {
  const p = parseArgs(argv, { out: { value: true, alias: 'o' }, picture: { value: true }, 'app-url': { value: true } });
  const out = one(p, 'out');
  if (p.positionals.length !== 1 || !out) throw new Error('Usage: rsmps model scene <spec.json> --out <file.rsmps.json> [--picture out.png] [--app-url url]');
  const { makeScene } = await import('../mcp/scene-tool');
  const { fileTextOf, DEFAULT_APP_URL } = await import('../mcp/tools');
  const registry = createRegistry();
  const input = JSON.parse(readFileSync(p.positionals[0], 'utf8')) as Parameters<typeof makeScene>[1];
  // land and model nodes are measured on the graphics card; without one their sizes are estimated
  const { createPictureRenderer } = await import('./picture');
  const renderer = createPictureRenderer(registry);
  const r = await makeScene({ registry, appUrl: one(p, 'app-url') ?? DEFAULT_APP_URL }, input, { measure: renderer.measure, saves: true, read: async (path) => readFileSync(path, 'utf8') });
  if (!r.ok) {
    console.error(r.errors.join('\n'));
    return 1;
  }
  writeFileSync(out, fileTextOf(r.build, registry));
  // beside the graph, so that {"change": "<that file>"} can start from it
  writeFileSync(`${out.replace(/(\.rsmps)?\.json$/i, '')}.scene.json`, JSON.stringify(r.request));
  console.log([r.linkText, r.text, r.noLink].filter(Boolean).join('\n'));
  const png = one(p, 'picture');
  if (png) {
    const pic = await renderer(r.build.graph, { times: r.times ?? [r.time], quality: input.picture === 'good' ? 'good' : 'quick', size: input.picture_size ?? 768, stepDown: true });
    writeFileSync(png, pic.png);
    for (const w of pic.warnings) console.error(`warning: ${w}`);
  }
  return 0;
}

async function cmdFormats(argv: string[]): Promise<number> {
  const p = parseArgs(argv, { json: {} });
  const { formats, ffmpeg } = await listFormats();
  if (p.flags.has('json')) console.log(JSON.stringify({ ffmpeg, formats }, null, 2));
  else console.log(formatText(formats, ffmpeg));
  return 0;
}

async function cmdCheck(argv: string[]): Promise<number> {
  const p = parseArgs(argv, { plugin: { value: true, repeat: true }, json: {} });
  if (p.positionals.length !== 1) throw new Error('Usage: rsmps check <graph.rsmps.json>');
  const registry = await setup(p.values.get('plugin') ?? []);
  const graph = loadGraph(p.positionals[0]);
  const problems = validateGraph(graph, registry).map((x) => ({ node: x.nodeId, message: x.message }));
  const unknown = [...new Set(graph.nodes.filter((n) => !registry.get(n.type)).map((n) => n.type))];
  const outs = selectOutputs(graph, registry).nodes;
  if (outs.length === 0) problems.push({ node: undefined, message: 'No image-out node: nothing to export.' });
  if (p.flags.has('json')) console.log(JSON.stringify({ ok: problems.length === 0, nodes: graph.nodes.length, unknownNodeTypes: unknown, problems }, null, 2));
  else {
    if (unknown.length) console.log(`Unknown node types: ${unknown.join(', ')} (load them with --plugin)`);
    for (const x of problems) console.log(`${x.node ? x.node + ': ' : ''}${x.message}`);
    console.log(problems.length ? `${problems.length} problem(s).` : `OK: ${graph.nodes.length} nodes, ${graph.edges.length} wires, ${outs.length} output(s), ${batchCount(graph, registry)} batch item(s).`);
  }
  return problems.length ? 1 : 0;
}

async function cmdRender(argv: string[]): Promise<number> {
  const p = parseArgs(argv, RENDER_SPEC);
  if (p.flags.has('help')) {
    console.log(HELP);
    return 0;
  }
  if (p.positionals.length < 1) throw new Error('Usage: rsmps render <graph.rsmps.json> [inputs...] --out <dir>');
  const quiet = p.flags.has('quiet');
  const json = p.flags.has('json');
  const rep = makeReporter(quiet, json);
  const registry = await setup(p.values.get('plugin') ?? []);
  let graph = loadGraph(p.positionals[0]);

  const problems = validateGraph(graph, registry);
  if (problems.length) throw new Error(`The graph has problems:\n  ${problems.map((x) => `${x.nodeId ? x.nodeId + ': ' : ''}${x.message}`).join('\n  ')}`);

  // Project overrides and --set.
  const durationRaw = one(p, 'duration');
  const durationAuto = durationRaw === 'auto';
  const fps = numberOpt(p, 'fps', 1);
  graph = applyOverrides(graph, registry, {
    size: one(p, 'size'),
    fps,
    duration: durationAuto ? undefined : numberOpt(p, 'duration', 0.001),
    loop: p.flags.has('loop') ? true : p.flags.has('no-loop') ? false : undefined,
    sets: p.values.get('set'),
  });

  // Inputs.
  const targeted = (p.values.get('input') ?? []).reduce<{ node: string; paths: string[] }[]>((acc, v) => {
    const eq = v.indexOf('=');
    if (eq > 0 && !/^[a-zA-Z]:[\\/]/.test(v.slice(0, eq + 1))) acc.push({ node: v.slice(0, eq), paths: [v.slice(eq + 1)] });
    else if (acc.length) acc[acc.length - 1].paths.push(v);
    else throw new Error(`Bad --input "${v}": expected <node>=<path>.`);
    return acc;
  }, []);
  const assigned = assignInputs(graph, registry, { positional: p.positionals.slice(1), targeted, recursive: p.flags.has('recursive'), sequence: p.flags.has('sequence') });
  graph = assigned.graph;
  for (const a of assigned.assigned) {
    rep.info(`${a.count} input(s) → ${a.node}`);
    if (a.skipped.length) rep.warn(`${a.node} cannot take ${a.skipped.map((f) => basename(f)).join(', ')}: skipped.`);
  }

  // Export overrides.
  const ov: Overrides = {};
  const kinds = ['image', 'sequence', 'spritesheet', 'video', 'print'];
  const fmt = one(p, 'format');
  const kind = one(p, 'kind');
  const codecName = one(p, 'codec');
  if (fmt) {
    const lc = fmt.toLowerCase();
    if (stillRow(lc)) ov.imageFormat = stillRow(lc)!.value;
    else if (kinds.includes(lc)) ov.kind = lc as Kind;
    else if (parseCodec(fmt)) ov.codec = CODECS[parseCodec(fmt)!];
    else if (audioRow(lc)) ov.sound = audioRow(lc)!;
    else throw new Error(`Unknown --format "${fmt}". Use a picture format (${STILL_ROWS.map((r) => r.value).join(', ')}), a sound format (${AUDIO_ROWS.map((r) => r.id).join(', ')}), image, sequence, spritesheet, video, print or a codec (${CODEC_NAMES}). \`rsmps formats\` lists them all.`);
  }
  if (kind) {
    if (!kinds.includes(kind)) throw new Error(`Unknown --kind "${kind}" (${kinds.join(', ')}).`);
    ov.kind = kind as Kind;
  }
  if (codecName) {
    const c = parseCodec(codecName);
    if (!c) throw new Error(`Unknown --codec "${codecName}". Available: ${CODEC_NAMES}.`);
    ov.codec = CODECS[c];
  }
  if (ov.codec && !ov.kind) ov.kind = 'video';
  const outputParams: Record<string, unknown> = {};
  const choice = (flag: string, key: string, allowed: string[]) => {
    const v = one(p, flag);
    if (v === undefined) return;
    if (!allowed.includes(v)) throw new Error(`Unknown --${flag} "${v}" (${allowed.join(', ')}).`);
    outputParams[key] = v;
  };
  // --for covers both families: sheet presets (generic|godot|unity|gamemaker|rpgmaker|web) and video presets (vj|editing|web). "web" is both: a sheet
  // Output gets the CSS-sprites preset, a video Output the Web / social one.
  const forName = one(p, 'for');
  if (forName !== undefined) {
    Object.assign(outputParams, parseForFlag(forName));
  }
  choice('sheet-layout', 'sheetLayout', ['grid', 'row', 'column', 'pack']);
  choice('sheet-meta', 'sheetMeta', ['json', 'aseprite', 'texturepacker', 'css', 'none']);
  choice('sheet-from', 'sheetFrom', ['clip', 'batch']);
  const intFlag = (flag: string, key: string) => {
    const v = numberOpt(p, flag, 0);
    if (v !== undefined) outputParams[key] = Math.round(v);
  };
  intFlag('columns', 'columns');
  intFlag('sheet-padding', 'padding');
  intFlag('extrude', 'extrude');
  intFlag('max-sheet', 'maxSheet');
  if (p.flags.has('trim')) outputParams.sheetTrim = true;
  if (p.flags.has('pot')) outputParams.powerOfTwo = true;
  if (p.flags.has('bleed')) outputParams.bleed = true;
  if (one(p, 'anim-name') !== undefined) outputParams.animName = one(p, 'anim-name');
  const pivot = one(p, 'pivot');
  if (pivot !== undefined) {
    const xy = pivot.split(',').map(Number);
    if (xy.length !== 2 || xy.some((n) => !Number.isFinite(n))) throw new Error('--pivot expects x,y (for example 0.5,1).');
    outputParams.pivotOn = true;
    outputParams.pivot = xy;
  }
  if (Object.keys(outputParams).length) ov.outputParams = outputParams;
  const reportFormat = one(p, 'report');
  if (reportFormat !== undefined && reportFormat !== 'json' && reportFormat !== 'text') throw new Error('--report expects json or text.');
  const qRaw = one(p, 'quality');
  const rqRaw = one(p, 'render-quality') ?? (qRaw === 'proxy' || qRaw === 'high' ? qRaw : undefined);
  if (rqRaw !== undefined && rqRaw !== 'proxy' && rqRaw !== 'high') throw new Error('--render-quality expects proxy or high.');
  const renderQuality: 'proxy' | 'high' = rqRaw ?? 'high';
  if (qRaw !== 'proxy' && qRaw !== 'high') ov.quality = numberOpt(p, 'quality', 0.1);
  ov.bitrate = numberOpt(p, 'bitrate', 0.1);

  const outDir = resolve(one(p, 'out') ?? 'out');
  const count = batchCount(graph, registry);
  const items = one(p, 'items') ? parseItemRange(one(p, 'items')!, count) : undefined;
  const range = one(p, 'range') === undefined ? undefined : parseTimeRange(one(p, 'range')!);
  const dry = p.flags.has('dry-run');
  const outputs = (one(p, 'outputs') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

  const needsFfmpeg = (ov.codec ? ov.codec.route !== 'own' : ov.kind === 'video') || (ov.imageFormat && stillRow(ov.imageFormat)?.route === 'ffmpeg') || (ov.sound && ov.sound.route !== 'own') || (outputParams.videoFor && outputParams.videoFor !== 'web') || graph.nodes.some((n) => n.type === 'media-in' && Array.isArray(n.params.assets) && (n.params.assets as string[]).some((a) => /\.(mp4|mov|m4v|mkv|webm|avi|gif|mpe?g|wmv|flv|ogv|wav|mp3|flac|ogg|m4a|aac|opus|aiff?)$/i.test(a)));
  if (needsFfmpeg && !(await findFfmpeg())) throw new Error('ffmpeg was not found. Install the optional dependency @ffmpeg-installer/ffmpeg, put ffmpeg on PATH or set FFMPEG_PATH.');

  if (ov.codec) await requireEncoder(ov.codec); // fails early, naming the missing encoder (formats the app writes itself need none)
  if (ov.imageFormat && stillRow(ov.imageFormat)?.route === 'ffmpeg') {
    const row = stillRow(ov.imageFormat)!;
    const have = await availableEncoders();
    if (have.size > 0 && !row.encoders.some((e) => have.has(e))) throw new Error(missingEncoderMessage(row.label, row.encoders.join(' or ')));
  }

  if (!dry) mkdirSync(outDir, { recursive: true });
  const summary = await renderGraphBatch({
    graph,
    registry,
    outDir,
    outputs,
    items,
    range,
    overrides: ov,
    durationFromSource: durationAuto,
    sequenceFps: fps ?? graph.project.fps,
    dryRun: dry,
    reporter: rep,
    report: reportFormat as 'json' | 'text' | undefined,
    processes: p.flags.has('process') ? 'run' : 'fail',
    renderQuality,
  });

  if (dry) {
    if (json) console.log(JSON.stringify({ event: 'plan', outDir, plan: summary.plan, errors: summary.errors, skipped: summary.skipped }));
    else if (!quiet) {
      console.log(`Dry run: ${summary.plan.length} job(s) would write into ${outDir}`);
      for (const f of summary.plan) console.log(`  item ${f.item} · ${f.output} · ${f.kind} ${f.width}x${f.height}${f.frames > 1 ? ` · ${f.frames} frames` : ''} → ${f.path}${f.note ? ` (${f.note})` : ''}`);
    }
  } else if (json) {
    console.log(JSON.stringify({ event: 'done', files: summary.files.length, errors: summary.errors.length, seconds: summary.seconds, outDir }));
  } else if (!quiet) {
    console.log(`Done: ${summary.files.length} file(s) in ${outDir} (${summary.seconds.toFixed(1)} s)${summary.errors.length ? `, ${summary.errors.length} failed` : ''}.`);
  }
  if (summary.errors.length && !json) {
    for (const e of summary.errors) console.error(`FAILED item ${e.item} (${e.output}): ${e.message}`);
  }
  return summary.errors.length ? 1 : 0;
}

export async function main(argv: string[]): Promise<number> {
  const [cmd, ...rest] = argv;
  try {
    switch (cmd) {
      case 'render':
        return await cmdRender(rest);
      case 'nodes':
        return await cmdNodes(rest);
      case 'formats':
      case '--list-formats':
        return await cmdFormats(rest);
      case 'check':
        return await cmdCheck(rest);
      case 'model':
        return await cmdModel(rest);
      case 'mcp':
        return await cmdMcp(rest);
      case 'print-blank':
        return await cmdPrintBlank(rest);
      case undefined:
      case 'help':
      case '--help':
      case '-h':
        console.log(HELP);
        return cmd === undefined ? 2 : 0;
      default:
        console.error(`Unknown command "${cmd}".\n`);
        console.error(HELP);
        return 2;
    }
  } catch (err) {
    console.error(`error: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }
}

// Run when executed directly (tsx src/cli/main.ts or the bundled dist-cli/rsmps.mjs), not when imported by tests.
const entry = process.argv[1] ?? '';
if (/[\\/](main\.ts|rsmps\.mjs)$/.test(entry)) {
  // Exit only once stdout and stderr are flushed: when they are pipes (a script, a test, a CI job) a long listing such as
  // `nodes --json` is written in pieces, and process.exit() right after it cuts the output off.
  const exitAfterFlush = (code: number) => process.stdout.write('', () => process.stderr.write('', () => process.exit(code)));
  // a render that runs out of things to wait for (a graphics job that never answers) would end silently, with no file: say so
  const stalled = () => {
    console.error('error: the render stopped before it finished and wrote no more files (the graphics driver stopped answering). Try --render-quality proxy or a smaller --size.');
    process.exitCode = 2;
  };
  if (process.argv[2] === 'render') process.once('beforeExit', stalled);
  main(process.argv.slice(2)).then(exitAfterFlush, (err) => {
    console.error(err);
    exitAfterFlush(2);
  });
}
