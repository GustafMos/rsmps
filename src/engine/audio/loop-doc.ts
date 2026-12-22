/**
 * Sound through groups. The audio graph has no groups: `soundDoc` returns the document with every audio / MIDI wire that goes through a
 * group replaced by a wire from its real source. A Loop Group treats the sound as data on its own loop: each output gets an internal node
 * (`<group path>/~loop:<port>`, the short fade at each restart) fed by CLONES of everything upstream (`<that id>/<node id>`) that read the
 * loop's clock, so the same source also wired directly keeps the project's time. Live sources have no past and pass through unlooped.
 *
 * Pure; the same object comes back when no sound goes through a group. Runs in the audio worklet: no image code here (so group records are
 * read straight from the params; loop-doc.test.ts keeps the constants equal to group.ts). Contract: docs/ENGINE.md, "Sound through groups".
 */
import type { Registry } from '../define';
import { contentSeconds, loopSettingsOf, repeatTime, restartSeconds, RUN_ON, type LoopSettings } from '../lib/own-loop';
import type { AnyNodeDef, Edge, GraphDoc, NodeInstance } from '../types';
import { defineAudio, type AudioKernel, type AudioTime } from './types';

const GROUP = 'group';
const IN = '@in';
const OUT = '@out';
const MAX_DEPTH = 8;
export const SOUND_LOOP_TYPE = 'sound-loop';
/** Length of the fade out / in around a restart, seconds. */
export const LOOP_FADE_SECONDS = 0.005;
/** A restart closer than this to a sample (in samples) counts as on it: float noise must not move it. */
const EPS = 1e-3;

/** One loop a wire goes through: the id of its internal node and the group's settings. */
export interface SoundLoop {
  id: string;
  loop: LoopSettings;
}

/** A node of the document `soundDoc` returns. */
export interface SoundNode extends NodeInstance {
  /** A clone: the id of the node it copies (seeds, meters and UI messages use it). */
  cloneOf?: string;
  /** The loops whose time it runs on, outermost first. Absent = the project's time. */
  clock?: SoundLoop[];
}

/* ------------------------------------------------------- the loop node ------------------------------------------------------------- */

const loopKernel = defineAudio({
  create: () => ({ held: new Uint8Array(16 * 128), count: 0, expected: -1 }),
  process(st, io) {
    const t = io.time;
    const n = io.frames;
    const out = io.midiOut.midi;
    // a restart (or a seek) is a jump of the loop's clock: notes held over it are released
    if (t.playing && t.sample !== st.expected && st.count > 0) {
      for (let k = 0; k < st.held.length; k++) {
        if (!st.held[k]) continue;
        out.push({ type: 'off', note: k & 127, velocity: 0, value: 0, offset: 0, channel: k >> 7 });
        st.held[k] = 0;
      }
      st.count = 0;
    }
    st.expected = t.sample + n;
    const events = io.midiIn.midi;
    for (let i = 0; i < events.length; i++) {
      const ev = events[i];
      if (ev.type === 'on' || ev.type === 'off') {
        const k = (ev.channel & 15) * 128 + (ev.note & 127);
        const on = ev.type === 'on' ? 1 : 0;
        st.count += on - st.held[k];
        st.held[k] = on;
      }
      out.push(ev);
    }
    const src = io.in.audio;
    if (!src) return;
    const [l, r] = io.out.audio;
    const since = t.since ?? Infinity;
    const until = t.until ?? Infinity;
    const fade = LOOP_FADE_SECONDS * io.sampleRate;
    for (let i = 0; i < n; i++) {
      // from the clock only: down to the cut, up after it
      let g = 1;
      if (t.playing) {
        const a = (since + i) / fade;
        const b = (until - i) / fade;
        if (a < g) g = a;
        if (b < g) g = b;
        if (g < 0) g = 0;
      }
      l[i] = src[0][i] * g;
      r[i] = src[1][i] * g;
    }
  },
}) as AudioKernel;

export const SOUND_LOOP_DEF = {
  id: SOUND_LOOP_TYPE,
  title: 'Sound Loop',
  category: 'audio-fx',
  inputs: { audio: { type: 'audio' }, midi: { type: 'midi' } },
  outputs: { audio: { type: 'audio' }, midi: { type: 'midi' } },
  params: {},
  audio: loopKernel,
} as unknown as AnyNodeDef;

/** The definition of a node of a `soundDoc`: the loop node is not in the registry. */
export const soundDef = (registry: Pick<Registry, 'get'>, type: string): AnyNodeDef | undefined => (type === SOUND_LOOP_TYPE ? SOUND_LOOP_DEF : registry.get(type));

/* ---------------------------------------------------------- the clock -------------------------------------------------------------- */

/**
 * Put `out` (a clone's time) where project sample `sample` is inside `loops`, and return for how many samples it runs on without a jump.
 * The restarts are the picture's (`repeatTime`, `restartSeconds`); between two of them the sound runs at its own speed. No allocation.
 */
export function loopTime(out: AudioTime, main: AudioTime, loops: readonly SoundLoop[], sample: number, sampleRate: number): number {
  let c = sample / sampleRate; // the time inside the loops walked so far, in the pictures' seconds
  let speed = 1; // how much faster than real time that runs
  let since = Infinity; // real seconds since the last jump, and until the next
  let until = Infinity;
  let period = Infinity;
  let started = true;
  for (let i = 0; i < loops.length; i++) {
    const p = loops[i].loop;
    const x = c * p.speed + p.start;
    speed *= p.speed;
    let v = repeatTime(c, p);
    if (p.keepRunning) {
      if (x < 0) {
        started = false; // still before the beginning: silent
        until = Math.min(until, -x / speed);
      }
    } else {
      const content = contentSeconds(p);
      if (((content - v) / speed) * sampleRate < EPS) v = 0;
      since = Math.min(since, v / speed);
      until = Math.min(until, (content - v) / speed);
      period = Math.min(period, restartSeconds(p) / (speed / p.speed));
    }
    c = v;
  }
  out.sample = Math.floor((c / speed) * sampleRate + EPS);
  out.seconds = out.sample / sampleRate;
  out.since = Math.floor(since * sampleRate + EPS);
  out.until = until * sampleRate;
  out.bpm = main.bpm;
  out.item = main.item;
  out.playing = main.playing && started;
  out.loop = period !== Infinity;
  out.duration = out.loopSeconds = period !== Infinity ? period : RUN_ON;
  const run = Math.ceil(until * sampleRate - EPS);
  return run >= 1 ? run : 1;
}

/* ---------------------------------------------------------- the document ----------------------------------------------------------- */

interface Port {
  id: string;
  type: string;
}
const list = <T,>(v: unknown): T[] => (Array.isArray(v) ? (v as T[]) : []);
const isStream = (t: unknown): boolean => t === 'audio' || t === 'midi';

/** A sound wire goes out of a group (the only case where anything has to change). */
function soundLeavesAGroup(doc: GraphDoc): boolean {
  let groups: Map<string, NodeInstance> | null = null;
  for (const n of doc.nodes) if (n.type === GROUP) (groups ??= new Map()).set(n.id, n);
  if (!groups) return false;
  for (const e of doc.edges) {
    const g = groups.get(e.from.node);
    if (g && list<Port>(g.params.outputs).some((p) => p.id === e.from.port && isStream(p.type))) return true;
  }
  return false;
}

/** Where a wire really comes from: a top-level node, and the loops it went through on the way (outermost first). */
interface Source {
  node: string;
  port: string;
  loops: SoundLoop[];
}

interface Level {
  nodes: Map<string, NodeInstance>;
  into: Map<string, Edge[]>;
  /** What feeds a group input of this level from outside. */
  input: (port: string) => Source | null;
  path: string;
  depth: number;
}

const levelOf = (nodes: NodeInstance[], edges: Edge[], input: Level['input'], path: string, depth: number): Level => {
  const into = new Map<string, Edge[]>();
  for (const e of edges) {
    const l = into.get(e.to.node);
    if (l) l.push(e);
    else into.set(e.to.node, [e]);
  }
  return { nodes: new Map(nodes.map((n) => [n.id, n])), into, input, path, depth };
};

/** The last wire into `node.port` (the one that counts). */
const wireInto = (level: Level, node: string, port: string): Edge | undefined => {
  const l = level.into.get(node);
  if (l) for (let i = l.length - 1; i >= 0; i--) if (l[i].to.port === port) return l[i];
  return undefined;
};

function resolve(level: Level, ref: { node: string; port: string }, busy: Set<string>): Source | null {
  if (ref.node === IN) return level.input(ref.port);
  const n = level.nodes.get(ref.node);
  if (!n) return null;
  if (n.type !== GROUP) return level.path ? null : { node: n.id, port: ref.port, loops: [] };
  const path = level.path + n.id;
  const key = `${path}:${ref.port}`;
  const out = list<Port>(n.params.outputs).find((p) => p.id === ref.port);
  if (!out || busy.has(key) || level.depth >= MAX_DEPTH) return null;
  busy.add(key);
  const outer = (port: string): Source | null => {
    const e = wireInto(level, n.id, port);
    return e ? resolve(level, e.from, busy) : null;
  };
  let found: Source | null = null;
  if (n.bypass) {
    // like the pictures: each output passes the first unused input of its kind through
    const used = new Set<string>();
    for (const o of list<Port>(n.params.outputs)) {
      const i = list<Port>(n.params.inputs).find((p) => !used.has(p.id) && p.type === o.type);
      if (i) used.add(i.id);
      if (o.id === ref.port) found = i ? outer(i.id) : null;
    }
  } else {
    const inner = levelOf(list<NodeInstance>(n.params.nodes), list<Edge>(n.params.edges), outer, `${path}/`, level.depth + 1);
    const e = wireInto(inner, OUT, ref.port);
    found = e ? resolve(inner, e.from, busy) : null;
    if (found && n.params.kind === 'loop') found = { ...found, loops: [{ id: `${path}/~loop:${ref.port}`, loop: loopSettingsOf((k) => n.params[k]) }, ...found.loops] };
  }
  busy.delete(key);
  return found;
}

function build(doc: GraphDoc, registry: Pick<Registry, 'get'>): GraphDoc {
  const top = levelOf(doc.nodes, doc.edges, () => null, '', 0);
  const streamType = (node: string, port: string): boolean => {
    const n = top.nodes.get(node);
    const def = n && n.type !== GROUP ? registry.get(n.type) : undefined;
    return !!def?.audio && isStream(def.inputs[port]?.type);
  };
  const sources = new Map<Edge, Source | null>();
  const sourceOf = (e: Edge): Source | null => {
    let s = sources.get(e);
    if (s === undefined) sources.set(e, (s = resolve(top, e.from, new Set())));
    return s;
  };

  /** Can this node be run again on another clock? Not a live source, nor something that only processes live sound. */
  const memo = new Map<string, boolean>();
  const loopable = (id: string): boolean => {
    const have = memo.get(id);
    if (have !== undefined) return have;
    memo.set(id, false);
    const kernel = registry.get(top.nodes.get(id)?.type ?? '')?.audio;
    let yes = false;
    if (kernel && !kernel.liveInput && !kernel.liveMidi) {
      const wires = (top.into.get(id) ?? []).filter((e) => streamType(id, e.to.port));
      yes = !!kernel.followsTransport || wires.length === 0 || wires.some((e) => {
        const s = sourceOf(e);
        return !!s && loopable(s.node);
      });
    }
    memo.set(id, yes);
    return yes;
  };

  const nodes: SoundNode[] = [...doc.nodes];
  const edges: Edge[] = [];
  const made = new Set<string>();

  /** The end a wire from `src` starts at, for a reader that runs on `clock`; makes the loop nodes and clones it needs. */
  const wire = (src: Source, clock: SoundLoop[]): Edge['from'] => {
    if (!loopable(src.node)) return { node: src.node, port: src.port };
    const full = src.loops.length ? [...clock, ...src.loops] : clock;
    if (!full.length) return { node: src.node, port: src.port };
    const prefix = full.map((l) => l.id).join('/');
    const cloneId = `${prefix}/${src.node}`;
    if (!made.has(cloneId)) {
      made.add(cloneId);
      const inst = top.nodes.get(src.node)!;
      nodes.push({ ...inst, id: cloneId, cloneOf: inst.id, clock: full });
      const inputs = registry.get(inst.type)!.inputs;
      for (const e of top.into.get(inst.id) ?? []) {
        if (!isStream(inputs[e.to.port]?.type)) continue;
        const s = sourceOf(e);
        if (s) edges.push({ id: `${cloneId}:${e.id}`, from: wire(s, full), to: { node: cloneId, port: e.to.port } });
      }
    }
    const type = registry.get(top.nodes.get(src.node)!.type)!.outputs[src.port]?.type === 'midi' ? 'midi' : 'audio';
    let from: Edge['from'] = { node: cloneId, port: src.port };
    // one loop node per loop gone through, the innermost first
    for (let i = src.loops.length - 1; i >= 0; i--) {
      const on = full.slice(0, clock.length + i + 1);
      const id = on.map((l) => l.id).join('/');
      if (!made.has(id)) {
        made.add(id);
        nodes.push({ id, type: SOUND_LOOP_TYPE, x: 0, y: 0, params: {}, clock: on });
        edges.push({ id: `${id}:in`, from, to: { node: id, port: type } });
      }
      from = { node: id, port: type };
    }
    return from;
  };

  for (const e of doc.edges) {
    const from = top.nodes.get(e.from.node);
    if (from?.type !== GROUP || !streamType(e.to.node, e.to.port)) {
      edges.push(e);
      continue;
    }
    const s = sourceOf(e);
    // a port that says sound but is fed by something else (a file from outside) stays silent
    const def = s && registry.get(top.nodes.get(s.node)!.type);
    if (s && def && isStream(def.outputs[s.port]?.type)) edges.push({ ...e, from: wire(s, []) });
  }
  return { ...doc, nodes, edges };
}

const docs = new WeakMap<GraphDoc, GraphDoc>();

/** The document the sound is made from. The same object when no sound goes through a group. Memoised per document object. */
export function soundDoc(doc: GraphDoc, registry: Pick<Registry, 'get'>): GraphDoc {
  let hit = docs.get(doc);
  if (!hit) {
    hit = soundLeavesAGroup(doc) ? build(doc, registry) : doc;
    docs.set(doc, hit);
  }
  return hit;
}
