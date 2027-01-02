/**
 * Builds the "Test this beta" / "What's new in <version>" project from the tries in ./tries. See ./types.ts.
 */
import { currentEdition } from '../project-upgrade';
import { DEFAULT_PROJECT, type Edge, type FrameBox, type GraphDoc, type NodeInstance } from '../../engine/types';
import type { Registry } from '../../engine/define';
import type { Try, TrySpec, WhatsNewInfo } from './types';
import { TRIES as B1 } from './tries/0.80.0-beta.1';
import { TRIES as B2 } from './tries/0.80.0-beta.2';
import { TRIES as B3 } from './tries/0.80.0-beta.3';
import { TRIES as B4 } from './tries/0.80.0-beta.4';
import { TRIES as B5 } from './tries/0.80.0-beta.5';
import { TRIES as B6 } from './tries/0.80.0-beta.6';
import { TRIES as B7 } from './tries/0.80.0-beta.7';
import { TRIES as B8 } from './tries/0.80.0-beta.8';
import { TRIES as B9 } from './tries/0.80.0-beta.9';
import { TRIES as B10 } from './tries/0.80.0-beta.10';
import { TRIES as B11 } from './tries/0.80.0-beta.11';
import { TRIES as B12 } from './tries/0.80.0-beta.12';
import { TRIES as B13 } from './tries/0.80.0-beta.13';
import { TRIES as B14 } from './tries/0.80.0-beta.14';
import { TRIES as B15 } from './tries/0.80.0-beta.15';
import { TRIES as R080 } from './tries/0.80.0';
import { TRIES as C1 } from './tries/0.81.0-beta.1';
import { TRIES as C2 } from './tries/0.81.0-beta.2';
import { TRIES as D1 } from './tries/0.90.0-beta.1';
import { TRIES as D2 } from './tries/0.90.0-beta.2';
import { TRIES as D3 } from './tries/0.90.0-beta.3';
import { TRIES as D4 } from './tries/0.90.0-beta.4';
import { TRIES as D5 } from './tries/0.90.0-beta.5';
import { TRIES as D6 } from './tries/0.90.0-beta.6';
import { TRIES as D7 } from './tries/0.90.0-beta.7';
import { TRIES as D8 } from './tries/0.90.0-beta.8';
import { TRIES as D9 } from './tries/0.90.0-beta.9';
import { TRIES as D10 } from './tries/0.90.0-beta.10';
import { TRIES as D11 } from './tries/0.90.0-beta.11';
import { TRIES as D12 } from './tries/0.90.0-beta.12';
import { TRIES as D13 } from './tries/0.90.0-beta.13';
import { TRIES as D14 } from './tries/0.90.0-beta.14';
import { TRIES as D15 } from './tries/0.90.0-beta.15';
import { TRIES as D16 } from './tries/0.90.0-beta.16';
import { TRIES as D17 } from './tries/0.90.0-beta.17';
import { TRIES as D18 } from './tries/0.90.0-beta.18';
import { TRIES as D19 } from './tries/0.90.0-beta.19';
import { TRIES as D20 } from './tries/0.90.0-beta.20';
import { TRIES as D21 } from './tries/0.90.0-beta.21';
import { TRIES as D22 } from './tries/0.90.0-beta.22';
import { TRIES as D23 } from './tries/0.90.0-beta.23';
import { TRIES as D24 } from './tries/0.90.0-beta.24';
import { TRIES as D25 } from './tries/0.90.0-beta.25';
import { TRIES as D26 } from './tries/0.90.0-beta.26';
import { TRIES as D27 } from './tries/0.90.0-beta.27';
import { TRIES as D28 } from './tries/0.90.0-beta.28';
import { TRIES as D29 } from './tries/0.90.0-beta.29';
import { TRIES as D30 } from './tries/0.90.0-beta.30';
import { TRIES as D31 } from './tries/0.90.0-beta.31';
import { TRIES as D32 } from './tries/0.90.0-beta.32';
import { TRIES as D33 } from './tries/0.90.0-beta.33';
import { TRIES as D34 } from './tries/0.90.0-beta.34';
import { TRIES as D35 } from './tries/0.90.0-beta.35';
import { TRIES as D36 } from './tries/0.90.0-beta.36';
import { TRIES as D37 } from './tries/0.90.0-beta.37';
import { TRIES as D38 } from './tries/0.90.0-beta.38';
import { TRIES as D39 } from './tries/0.90.0-beta.39';
import { TRIES as D40 } from './tries/0.90.0-beta.40';
import { TRIES as D41 } from './tries/0.90.0-beta.41';
import { TRIES as D42 } from './tries/0.90.0-beta.42';
import { TRIES as D43 } from './tries/0.90.0-beta.43';
import { TRIES as D44 } from './tries/0.90.0-beta.44';
import { TRIES as D45 } from './tries/0.90.0-beta.45';
import { TRIES as D46 } from './tries/0.90.0-beta.46';
import { TRIES as D47 } from './tries/0.90.0-beta.47';
import { TRIES as D48 } from './tries/0.90.0-beta.48';
import { TRIES as D49 } from './tries/0.90.0-beta.49';
import { TRIES as D50 } from './tries/0.90.0-beta.50';
import { TRIES as D51 } from './tries/0.90.0-beta.51';
import { TRIES as D52 } from './tries/0.90.0-beta.52';
import { TRIES as D53 } from './tries/0.90.0-beta.53';
import { TRIES as D54 } from './tries/0.90.0-beta.54';
import { TRIES as D55 } from './tries/0.90.0-beta.55';
import { TRIES as D56 } from './tries/0.90.0-beta.56';
import { TRIES as D57 } from './tries/0.90.0-beta.57';
import { TRIES as D58 } from './tries/0.90.0-beta.58';
import { TRIES as D59 } from './tries/0.90.0-beta.59';
import { TRIES as D60 } from './tries/0.90.0-beta.60';
import { TRIES as R090 } from './tries/0.90.0';
import { TRIES as R0901 } from './tries/0.90.1';

/** '0.80.0-beta.9' -> true. */
export const isBeta = (version: string): boolean => version.includes('-');

/** '0.80.0-beta.9' -> '0.80.0'; '0.80.0' -> '0.80.0'. */
export const baseVersion = (version: string): string => version.split('-')[0];

/** Every try written so far, all versions. */
export const ALL_TRIES: Try[] = [...B1, ...B2, ...B3, ...B4, ...B5, ...B6, ...B7, ...B8, ...B9, ...B10, ...B11, ...B12, ...B13, ...B14, ...B15, ...R080, ...C1, ...C2, ...D1, ...D2, ...D3, ...D4, ...D5, ...D6, ...D7, ...D8, ...D9, ...D10, ...D11, ...D12, ...D13, ...D14, ...D15, ...D16, ...D17, ...D18, ...D19, ...D20, ...D21, ...D22, ...D23, ...D24, ...D25, ...D26, ...D27, ...D28, ...D29, ...D30, ...D31, ...D32, ...D33, ...D34, ...D35, ...D36, ...D37, ...D38, ...D39, ...D40, ...D41, ...D42, ...D43, ...D44, ...D45, ...D46, ...D47, ...D48, ...D49, ...D50, ...D51, ...D52, ...D53, ...D54, ...D55, ...D56, ...D57, ...D58, ...D59, ...D60, ...R090, ...R0901];

/** Order within one base version: betas by number, the full release last. */
const rank = (version: string): number => (isBeta(version) ? Number(/(\d+)$/.exec(version)?.[1] ?? 0) : Number.POSITIVE_INFINITY);

/**
 * The tries the project for `version` shows, newest version first. Beta: every try of the same release up to and including
 * this beta (this beta's own first). Full release: every try of its betas and of the release itself.
 */
export function triesFor(version: string): Try[] {
  const base = baseVersion(version);
  const top = rank(version);
  return ALL_TRIES.filter((t) => baseVersion(t.version) === base && rank(t.version) <= top)
    .map((t, i) => ({ t, i }))
    .sort((a, b) => rank(b.t.version) - rank(a.t.version) || a.i - b.i)
    .map((x) => x.t);
}

/** Title of the start-screen drawer and the project: "Test this beta" / "What's new in 0.8". */
export function whatsNewTitle(version: string): string {
  return isBeta(version) ? 'Test this beta' : `What's new in ${baseVersion(version).replace(/\.0$/, '').replace(/^(\d+)\.(\d)0(?=$|\.)/, '$1.$2')}`;
}

const STEP_X = 300;
/** Tall nodes (a Blend with its settings open) reach about 350, so a lane is 360 apart. Hand-placed `at` rows should use the same gap. */
const STEP_Y = 360;

/** Lay a try's nodes left to right by depth (same idea as templates.ts build()). Returns nodes at [0,0] origin and the size used. */
function layTry(t: Try, prefix: string, frame: string, edges: Edge[]): { nodes: NodeInstance[]; w: number; h: number } {
  const own = t.wires.map((w, i) => {
    const [a, b] = w.split('>');
    const [fn, fp = 'image'] = a.split('.');
    const [tn, tp = 'image'] = b.split('.');
    return { id: `${prefix}e${i + 1}`, from: { node: `${prefix}${fn}`, port: fp }, to: { node: `${prefix}${tn}`, port: tp } } as Edge;
  });
  edges.push(...own);
  const depth = new Map<string, number>();
  const dep = (id: string, seen = new Set<string>()): number => {
    if (depth.has(id)) return depth.get(id)!;
    if (seen.has(id)) return 0;
    seen.add(id);
    const d = Math.max(-1, ...own.filter((e) => e.to.node === id).map((e) => dep(e.from.node, seen))) + 1;
    depth.set(id, d);
    return d;
  };
  const lane = new Map<number, number>();
  let maxD = 0;
  let maxL = 0;
  // Nodes with an explicit `at` go exactly there; the rest are placed by depth and lane, then pushed right past anything already in
  // their cell (an added Output must never land on a node the try placed by hand).
  const placed: { x: number; y: number }[] = t.nodes.filter((s) => s.at).map((s) => ({ x: s.at![0], y: s.at![1] }));
  const nodes = t.nodes.map((s): NodeInstance => {
    const d = dep(`${prefix}${s.id}`);
    const l = lane.get(d) ?? 0;
    lane.set(d, l + 1);
    let x = s.at ? s.at[0] : d * STEP_X;
    const y = s.at ? s.at[1] : l * STEP_Y;
    if (!s.at) {
      while (placed.some((p) => Math.abs(p.x - x) < STEP_X && Math.abs(p.y - y) < STEP_Y - 20)) x += STEP_X;
      placed.push({ x, y });
    }
    maxD = Math.max(maxD, d);
    maxL = Math.max(maxL, l);
    return { id: `${prefix}${s.id}`, type: s.type, x, y, params: s.params ?? {}, ...(s.label ? { label: s.label } : {}), ...(s.off ? { bypass: true } : {}), frame };
  });
  const w = Math.max(...nodes.map((n) => n.x), 0) + 320;
  const h = Math.max(...nodes.map((n) => n.y), 0) + 340;
  return { nodes, w, h };
}

/** Local id of the Output added to a try that has a picture result but no Output of its own. */
export const TRY_OUTPUT_ID = 'output';

/** The node whose picture a try is about: its focus, else the last picture-making node that nothing else uses. */
function pictureNodeOf(t: Try, registry: Registry): string | undefined {
  const makesImage = (s: TrySpec) => !!registry.get(s.type)?.outputs.image;
  const focus = t.nodes.find((n) => n.id === t.focus);
  if (focus && makesImage(focus)) return focus.id;
  const used = new Set(t.wires.map((w) => w.split('>')[0].split('.')[0]));
  const open = t.nodes.filter((n) => makesImage(n) && !used.has(n.id));
  return (open[open.length - 1] ?? t.nodes.filter(makesImage).pop())?.id;
}

/**
 * What the viewer should show for a try, and its nodes and wires with one Output added.
 * The Output (the same "Output" node as in every project, set to "Include in export: off" so opening the project exports nothing)
 * is wired from the try's picture, so the owner always looks at an Output, like in a real project. A try that already has its own
 * Output keeps it and is viewed there. A try with no picture (a sound or app-wide change) gets no Output and views its focus node.
 */
export function tryWithOutput(t: Try, registry: Registry): { nodes: TrySpec[]; wires: string[]; view: string | undefined } {
  const own = t.nodes.find((n) => registry.get(n.type)?.category === 'output' && registry.get(n.type)?.inputs.image);
  if (own) return { nodes: t.nodes, wires: t.wires, view: own.id };
  const pic = pictureNodeOf(t, registry);
  if (!pic) return { nodes: t.nodes, wires: t.wires, view: t.focus };
  return { nodes: [...t.nodes, { id: TRY_OUTPUT_ID, type: 'image-out', params: { enabled: false } }], wires: [...t.wires, `${pic}>${TRY_OUTPUT_ID}`], view: TRY_OUTPUT_ID };
}

const COLORS = ['#6aa9ff', '#ff9a6a', '#7fd68a', '#d78aff'];

/**
 * The project for ONE try: only that try's nodes and wires (in its frame) plus an Output, and `whatsNew` listing every try for the
 * Tries panel. Going to another try replaces the graph with that try's own project (see ui/whats-new/switchTry), so the graph is
 * never heavy and nothing from another try runs or changes the one being looked at.
 */
export function buildTryProject(version: string, tryId: string, registry: Registry): GraphDoc {
  const tries = triesFor(version);
  const idx = Math.max(0, tries.findIndex((t) => t.id === tryId));
  const t = tries[idx];
  const prefix = `t${idx + 1}_`;
  const frame = `f${idx + 1}`;
  const edges: Edge[] = [];
  const out = t ? tryWithOutput(t, registry) : null;
  const nodes = t && out ? layTry({ ...t, nodes: out.nodes, wires: out.wires }, prefix, frame, edges).nodes : [];
  const views = tries.map((x) => tryWithOutput(x, registry).view);
  const whatsNew: WhatsNewInfo = {
    version,
    mode: isBeta(version) ? 'beta' : 'release',
    ...(t ? { single: t.id } : {}),
    tries: tries.map((x, i) => ({
      id: x.id,
      version: x.version,
      title: x.title,
      steps: x.steps,
      expect: x.expect,
      ...(x.where ? { where: x.where } : {}),
      frame: `f${i + 1}`,
      ...(views[i] ? { focus: `t${i + 1}_${views[i]}` } : {}),
    })),
  };
  return {
    schema: 'rsmps/graph',
    version: 2,
    edition: currentEdition(),
    name: whatsNewTitle(version),
    project: { ...DEFAULT_PROJECT, width: 1280, height: 720, fps: 24, duration: 4, loop: true, ...(t?.project ?? {}) },
    nodes,
    edges,
    frames: t ? [{ id: frame, label: t.title, color: COLORS[idx % COLORS.length] }] : [],
    whatsNew,
  };
}

/** The project to open: the try `firstId` (default: the first one). */
export function buildWhatsNewProject(version: string, registry: Registry, firstId?: string): GraphDoc {
  return buildTryProject(version, firstId ?? triesFor(version)[0]?.id ?? '', registry);
}
