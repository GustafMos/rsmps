/**
 * Builds the "Test this beta" / "What's new in <version>" project from the tries in ./tries. See ./types.ts.
 */
import { DEFAULT_PROJECT, type Edge, type FrameBox, type GraphDoc, type NodeInstance } from '../../engine/types';
import type { Try, WhatsNewInfo } from './types';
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

/** '0.80.0-beta.9' -> true. */
export const isBeta = (version: string): boolean => version.includes('-');

/** '0.80.0-beta.9' -> '0.80.0'; '0.80.0' -> '0.80.0'. */
export const baseVersion = (version: string): string => version.split('-')[0];

/** Every try written so far, all versions. */
export const ALL_TRIES: Try[] = [...B1, ...B2, ...B3, ...B4, ...B5, ...B6, ...B7, ...B8, ...B9, ...B10, ...B11, ...B12, ...B13, ...B14];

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
  return isBeta(version) ? 'Test this beta' : `What's new in ${baseVersion(version).replace(/\.0$/, '').replace(/^(\d+)\.(\d)0$/, '$1.$2')}`;
}

const STEP_X = 300;
const STEP_Y = 300;
const GAP = 140;
const COLUMNS = 2;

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
  const nodes = t.nodes.map((s): NodeInstance => {
    const d = dep(`${prefix}${s.id}`);
    const l = lane.get(d) ?? 0;
    lane.set(d, l + 1);
    maxD = Math.max(maxD, d);
    maxL = Math.max(maxL, l);
    return { id: `${prefix}${s.id}`, type: s.type, x: s.at ? s.at[0] : d * STEP_X, y: s.at ? s.at[1] : l * STEP_Y, params: s.params ?? {}, ...(s.label ? { label: s.label } : {}), ...(s.off ? { bypass: true } : {}), frame };
  });
  const w = Math.max(...nodes.map((n) => n.x), 0) + 320;
  const h = Math.max(...nodes.map((n) => n.y), 0) + 340;
  return { nodes, w, h };
}

/** The project: one frame per try (labelled with its number and title), laid out in a grid, plus `whatsNew` for the Tries panel. */
export function buildWhatsNewProject(version: string): GraphDoc {
  const tries = triesFor(version);
  const edges: Edge[] = [];
  const frames: FrameBox[] = [];
  const laid = tries.map((t, i) => {
    const prefix = `t${i + 1}_`;
    const frame = `f${i + 1}`;
    frames.push({ id: frame, label: t.title, color: ['#6aa9ff', '#ff9a6a', '#7fd68a', '#d78aff'][i % 4] });
    return layTry(t, prefix, frame, edges);
  });
  // Grid: each column as wide as its widest frame, each row as tall as its tallest.
  const colW: number[] = [];
  const rowH: number[] = [];
  laid.forEach((l, i) => {
    const c = i % COLUMNS;
    const r = Math.floor(i / COLUMNS);
    colW[c] = Math.max(colW[c] ?? 0, l.w + GAP);
    rowH[r] = Math.max(rowH[r] ?? 0, l.h + GAP);
  });
  const nodes: NodeInstance[] = laid.flatMap((l, i) => {
    const c = i % COLUMNS;
    const r = Math.floor(i / COLUMNS);
    const ox = colW.slice(0, c).reduce((a, b) => a + b, 0);
    const oy = rowH.slice(0, r).reduce((a, b) => a + b, 0);
    return l.nodes.map((n) => ({ ...n, x: n.x + ox, y: n.y + oy }));
  });
  const whatsNew: WhatsNewInfo = {
    version,
    mode: isBeta(version) ? 'beta' : 'release',
    tries: tries.map((t, i) => ({
      id: t.id,
      version: t.version,
      title: t.title,
      steps: t.steps,
      expect: t.expect,
      ...(t.where ? { where: t.where } : {}),
      frame: `f${i + 1}`,
      ...(t.focus ? { focus: `t${i + 1}_${t.focus}` } : {}),
    })),
  };
  return {
    schema: 'rsmps/graph',
    version: 2,
    name: whatsNewTitle(version),
    project: { ...DEFAULT_PROJECT, width: 1280, height: 720, fps: 24, duration: 4, loop: true },
    nodes,
    edges,
    frames,
    whatsNew,
  };
}
