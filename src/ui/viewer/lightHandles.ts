/**
 * The maths behind the lamp handles on the picture (LightOverlay.tsx). Pure: no DOM, no GPU.
 *
 * Which lamps: the 3D Light nodes that feed the Relight, Depth Smoke, Depth Fire & Smoke or 3D Scene whose picture is being viewed (that node itself, or one the viewed
 * node is fed by), directly or through other model nodes, on the graph level on screen. Where they are drawn and what a drag means
 * reuses gizmoMath.ts, with the camera the picture is drawn with.
 */
import { defOf } from '../../engine/group';
import type { Registry } from '../../engine/define';
import type { Edge, GraphDoc, ModelPart } from '../../engine/types';
import { projectPoint, type Lens, type V3 } from './gizmoMath';

type LampSpec = NonNullable<ModelPart['light']>;

export type HostKind = 'relight' | 'scene' | 'smoke';

export interface LampRef {
  id: string;
  /** The node between the lamp and the host that may move it (an Array 3D, a Scatter...), or null when it is wired straight in. */
  via: string | null;
  /** A wire into the lamp's Motion socket carries it. */
  motion: boolean;
  /** The wire into the host that brings this lamp: its far end gives the parts as the host gets them. */
  feed: Edge;
}

export interface LightHost {
  id: string;
  kind: HostKind;
  lamps: LampRef[];
}

const HOSTS: Record<string, { kind: HostKind; port: string }> = { relight: { kind: 'relight', port: 'lights' }, 'scene-3d': { kind: 'scene', port: 'models' }, 'smoke-from-depth': { kind: 'smoke', port: 'lights' }, 'depth-fire-smoke': { kind: 'smoke', port: 'lights' } };

/** The 3D Light nodes feeding a Relight or 3D Scene, in wiring order, each once. */
export function lampsFeeding(level: GraphDoc, hostId: string, registry: Pick<Registry, 'get'>): LampRef[] {
  const host = level.nodes.find((n) => n.id === hostId);
  const spec = host && HOSTS[host.type];
  if (!host || !spec || host.bypass) return [];
  const out: LampRef[] = [];
  const carries = (e: Edge): boolean => {
    const from = level.nodes.find((n) => n.id === e.from.node);
    if (!from) return false;
    const def = defOf(registry, from);
    return (def?.outputs as Record<string, { type: string }> | undefined)?.[e.from.port]?.type === 'model';
  };
  const walk = (id: string, via: string | null, feed: Edge, seen: Set<string>) => {
    const node = level.nodes.find((n) => n.id === id);
    if (!node || seen.has(id)) return;
    seen.add(id);
    if (node.type === 'light-3d') {
      if (!node.bypass && !out.some((l) => l.id === id)) out.push({ id, via, motion: level.edges.some((e) => e.to.node === id && e.to.port === 'motion'), feed });
      return;
    }
    for (const e of level.edges) if (e.to.node === id && carries(e)) walk(e.from.node, via ?? id, feed, seen);
  };
  for (const e of level.edges) if (e.to.node === hostId && e.to.port === spec.port && carries(e)) walk(e.from.node, null, e, new Set());
  return out;
}

/**
 * The host whose lamps get handles: the Relight or 3D Scene nearest upstream of the viewed node (itself included) that has lamps. A
 * selected Light that feeds another one upstream takes that one instead. `viewed` = the viewed node as an id of this level.
 */
export function lightHost(level: GraphDoc, registry: Pick<Registry, 'get'>, viewed: string | null, selected: string | null): LightHost | null {
  if (!viewed || !level.nodes.some((n) => n.id === viewed)) return null;
  const found: LightHost[] = [];
  const seen = new Set<string>();
  const todo = [viewed];
  while (todo.length) {
    const id = todo.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const node = level.nodes.find((n) => n.id === id);
    if (node && HOSTS[node.type]) {
      const lamps = lampsFeeding(level, id, registry);
      if (lamps.length) found.push({ id, kind: HOSTS[node.type].kind, lamps });
    }
    for (const e of level.edges) if (e.to.node === id) todo.push(e.from.node);
  }
  return found.find((h) => h.lamps.some((l) => l.id === selected)) ?? found[0] ?? null;
}

export interface Box {
  l: number;
  t: number;
  w: number;
  h: number;
}

export interface DotPlace {
  /** Where the dot is drawn (overlay px). */
  x: number;
  y: number;
  /** The point is outside the picture (or behind the camera): the dot waits at the frame's edge. */
  off: boolean;
  /** Which way it lies from there (radians, screen: y down). */
  angle: number;
}

/**
 * Where the dot of a point of the scene goes: on it, or at the edge of the picture (`frame`, kept inside the overlay of `bw` x `bh`)
 * pointing towards it.
 */
export function placeDot(l: Lens, p: V3, frame: Box, bw: number, bh: number, pad = 16): DotPlace {
  const pr = projectPoint(l, p);
  const lo = { x: Math.max(frame.l, 0) + pad, y: Math.max(frame.t, 0) + pad };
  const hi = { x: Math.max(lo.x, Math.min(frame.l + frame.w, bw) - pad), y: Math.max(lo.y, Math.min(frame.t + frame.h, bh) - pad) };
  let x = frame.l + pr.x * frame.w;
  let y = frame.t + pr.y * frame.h;
  if (!pr.visible) {
    // behind the camera: the side it is on, seen from the camera
    const d = [p[0] - l.pos[0], p[1] - l.pos[1], p[2] - l.pos[2]];
    let dx = d[0] * l.right[0] + d[1] * l.right[1] + d[2] * l.right[2];
    let dy = -(d[0] * l.up[0] + d[1] * l.up[1] + d[2] * l.up[2]);
    if (Math.hypot(dx, dy) < 1e-6) [dx, dy] = [0, 1];
    const k = (4 * (frame.w + frame.h)) / Math.hypot(dx, dy);
    x = frame.l + frame.w / 2 + dx * k;
    y = frame.t + frame.h / 2 + dy * k;
  }
  // inside the picture (with a little slack): on the point itself
  const inside = pr.visible && x >= frame.l - 1 && x <= frame.l + frame.w + 1 && y >= frame.t - 1 && y <= frame.t + frame.h + 1 && x >= 0 && x <= bw && y >= 0 && y <= bh;
  if (inside) return { x, y, off: false, angle: 0 };
  const cx = Math.min(hi.x, Math.max(lo.x, x));
  const cy = Math.min(hi.y, Math.max(lo.y, y));
  return { x: cx, y: cy, off: true, angle: Math.atan2(y - cy, x - cx) };
}

/** How far behind the subject a point is, along the camera's view (negative = in front of it). */
export const behind = (l: Pick<Lens, 'fwd'>, p: V3, subject: V3): number => (p[0] - subject[0]) * l.fwd[0] + (p[1] - subject[1]) * l.fwd[1] + (p[2] - subject[2]) * l.fwd[2];

/** The words shown while a lamp is dragged: which side of the subject it is on (behind = rim light) and its Z. */
export function depthWords(l: Pick<Lens, 'fwd'>, p: V3, subject: V3): string {
  const d = behind(l, p, subject);
  const side = d > 0.15 ? 'behind' : d < -0.15 ? 'in front' : 'level with it';
  return `${side} · Z ${p[2].toFixed(2)}`;
}

/** The two lines of a spot's cone, seen from the camera: from the lamp to these two points around the Aim point. */
export function coneEnds(l: Pick<Lens, 'fwd'>, pos: V3, aim: V3, coneDeg: number): [V3, V3] | null {
  const d: V3 = [aim[0] - pos[0], aim[1] - pos[1], aim[2] - pos[2]];
  const len = Math.hypot(...d);
  if (len < 1e-4) return null;
  // across the beam and across the view
  let s: V3 = [d[1] * l.fwd[2] - d[2] * l.fwd[1], d[2] * l.fwd[0] - d[0] * l.fwd[2], d[0] * l.fwd[1] - d[1] * l.fwd[0]];
  let n = Math.hypot(...s);
  if (n < 1e-4 * len) {
    s = [d[1], -d[0], 0];
    n = Math.hypot(...s) || 1;
  }
  const r = len * Math.tan((Math.min(170, Math.max(1, coneDeg)) * Math.PI) / 360);
  const at = (k: number): V3 => [aim[0] + (s[0] / n) * r * k, aim[1] + (s[1] / n) * r * k, aim[2] + (s[2] / n) * r * k];
  return [at(1), at(-1)];
}

/** Where a lamp's part really is (its matrix applied to the light's own place and direction), column-major like the renderers. */
export function partPlace(matrix: readonly number[], light: Pick<LampSpec, 'pos' | 'dir'>): { pos: V3; dir: V3; scale: number } {
  const m = matrix;
  const pos = [0, 1, 2].map((i) => m[i] * light.pos[0] + m[4 + i] * light.pos[1] + m[8 + i] * light.pos[2] + m[12 + i]) as V3;
  const turned = [0, 1, 2].map((i) => m[i] * light.dir[0] + m[4 + i] * light.dir[1] + m[8 + i] * light.dir[2]) as V3;
  const n = Math.hypot(...turned) || 1;
  return { pos, dir: [turned[0] / n, turned[1] / n, turned[2] / n], scale: Math.hypot(m[0], m[1], m[2]) || 1 };
}

/* ------------------------------------------------ while playing ------------------------------------------------ */

/** What can change over time, worked out once per graph and host: only these are asked for again while playing. */
export interface Moves {
  camera: boolean;
  /** Lamps with keyed settings. */
  keyed: string[];
  /** Lamps with a wired value that changes. */
  vals: string[];
  /** Lamps carried somewhere by a node that moves them. */
  carried: string[];
}

export function whatMoves(s: {
  /** A camera is wired into the host and used. */
  wiredCamera: boolean;
  cameraVaries: boolean;
  /** The host has keyed settings: without a wired camera they may move its own. */
  hostKeyed: boolean;
  lamps: readonly { id: string; keyed: boolean; valueVaries: boolean; carriedVaries: boolean }[];
}): Moves {
  const ids = (f: (l: (typeof s.lamps)[number]) => boolean) => s.lamps.filter(f).map((l) => l.id);
  return {
    camera: s.wiredCamera ? s.cameraVaries : s.hostKeyed,
    keyed: ids((l) => l.keyed),
    vals: ids((l) => l.valueVaries),
    carried: ids((l) => l.carriedVaries),
  };
}

/** Does anything this lamp's handles depend on move? */
export const lampMoves = (m: Moves, id: string): boolean => m.camera || m.keyed.includes(id) || m.vals.includes(id) || m.carried.includes(id);
export const anythingMoves = (m: Moves): boolean => m.camera || m.keyed.length + m.vals.length + m.carried.length > 0;

/** Answers slower than this on average would put the handles visibly behind the picture. */
export const SLOW_ANSWER_MS = 150;
export const SLOW_ANSWER_COUNT = 4;

/** Rolling mean of the last answers (ms). One slow first answer alone does not count. */
export function answersTooSlow(times: readonly number[]): boolean {
  const last = times.slice(-SLOW_ANSWER_COUNT);
  return last.length >= 2 && last.reduce((a, b) => a + b, 0) / last.length > SLOW_ANSWER_MS;
}
