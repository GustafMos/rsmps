/**
 * One-step "Regions" setups: from a picture node, build and wire the whole chain (detector, Track, then Effects On Regions or Region Overlay).
 * Pure: it adds the nodes and their wires and says which wires of the picture node the last node should take over;
 * the editor splices the chain in (as every "insert after" does), selects it and views it, as ONE undo step.
 */
import { defOf } from '../../engine/group';
import { addNode, connect } from '../../engine/graph';
import type { Registry } from '../../engine/define';
import type { Edge, GraphDoc, OutputSchema } from '../../engine/types';
import { layoutFor, NODE_W } from './layout';

export type RegionsSetupId = 'moving' | 'bright' | 'boxes' | 'except' | 'bigeyes' | 'emoji' | 'blurfaces';

export interface RegionsSetupInfo {
  id: RegionsSetupId;
  label: string;
  hint: string;
  /** Extra search words (whole words, matched by prefix) so the add menu lists this setup only for searches about regions. */
  keywords: string[];
  /** Detector, then Track, then this. */
  detector: string;
  last: string;
  lastParams: Record<string, unknown>;
  /** A sticker made of this text (an emoji), wired into the last node's Sprites, via a Text node and a square Crop. */
  sticker?: string;
}

export const REGIONS_SETUPS: readonly RegionsSetupInfo[] = [
  { id: 'moving', label: 'Effect on moving things', hint: 'Pixelates whatever moves. Detect Motion, Track, Effects On Regions.', keywords: ['region','regions','track','detect','motion','moving','move','movement','effect'], detector: 'detect-motion', last: 'region-fx', lastParams: {} },
  { id: 'bright', label: 'Effect on bright or colored things', hint: 'Pixelates bright spots. Detect Blobs, Track, Effects On Regions. Swap in Detect Color for one color.', keywords: ['region','regions','track','detect','blob','blobs','bright','color','colour','colored','effect'], detector: 'detect-blobs', last: 'region-fx', lastParams: {} },
  { id: 'boxes', label: 'Boxes and labels on things', hint: 'Draws a box and a label on whatever moves. Detect Motion, Track, Region Overlay.', keywords: ['region','regions','track','detect','box','boxes','label','labels','overlay','motion','moving'], detector: 'detect-motion', last: 'region-overlay', lastParams: { showLabel: true } },
  { id: 'except', label: 'Blur everything except the things', hint: 'Keeps the moving things sharp and blurs the rest. Turn Invert off to blur the things instead.', keywords: ['region','regions','track','detect','blur','blurred','focus','censor','privacy','motion','moving','sharp'], detector: 'detect-motion', last: 'region-fx', lastParams: { invert: true, fxA: 'blur', amtA: 0.7 } },
  { id: 'bigeyes', label: 'Big eyes filter', hint: 'Cartoon big eyes on every face. Detect Faces, Track, Face Warp. Pick other effects in Face Warp.', keywords: ['face','faces','filter','tiktok','big','eyes','eye','funny','warp','detect','track','region','regions','selfie'], detector: 'detect-faces', last: 'face-warp', lastParams: { effect: 'eyes', strength: 0.7 } },
  { id: 'emoji', label: 'Emoji over faces', hint: 'Covers every face with an emoji sticker. Detect Faces, Track, Stamp On Regions. Change the emoji in the Text node.', keywords: ['face','faces','emoji','sticker','stamp','cover','hide','censor','privacy','detect','track','region','regions'], detector: 'detect-faces', last: 'region-stamp', lastParams: { sizeMode: 'fit', scale: 1.35 }, sticker: '\u{1F600}' },
  { id: 'blurfaces', label: 'Blur faces', hint: 'Blurs every face, so nobody can be recognized. Detect Faces, Track, Effects On Regions.', keywords: ['face','faces','blur','blurred','censor','privacy','hide','anonymous','detect','track','region','regions'], detector: 'detect-faces', last: 'region-fx', lastParams: { fxA: 'blur', amtA: 1, shape: 'ellipse', grow: 25, feather: 12 } },
];

/** The picture output of a node, or null when it has none (then the setups are not offered). */
export function pictureOutput(g: GraphDoc, registry: Registry, nodeId: string): string | null {
  const node = g.nodes.find((n) => n.id === nodeId);
  const def = node && defOf(registry, node);
  if (!def) return null;
  return Object.entries(def.outputs as OutputSchema).find(([, o]) => o.type === 'image')?.[0] ?? null;
}

export function regionsSetupAvailable(g: GraphDoc, registry: Registry, nodeId: string): boolean {
  return !!pictureOutput(g, registry, nodeId) && !!registry.get('track') && REGIONS_SETUPS.every((s) => registry.get(s.detector) && registry.get(s.last));
}

export interface RegionsSetupResult {
  graph: GraphDoc;
  /** The node to select and view. */
  main: string;
  /** The picture node's output and the wires that left it before the setup: the main node takes them over. */
  from: Edge['from'];
  downstream: Edge[];
  /** Where the main node goes (left to right after Track). */
  place: { x: number; y: number };
}

const GAP = 60;

export function buildRegionsSetup(g: GraphDoc, registry: Registry, srcId: string, id: RegionsSetupId): RegionsSetupResult | null {
  const info = REGIONS_SETUPS.find((s) => s.id === id);
  const src = g.nodes.find((n) => n.id === srcId);
  const outPort = pictureOutput(g, registry, srcId);
  if (!info || !src || !outPort || !regionsSetupAvailable(g, registry, srcId)) return null;
  const from = { node: srcId, port: outPort };
  const downstream = g.edges.filter((e) => e.from.node === from.node && e.from.port === from.port);
  const srcW = layoutFor(g, src, defOf(registry, src)).width;
  const x0 = src.x + srcW + GAP;
  const y = src.y;
  let next = g;
  const add = (type: string, x: number, params: Record<string, unknown> = {}) => {
    const r = addNode(next, registry, type, { x: Math.round(x), y: Math.round(y) }, params);
    next = r.graph;
    return r.node.id;
  };
  const det = add(info.detector, x0);
  const trk = add('track', x0 + NODE_W + GAP);
  const place = { x: x0 + 2 * (NODE_W + GAP), y };
  const last = add(info.last, place.x, info.lastParams);
  next = connect(next, registry, from, { node: det, port: 'image' });
  next = connect(next, registry, { node: det, port: 'regions' }, { node: trk, port: 'regions' });
  next = connect(next, registry, { node: trk, port: 'regions' }, { node: last, port: 'regions' });
  next = connect(next, registry, from, { node: last, port: 'image' });
  if (info.sticker) {
    // the sticker: an emoji drawn big, cut to a square so "fit to each box" fits the emoji and not the whole picture
    const w = Math.max(1, g.project.width);
    const h = Math.max(1, g.project.height);
    const sq = Math.min(1, h / w);
    const sy = y + 340;
    const addAt = (type: string, x: number, params: Record<string, unknown>) => {
      const r = addNode(next, registry, type, { x: Math.round(x), y: Math.round(sy) }, params);
      next = r.graph;
      return r.node.id;
    };
    const txt = addAt('text', x0 + NODE_W + GAP, { text: info.sticker, fontSize: Math.round(Math.min(w, h) * 0.8), x: 0.5, y: 0.5, align: 'center' });
    const crp = addAt('crop', x0 + 2 * (NODE_W + GAP), { mode: 'rect', position: [(1 - sq) / 2, 0], size: [sq, 1] });
    next = connect(next, registry, { node: txt, port: 'image' }, { node: crp, port: 'image' });
    next = connect(next, registry, { node: crp, port: 'image' }, { node: last, port: 'sprites' });
  }
  return { graph: next, main: last, from, downstream, place };
}

/** The setups a search is about: every typed word must start a word of the setup's title or keywords. Unrelated text matches none. */
export function matchRegionsSetups(query: string): RegionsSetupInfo[] {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  return REGIONS_SETUPS.filter((s) => {
    const words = `${s.label} ${s.keywords.join(' ')}`.toLowerCase().split(/[^a-z]+/).filter(Boolean);
    return tokens.every((t) => words.some((w) => w.startsWith(t)));
  });
}

/**
 * Which setups the add menu lists. Searching: only those the typed words are about. Not searching: all of them, but only while the
 * Regions ("track") tab is open. Never for another tab or an unrelated search, and never without a picture node selected.
 */
export function setupsForMenu(available: boolean, query: string, categoryKey: string | undefined): readonly RegionsSetupInfo[] {
  if (!available) return [];
  if (query.trim()) return matchRegionsSetups(query);
  return categoryKey === 'track' ? REGIONS_SETUPS : [];
}
