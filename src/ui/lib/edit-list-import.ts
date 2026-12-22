/**
 * An edit list from another editor (io/edit-lists) onto a Media Timeline, as pure functions: `prepareEditList` matches its files with the
 * media and turns what our clips cannot do (changed speed, freeze, reverse) into what they can; `buildEditListImport` then makes the source
 * nodes, wires and clips in one graph. The editor commits that as one undo step.
 */
import type { Registry } from '../../engine/define';
import { addNode, connect, uid, wiresInto } from '../../engine/graph';
import { MEDIA_TIMELINE_ID, MIN_DURATION, clipEnd, nextId, normalizeEdit, type EditClip } from '../../engine/lib/media-edit';
import type { FrameBox, GraphDoc, InputSchema, NodeInstance } from '../../engine/types';
import { matchFiles, placeEditList, type EditList, type ListClip, type ListSource } from '../../io/edit-lists';
import { FRAME_HEAD, FRAME_PAD, frameRects, nodeRects, type Rect } from './geometry';
import { layoutFor } from './layout';
import { sourceDefFor } from './sockets';

export interface ImportMedia {
  id: string;
  name: string;
  kind: string;
  duration: number;
  hasAudio: boolean;
  fps: number;
}

/** Media In's highest "Frame rate". */
const MAX_SOURCE_FPS = 240;
const FRAME_COLORS = ['#5b8def', '#c77dff', '#4dd6a8', '#f2c14e', '#ef6f9c', '#58c4dd'];
const PER_COLUMN = 8;
const GAP = 16;
const COLUMN_GAP = 40;
const BLOCK_GAP = 80;

export interface PreparedClip extends ListClip {
  /** Which source node of its file it reads: '' = as recorded, else a changed speed or one frozen frame. */
  variant: string;
}

export interface Variant {
  params: Record<string, unknown>;
  label: string;
}

export interface Prepared {
  list: EditList;
  /** Every file the list needs, with the media found for it. */
  files: { source: ListSource; media?: ImportMedia }[];
  missing: ListSource[];
  clips: PreparedClip[];
  variants: Map<string, Variant>;
  /** Plain-word lines of what will not come across. */
  notes: string[];
  /** Clips as a person counts them: a picture and its own sound are one. */
  count: number;
  /** Seconds. */
  length: number;
}

export const countClips = (clips: readonly Pick<ListClip, 'kind' | 'link'>[]): number => {
  const pictures = new Set(clips.filter((c) => c.kind === 'video' && c.link).map((c) => c.link));
  return clips.filter((c) => c.kind === 'video' || !c.link || !pictures.has(c.link)).length;
};

const plural = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;

export function prepareEditList(list: EditList, media: readonly ImportMedia[]): Prepared {
  const matches = matchFiles(list.sources, media);
  const byId = new Map(media.map((m) => [m.id, m]));
  const found = new Map(list.sources.map((s) => [s.key, byId.get(matches.get(s.key) ?? '')]));
  const placed = placeEditList(list, found);
  const variants = new Map<string, Variant>();
  const clips: PreparedClip[] = [];
  let sounds = 0;
  let reversed = 0;
  let normal = 0;
  for (const c of placed.clips) {
    const file = found.get(c.source);
    const clip: PreparedClip = { ...c, variant: '', speed: 1 };
    let speed = c.speed;
    if (file?.kind === 'image') speed = 1; // a still has no time of its own
    if (speed < 0) {
      speed = -speed;
      clip.in = Math.max(0, c.in - c.duration * speed);
      if (c.kind === 'video') reversed++;
    }
    const changed = Math.abs(speed - 1) > 1e-4;
    if (c.kind === 'audio') {
      // a file's sound cannot follow a changed speed; with the file missing everything plays at normal speed
      if (file && (changed || c.speed < 0)) {
        sounds++;
        continue;
      }
    } else if (changed) {
      if (file && speed === 0 && file.duration > 0) {
        const rate = file.fps > 0 ? file.fps : 1000;
        const frame = Math.max(0, Math.min(Math.floor(clip.in * rate + 1e-6), Math.ceil(file.duration * rate - 1e-6) - 1));
        // a hair inside the frame, so rounding never lands on the one before
        const at = Math.min(1, (frame / rate + 5e-5) / file.duration);
        clip.variant = `still ${frame}`;
        clip.in = 0;
        variants.set(`${file.id}|${clip.variant}`, { params: { trim: [at, at], loopVideo: false }, label: `${file.name} · still` });
      } else if (file && speed > 0 && file.fps > 0 && file.fps * speed <= MAX_SOURCE_FPS) {
        const fps = Math.round(file.fps * speed * 1000) / 1000;
        clip.variant = `${fps} fps`;
        clip.in = clip.in / speed;
        variants.set(`${file.id}|${clip.variant}`, { params: { fps }, label: `${file.name} · ${Math.round(speed * 100)}%` });
      } else normal++;
    }
    clips.push(clip);
  }
  const notes = [...list.notes, ...placed.notes];
  if (sounds) notes.push(`${plural(sounds, 'sound')} with a changed speed ${sounds === 1 ? 'was' : 'were'} left out`);
  if (reversed) notes.push(`${plural(reversed, 'clip')} that played backwards will play forwards`);
  if (normal) notes.push(`${plural(normal, 'clip')} will play at normal speed: the changed speed could not be kept`);
  return {
    list,
    files: list.sources.map((source) => ({ source, media: found.get(source.key) })),
    missing: list.sources.filter((s) => !found.get(s.key)),
    clips,
    variants,
    notes,
    count: countClips(clips),
    length: clips.reduce((end, c) => Math.max(end, c.start + c.duration), 0),
  };
}

/** The Media Timeline an import goes to: the one it was dropped on, the only one, the selected one; else null (a new one). */
export function chooseTimeline(g: GraphDoc, selection: readonly string[], target?: string): string | null {
  const all = g.nodes.filter((n) => n.type === MEDIA_TIMELINE_ID);
  const named = all.find((n) => n.id === target);
  if (named) return named.id;
  if (all.length === 1) return all[0].id;
  return all.find((n) => selection.includes(n.id))?.id ?? null;
}

/** Move a block down until it covers nothing. */
function freeSpot(taken: readonly Rect[], x: number, y: number, w: number, h: number): { x: number; y: number } {
  for (;;) {
    const hit = taken.filter((r) => x < r.x + r.w + GAP && r.x < x + w + GAP && y < r.y + r.h + GAP && r.y < y + h + GAP);
    if (!hit.length) return { x: Math.round(x), y: Math.round(y) };
    y = Math.max(...hit.map((r) => r.y + r.h)) + GAP + 1;
  }
}

export interface EditListBuild {
  graph: GraphDoc;
  timelineId: string;
  /** A new timeline that no Output shows yet. */
  unwired: boolean;
}

interface Source {
  node: NodeInstance;
  port: { image: string; audio: string };
  clipsWire?: number;
  soundsWire?: number;
}

/** `timelineId` null makes a new Media Timeline. */
export function buildEditListImport(graph: GraphDoc, registry: Registry, prepared: Prepared, timelineId: string | null): EditListBuild {
  const video = sourceDefFor(registry, 'video');
  const sound = sourceDefFor(registry, 'audio');
  if (!video || !sound) throw new Error('No node can load these files.');
  const taken = [...nodeRects(graph, registry).values(), ...[...frameRects(graph, registry).values()].map((r) => ({ x: r.x - FRAME_PAD, y: r.y - FRAME_PAD - FRAME_HEAD, w: r.w + 2 * FRAME_PAD, h: r.h + 2 * FRAME_PAD + FRAME_HEAD }))];
  let g = graph;
  let id = timelineId;
  if (!id) {
    const made = addNode(g, registry, MEDIA_TIMELINE_ID, { x: 0, y: 0 });
    g = made.graph;
    id = made.node.id;
  }
  const timeline = id;
  const old = normalizeEdit(g.nodes.find((n) => n.id === timeline)!.params.edit);

  /* ---- one source node per (file, speed) ---- */
  const media = new Map(prepared.files.map((f) => [f.source.key, f.media]));
  const listed = new Map(prepared.list.sources.map((s) => [s.key, s]));
  const keyOf = (c: PreparedClip) => `${media.get(c.source)?.id ?? `missing ${c.source}`}|${c.variant}`;
  const sources = new Map<string, Source>();
  const sourceOf = (c: PreparedClip): Source => {
    const key = keyOf(c);
    let s = sources.get(key);
    if (s) return s;
    const file = media.get(c.source);
    const soundOnly = file ? file.kind === 'audio' : listed.get(c.source)?.kind === 'audio';
    const src = soundOnly ? sound : video;
    const variant = prepared.variants.get(key);
    const added = addNode(g, registry, src.def.id, { x: 0, y: 0 }, { ...(file ? { [src.key]: [file.id] } : {}), ...variant?.params });
    const label = variant?.label ?? (file ? undefined : listed.get(c.source)?.name);
    const node = label ? { ...added.node, label } : added.node;
    g = { ...added.graph, nodes: added.graph.nodes.map((n) => (n.id === node.id ? node : n)) };
    const out = (type: string) => Object.entries(src.def.outputs as Record<string, { type: string }>).find(([, o]) => o.type === type)?.[0] ?? '';
    sources.set(key, (s = { node, port: { image: out('image'), audio: out('audio') } }));
    return s;
  };
  const count = { clips: wiresInto(g, timeline, 'clips').length, sounds: wiresInto(g, timeline, 'sounds').length };
  const wire = (s: Source, port: 'clips' | 'sounds'): number => {
    const have = port === 'clips' ? s.clipsWire : s.soundsWire;
    if (have !== undefined) return have;
    g = connect(g, registry, { node: s.node.id, port: port === 'clips' ? s.port.image : s.port.audio }, { node: timeline, port });
    const index = count[port]++;
    if (port === 'clips') s.clipsWire = index;
    else s.soundsWire = index;
    return index;
  };

  /* ---- the clips ---- */
  const offset = old.clips.reduce((end, c) => Math.max(end, clipEnd(c)), 0);
  const usedLinks = new Set(old.clips.map((c) => c.link));
  const links = new Map<string, string>();
  let linkNo = 0;
  const linkFor = (name: string): string => {
    let link = links.get(name);
    if (!link) {
      do link = `l${++linkNo}`;
      while (usedLinks.has(link));
      links.set(name, link);
    }
    return link;
  };
  /** The source a picture clip with each link reads. */
  const pictures = new Map(prepared.clips.filter((c) => c.kind === 'video' && c.link).map((c) => [c.link!, keyOf(c)]));
  let n = Number(nextId(old).slice(1));
  const clips: EditClip[] = [];
  for (const c of prepared.clips) {
    const file = media.get(c.source);
    const clip: EditClip = {
      id: `c${n++}`,
      kind: c.kind,
      source: -1,
      track: c.track,
      start: offset + c.start,
      in: c.in,
      duration: Math.max(MIN_DURATION, c.duration),
      fadeIn: c.fadeIn,
      fadeOut: c.fadeOut,
      level: c.level,
      name: c.name || file?.name || listed.get(c.source)?.name,
    };
    if (c.mute) clip.mute = true;
    if (c.link) clip.link = linkFor(c.link);
    if (c.kind === 'video') clip.source = wire(sourceOf(c), 'clips');
    else {
      // its own picture's sound goes with the picture's node; any other sound has a wire of its own, so removing the wire removes it
      if (!(c.link && pictures.get(c.link) === keyOf(c))) clip.source = wire(sourceOf(c), 'sounds');
      if (file) clip.asset = file.id;
      else clip.waits = true;
    }
    clips.push(clip);
  }

  /* ---- where the new nodes go ---- */
  const made = [...sources.values()].map((s) => s.node.id);
  const size = (nodeId: string) => {
    const node = g.nodes.find((x) => x.id === nodeId)!;
    return layoutFor(g, node, registry.get(node.type));
  };
  const sizes = made.map(size);
  const columnW = Math.max(0, ...sizes.map((s) => s.width)) + COLUMN_GAP;
  const spots: { x: number; y: number }[] = [];
  let height = 0;
  let y = 0;
  sizes.forEach((s, i) => {
    if (i % PER_COLUMN === 0) y = 0;
    spots.push({ x: Math.floor(i / PER_COLUMN) * columnW, y });
    y += s.height + GAP;
    height = Math.max(height, y - GAP);
  });
  const blockW = Math.ceil(made.length / PER_COLUMN) * columnW - COLUMN_GAP + 2 * FRAME_PAD;
  const blockH = height + 2 * FRAME_PAD + FRAME_HEAD;
  const place = new Map<string, { x: number; y: number }>();
  let corner: { x: number; y: number };
  if (timelineId) {
    const tl = g.nodes.find((x) => x.id === timeline)!;
    corner = freeSpot(taken, tl.x - BLOCK_GAP - blockW, tl.y, blockW, blockH);
  } else {
    const tl = size(timeline);
    const out = graph.nodes.find((x) => registry.get(x.type)?.category === 'output');
    const w = blockW + BLOCK_GAP + tl.width;
    corner = freeSpot(taken, out ? out.x - BLOCK_GAP - w : 0, out ? out.y : 0, w, Math.max(blockH, tl.height));
    place.set(timeline, { x: corner.x + blockW + BLOCK_GAP, y: corner.y });
  }
  made.forEach((nodeId, i) => place.set(nodeId, { x: Math.round(corner.x + FRAME_PAD + spots[i].x), y: Math.round(corner.y + FRAME_PAD + FRAME_HEAD + spots[i].y) }));

  const frames = g.frames ?? [];
  const frame: FrameBox = { id: uid('f'), label: prepared.list.title || 'Edit list', color: FRAME_COLORS[frames.length % FRAME_COLORS.length] };
  const framed = new Set(made);
  const edit = { ...old, clips: [...old.clips, ...clips] };
  g = {
    ...g,
    frames: made.length ? [...frames, frame] : frames,
    nodes: g.nodes.map((x) => {
      let next = place.has(x.id) ? { ...x, ...place.get(x.id)! } : x;
      if (framed.has(x.id)) next = { ...next, frame: frame.id };
      if (x.id === timeline) next = { ...next, params: { ...next.params, edit, ...(old.clips.length ? {} : { setsLength: true }) } };
      return next;
    }),
  };

  /* ---- a new timeline goes into the Output, where that has room ---- */
  let unwired = false;
  if (!timelineId) {
    let shown = false;
    for (const [from, type] of [['image', 'image'], ['audio', 'audio']] as const) {
      for (const node of graph.nodes) {
        const def = registry.get(node.type);
        if (def?.category !== 'output') continue;
        const port = Object.entries(def.inputs as InputSchema).find(([, i]) => i.type === type)?.[0];
        if (!port || wiresInto(g, node.id, port).length) continue;
        g = connect(g, registry, { node: timeline, port: from }, { node: node.id, port });
        if (type === 'image') shown = true;
        break;
      }
    }
    unwired = !shown;
  }
  return { graph: g, timelineId: timeline, unwired };
}

/** What the toast after an import says. */
export function importSummary(prepared: Prepared, built: Pick<EditListBuild, 'unwired'>): string {
  const n = prepared.missing.length;
  return [
    `Imported ${plural(prepared.count, 'clip')} from ${plural(prepared.files.length, 'file')}.`,
    n === 0 ? '' : n === 1 ? '1 file is missing: choose it in the node marked with its name.' : `${n} files are missing: choose them in the nodes marked with their names.`,
    built.unwired ? 'Wire the Media Timeline into your Output to see it.' : '',
  ].filter(Boolean).join(' ');
}
