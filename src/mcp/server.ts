/**
 * The MCP server: the SDK wiring around the pure tools in ./tools.ts.
 *
 *   rsmps mcp                     stdio (Claude desktop, Claude Code)
 *   rsmps mcp --http <port>       Streamable HTTP, stateless (every request is independent, so it can be hosted and scaled)
 *   rsmps mcp --app-url <url>     the app the links open (default https://gustafmos.github.io/rsmps/)
 */
import { whiteParts } from './white-parts';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdtemp, readdir, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { EXPORT_DESCRIPTION, SHOT_DESCRIPTION, WEBSITE_INSTRUCTIONS, type WebsiteMaker } from './website';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { z } from 'zod';
import type { Registry } from '../engine/define';
import { createRegistry } from '../cli/nodes';
import { MAX_SAVED_SIZE, TIME_LIMIT_MS, type PictureRenderer } from '../io/picture-core';
import type { ToolFiles } from './files';
import type { GraphDoc } from '../engine/types';
import type { LocalMedia } from './local-media';
import { keepMedia, mediaIds } from './media-guard';
import { editProjects } from './edit-projects';
import { parseShareText, decodeShareLink, readShareHash } from '../io/share';
import { describeHeld, holdRemoteNodes } from '../io/remote-hold';
import { handbookTool } from './handbook-tool';
import { CHECK_MODEL_DESCRIPTION, checkModelTool } from './model-tool';
import { createJobs, withRaytraced, type ClipOptions, type JobReply, type Jobs } from './jobs';
import { MAKE_SCENE_DESCRIPTION, makeScene, type SceneInput } from './scene-tool';
import pkg from '../../package.json';
import {
  DEFAULT_APP_URL,
  buildGraph,
  checkGraph,
  compile,
  describeNode,
  editGraph,
  fileTextOf,
  findNodes,
  formatResult,
  getLook,
  graphToSpec,
  listLooks,
  parseGraphInput,
  type BuildResult,
  type BuildSuccess,
  type ToolCtx, listPresetsText } from './tools';

export const SERVER_INSTRUCTIONS = `You build RSMPS node graphs for an artist who is not a programmer. RSMPS is a node-graph app for images, video and sound: media goes in through a Media In node, passes through effect nodes joined by wires, and leaves through an Output node. You describe the graph; the server checks it and returns a LINK that opens the finished, wired-up graph in the RSMPS web app, ready to edit.

How to work
For a 3D object or scene of your own, use make_scene first: one call does the graph, the sizes and a picture. It takes parts (shapes, terrain, groups, copies, moving things), lamps, sky, sea and camera; read handbook page "scene" before the first big one, and change a made scene with make_scene {"change":"last", ...}.
1. If a ready-made look is close to what was asked (list_looks), start from it: get_look gives its spec, change it with edit_graph (or send a changed spec to build_graph).
2. Never invent node types or setting names. Search with find_nodes, then read describe_node for the sockets and settings of every node you use. Settings have limits; stay inside them.
3. Keep graphs small and readable: usually 3 to 10 nodes in one left-to-right chain. Give nodes short, meaningful ids ("vhs_look", "glow", "out"); they become the names the person sees. Wire as "from_id.output -> to_id.input", for example "src.image -> vhs.image".
4. Every graph needs a Media In node (type "media-in") unless it makes its own picture, and an Output node (type "image-out") that the last effect is wired into. Wires are the only connections: nothing is connected unless you wire it.
5. Wires only join the same type: an output goes into an input of the same wire type. describe_node says in plain words what each wire carries ("means"). Settings marked advanced are fine to set; the server ticks the node's Advanced settings box so the person can see them.
6. Besides pictures and video there are 3D, sound and game graphs. A sound graph ends in an audio output node instead of an image one. For a game pass kind "game": it opens with a Play button (list_looks shows the game looks).
7. For a 3D shape of your own (not a ready-made one), read handbook page "recipe", try the parts with check_model, then give each part a modeler-3d node.
8. Call build_graph. If it returns problems, fix ALL of them and call it again. Use edit_graph for later changes and check_graph to test a graph without changing it.

What to tell the person afterwards (plain words, no jargon: say "effect" not "node type", "setting" not "parameter")
- Give them the link and say it opens in the RSMPS app in a new tab after one confirmation.
- Say in short steps what to drop where (the result lists which media slots are empty), and which one to three settings are the most fun to play with and where they are.
- If you could not do something, say so plainly.`;

/** Added for a server that can both draw and write files. */
const SAVE_PICTURES = '\n- To give the person a finished picture or video, save it with render_picture save_to (the project: build_graph save_to).';

const nodeShape = z.object({
  id: z.string().describe('Short readable name you choose, letters/numbers/_/- only, e.g. "vhs_look". Used in wires and shown as the node name.'),
  type: z.string().describe('Node type from find_nodes, e.g. "blur" or "media-in".'),
  params: z.record(z.string(), z.unknown()).optional().describe('Settings by name; leave out what you do not change. See describe_node.'),
  label: z.string().optional().describe('Name shown on the node (defaults to a readable form of the id).'),
});
const projectShape = z
  .object({
    width: z.number().optional(),
    height: z.number().optional(),
    fps: z.number().optional(),
    duration: z.number().optional().describe('seconds'),
    loop: z.boolean().optional(),
    lengthMode: z.enum(['relative', 'absolute']).optional().describe('"absolute" = sizes in real pixels (pixel art); "relative" (default) = sizes scale with the picture'),
    loops: z.number().optional().describe('How many times the clip plays, 1 to 100'),
  })
  .optional()
  .describe('Canvas size and clip length. Defaults: 1920x1080, 24 fps, 4 seconds, loop.');
const kindShape = z.enum(['game']).optional().describe('Make it a game: opens with a Play button');
const wiresShape = z.array(z.string()).describe('Wires like "src.image -> vhs.image" (from_id.output -> to_id.input).');
const graphInput = z.union([z.string(), z.record(z.string(), z.unknown())]).describe('A link made by this server (or the app), a #g= payload, the text of a .rsmps.json file, or a spec {nodes, wires}.');

export interface ServerOptions {
  appUrl: string;
  /** `save_to` and reading graph files (./files.ts); absent: no reading or writing, as for a hosted server. */
  files?: ToolFiles;
  /** One person's own computer: make_scene remembers "last", pictures and jobs are offered. */
  local?: boolean;
  /** Headless renderer (src/io/picture-core.ts). With `local` it adds `render_picture` and pictures from `make_scene`. */
  picture?: PictureRenderer;
  /** Pictures that take their time (./jobs.ts): only for a server that outlives one request. */
  jobs?: Jobs;
  /** `export_website` and `screenshot_website` (./website.ts): with `local` and `files`, from a copy of the repository. */
  website?: WebsiteMaker;
  /** Media files and `.rsmps.zip` (src/cli/project-files.ts): only the command line run by the person, never a restricted or hosted server. */
  media?: LocalMedia;
}

const MAX_GRAPH_FILE = 4 * 1024 * 1024;

/** A graph given as a path to a .json file, read into its text; anything else is passed on as it is. */
async function fileInput(input: unknown, files: ToolFiles | undefined): Promise<{ text: unknown; path?: string } | { error: string }> {
  if (!files || typeof input !== 'string') return { text: input };
  const t = input.trim();
  if (t.startsWith('{') || t.includes('#') || !/\.json$/i.test(t)) return { text: input };
  try {
    return await files.readText(t, MAX_GRAPH_FILE);
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

/** A saved project's path without its ending, for the files beside it. */
const stemOf = (path: string) => path.replace(/(\.rsmps)?\.(json|zip)$/i, '');

/** A project saved with media, by its path or the name of a file to save. */
const isZipName = (v: unknown): v is string => typeof v === 'string' && !v.trim().startsWith('{') && /\.rsmps\.zip$/i.test(v.trim());

/** The graph to draw: a file or link keeps everything it holds (media, frames), a spec is built. */
function graphToDraw(ctx: ToolCtx, input: unknown): GraphDoc | { error: string } {
  try {
    if (typeof input === 'string') {
      const t = input.trim();
      if (t.startsWith('{') && t.includes('"rsmps/graph"')) return parseShareText(t, ctx.registry).graph;
      const at = t.indexOf('#');
      const payload = at >= 0 ? readShareHash(t.slice(at)) : null;
      if (payload) return decodeShareLink(payload, ctx.registry).graph;
    }
    const parsed = parseGraphInput(input, ctx.registry);
    if ('error' in parsed) return parsed;
    // (no link is made of it here)
    const built = compile(ctx, parsed.spec, undefined, { linkOptional: true });
    return built.ok ? built.graph : { error: built.errors.join('\n') };
  } catch (err) {
    return { error: err instanceof Error ? err.message : String(err) };
  }
}

const text = (t: string, isError = false) => ({ content: [{ type: 'text' as const, text: t }], ...(isError ? { isError: true } : {}) });
const json = (v: unknown) => text(JSON.stringify(v, null, 1));
const asTool = (v: Record<string, unknown> | { error: string }) => ('error' in v && typeof v.error === 'string' && Object.keys(v).length === 1 ? text(v.error, true) : json(v));

export function createMcpServer(registry: Registry, opts: ServerOptions): McpServer {
  const ctx: ToolCtx = { registry, appUrl: opts.appUrl };
  const { files, local } = opts;
  const picture = local ? opts.picture : undefined;
  const website = local && files ? opts.website : undefined;
  const media = local && files ? opts.media : undefined;
  const server = new McpServer({ name: 'rsmps', version: pkg.version }, { instructions: SERVER_INSTRUCTIONS + (files && picture ? SAVE_PICTURES : '') + (website ? WEBSITE_INSTRUCTIONS : '') });

  /** Writes the graph file when asked; returns what to say about it, and where it went. A `.rsmps.zip` takes the media along. */
  const save = async (res: BuildSuccess, saveTo: string): Promise<{ saved: boolean; note: string; path?: string }> => {
    if (!files) return { saved: false, note: '(save_to was ignored: this server does not write files.)' };
    try {
      if (media && isZipName(saveTo)) {
        const pack = await media.pack(res.graph);
        const path = await files.write(saveTo, '.rsmps.zip', pack.bytes);
        const lost = pack.lost.length ? `\nNot packed (a saved project cannot hold these): ${pack.lost.join(', ')}` : '';
        return { saved: true, path, note: `Saved a project with its media that the app can open (File > Open, or drag it in): ${path} (${pack.files} media file${pack.files === 1 ? '' : 's'}, ${(pack.bytes.length / 1048576).toFixed(1)} MB)${lost}` };
      }
      const path = await files.write(saveTo, '.rsmps.json', fileTextOf(res, registry));
      const without = media && mediaIds(res.graph, registry).size ? '\nThe media is NOT in it: use a save_to ending in .rsmps.zip to keep it.' : '';
      return { saved: true, path, note: `Saved a file the app can open (File > Open, or drag it in): ${path}${without}` };
    } catch (err) {
      return { saved: false, note: `The file could not be saved: ${err instanceof Error ? err.message : String(err)}` };
    }
  };
  const finish = async (res: BuildResult, saveTo?: string) => {
    if (!res.ok) return text(formatResult(res), true);
    const unkept = !saveTo && media && mediaIds(res.graph, registry).size ? '\n\nThe media is not in the link: give save_to ending in .rsmps.zip to keep it.' : '';
    if (!saveTo) return text(formatResult(res) + unkept);
    const s = await save(res, saveTo);
    if (!s.saved && !res.link) return text(`NOT BUILT. It is too long for a link and ${s.note}`, true);
    // the file holds the whole graph: the long spec is left out of the answer
    return text(`${formatResult(res, { spec: !s.saved })}\n\n${s.note}`);
  };
  /** A finished build with its media: `have` is the graph that holds the files of each node, `add` the call's own `media`. */
  const withMedia = (res: BuildResult, have: GraphDoc | undefined, add: Record<string, string[]> | undefined, saveTo: string | undefined): BuildResult => {
    // nothing to add and nothing to pack: the graph stays as built
    if (!res.ok || (!have && !add && !isZipName(saveTo))) return res;
    try {
      // a path written into a setting by hand is not a file this server may read
      const trusted = have ? mediaIds(have, registry) : new Set<string>();
      let graph = keepMedia(res.graph, registry, (id) => (trusted.has(id) ? id : null));
      if (have) {
        const old = new Map(have.nodes.map((n) => [n.id, n]));
        graph = {
          ...graph,
          ...(have.media ? { media: have.media } : {}),
          nodes: graph.nodes.map((n) => {
            const was = old.get(n.id);
            if (!was || was.type !== n.type) return n;
            const def = registry.get(n.type);
            const kept = Object.entries(was.params).filter(([k, v]) => def?.params[k]?.type === 'assets' && Array.isArray(v) && v.length);
            return { ...n, ...(was.bypass ? { bypass: true } : {}), params: { ...n.params, ...Object.fromEntries(kept) } };
          }),
        };
      }
      if (add && media) graph = media.assign(graph, add);
      const filled = new Set(graph.nodes.filter((n) => mediaIds({ ...graph, nodes: [n], media: undefined }, registry).size).map((n) => n.id));
      return { ...res, graph, media_to_drop: res.media_to_drop.filter((m) => !filled.has(m.node)) };
    } catch (err) {
      return { ok: false, errors: [err instanceof Error ? err.message : String(err)], warnings: res.warnings };
    }
  };
  /** With save_to the file is what counts: a graph too long for a link is still made. */
  const toFile = (a: unknown) => ({ linkOptional: !!files && typeof (a as { save_to?: unknown }).save_to === 'string' });
  const image = (png: Uint8Array) => ({ type: 'image' as const, data: Buffer.from(png).toString('base64'), mimeType: 'image/png' });
  const saveTo = { save_to: z.string().optional().describe(`Also write a .rsmps.json file to this path: ${files?.saveHint ?? 'a path on this computer'} (only when the server runs on the same computer).${media ? ' A path ending in .rsmps.zip keeps the media in the file.' : ''}`) };

  server.registerTool(
    'find_nodes',
    {
      description: 'Search the effects (node types) by what they do. Returns the 15 best matches with their type, title, category and a one-line description.',
      inputSchema: { query: z.string().describe('Words, e.g. "glow", "pixelate", "film grain"'), category: z.string().optional().describe('Only this category, e.g. "filter", "stylize", "color"') },
    },
    async (a) => asTool(findNodes(ctx, a)),
  );
  server.registerTool(
    'describe_node',
    {
      description: 'Everything needed to use one node type: inputs and outputs with their socket types, settings with type, default, range or options, and the "how to use" text.',
      inputSchema: { type: z.string().describe('Node type, e.g. "blur"') },
    },
    async (a) => asTool(describeNode(ctx, a)),
  );
  server.registerTool(
    'list_presets',
    {
      description: 'Ready-made node setups, such as 46 materials (oak, brick, leather, rusted metal, wet asphalt, glass...) with their few settings. Use one as a node of type "preset:<id>".',
      inputSchema: { kind: z.string().optional().describe('What it makes: "material"'), search: z.string().optional().describe('Words, e.g. "wood", "wet road"') },
    },
    async (a) => text(listPresetsText(ctx, a)),
  );
  server.registerTool(
    'handbook',
    {
      description:
        'The node handbook: one page per node (what it does, how to use it, every setting in plain words with default and range, wires in and out, what to connect next, a template that shows it) and per wire type (picture, mask, number, sound...). Give a node type such as "blur" or a wire type such as "image" as page, or "recipe" for the 3D shape language, or "scene" for the make_scene request. With only a query it lists matching pages; with nothing it returns the index.',
      inputSchema: { page: z.string().optional().describe('Node type ("blur"), wire type ("image"), "recipe", "scene", "wires" or "index"'), query: z.string().optional().describe('Words to search the handbook for') },
    },
    async (a) => {
      const r = handbookTool(ctx, a);
      return 'error' in r ? text(r.error, true) : text(r.text);
    },
  );
  server.registerTool(
    'check_model',
    {
      description: CHECK_MODEL_DESCRIPTION,
      inputSchema: {
        parts: z.record(z.string(), z.string()).describe('{ name: recipe text }'),
        gaps: z.array(z.array(z.string())).optional().describe('[["a","b"], ...]'),
        preview: z.enum(['none', 'iso', 'four']).optional(),
        size: z.number().optional().describe('Pixels per view, default 256'),
      },
    },
    async (a) => {
      const r = await checkModelTool(a);
      const out = text(r.text, !r.ok);
      return r.png ? { ...out, content: [...out.content, { type: 'image' as const, data: Buffer.from(r.png).toString('base64'), mimeType: 'image/png' }] } : out;
    },
  );
  const pathWords = media ? 'a .rsmps.json or .rsmps.zip file' : 'a .rsmps.json file';
  const jobs = picture ? opts.jobs : undefined;
  const clips = !!jobs?.clips;
  /** A raytraced picture with hardly any samples is named as such, and the way to a clean one. */
  const few = (s: { done: number } | undefined) =>
    s && s.done < 8 ? `! ${s.done ? `only ${s.done} raytraced samples: grainy and soft` : 'not raytraced: this is the normal view'}.${jobs ? ' For a finished one ask with "picture": "best" (it takes its time).' : ''}` : '';
  const jobSaid = (r: JobReply, before = '') => ({
    content: [{ type: 'text' as const, text: [before, r.text].filter(Boolean).join('\n\n') }, ...(r.png ? [image(r.png)] : [])],
    ...(r.error ? { isError: true } : {}),
  });
  const clipShape = z
    .union([z.boolean(), z.object({ seconds: z.number().optional(), fps: z.number().optional(), size: z.number().optional().describe('Longest side, default 640'), raytraced: z.boolean().optional() })])
    .optional()
    .describe('Render the clip to an mp4 (beside save_to) in the background, with a sheet of 8 stills');
  /** Starts a "best" picture or a clip and answers at once, with the normal view so far. */
  const background = async (out: string, graph: GraphDoc, ask: { clip?: boolean | ClipOptions; time?: number; size?: number; path?: string }) => {
    const clip = ask.clip ? (ask.clip === true ? {} : ask.clip) : undefined;
    const started = jobs!.start({ graph, clip, time: ask.time, size: ask.size, ...(files ? { save: { files, path: ask.path } } : {}) });
    let first: Uint8Array | undefined;
    try {
      if ('id' in started) first = (await picture!(withRaytraced(graph, false), { times: [ask.time ?? 0], quality: 'quick', size: Math.min(1600, ask.size ?? 768), byMs: 20_000 })).png;
    } catch {
      /* the job says what is wrong */
    }
    const said = 'error' in started ? started.error : `Job ${started.id} is rendering ${clip ? 'the clip' : 'the best picture (raytraced, up to 256 samples or 10 minutes)'} in the background. Below is the normal view. Ask render_picture {"job": ${started.id}} for the result; it waits up to 50 s.`;
    return { content: [{ type: 'text' as const, text: [out, said].filter(Boolean).join('\n\n') }, ...(first ? [image(first)] : [])], ...('error' in started ? { isError: true } : {}) };
  };
  /** The picture of a graph as content after `out`; a failure is said in words. */
  const shown = async (out: string, graph: GraphDoc, o: { times?: number[]; quality: 'quick' | 'good'; size?: number; limitMs?: number }) => {
    try {
      const p = await picture!(graph, { times: o.times, quality: o.quality, size: Math.min(1600, Math.max(64, o.size ?? 768)), stepDown: true, ...(o.limitMs ? { limitMs: o.limitMs } : {}) });
      if (p.tone) out += `\n\n${p.tone}`;
      for (const line of whiteParts(graph, p.tone)) out += `\n${line}`;
      if (p.warnings.length) out += `\n\nRender notes: ${p.warnings.join('; ')}`;
      if (few(p.samples)) out += `\n\n${few(p.samples)}`;
      return { content: [{ type: 'text' as const, text: out }, image(p.png)] };
    } catch (err) {
      return text(`${out}\n\n${err instanceof Error ? err.message : String(err)}`);
    }
  };
  const mediaShape = z
    .record(z.string(), z.array(z.string()))
    .optional()
    .describe('Your own files from this computer for media slots: { node_id: ["/path/a.jpg", ...] } (a folder also works; a Project List gets them added to its pictures). Kept only in a .rsmps.zip.');
  const mediaInput = (media ? { media: mediaShape } : {}) as { media: typeof mediaShape };
  /**
   * A graph from a .rsmps.zip, a file, link, text or spec. It names no media but what a .rsmps.zip brought with it, unless `asIs`:
   * only for a graph whose files are neither read nor packed.
   */
  const load = async (input: unknown, asIs = false): Promise<{ graph: GraphDoc; path?: string; zip?: boolean; note: string } | { error: string }> => {
    if (files && isZipName(input)) {
      if (!media) return { error: 'This server does not open .rsmps.zip files.' };
      try {
        const r = await media.open(input.trim());
        return { graph: r.graph, path: r.path, zip: true, note: r.missing ? `${r.missing} media file(s) of the project are not in the .rsmps.zip.` : '' };
      } catch (err) {
        return { error: err instanceof Error ? err.message : String(err) };
      }
    }
    const f = await fileInput(input, files);
    if ('error' in f) return f;
    try {
      const graph = f.path ? (await import('../cli/prepare')).parseGraph(JSON.parse(String(f.text))) : graphToDraw(ctx, f.text);
      if ('error' in graph) return graph;
      return { graph: asIs ? graph : keepMedia(graph, ctx.registry, () => null), path: f.path, note: '' };
    } catch (err) {
      return { error: err instanceof Error ? err.message : String(err) };
    }
  };
  /** A graph to draw or export, with `add` put into its nodes. Nothing in it loads from the internet. */
  const drawable = async (input: unknown, add: Record<string, string[]> | undefined) => {
    const f = await load(input);
    if ('error' in f) return f;
    // nobody confirmed the addresses in this graph: nodes that would load from the internet stay off, as when a file is opened in the app
    const { graph: asIs, held } = holdRemoteNodes(f.graph, ctx.registry);
    return { graph: add && media ? media.assign(asIs, add) : asIs, held, path: f.path };
  };
  const any = z.record(z.string(), z.unknown());
  const triple = z.array(z.number()).optional();
  server.registerTool(
    'make_scene',
    {
      description: MAKE_SCENE_DESCRIPTION,
      inputSchema: {
        name: z.string().optional(),
        unit: z.enum(['mm', 'cm', 'm', 'in', 'ft']).optional().describe('What your numbers are, for real-speed paths'),
        parts: z.record(z.string(), any.nullable()).optional().describe('{ part_name: { recipe|node|terrain|parts|use, look, at, turn, size, copies, path, on, floats, springs, center, hide } }; 400 parts at most'),
        lights: z.record(z.string(), any.nullable()).nullable().optional().describe('{ name: { kind, at, center, aim, color, brightness, reach, cone, in } }; 24 at most'),
        camera: any.nullable().optional().describe('{ from, to, lens, move, push, follow, focus, blur, fstop }'),
        cameras: any.nullable().optional().describe('Several cameras: { name: { from, to, lens, move, push, follow } }'),
        cuts: z.array(z.unknown()).nullable().optional().describe('[[seconds, camera name], ...]'),
        sun: any.nullable().optional(),
        ambient: z.union([z.number(), any]).nullable().optional(),
        sky: z.union([z.string(), any]).nullable().optional().describe('studio, sunset, night, ..., none, or { sky, brightness, turn } or { clouds, cover, wind }'),
        backdrop: z.union([z.string(), z.array(z.string()), any]).nullable().optional(),
        sea: any.nullable().optional(),
        haze: z.union([z.number(), any]).nullable().optional(),
        weather: z.union([z.literal('rain'), z.literal('snow'), any]).nullable().optional(),
        finish: any.nullable().optional(),
        style: z.union([z.string(), any]).nullable().optional().describe('"psx", or { look: "psx", lines, bits, dither, wobble, warp, grain }'),
        water: z.enum(['rain', 'pour']).nullable().optional().describe('Liquid falling on it'),
        jelly: z.boolean().nullable().optional().describe('Soft body: drops and wobbles'),
        view: z.enum(['front', 'threeQuarter', 'side', 'top']).optional(),
        light: z.string().optional().describe('Sky name (old word for sky)'),
        raytraced: z.boolean().optional(),
        seconds: z.number().optional(),
        fps: z.number().optional(),
        size: z.string().optional().describe('Canvas "1280x800"'),
        nodes: z.array(any).optional().describe('Extra RSMPS nodes, to wire maps into looks'),
        wires: z.array(z.string()).optional(),
        change: z.string().optional().describe('"last" or a saved scene path: send only what differs (request up to 512 KB)'),
        separate: z.boolean().optional().describe('Every part stays its own node with its name (for saving as .glb)'),
        times: triple.describe('Seconds to draw, up to 4'),
        ...(picture ? { picture: z.enum(jobs ? ['none', 'quick', 'good', 'best'] : ['none', 'quick', 'good']).optional().describe(`default quick${jobs ? '; best = raytraced in the background, returns a job' : ''}`), picture_size: z.number().optional().describe('Longest side, default 768, up to 1600') } : {}),
        ...(clips ? { clip: clipShape } : {}),
        ...saveTo,
      },
    },
    async ({ clip, ...a }: Record<string, unknown>) => {
      const asked = performance.now();
      const best = a.picture === 'best';
      if (best) delete a.picture;
      const r = await makeScene(ctx, a as unknown as SceneInput, { measure: picture?.measure, remember: !!local, saves: !!files && typeof a.save_to === 'string', ...(files ? { read: async (path: string) => (await files.readText(path, MAX_GRAPH_FILE)).text } : {}) });
      if (!r.ok) return text(`NOT MADE:\n${r.errors.join('\n')}`, true);
      let out = r.text;
      let saved: string | undefined;
      if (typeof a.save_to === 'string') {
        const s = await save(r.build, a.save_to);
        saved = s.path;
        out += `\n\n${s.note}`;
        if (files && saved) {
          await files.write(`${stemOf(saved)}.scene.json`, '.scene.json', JSON.stringify(r.request)).then(
            (path) => (out += `\nThe request is beside it: ${path}`),
            () => undefined,
          );
        }
      }
      // a graph too long for a link is only worth anything as the file
      if (!saved && r.noLink) return text(`NOT MADE:\n${out}`, true);
      if (r.noLink) out += `\n${r.noLink}`;
      else if (!saved && r.linkText) out = `${r.linkText}\n${out}`;
      if (jobs && (best || clip)) {
        // only a clip is saved from here; a finished picture is saved with render_picture
        const path = clip && saved ? stemOf(saved) : undefined;
        return background(out, r.build.graph, { clip: clip as boolean | ClipOptions | undefined, time: r.time, size: a.picture_size as number | undefined, path });
      }
      if (!picture || a.picture === 'none') return text(out);
      // building the scene counts into the caller's wait: the picture gets what is left of it
      const limitMs = Math.max(30_000, TIME_LIMIT_MS - (performance.now() - asked));
      return shown(out, r.build.graph, { times: r.times ?? [r.time], quality: a.picture === 'good' ? 'good' : 'quick', size: a.picture_size as number | undefined, limitMs });
    },
  );
  if (picture) {
    server.registerTool(
      'render_picture',
      {
        description: `Render a graph on this computer and see it: returns a PNG. Give a link, file text${files ? `, spec or a path to ${pathWords}` : ' or spec'}.`,
        inputSchema: {
          graph: jobs ? graphInput.optional() : graphInput,
          time: z.union([z.number(), z.array(z.number()).max(4)]).optional().describe('Seconds; up to 4 are joined side by side'),
          size: z.number().optional().describe(`Longest side in pixels, default 512${files ? " (with save_to: the project's own size, up to 4096)" : ''}`),
          quality: z.enum(['quick', 'good']).optional(),
          ...mediaInput,
          raytraced: z.boolean().optional().describe('Draw its 3D scenes raytraced, or not; default: as the graph says'),
          ...(jobs
            ? {
                picture: z.enum(['best']).optional().describe('Raytraced to the end (256 samples, 10 minutes at most) in the background: returns a job id at once'),
                ...(clips ? { clip: clipShape } : {}),
                job: z.number().optional().describe('The id of a background picture or clip: waits up to 50 s, returns what there is'),
                stop: z.boolean().optional().describe('With job: end it'),
              }
            : {}),
          ...(files ? { save_to: z.string().optional().describe(`Also save it, to ${files.saveHint}: the picture as .png (with "best" when it is finished)${clips ? ', or with clip the mp4' : ''}`) } : {}),
        },
      },
      async (a) => {
        const more = a as { picture?: string; clip?: boolean | ClipOptions; save_to?: string; job?: number; stop?: boolean };
        if (jobs && more.job !== undefined) return jobSaid(more.stop ? await jobs.stop(more.job) : await jobs.status(more.job));
        if (a.graph === undefined) return text('Give "graph" (or "job").', true);
        try {
          const f = await drawable(a.graph, (a as { media?: Record<string, string[]> }).media);
          if ('error' in f) return text(f.error, true);
          const { graph: asIs, held } = f;
          const safe = a.raytraced === undefined ? asIs : withRaytraced(asIs, a.raytraced);
          const flat = a.raytraced && !safe.nodes.some((n) => n.type === 'scene-3d') ? 'raytraced changes nothing here: the graph has no 3D scene (scene-3d)' : '';
          if (jobs && (more.picture === 'best' || more.clip)) {
            const path = more.clip ? (more.save_to ?? f.path) : more.save_to;
            return background(flat, safe, { clip: more.clip && a.raytraced !== undefined ? { raytraced: a.raytraced, ...(more.clip === true ? {} : more.clip) } : more.clip, time: [a.time ?? 0].flat()[0], size: a.size, path });
          }
          const saving = files && more.save_to !== undefined ? more.save_to : undefined;
          const size = a.size ?? (saving === undefined ? undefined : Math.min(MAX_SAVED_SIZE, Math.max(safe.project.width, safe.project.height)));
          const p = await picture(safe, { times: a.time === undefined ? undefined : [a.time].flat(), size, quality: a.quality, stepDown: true, ...(saving === undefined ? {} : { maxSize: MAX_SAVED_SIZE, preview: true }) });
          let kept = '';
          if (files && saving !== undefined) {
            kept = await files.write(saving, '.png', p.png).then(
              (path) => `Saved ${path}`,
              (err: unknown) => `Not saved: ${err instanceof Error ? err.message : String(err)}`,
            );
          }
          const notes = [...p.warnings, ...(flat ? [flat] : []), ...(held.length ? [`switched off for this picture because they load from the internet: ${describeHeld(held)}`] : [])];
          const said = [kept, p.tone, notes.length ? `Render notes: ${notes.join('; ')}` : '', few(p.samples)].filter(Boolean).join('\n');
          return { content: [...(said ? [{ type: 'text' as const, text: said }] : []), image(p.preview ?? p.png)] };
        } catch (err) {
          return text(err instanceof Error ? err.message : String(err), true);
        }
      },
    );
  }
  if (website) {
    /** Folders this server wrote a website into: only these may be written again. */
    const mine = new Set<string>();
    server.registerTool(
      'export_website',
      {
        description: EXPORT_DESCRIPTION,
        inputSchema: { graph: graphInput, folder: z.string().describe('A new or empty folder on this computer'), ...mediaInput },
      },
      async (a) => {
        const work = await mkdtemp(join(tmpdir(), 'rsmps-site-'));
        try {
          const f = await drawable(a.graph, (a as { media?: Record<string, string[]> }).media);
          if ('error' in f) return text(f.error, true);
          if (!f.graph.nodes.some((n) => n.type === 'page' && n.params.layout === 'live')) return text('NOT EXPORTED: the graph has no Page node with Layout "live". Add a Page node, set its layout to "live" and wire the moving picture into its media1.', true);
          const folder = resolve(a.folder);
          const there = await readdir(folder).catch(() => [] as string[]);
          if (there.length && !mine.has(folder)) return text(`NOT EXPORTED: ${folder} is not empty. Give a new or empty folder.`, true);
          const project = join(work, 'site.rsmps.json');
          await writeFile(project, JSON.stringify(f.graph));
          mine.add(folder);
          const log = await website.exportSite(project, folder);
          const notes = f.held.length ? `\nSwitched off because they load from the internet: ${describeHeld(f.held)}` : '';
          return text(`Exported to ${folder}. Put the whole folder on a web host (it does not run from a file:// address).\n${log}${notes}`);
        } catch (err) {
          return text(`NOT EXPORTED: ${err instanceof Error ? err.message : String(err)}`, true);
        } finally {
          await rm(work, { recursive: true, force: true });
        }
      },
    );
    server.registerTool(
      'screenshot_website',
      {
        description: SHOT_DESCRIPTION,
        inputSchema: {
          folder: z.string().describe('A folder made by export_website'),
          size: z.string().regex(/^\d{2,4}x\d{2,4}$/).optional().describe('Window "width x height" in pixels, default "1440x900"'),
          position: z.union([z.number().min(0), z.array(z.number().min(0)).max(4)]).optional().describe('Scroll position in sections, default 0.47; up to 4'),
          page: z.string().regex(/^#?[A-Za-z0-9_-]{1,80}$/).optional().describe('A page of the site by its address: "index", "about" or a project\'s name in small letters with dashes'),
        },
      },
      async (a) => {
        const folder = resolve(a.folder);
        if (!(await stat(join(folder, 'index.html')).catch(() => null))) return text(`There is no index.html in ${folder}. Use export_website first.`, true);
        try {
          const positions = [a.position ?? 0.47].flat();
          const r = await website.shoot(folder, { size: a.size ?? '1440x900', positions, ...(a.page ? { page: a.page.replace(/^#/, '') } : {}) });
          return { content: [{ type: 'text' as const, text: r.log }, ...r.pngs.map(image)] };
        } catch (err) {
          return text(err instanceof Error ? err.message : String(err), true);
        }
      },
    );
  }
  server.registerTool('list_looks', { description: 'The ready-made looks (templates): id, title, group, what media each needs, and a description.', inputSchema: {} }, async () => json(listLooks(ctx)));
  server.registerTool(
    'get_look',
    { description: 'One ready-made look as a spec ({nodes, wires}), to start from and change.', inputSchema: { id: z.string().describe('Look id from list_looks') } },
    async (a) => asTool(getLook(ctx, a)),
  );
  server.registerTool(
    'build_graph',
    {
      description:
        'Check a graph and, if it is fine, return a link that opens it in the RSMPS app. All problems are reported at once and no link is made until there are none. Returns the link, what each node does, which media the person must add, warnings and the spec.',
      inputSchema: { name: z.string().optional().describe('Name of the look'), kind: kindShape, project: projectShape, nodes: z.array(nodeShape), wires: wiresShape, ...mediaInput, ...saveTo },
    },
    async (a) => {
      const more = a as { save_to?: string; media?: Record<string, string[]> };
      return finish(withMedia(buildGraph(ctx, a, undefined, toFile(a)), undefined, more.media, more.save_to), more.save_to);
    },
  );
  server.registerTool(
    'edit_graph',
    {
      description: `Change an existing graph and get a new link. Give the graph (link, payload, file text or spec${files ? `, or a path to ${pathWords}` : ''}) and the changes. Wires of a removed node are removed with it.`,
      inputSchema: {
        graph: graphInput,
        changes: z.object({
          add_nodes: z.array(nodeShape).optional(),
          remove_nodes: z.array(z.string()).optional().describe('Node ids'),
          set_params: z.record(z.string(), z.record(z.string(), z.unknown())).optional().describe('{ node_id: { setting: value } }; a value of null puts the setting back to its default'),
          set_label: z.record(z.string(), z.string()).optional(),
          add_wires: z.array(z.string()).optional(),
          remove_wires: z.array(z.string()).optional(),
          name: z.string().optional(),
          kind: kindShape,
          project: projectShape,
        }),
        ...mediaInput,
        ...(picture ? { picture: z.enum(['none', 'quick', 'good']).optional().describe('Also draw it, default none'), times: z.array(z.number()).optional().describe('Seconds, up to 4') } : {}),
        ...saveTo,
      },
    },
    async (a) => {
      let graph: unknown;
      /** A .rsmps.zip: its media goes through the change. */
      let have: GraphDoc | undefined;
      let note = '';
      if (isZipName(a.graph) && files) {
        const f = await load(a.graph);
        if ('error' in f) return text(f.error, true);
        const spec = graphToSpec(f.graph, registry);
        // the nodes under the names the spec (and so the changes) gives them
        const ids = new Map(f.graph.nodes.map((n, i) => [n.id, spec.nodes[i].id]));
        have = { ...f.graph, nodes: f.graph.nodes.map((n) => ({ ...n, id: ids.get(n.id)! })) };
        graph = spec;
        note = f.note;
      } else {
        const f = await fileInput(a.graph, files);
        if ('error' in f) return text(f.error, true);
        graph = f.text;
      }
      const more = a as { save_to?: string; media?: Record<string, string[]>; picture?: string; times?: number[] };
      const res = withMedia(editGraph(ctx, { graph, changes: a.changes as never }, toFile(a)), have, more.media, more.save_to);
      const said = await finish(res, more.save_to);
      if (note) said.content[0].text += `\n\n${note}`;
      if (!picture || !res.ok || !more.picture || more.picture === 'none') return said;
      // as for render_picture: nothing in the graph is loaded from the internet
      const { graph: safe } = holdRemoteNodes(res.graph, ctx.registry);
      return shown(said.content[0].text, safe, { times: more.times, quality: more.picture === 'good' ? 'good' : 'quick' });
    },
  );
  const projectFields = `title, line (under the title), text, links [{label, link}], video, tags, color "#rrggbb", subject (where the main person is in the pictures: [x, y] from 0 to 1 for all, or a list with null = unset)${media ? ', pictures (file paths on this computer; replaces the pictures)' : ''}`;
  server.registerTool(
    'edit_projects',
    {
      description: `Change single projects of a website (its Project List) without sending the whole list. Fields: ${projectFields}. Projects are named by title or number from 1. A Page with projects in its Sections block gets a Project List made for it.`,
      inputSchema: {
        graph: graphInput,
        list: z.string().optional().describe('Id of the Project List, only when there are several'),
        change: z.record(z.string(), z.record(z.string(), z.unknown())).optional().describe('{ "<title or number>": { fields } }'),
        add: z.array(z.record(z.string(), z.unknown())).optional().describe('New projects: fields, and "at" (number from 1; default the end)'),
        remove: z.array(z.union([z.string(), z.number()])).optional().describe('Titles or numbers'),
        order: z.array(z.union([z.string(), z.number()])).optional().describe('Titles or numbers in the new order, applied last; the ones left out follow'),
        ...mediaInput,
        ...saveTo,
      },
    },
    async (a) => {
      const more = a as { save_to?: string; media?: Record<string, string[]> };
      const f = await load(a.graph, !isZipName(more.save_to));
      if ('error' in f) return text(f.error, true);
      const edited = editProjects(f.graph, registry, a, media ? (paths) => media.files(paths, 'image-video') : undefined);
      if (!edited.ok) return text(`NOT CHANGED. ${edited.errors.length} problem${edited.errors.length === 1 ? '' : 's'} to fix:\n${edited.errors.map((e, i) => `${i + 1}. ${e}`).join('\n')}`, true);
      let graph = edited.graph;
      try {
        if (more.media && media) graph = media.assign(graph, more.media);
      } catch (err) {
        return text(`NOT CHANGED: ${err instanceof Error ? err.message : String(err)}`, true);
      }
      const checked = compile(ctx, graphToSpec(graph, registry), undefined, toFile(a));
      // the graph as it was, changed: its layout, groups and media stay
      const res: BuildResult = checked.ok ? { ...checked, graph, media_to_drop: checked.media_to_drop.filter((m) => !mediaIds({ ...graph, nodes: graph.nodes.filter((n) => n.id === m.node), media: undefined }, registry).size) } : checked;
      const said = await finish(res, more.save_to);
      const head = [...edited.changes, f.note, 'Projects:', ...edited.titles].filter(Boolean).join('\n');
      said.content[0].text = res.ok ? `${head}\n\n${said.content[0].text}` : said.content[0].text;
      return said;
    },
  );
  server.registerTool(
    'check_graph',
    { description: `Check a graph (link, payload, file text or spec${files ? `, or a path to ${pathWords}` : ''}) and say what each node does and what is missing. Changes nothing.`, inputSchema: { graph: graphInput } },
    async (a) => {
      let graph: unknown;
      let have: GraphDoc | undefined;
      if (isZipName(a.graph) && files) {
        const f = await load(a.graph);
        if ('error' in f) return text(f.error, true);
        have = f.graph;
        graph = graphToSpec(f.graph, registry);
      } else {
        const f = await fileInput(a.graph, files);
        if ('error' in f) return text(f.error, true);
        graph = f.text;
      }
      let r = checkGraph(ctx, { graph });
      // (the spec renames app-made ids: match by place)
      if (r.ok && have) {
        const full = new Set(have.nodes.flatMap((n, i) => (mediaIds({ ...have!, nodes: [n], media: undefined }, registry).size ? [(graph as { nodes: { id: string }[] }).nodes[i].id] : [])));
        r = { ...r, media_to_drop: r.media_to_drop.filter((m) => !full.has(m.node)) };
      }
      const inside = have && mediaIds(have, registry).size;
      return r.ok ? text(formatResult(r) + (inside ? `\n\nMedia kept in the file: ${inside}.` : '')) : text(formatResult(r), true);
    },
  );
  return server;
}

export async function startStdio(opts: ServerOptions): Promise<void> {
  // imported here: ffmpeg and sharp are only for this way of running the server
  const jobs = opts.picture && opts.local ? createJobs(opts.picture, (await import('./clip-node')).createClipMaker(opts.picture)) : undefined;
  // a job ends with the server: nothing is left rendering when the client has gone
  if (jobs) process.stdin.once('end', () => void jobs.close().then(() => process.exit(0)));
  const server = createMcpServer(createRegistry(), { ...opts, jobs });
  await server.connect(new StdioServerTransport());
  console.error(`rsmps MCP server running on stdio (links open ${opts.appUrl})`);
}

const MAX_BODY = 4 * 1024 * 1024;

function readBody(req: IncomingMessage): Promise<unknown> {
  return new Promise((resolveBody, reject) => {
    let size = 0;
    const chunks: Buffer[] = [];
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) {
        reject(new Error('Request too large'));
        req.destroy();
      } else chunks.push(c);
    });
    req.on('end', () => {
      try {
        resolveBody(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Body is not valid JSON'));
      }
    });
    req.on('error', reject);
  });
}

function reply(res: ServerResponse, status: number, message: string): void {
  res.writeHead(status, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', error: { code: -32000, message }, id: null }));
}

/** Stateless Streamable HTTP: a fresh server and transport per request, nothing kept between requests. POST /mcp. */
export async function startHttp(
  port: number,
  opts: ServerOptions,
  host = '127.0.0.1',
  /** Return a reason to refuse a request with 403 (the desktop app checks Host and Origin here), or null to let it through. */
  filter?: (req: IncomingMessage) => string | null,
  quiet = false,
): Promise<import('node:http').Server> {
  const registry = createRegistry();
  const http = createServer((req, res) => {
    void (async () => {
      const refused = filter?.(req);
      if (refused) return reply(res, 403, refused);
      const path = (req.url ?? '/').split('?')[0];
      if (path !== '/mcp' && path !== '/') return reply(res, 404, 'Use POST /mcp');
      if (req.method !== 'POST') return reply(res, 405, 'Method not allowed: this server is stateless, use POST');
      try {
        const body = await readBody(req);
        const server = createMcpServer(registry, opts);
        const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
        res.on('close', () => {
          void transport.close();
          void server.close();
        });
        await server.connect(transport);
        await transport.handleRequest(req, res, body);
      } catch (err) {
        if (!res.headersSent) reply(res, 400, err instanceof Error ? err.message : String(err));
      }
    })();
  });
  await new Promise<void>((ok, fail) => {
    http.once('error', fail);
    http.listen(port, host, () => ok());
  });
  if (!quiet) console.error(`rsmps MCP server running at http://${host}:${port}/mcp (links open ${opts.appUrl})`);
  return http;
}

export { DEFAULT_APP_URL };
