/**
 * The Key button: turn a setting into keyframes with real wires. Pure functions on a graph (no UI), so the editor and the tests share them.
 *
 * - A number setting is keyed by a Keyframes node (one curve per setting, extra curves are extra outputs "Number 2", "Number 3"...).
 * - A color setting is keyed by a Color Keyframes node (its stops in time order; the Pace curve places each stop at its time).
 * - A vector setting (Move, Stretch...) is keyed by a Motion Path node in its "Two curves" mode.
 * - A curve setting over a value or the colour wheel (Curves' Master, Hue vs Sat...) is keyed by a Curve Keyframes node (one whole curve per key).
 * A key sits at a place in the loop (0..1) = play-head time divided by the project length, like every other curve in the app.
 */
import { clockOf } from '../../engine/lib/clock';
import { addNode, connect } from '../../engine/graph';
import type { Registry } from '../../engine/define';
import { curveAtTime, evalCurve, isCurve, MAX_CURVE_KEYS, MIN_KEY_GAP, normalizeCurve, readCurveKeys, type CurveBlend } from '../../engine/lib/util-curve';
import { defOf } from '../../engine/group';
import { mixColors } from '../../engine/lib/util-color';
import type { ColorValue, CurveKey, CurveValue, GraphDoc, NodeInstance, ParamDef } from '../../engine/types';
import { MAX_CHANNELS } from '../../engine/nodes/math/keyframes.node';
import { isPerSecond } from '../../engine/lib/rate-clock';

export type KeyKind = 'number' | 'color' | 'vector' | 'curve';
/** none = not keyed; keyed = keyed but no key at this time; here = a key exists at this time. */
export type KeyState = 'none' | 'keyed' | 'here';

export interface Keying {
  node: NodeInstance;
  kind: KeyKind;
  /** Keyframes: which curve (1 = `curve`, 2 = `curve2`...). */
  channel: number;
}

/** What a setting row can be keyed as, or null (switches, lists, text, whole-number settings, ranges...). */
export function keyKindOf(nodeType: string, p: ParamDef): KeyKind | null {
  if (nodeType.startsWith('keyframes') || nodeType === 'curve-remap') return null;
  if (p.type === 'color') return 'color';
  if (p.type === 'curve') return p.axis === 'value' || p.axis === 'hue' ? 'curve' : null; // a curve over time is already an animation
  if (p.type === 'vec2') return p.range ? null : 'vector';
  if (p.type === 'number') return p.integer || p.unit === 'cycles' ? null : 'number';
  return null;
}

const curveParam = (channel: number) => (channel <= 1 ? 'curve' : `curve${channel}`);
const outPort = (channel: number) => (channel <= 1 ? 'value' : `value${channel}`);
const channelOfPort = (port: string): number => (port === 'value' ? 1 : /^value(\d+)$/.test(port) ? Number(port.slice(5)) : 0);

export interface Clock {
  /** Play-head time in seconds. */
  seconds: number;
  duration: number;
  fps: number;
}

/**
 * The clock the keyframe UI works on: one MASTER LOOP (the keyframe node animates from `phase`). With no `loopLength` set this is the plain
 * play-head time and the project length, as before; with one, the time wraps into the loop.
 */
export function keyClockOf(project: { duration: number; fps: number; loopLength?: number }, seconds: number): Clock {
  const loop = project.loopLength;
  if (!(typeof loop === 'number' && loop > 0)) return { seconds, duration: project.duration, fps: project.fps };
  return { seconds: seconds % loop, duration: loop, fps: project.fps };
}

/** Play-head frame -> position in the master loop (0..1). With no `loopLength` it is the old frame / totalFrames. */
export function loopPhase(frame: number, totalFrames: number, project: { duration: number; fps: number; loopLength?: number }): number {
  if (!(typeof project.loopLength === 'number' && project.loopLength > 0)) return frame / totalFrames;
  const n = clockOf({ ...project, loop: true }).loopFrames;
  return (frame % n) / n;
}

/** Play-head frame -> the scrubber's position (0..1). Keep going and live runs count past the length, so the bar stays full instead of running on. */
export function scrubPosition(frame: number, totalFrames: number): number {
  return Math.min(1, Math.max(0, (frame + 0.5) / Math.max(1, totalFrames)));
}

/** Where in the loop (0..1) a time falls. */
export const loopPosition = (c: Clock): number => Math.min(1, Math.max(0, c.duration > 0 ? c.seconds / c.duration : 0));
export const keyTolerance = (c: Clock): number => Math.max(MIN_KEY_GAP, 0.25 / Math.max(1, c.fps * c.duration));
/** The node plays its curve `repeat` times per loop: the position inside the curve. */
function curveT(node: NodeInstance, c: Clock): number {
  // counted per second the curve comes round every 1 / repeat seconds, whatever the loop
  if (isPerSecond(node.params, 'repeat')) {
    const u = c.seconds * Math.max(0, Number(node.params.repeat) || 0);
    return u - Math.floor(u);
  }
  const rep = Math.max(1, Math.round(Number(node.params.repeat) || 1));
  const u = loopPosition(c) * rep;
  return rep > 1 ? u - Math.floor(u) : u;
}

/** The keyframe node (if any) that feeds this setting through a wire of its own. */
export function findKeying(g: GraphDoc, nodeId: string, key: string): Keying | null {
  const e = g.edges.find((x) => x.to.node === nodeId && x.to.port === key);
  const src = e && g.nodes.find((n) => n.id === e.from.node);
  if (!e || !src) return null;
  if (src.type === 'keyframes') {
    const channel = channelOfPort(e.from.port);
    return channel ? { node: src, kind: 'number', channel } : null;
  }
  if (src.type === 'keyframes-color' && e.from.port === 'color') return { node: src, kind: 'color', channel: 1 };
  if (src.type === 'keyframes-curve' && e.from.port === 'curve') return { node: src, kind: 'curve', channel: 1 };
  if (src.type === 'keyframes-xy' && e.from.port === 'position' && src.params.mode === 'curves') return { node: src, kind: 'vector', channel: 1 };
  return null;
}

const asCurve = (v: unknown): CurveValue => normalizeCurve(v as CurveValue);
const keyAtT = (curve: CurveValue, t: number, tol: number): number => curve.keys.findIndex((k) => Math.abs(k.t - t) <= tol);

function colorStops(node: NodeInstance): [number, number, number][] {
  const raw = node.params.palette;
  return Array.isArray(raw) && raw.length ? (raw as [number, number, number][]) : [[0, 0, 0]];
}
/** Time of each stop (the Pace curve has a key per stop when the Key button made it; otherwise the stops are spread evenly over the loop). */
function stopTimes(node: NodeInstance): number[] {
  const stops = colorStops(node);
  const pace = asCurve(node.params.pace);
  const n = stops.length;
  const made = pace.keys.length === n && pace.keys.every((k, i) => Math.abs(k.v - (n > 1 ? i / (n - 1) : 0)) < 1e-6);
  return made ? pace.keys.map((k) => k.t) : stops.map((_, i) => (n > 1 ? i / (n - 1) : 0));
}

export function keyState(g: GraphDoc, nodeId: string, key: string, clock: Clock): KeyState {
  const k = findKeying(g, nodeId, key);
  if (!k) return 'none';
  const tol = keyTolerance(clock);
  const t = curveT(k.node, clock);
  if (k.kind === 'number') return keyAtT(asCurve(k.node.params[curveParam(k.channel)]), t, tol) >= 0 ? 'here' : 'keyed';
  if (k.kind === 'vector') {
    const x = keyAtT(asCurve(k.node.params.xCurve), t, tol) >= 0;
    const y = keyAtT(asCurve(k.node.params.yCurve), t, tol) >= 0;
    return x && y ? 'here' : 'keyed';
  }
  if (k.kind === 'curve') return readCurveKeys(k.node.params.keys).some((c) => Math.abs(c.t - t) <= tol) ? 'here' : 'keyed';
  return stopTimes(k.node).some((st) => Math.abs(st - t) <= tol) ? 'here' : 'keyed';
}

/** What the wire brings into the setting at this time (what the inspector shows for a keyed setting). */
export function valueAt(g: GraphDoc, nodeId: string, key: string, clock: Clock, projectLoop: boolean): unknown {
  const k = findKeying(g, nodeId, key);
  if (!k) return undefined;
  const t = curveT(k.node, clock);
  const loopFor = (mode: unknown) => mode === 'always' || (mode !== 'never' && projectLoop);
  if (k.kind === 'number') {
    const scale = Number(k.node.params.scale ?? 1);
    const offset = Number(k.node.params.offset ?? 0);
    return evalCurve(asCurve(k.node.params[curveParam(k.channel)]), t, { loop: loopFor(k.node.params.loop) }) * scale + offset;
  }
  if (k.kind === 'vector') {
    const loop = loopFor(k.node.params.loop);
    return [evalCurve(asCurve(k.node.params.xCurve), t, { loop }), evalCurve(asCurve(k.node.params.yCurve), t, { loop })];
  }
  if (k.kind === 'curve') {
    return curveAtTime(readCurveKeys(k.node.params.keys), t, { loop: loopFor(k.node.params.loop), blend: k.node.params.blend as CurveBlend, wrap: !!k.node.params.wrap, toEdit: true });
  }
  const stops = colorStops(k.node);
  const loop = loopFor(k.node.params.loop);
  const pos = Math.min(1, Math.max(0, evalCurve(asCurve(k.node.params.pace), t, { loop: false })));
  const list = loop && stops.length > 1 ? [...stops, stops[0]] : stops;
  if (list.length === 1) return [list[0][0], list[0][1], list[0][2], 1];
  const f = pos * (list.length - 1);
  const i = Math.min(list.length - 2, Math.floor(f));
  const a = list[i];
  const b = list[i + 1];
  return mixColors([a[0], a[1], a[2], 1], [b[0], b[1], b[2], 1], f - i, 'oklab');
}

/** Put (or move) a key on a curve. A new key is smooth; an existing key at this time keeps its shape and only takes the value. */
function withKey(curve: CurveValue, t: number, v: number, tol: number): CurveValue {
  const i = keyAtT(curve, t, tol);
  if (i >= 0) return { keys: curve.keys.map((k, j) => (j === i ? { ...k, v } : k)) };
  const keys: CurveKey[] = [...curve.keys, { t, v, interp: 'smooth' as const }].sort((a, b) => a.t - b.t);
  return { keys };
}

/** Is the setting's value something the key can hold (a finite number, a pair, a color, a curve)? */
function normalizeValue(kind: KeyKind, value: unknown): number | [number, number] | ColorValue | CurveValue | null {
  if (kind === 'curve') return isCurve(value) ? normalizeCurve(value) : null;
  if (kind === 'number') return typeof value === 'number' && Number.isFinite(value) ? value : null;
  if (kind === 'vector') return Array.isArray(value) && value.length >= 2 && Number.isFinite(value[0]) && Number.isFinite(value[1]) ? [value[0], value[1]] : null;
  return Array.isArray(value) && value.length >= 3 && value.slice(0, 3).every((c) => Number.isFinite(c)) ? [value[0], value[1], value[2], Number.isFinite(value[3]) ? value[3] : 1] : null;
}

export interface KeyOptions {
  /** A second setting of the same object goes on the Keyframes node that already feeds it (default). Off: a new node each time. */
  share: boolean;
  clock: Clock;
}
export interface KeyResult {
  graph: GraphDoc;
  /** The keyframe node that holds the key. */
  keyNode: string;
  /** What happened, in plain words, for the toast. */
  said: string;
  created: boolean;
}

const secondsText = (s: number) => `${Math.round(s * 100) / 100} s`;

/** The Key button: add a key for this setting at the play-head time, creating the keyframe node and its wire the first time. Null if it cannot be keyed. */
export function keySetting(g: GraphDoc, registry: Registry, nodeId: string, key: string, kind: KeyKind, value: unknown, opts: KeyOptions): KeyResult | null {
  const target = g.nodes.find((n) => n.id === nodeId);
  const val = normalizeValue(kind, value);
  if (!target || val === null) return null;
  const { clock } = opts;
  const tol = keyTolerance(clock);
  const when = secondsText(clock.seconds);
  const existing = findKeying(g, nodeId, key);

  if (existing && existing.kind === kind) {
    const node = existing.node;
    const t = curveT(node, clock);
    let params: Record<string, unknown>;
    if (kind === 'number') {
      const scale = Number(node.params.scale ?? 1) || 1;
      const offset = Number(node.params.offset ?? 0);
      const c = curveParam(existing.channel);
      params = { [c]: withKey(asCurve(node.params[c]), t, ((val as number) - offset) / scale, tol) };
    } else if (kind === 'vector') {
      const v = val as [number, number];
      params = { xCurve: withKey(asCurve(node.params.xCurve), t, v[0], tol), yCurve: withKey(asCurve(node.params.yCurve), t, v[1], tol) };
    } else if (kind === 'curve') {
      const keys = readCurveKeys(node.params.keys);
      const at = keys.findIndex((k) => Math.abs(k.t - t) <= tol);
      if (at >= 0) keys[at] = { t: keys[at].t, curve: val as CurveValue };
      else if (keys.length >= MAX_CURVE_KEYS) throw new Error(`That is the most keys one Curve Keyframes node holds (${MAX_CURVE_KEYS}). Remove one first.`);
      else keys.push({ t, curve: val as CurveValue });
      params = { keys: keys.sort((a, b) => a.t - b.t) };
    } else {
      const c = val as ColorValue;
      const stops = colorStops(node).map((s) => [s[0], s[1], s[2]] as [number, number, number]);
      const times = stopTimes(node);
      const at = times.findIndex((st) => Math.abs(st - t) <= tol);
      if (at >= 0) stops[at] = [c[0], c[1], c[2]];
      else {
        let idx = times.findIndex((st) => st > t);
        if (idx < 0) idx = stops.length;
        stops.splice(idx, 0, [c[0], c[1], c[2]]);
        times.splice(idx, 0, t);
      }
      const n = stops.length;
      const pace = { keys: times.map((tt, i) => ({ t: tt, v: n > 1 ? i / (n - 1) : 0, interp: 'linear' as const })) };
      params = { palette: stops, pace };
    }
    const nodes = g.nodes.map((n) => (n.id === node.id ? { ...n, params: { ...n.params, ...params } } : n));
    return { graph: { ...g, nodes }, keyNode: node.id, said: `Key saved at ${when}.`, created: false };
  }

  // not keyed yet: make the node and the wire. A wire already on the setting (from anything else) is left alone.
  if (g.edges.some((e) => e.to.node === nodeId && e.to.port === key)) return null;
  const t = loopPosition(clock);
  let graph = g;

  if (kind === 'number' && opts.share) {
    // the Keyframes node that already animates another setting of this object
    const feeding = g.edges.filter((e) => e.to.node === nodeId && g.nodes.find((n) => n.id === e.from.node)?.type === 'keyframes');
    const host = feeding.map((e) => g.nodes.find((n) => n.id === e.from.node)!).find((n) => !isPerSecond(n.params, 'repeat') && (n.params.repeat === undefined || Number(n.params.repeat) === 1));
    const channels = host ? Math.max(1, Math.round(Number(host.params.channels) || 1)) : 0;
    if (host && channels < MAX_CHANNELS) {
      const channel = channels + 1;
      const curve: CurveValue = { keys: [{ t, v: val as number, interp: 'smooth' }] };
      graph = { ...graph, nodes: graph.nodes.map((n) => (n.id === host.id ? { ...n, params: { ...n.params, channels: channel, [curveParam(channel)]: curve } } : n)) };
      graph = connect(graph, registry, { node: host.id, port: outPort(channel) }, { node: nodeId, port: key });
      return { graph, keyNode: host.id, said: `Added a key to the Keyframes node at ${when} (curve ${channel}).`, created: false };
    }
  }

  const siblings = g.edges.filter((e) => e.to.node === nodeId && /^keyframes/.test(g.nodes.find((n) => n.id === e.from.node)?.type ?? '')).map((e) => e.from.node);
  const spot = { x: target.x - 340, y: target.y + new Set(siblings).size * 230 };
  let made: { graph: GraphDoc; node: NodeInstance };
  let port: string;
  if (kind === 'number') {
    made = addNode(graph, registry, 'keyframes', spot, { curve: { keys: [{ t, v: val as number, interp: 'smooth' }] } });
    port = 'value';
  } else if (kind === 'vector') {
    const v = val as [number, number];
    made = addNode(graph, registry, 'keyframes-xy', spot, { mode: 'curves', xCurve: { keys: [{ t, v: v[0], interp: 'smooth' }] }, yCurve: { keys: [{ t, v: v[1], interp: 'smooth' }] } });
    port = 'position';
  } else if (kind === 'curve') {
    const def = defOf(registry, target);
    const p = def?.params[key] as ParamDef | undefined;
    // one key; the node holds it at every time until more are added. 'never' = no blend back across the loop end
    made = addNode(graph, registry, 'keyframes-curve', spot, { keys: [{ t, curve: val }], loop: 'never', wrap: p?.type === 'curve' && p.axis === 'hue' });
    port = 'curve';
  } else {
    const c = val as ColorValue;
    // one stop; the node holds it at every time until more keys are added. 'never' = no wrap back to the first color
    made = addNode(graph, registry, 'keyframes-color', spot, { palette: [[c[0], c[1], c[2]]], pace: { keys: [{ t, v: 0, interp: 'linear' }] }, loop: 'never' });
    port = 'color';
  }
  graph = connect(made.graph, registry, { node: made.node.id, port }, { node: nodeId, port: key });
  const what = kind === 'number' ? 'Keyframes' : kind === 'vector' ? 'Motion Path' : kind === 'curve' ? 'Curve Keyframes' : 'Color Keyframes';
  return { graph, keyNode: made.node.id, said: `Made a ${what} node and wired it in, with the first key at ${when}. Move the play head, change the value, then tap Key again.`, created: true };
}

