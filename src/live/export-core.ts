/**
 * Writes a live web page from a graph: the one place for it, used by the app (io/site/live-export-app.ts) and by
 * scripts/live-export. Traces the shaders the picture uses, bakes the branches that cannot run on a page, packs the media and
 * writes the HTML, CSS and shaders. What differs between the two (files, codecs, the program files) comes in as `ExportEnv`.
 */
import { forgetKept } from '../engine/lib/fall/gpu';
import { restingInput } from './host';
import './gpu-constants';
import { setLivePage } from '../engine/lib/device-class';
import { Engine } from '../engine/engine';
import type { Registry } from '../engine/define';
import { Gpu } from '../engine/gpu/gpu';
import { stableStringify } from '../engine/lib/stable-json';
import { upstream } from '../engine/graph';
import { groupData, GROUP_TYPE } from '../engine/group';
import type { AssetInfo, GraphDoc, Host, ImageValue, NodeInstance } from '../engine/types';
import { inlineGraph } from '../engine/lib/part-inline';
import { assetIdsOf } from '../io/asset-ids';
import { buildSite, type Site, type SiteSource } from '../io/site/model';
import { LIVE_FRAME_CSS, liveCss, liveDocument, sectionsOf, stillHtml, stillPreload, titleFontIds, type FontFile } from '../io/site/live-page';
import { escapeHtml, type PageMedia } from '../io/site/html';
import { packMedia, type MediaEntry } from './media';
import type { LiveData } from './runtime';
import { START_POSITION } from './input';
import { depthSource, emptiestPlace } from './caption-place';
import { mediaLists, roomAssets } from './media-plan';
import { traceShaders, type TraceProblem } from './trace';
import { isItalic } from '../io/font-style';
import { packBook } from './shader-book';
import { STILLS_HEAD, stillsOrder, type StillSet } from './stills';
import type { Translator } from './translate';

/** Node types that read what the visitor does: what they feed cannot be baked. */
const PAGE_READERS = new Set(['page-input', 'pointer-trail']);
const SMALL_BUDGET = 60_000;
const LARGE_SIDE = 2048;
const MEDIUM_SIDE = 480;
const STILL_SIDE = 1280;
/** The first picture, one wide and one upright: at most this long, and packed harder until it fits. */
const FIRST_SIDE = 1280;
const FIRST_BUDGET = 45_000;
/** The longest side of the stills of the sections. */
const STILL_LONG = { wide: 1280, tall: 1100 };
/** Upright, a phone's shape (390 x 844 points, one and a half texels each). */
const TALL = { width: 586, height: 1266 };
/** The longest side of a picture's colours that travel inside the page (a few hundred bytes). */
const TINT_SIDE = 12;
const MEDIA_PICKERS = new Set(['media-pick', 'media-in']);

export interface Baked {
  kind: 'image' | 'video';
  data: Uint8Array;
  ext: string;
  width: number;
  height: number;
  duration: number;
  fps: number;
}

export interface ProgramFiles {
  /** Path in the zip to contents. */
  files: Record<string, Uint8Array | string>;
  src: string;
  module: boolean;
  preload?: string[];
}

export interface ExportEnv {
  registry: Registry;
  /** The device the trace and the still run on. */
  device: GPUDevice;
  translate: Translator;
  /** Make the host for this graph (trace and still), given the ids of the media it names. */
  host(mediaIds: readonly string[]): Promise<Host>;
  info(id: string): AssetInfo | null;
  bytes(id: string): Promise<Uint8Array>;
  /** A picture asset as webp, long side at most `side`. */
  picture(id: string, side: number, quality: number): Promise<{ data: Uint8Array; width: number; height: number }>;
  /** Straight-alpha RGBA as webp, made smaller when its long side is over `side`. */
  encode(rgba: Uint8ClampedArray, width: number, height: number, quality: number, side?: number): Promise<Uint8Array>;
  /** Render a branch to one picture or loop. `add` makes it an asset the host and `picture` know, under the id it returns. */
  bake(graph: GraphDoc, source: SiteSource, name: string): Promise<Baked>;
  addAsset(name: string, baked: Baked): Promise<string>;
  /** The page's program for these node types (the app's prebuilt pieces, or one bundled file). */
  program(types: readonly string[]): Promise<ProgramFiles>;
  /** For a host that cannot draw text at once: draw what was asked for and missed. True = draw the picture again. */
  textPending?(): Promise<boolean>;
  signal?: AbortSignal;
  progress?(label: string, fraction: number): void;
}

export interface ExportOptions {
  /** A Page node with a live layout: its words and first picture. Null: just the picture of `output`. */
  pageId: string | null;
  output?: { node: string; port?: string };
  autoFall?: number;
  sections?: number;
  /** Developer only (no Page node): HTML put over the picture as it is, without the security policy. */
  words?: string;
  title?: string;
}

export interface ExportedPage {
  files: Record<string, Uint8Array | string>;
  title: string;
  /** Branches that were turned into a still or a loop, in plain words. */
  baked: string[];
  notes: string[];
  modules: string[];
}

function join(parts: readonly Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const titleOf = (registry: Registry, n: NodeInstance) => n.label || registry.get(n.type)?.title || n.type;

/** Does this node, or anything feeding it, read the visitor? */
export function readsVisitor(graph: GraphDoc, id: string): boolean {
  const ids = upstream(graph, id);
  ids.add(id);
  const inside = (n: NodeInstance): boolean => PAGE_READERS.has(n.type) || (n.type === GROUP_TYPE && groupData(n).nodes.some(inside));
  return graph.nodes.some((n) => ids.has(n.id) && inside(n));
}

const onlyUpstream = (graph: GraphDoc, roots: readonly string[]): GraphDoc => {
  const keep = new Set<string>();
  for (const r of roots) {
    keep.add(r);
    for (const id of upstream(graph, r)) keep.add(id);
  }
  return { ...graph, nodes: graph.nodes.filter((n) => keep.has(n.id)), edges: graph.edges.filter((e) => keep.has(e.from.node) && keep.has(e.to.node)) };
};

/**
 * Which nodes to bake for these problems, or a plain refusal. A node can be baked when nothing feeding it reads the visitor and
 * only its pictures are used. Pure.
 */
export function bakeChoice(graph: GraphDoc, registry: Registry, problems: readonly TraceProblem[]): { id: string; port: string; title: string }[] {
  const out: { id: string; port: string; title: string }[] = [];
  const refused: string[] = [];
  for (const p of problems) {
    const nodes = graph.nodes.filter((n) => titleOf(registry, n) === p.node);
    if (!nodes.length) refused.push(`${p.node || 'The picture'}: ${p.reason}`);
    for (const n of nodes) {
      const used = [...new Set(graph.edges.filter((e) => e.from.node === n.id).map((e) => e.from.port))];
      const outputs = registry.get(n.type)?.outputs as Record<string, { type: string }> | undefined;
      if (readsVisitor(graph, n.id)) refused.push(`${p.node}: ${p.reason}. It follows the visitor, so it cannot be turned into a video either.`);
      else if (used.length !== 1 || outputs?.[used[0]]?.type !== 'image') refused.push(`${p.node}: ${p.reason}. It cannot be turned into a video (it does not feed exactly one picture wire).`);
      else if (!out.some((x) => x.id === n.id)) out.push({ id: n.id, port: used[0], title: p.node });
    }
  }
  if (refused.length) throw new Error(`This cannot run on a live page. ${[...new Set(refused)].join(' ')}`);
  return out;
}

/** The graph with `id` replaced by a Media Switcher holding its baked picture. */
export function replaceWithMedia(graph: GraphDoc, id: string, port: string, asset: string): GraphDoc {
  const nodes = graph.nodes.map((n): NodeInstance => (n.id === id ? { id, type: 'media-pick', x: n.x, y: n.y, params: { assets: [asset] }, ...(n.label ? { label: n.label } : {}) } : n));
  const edges = graph.edges.filter((e) => e.to.node !== id).map((e) => (e.from.node === id && e.from.port === port ? { ...e, from: { node: id, port: 'image' } } : e));
  return { ...graph, nodes, edges };
}

/** The graph without file paths, editor positions and anything else the page does not read. */
export function packedGraph(graph: GraphDoc, registry: Registry, ids: ReadonlyMap<string, string>): GraphDoc {
  const rename = (n: NodeInstance): NodeInstance => {
    const params = { ...n.params };
    for (const [key, p] of Object.entries(registry.get(n.type)?.params ?? {})) {
      const def = p as { type: string; default?: unknown; absent?: unknown };
      if (def.type === 'assets' && Array.isArray(params[key])) params[key] = (params[key] as string[]).map((f) => ids.get(f) ?? 'missing');
      // What is set as it would be anyway is not written. Numbers stay exact: a curve with steps read right on a step must not
      // slip to the one before. A setting whose absence means something else (`absent`) is always written.
      if (n.type !== GROUP_TYPE && def.absent === undefined && key in params && stableStringify(params[key]) === stableStringify(def.default)) delete params[key];
    }
    if (n.type === GROUP_TYPE) params.group = { ...(params.group as object), nodes: groupData(n).nodes.map(rename) };
    return { id: n.id, type: n.type, x: 0, y: 0, params, ...(n.bypass ? { bypass: true } : {}), ...(n.label ? { label: n.label } : {}) };
  };
  return { schema: 'rsmps/graph', version: 2, name: graph.name, project: graph.project, nodes: graph.nodes.map(rename), edges: graph.edges, frames: [] } as GraphDoc;
}

const dataUrl = (data: Uint8Array): string => {
  let s = '';
  for (let i = 0; i < data.length; i += 0x8000) s += String.fromCharCode(...data.subarray(i, i + 0x8000));
  return `data:image/webp;base64,${btoa(s)}`;
};

const extOf = (name: string): string => /\.([A-Za-z0-9]{1,5})$/.exec(name)?.[1].toLowerCase() ?? 'bin';
const FONT_FORMAT: Record<string, FontFile['format']> = { woff2: 'woff2', woff: 'woff', ttf: 'truetype', otf: 'opentype' };

/** One list of pictures cut into a part for each project: `counts[i]` of them for project i. */
export function splitCounts<T>(all: readonly T[], counts: readonly number[], projects: number): T[][] {
  let at = 0;
  return Array.from({ length: projects }, (_, i) => all.slice(at, (at += counts[i] ?? 0)));
}

export async function exportLive(env: ExportEnv, source: GraphDoc, opts: ExportOptions): Promise<ExportedPage> {
  const { registry } = env;
  // a Project List and unwired parts become settings: the exported page holds no list node, and only parts with wires of their own
  const project = inlineGraph(source, registry);
  const check = () => {
    if (env.signal?.aborted) throw new DOMException('Aborted', 'AbortError');
  };
  const say = (label: string, fraction: number) => env.progress?.(label, fraction);
  const notes: string[] = [];
  const baked: string[] = [];

  const site: Site | null = opts.pageId ? buildSite(project, opts.pageId) : null;
  const page = site?.pages[0];
  let output = opts.output;
  if (page) {
    const media = page.blocks.find((b) => b.type === 'media');
    if (media?.type !== 'media' || !media.source) throw new Error('Wire a picture into the first Picture block of the Page node: that is the live picture.');
    output = media.source;
    if (page.blocks.filter((b) => b.type === 'media').length > 1) notes.push('A live page draws only its first picture block; the others are left out.');
  }
  if (!output) throw new Error('There is no picture to show.');

  let graph = onlyUpstream(project, [output.node]);
  const pageInput = graph.nodes.find((n) => n.type === 'page-input');
  const projects = site ? sectionsOf(site) : [];
  const sections = Math.max(1, Math.round(opts.sections ?? Number(pageInput?.params.sections ?? (projects.length || registry.get('page-input')?.params.sections?.default) ?? 3)));
  if (projects.length && projects.length !== sections) notes.push(`Page Input has ${sections} sections but there are ${projects.length} projects. Set Sections to ${projects.length} so each part shows its own.`);

  // trace, and turn what cannot run into pictures, until the rest runs
  say('Looking at the shaders…', 0.05);
  let traced;
  let host: Host;
  for (let round = 0; ; round++) {
    check();
    host = await env.host([...assetIdsOf(graph, registry)]);
    traced = await traceShaders({ device: env.device, registry, host, graph, output: output.node, port: output.port, translate: env.translate, sections });
    if (!traced.problems.length) break;
    if (round >= 3) throw new Error(`This cannot run on a live page. ${traced.problems.map((p) => `${p.node || 'The picture'}: ${p.reason}`).join(' ')}`);
    for (const c of bakeChoice(graph, registry, traced.problems)) {
      if (!graph.nodes.some((n) => n.id === c.id)) continue; // already gone with a branch baked before it
      check();
      say(`Turning ${c.title} into a video…`, 0.15);
      const made = await env.bake(project, { node: c.id, port: c.port }, `baked-${baked.length + 1}`);
      const id = await env.addAsset(`baked-${baked.length + 1}.${made.ext}`, made);
      graph = onlyUpstream(replaceWithMedia(graph, c.id, c.port, id), [output.node === c.id ? c.id : output.node]);
      if (output.node === c.id) output = { node: c.id, port: 'image' };
      baked.push(`${c.title} (${made.kind === 'video' ? 'a looping video' : 'a still picture'})`);
    }
  }

  // the still shown first: the top of the page
  say('Drawing the first picture…', 0.45);
  const { width, height } = graph.project;
  // where the live page starts (input.ts), so the still is its first frame
  const autoFall = opts.autoFall ?? Number(graph.nodes.find((n) => n.type === 'page-input')?.params.autoFall ?? registry.get('page-input')?.params.autoFall?.default ?? 0);
  const moves = pageInput?.params.moves ?? 'fall';
  const restAt = Number(pageInput?.params.restAt ?? registry.get('page-input')?.params.restAt?.default ?? 0.5);
  // (a book starts shut: -1, one before its first section; a net starts with nothing open)
  const start = moves === 'roam' || moves === 'leaf' ? -1 : moves === 'step' ? restAt : autoFall > 0 && moves !== 'drive' ? START_POSITION : 0;
  const first: Record<string, unknown> = { ...restingInput(), present: 1, aspect: width / height, position: start, scroll: Math.max(0, start) / sections };
  host.signal = (node, name) => (node === 'page.input' && typeof first[name] === 'number' ? (first[name] as number) : 0);
  const gpu = new Gpu(env.device);
  const engine = new Engine(gpu, registry, host);
  const files: Record<string, Uint8Array | string> = {};
  /** Pictures a node asked for at once and did not get yet. */
  let missing: [string, number][] = [];
  const draw = async (g: GraphDoc, node: string, port: string | undefined, quality: number, fit?: { side: number; bytes: number }, seconds = 0) => {
    missing = [];
    let res = await engine.evaluate({ graph: g, node, port, seconds });
    for (let round = 0; round < 16; round++) {
      const text = await env.textPending?.();
      if (!text && !missing.length) break;
      await Promise.all(missing.splice(0).map(([id, side]) => host.assetFrame(id, seconds, side)));
      engine.clear();
      forgetKept(env.device);
      res = await engine.evaluate({ graph: g, node, port, seconds });
    }
    await gpu.checkErrors();
    if (res.errors.size) throw new Error(`The picture does not render: ${[...res.errors.values()].join('; ')}`);
    const image = res.value as ImageValue;
    const rgba = await gpu.read(image);
    let data = await env.encode(rgba, image.width, image.height, quality, fit?.side);
    for (let q = quality - 0.12; fit && data.length > fit.bytes && q > 0.2; q -= 0.12) data = await env.encode(rgba, image.width, image.height, q, fit.side);
    return data;
  };
  setLivePage(env.device, true); // drawn as the page will draw it
  const still = 'poster-desk.webp';
  const asked = new Set<string>();
  const { assetFrame, assetFrameNow } = host;
  host.assetFrame = (id, ...rest) => (asked.add(id), assetFrame.call(host, id, ...rest));
  if (assetFrameNow)
    host.assetFrameNow = (id, maxSide) => {
      asked.add(id);
      const got = assetFrameNow.call(host, id, maxSide);
      if (!got) missing.push([id, maxSide]);
      return got;
    };
  const tall = 'poster-phone.webp';
  let places: { wide: string; tall: string } | undefined;
  let stillSet: StillSet | undefined;
  let firstAsked: string[] = [];
  try {
    const fit = { side: FIRST_SIDE, bytes: FIRST_BUDGET };
    files[still] = await draw(graph, output.node, output.port, 0.72, fit);
    first.aspect = TALL.width / TALL.height;
    engine.clear();
    files[tall] = await draw({ ...graph, project: { ...graph.project, ...TALL } }, output.node, output.port, 0.72, fit);
    firstAsked = [...asked];
    first.aspect = width / height;
    engine.clear();
    // where the caption finds room on each section's picture
    if (page?.words.captionPlace && projects.length) {
      say('Finding room for the captions\u2026', 0.5);
      const depth = depthSource(graph, registry);
      const made = { wide: '', tall: '' };
      for (const shape of ['wide', 'tall'] as const) {
        const k = 320 / Math.max(width, height);
        const size = shape === 'wide' ? { width: Math.round(width * k), height: Math.round(height * k) } : { width: 148, height: 320 };
        first.aspect = size.width / size.height;
        for (let i = 0; i < projects.length; i++) {
          check();
          // the picture at rest in this section, long after the page has started
          first.position = moves === 'leaf' ? i : i + restAt;
          first.scroll = Math.max(0, Number(first.position)) / sections;
          engine.clear();
          const res = await engine.evaluate({ graph: { ...graph, project: { ...graph.project, ...size } }, node: depth ?? output.node, port: depth ? 'depth' : output.port, seconds: 8 });
          await gpu.checkErrors();
          const image = res.value as ImageValue | undefined;
          made[shape] += image && !res.errors.size ? emptiestPlace(await gpu.read(image), image.width, image.height, !!depth, shape === 'tall') : '.';
        }
      }
      places = made;
      Object.assign(first, { aspect: width / height, position: start, scroll: Math.max(0, start) / sections });
      engine.clear();
    }
    // a still of every section at rest: what the page shows until its live picture is there, and where it cannot be
    if (sections > 1 && moves !== 'roam') {
      const order = stillsOrder(sections, !!(pageInput?.params.loop ?? registry.get('page-input')?.params.loop?.default));
      const made: Partial<StillSet> = {};
      for (const shape of ['wide', 'tall'] as const) {
        const side = STILL_LONG[shape];
        const from = shape === 'wide' ? { width, height } : TALL;
        const k = side / Math.max(from.width, from.height);
        const size = { width: Math.round((from.width * k) / 2) * 2, height: Math.round((from.height * k) / 2) * 2 };
        first.aspect = size.width / size.height;
        const pieces: Uint8Array[] = [];
        for (const [n, i] of order.entries()) {
          check();
          say('Drawing a still of each section\u2026', 0.5 + (0.05 * (n + (shape === 'tall' ? order.length : 0))) / (order.length * 2));
          first.position = moves === 'leaf' ? i : i + restAt;
          first.scroll = Number(first.position) / sections;
          engine.clear();
          pieces.push(await draw({ ...graph, project: { ...graph.project, ...size } }, output.node, output.port, 0.72, { side, bytes: FIRST_BUDGET }, 8));
        }
        const file = `stills-${shape === 'wide' ? 'desk' : 'phone'}.bin`;
        files[file] = join([new TextEncoder().encode(STILLS_HEAD), ...pieces]);
        made[shape] = { file, order, sizes: pieces.map((p) => p.length) };
      }
      stillSet = made as StillSet;
      Object.assign(first, { aspect: width / height, position: start, scroll: Math.max(0, start) / sections });
      engine.clear();
    }
  } finally {
    setLivePage(env.device, false);
    Object.assign(host, { assetFrame, assetFrameNow });
  }

  // media: short names; the tiny pictures the first section needs travel inside the page
  say('Packing the pictures…', 0.55);
  const media: MediaEntry[] = [];
  const ids = new Map<string, string>();
  const large = new Map<string, string>();
  // of every Media Switcher list only the first; pictures in no list go inline while there is room
  const listed = new Set<string>();
  const atOnce = new Set<string>();
  const lists = (nodes: GraphDoc['nodes']) => {
    for (const n of nodes) {
      if (n.type === GROUP_TYPE) lists(groupData(n).nodes);
      else if (n.type === 'media-pick' && Array.isArray(n.params.assets)) {
        (n.params.assets as string[]).forEach((a, i) => {
          listed.add(a);
          if (i < 1) atOnce.add(a);
        });
      }
    }
  };
  lists(graph.nodes);
  // of a Picture Column, only the first group travels with the page
  for (const list of mediaLists(graph)) {
    if (!list.fit) continue;
    for (const a of list.assets) listed.add(a);
    for (const a of list.rooms![0]) atOnce.add(a.id);
  }
  // of the rooms, only the first one's pictures travel with the page
  for (const n of graph.nodes) {
    if (n.type !== 'nested-rooms') continue;
    // a room's other pictures come when someone sits down: none of them belongs in the page
    for (const e of graph.edges) if (e.to.node === n.id && e.to.port === 'rooms') for (const a of [graph.nodes.find((x) => x.id === e.from.node)?.params.pictures].flat()) if (typeof a === 'string') listed.add(a);
    roomAssets(graph, n.id).forEach((room, i) => {
      for (const a of room) {
        listed.add(a.id);
        if (i < 1) atOnce.add(a.id);
      }
    });
  }
  // a TV Wall's pictures have no tiny version: its sets show the middle one, and only the open set the full file
  const walls = new Set<string>();
  for (const n of graph.nodes) if (n.type === 'tv-wall' && Array.isArray(n.params.pictures)) for (const a of n.params.pictures as string[]) if (!listed.has(a)) walls.add(a);
  let inlined = 0;
  const smalls: Record<string, string> = {};
  for (const [i, asset] of [...assetIdsOf(graph, registry)].entries()) {
    check();
    const info = env.info(asset);
    if (!info) throw new Error('A media file is missing. Add it to its node again.');
    const id = `m${i + 1}`;
    ids.set(asset, id);
    const entry: MediaEntry = { id, name: `${id}.${extOf(info.name) === 'bin' ? extOf(asset) : extOf(info.name)}`, kind: info.kind, width: info.width, height: info.height, large: '' };
    if (info.kind === 'image') {
      const pic = await env.picture(asset, LARGE_SIDE, 0.82);
      entry.width = pic.width;
      entry.height = pic.height;
      entry.name = `${id}.webp`;
      entry.large = `media/${id}.webp`;
      files[entry.large] = pic.data;
      const tiny = await env.picture(asset, 96, 0.55);
      const url = dataUrl(tiny.data);
      if (walls.has(asset)) {
        // nothing: see above
      } else if (atOnce.has(asset)) entry.small = url;
      else if (!listed.has(asset) && inlined + url.length < SMALL_BUDGET) {
        inlined += url.length;
        entry.small = url;
      } else smalls[id] = url.slice(url.indexOf(',') + 1);
      // what has no tiny picture anywhere still gets its colours, so it is never a black hole (the others' arrive after the first picture)
      if (!entry.small && !smalls[id]) entry.tint = dataUrl((await env.picture(asset, TINT_SIDE, 0.4)).data);
      // the middle one: what a page shows while the full file is on its way, and good enough for a depth map
      if (Math.max(entry.width, entry.height) > MEDIUM_SIDE) {
        entry.medium = `media/${id}-medium.webp`;
        files[entry.medium] = (await env.picture(asset, MEDIUM_SIDE, 0.72)).data;
      }
      large.set(asset, entry.large);
    } else {
      entry.large = `media/${entry.name}`;
      files[entry.large] = await env.bytes(asset);
      if (info.kind === 'video') {
        entry.duration = info.duration;
        entry.fps = info.fps;
      }
    }
    media.push(entry);
  }

  if (Object.keys(smalls).length) files['media/small.json'] = JSON.stringify(smalls);

  // the stills of each project's own page, from whatever is wired into Stills
  const stills = new Map<string, string[]>();
  const made = new Map<string, string>();
  // one long list, split by the counts: every project its own number of pictures
  const counts = page?.words.stillCounts;
  if (page && counts && projects.length) {
    const all = page.stills.flatMap((source) => {
      const node = project.nodes.find((n) => n.id === source.node);
      return node && MEDIA_PICKERS.has(node.type) && Array.isArray(node.params.assets) ? (node.params.assets as string[]) : [];
    });
    for (const [i, list] of splitCounts(all, counts, projects.length).entries()) {
      for (const asset of list) {
        check();
        if (env.info(asset)?.kind !== 'image') continue;
        let path = made.get(asset) ?? large.get(asset);
        if (!path) {
          path = `media/s${made.size + 1}.webp`;
          files[path] = (await env.picture(asset, STILL_SIDE, 0.8)).data;
          made.set(asset, path);
        }
        const have = stills.get(projects[i].slug) ?? [];
        stills.set(projects[i].slug, [...have, path]);
      }
    }
  }
  if (page && projects.length && !counts) {
    for (const source of page.stills) {
      const node = project.nodes.find((n) => n.id === source.node);
      if (!node) continue;
      const assets = MEDIA_PICKERS.has(node.type) && Array.isArray(node.params.assets) ? (node.params.assets as string[]) : [];
      for (const s of projects) {
        check();
        let path: string | undefined;
        if (assets.length) {
          const asset = assets[s.still % assets.length];
          if (env.info(asset)?.kind !== 'image') continue;
          path = made.get(asset) ?? large.get(asset);
          if (!path) {
            path = `media/s${made.size + 1}.webp`;
            files[path] = (await env.picture(asset, STILL_SIDE, 0.8)).data;
            made.set(asset, path);
          }
        } else {
          // no files to pick from (made-up pictures): draw item number n of the node
          const key = `${source.node}|${source.port}|${s.still}`;
          path = made.get(key);
          if (!path) {
            const at: GraphDoc = { ...onlyUpstream(project, [source.node]), project: project.project };
            const pinned = { ...at, nodes: at.nodes.map((n) => (n.id === source.node && registry.get(n.type)?.params.index ? { ...n, params: { ...n.params, index: s.still } } : n)), edges: at.edges.filter((e) => !(e.to.node === source.node && e.to.port === 'index')) };
            path = `media/s${made.size + 1}.webp`;
            files[path] = await draw(pinned, source.node, source.port, 0.8);
            made.set(key, path);
          }
        }
        const list = stills.get(s.slug) ?? [];
        if (!list.includes(path)) stills.set(s.slug, [...list, path]);
      }
    }
  }
  engine.clear();
  gpu.trim();

  // pictures and sounds on sub pages
  const pageMedia = new Map<string, PageMedia>();
  if (site) {
    for (const [i, sub] of site.pages.entries()) {
      for (const b of sub.blocks) {
        if (i === 0 || b.type !== 'media' || !b.source || pageMedia.has(`${b.source.node}|${b.source.port}`)) continue;
        check();
        const bake = await env.bake(project, b.source, `sub-${pageMedia.size + 1}`);
        const path = `media/sub-${pageMedia.size + 1}.${bake.ext}`;
        files[path] = bake.data;
        pageMedia.set(`${b.source.node}|${b.source.port}`, bake.kind === 'video' ? { kind: 'video', src: path } : { kind: 'image', src: path });
      }
    }
  }

  // the project's own font files
  const fonts: FontFile[] = [];
  const wanted: { id: string; body: boolean; name?: boolean; title?: number }[] = [...(page?.words.nameFont ?? []).map((id) => ({ id, body: false, name: true })), ...(page?.words.fontFiles ?? []).map((id) => ({ id, body: false })), ...(page?.words.body?.files ?? []).map((id) => ({ id, body: true })), ...(page ? titleFontIds(page).map((id, title) => ({ id, body: false, title })) : [])];
  for (const { id, body, name, title } of wanted) {
    const info = env.info(id);
    const ext = info ? (FONT_FORMAT[extOf(info.name)] ? extOf(info.name) : extOf(id)) : '';
    if (!info || !FONT_FORMAT[ext]) {
      notes.push('A font file is missing or is not .woff2 or .ttf; the system font is used.');
      continue;
    }
    const path = `fonts/f${fonts.length + 1}.${ext}`;
    const bytes = await env.bytes(id);
    files[path] = bytes;
    fonts.push({ url: path, format: FONT_FORMAT[ext], ...(isItalic(info.name, bytes) ? { italic: true } : {}), ...(body ? { body: true } : {}), ...(name ? { name: true } : {}), ...(title !== undefined ? { title } : {}) });
  }

  say('Writing the page…', 0.85);
  const types = new Set(traced.nodeTypes);
  const walk = (nodes: GraphDoc['nodes']) => {
    for (const n of nodes) {
      if (n.type === GROUP_TYPE) walk(groupData(n).nodes);
      else if (registry.get(n.type)) types.add(n.type);
    }
  };
  walk(graph.nodes);
  const modules = [...types].sort();
  const program = await env.program(modules);
  Object.assign(files, program.files);
  files['shaders.json'] = JSON.stringify(packBook(traced.book));
  const data: LiveData & { shaders: string } = {
    graph: packedGraph(graph, registry, ids),
    output: output.node,
    ...(output.port ? { port: output.port } : {}),
    sections,
    media: media.map(packMedia) as MediaEntry[],
    ...(firstAsked.length ? { first: firstAsked.flatMap((a) => ids.get(a) ?? []) } : {}),
    ...(Object.keys(smalls).length ? { smalls: 'media/small.json' } : {}),
    ...(opts.autoFall !== undefined ? { autoFall: opts.autoFall } : {}),
    ...(stillSet ? { stills: stillSet } : {}),
    shaders: 'shaders.json',
  };

  const title = opts.title ?? page?.title ?? project.name ?? 'Live page';
  if (site && page) {
    files['style.css'] = liveCss(page, fonts, site);
    files['index.html'] = liveDocument({
      free: moves === 'roam',
      site: { pages: [{ ...page, title }, ...site.pages.slice(1)] },
      words: { places, stills, media: (s) => pageMedia.get(`${s.node}|${s.port}`) ?? null },
      still,
      tall,
      data,
      script: program,
      preload: program.preload,
    });
  } else {
    files['style.css'] = `${LIVE_FRAME_CSS}body { color: #fff; font: 16px/1.5 system-ui, sans-serif; }\n#words { position: relative; z-index: 1; }\n`;
    files['index.html'] = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escapeHtml(title)}</title>
${stillPreload(still, tall)}<link rel="stylesheet" href="style.css">
</head>
<body>
<div id="live">${stillHtml(still, tall)}<canvas aria-hidden="true"></canvas></div>
<main id="words">${opts.words ?? ''}</main>
<script type="application/json" id="live-data">${JSON.stringify(data).replace(/</g, '\\u003c')}</script>
<script ${program.module ? 'type="module"' : 'defer'} src="${program.src}"></script>
</body>
</html>
`;
  }
  return { files, title, baked, notes, modules };
}
