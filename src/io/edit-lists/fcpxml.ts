/**
 * FCPXML (Final Cut Pro X, Resolve). Items of a spine follow each other; an item connected to another has its `offset` in that parent's
 * own time (counted from the parent's `start`). Lanes above and below the spine become tracks.
 */
import { baseName, EditListError, join, LIMITS, newClip, Notes, push, sourceFor, type ListSource, type RawClip, type Read } from './model';
import { all, child, type XmlEl } from './xml';

/** "1001/30000s", "5s", "0s" in seconds; NaN when absent or not a time. */
export function rational(t: string | undefined): number {
  const m = /^\s*(-?\d+(?:\.\d+)?)(?:\/(\d+(?:\.\d+)?))?s\s*$/.exec(t ?? '');
  if (!m) return NaN;
  const v = Number(m[1]) / Number(m[2] ?? 1);
  return Number.isFinite(v) ? v : NaN;
}

const or = (v: number, fallback: number): number => (Number.isFinite(v) ? v : fallback);

interface Asset {
  name: string;
  start: number;
  video: boolean;
  audio: boolean;
}

/** A clip with its lane; `from` is the clip it dissolves from. */
interface Placed {
  clip: RawClip;
  lane: number;
  from?: RawClip;
}

interface Where {
  /** Timeline time of the parent's `start`. */
  at: number;
  /** The parent's `start`, in its own time. */
  local: number;
  lane: number;
  muted: boolean;
  /** Timeline window that cuts off the contents of a `clip`. */
  window?: [number, number];
}

const STORY = new Set(['asset-clip', 'clip', 'video', 'audio', 'gap', 'title', 'ref-clip', 'sync-clip', 'mc-clip', 'audition', 'spine']);

/** How fast a clip with a `timeMap` plays and which source time it starts at. */
function retime(el: XmlEl, local: number, notes: Notes, key: string): { speed: number; value: number } {
  const points = all(child(el, 'timeMap'), 'timept').map((p) => ({ time: rational(p.attrs.time), value: rational(p.attrs.value) }));
  if (points.length === 0) return { speed: 1, value: local };
  const [a, b] = points;
  if (points.length !== 2 || !(b.time > a.time) || !Number.isFinite(a.value) || !Number.isFinite(b.value)) {
    notes.add('speed', key);
    return { speed: 1, value: local };
  }
  const speed = (b.value - a.value) / (b.time - a.time);
  return { speed, value: a.value + (local - a.time) * speed };
}

/** Static level of a clip (volume in dB, or blend amount); keyframed ones are noted. */
function levelOf(el: XmlEl, kind: 'video' | 'audio', notes: Notes, key: string): number {
  const adjust = child(el, kind === 'audio' ? 'adjust-volume' : 'adjust-blend');
  if (!adjust) return 1;
  if (all(adjust, 'param').some((p) => child(p, 'keyframeAnimation') || child(p, 'fadeIn') || child(p, 'fadeOut'))) {
    notes.add('keyframes', `${kind}|${key}`);
    return 1;
  }
  const amount = parseFloat(adjust.attrs.amount ?? '');
  if (!Number.isFinite(amount)) return 1;
  return kind === 'audio' ? 10 ** (amount / 20) : amount;
}

export function readFcpxml(root: XmlEl, fileName: string): Read {
  const resources = child(root, 'resources');
  const formats = new Map(all(resources, 'format').map((f) => [f.attrs.id, rational(f.attrs.frameDuration)]));
  const assets = new Map<string, Asset>();
  for (const a of all(resources, 'asset')) {
    const reps = all(a, 'media-rep');
    const src = (reps.find((r) => r.attrs.kind === 'original-media') ?? reps[0])?.attrs.src ?? a.attrs.src ?? '';
    const audio = a.attrs.hasAudio === '1';
    assets.set(a.attrs.id, { name: baseName(src, true) || baseName(a.attrs.name ?? ''), start: or(rational(a.attrs.start), 0), audio, video: a.attrs.hasVideo === '1' || !audio });
  }

  const sequences: { el: XmlEl; name: string }[] = [];
  const find = (el: XmlEl, name: string): void => {
    if (el.name === 'resources') return;
    if (el.name === 'sequence') {
      if (child(el, 'spine')?.children.length) sequences.push({ el, name });
      return;
    }
    for (const c of el.children) find(c, el.attrs.name ?? name);
  };
  find(root, '');
  const seq = sequences[0];
  if (!seq) throw new EditListError('This file has no timeline with clips in it.');

  const notes = new Notes();
  for (let i = 1; i < sequences.length; i++) notes.add('sequence');
  const frame = formats.get(seq.el.attrs.format) ?? NaN;
  const fps = frame > 0 ? 1 / frame : null;
  const sources = new Map<string, ListSource>();
  const clips: RawClip[] = [];
  const placed: Placed[] = [];
  let ids = 0;

  /** Make the picture or sound clip of one element that uses an asset. */
  const use = (el: XmlEl, asset: Asset, kind: 'video' | 'audio', start: number, duration: number, local: number, w: Where, lane: number, muted: boolean): RawClip | undefined => {
    const key = `${ids}`;
    const t = retime(el, local, notes, key);
    let inPoint = t.value - asset.start;
    if (inPoint < -1e-6) inPoint = t.value;
    let from = start;
    let to = start + duration;
    if (w.window) {
      from = Math.max(from, w.window[0]);
      to = Math.min(to, w.window[1]);
      inPoint += (from - start) * t.speed;
    }
    if (!(to - from > 1e-6)) return undefined;
    const source = sourceFor(sources, asset.name);
    const clip = newClip({ kind, source, track: 0, start: from, in: inPoint, duration: to - from, speed: t.speed, level: levelOf(el, kind, notes, key), name: el.attrs.name ?? asset.name });
    if (muted) clip.mute = true;
    push(clips, clip);
    placed.push({ clip, lane });
    return clip;
  };

  /** One story element at `start` on the timeline. Returns the clips that belong to it (the ones a transition beside it changes). */
  const item = (el: XmlEl, start: number, w: Where, depth: number): RawClip[] => {
    if (depth > LIMITS.maxDepth) return [];
    const lane = w.lane + Math.round(or(Number(el.attrs.lane ?? 0), 0));
    const muted = w.muted || el.attrs.enabled === '0';
    const asset = assets.get(el.attrs.ref ?? '');
    const local = or(rational(el.attrs.start), asset && el.name !== 'ref-clip' ? asset.start : 0);
    const duration = or(rational(el.attrs.duration), 0);
    const own: RawClip[] = [];
    const id = ++ids;
    for (const c of el.children) {
      if (c.name === 'marker' || c.name === 'chapter-marker') notes.add('marker', `${id}|${c.attrs.start}|${c.attrs.value}`);
      else if (/^(filter-video|filter-audio|filter-video-mask|adjust-transform|adjust-crop|adjust-corners)$/.test(c.name)) notes.add('effect');
    }

    if (el.name === 'spine') {
      spine(el, { at: start, local: 0, lane, muted }, depth + 1);
      return [];
    }
    if (el.name === 'audition') {
      const active = el.children.find((c) => STORY.has(c.name));
      return active ? item(active, start, { ...w, lane, muted }, depth + 1) : [];
    }
    if (el.name === 'title') notes.add('title');
    else if (el.name === 'ref-clip') notes.add('compound');
    else if (el.name === 'mc-clip') notes.add('multicam');
    else if (el.name === 'asset-clip' || el.name === 'video' || el.name === 'audio') {
      if (!asset) notes.add(el.name === 'video' ? 'generator' : 'compound');
      else {
        const enable = el.attrs.srcEnable ?? 'all';
        const kinds: ('video' | 'audio')[] = [];
        if (el.name === 'video' || (el.name === 'asset-clip' && asset.video && enable !== 'audio')) kinds.push('video');
        if (el.name === 'audio' || (el.name === 'asset-clip' && asset.audio && enable !== 'video')) kinds.push('audio');
        for (const kind of kinds) {
          const c = use(el, asset, kind, start, duration, local, w, lane, muted);
          if (c) own.push(c);
        }
      }
    }
    if ((el.name === 'clip' || el.name === 'sync-clip') && child(el, 'timeMap')) notes.add('speed');

    const container = el.name === 'clip' || el.name === 'sync-clip';
    const inner: [number, number] = w.window ? [Math.max(start, w.window[0]), Math.min(start + duration, w.window[1])] : [start, start + duration];
    // a `clip` (and the picture or sound inside one) holds its contents: they are cut to its length, clips connected to it are not
    const holds = container || (!!w.window && (el.name === 'video' || el.name === 'audio'));
    let cursor = local;
    for (const c of el.children) {
      if (!STORY.has(c.name)) continue;
      const offset = or(rational(c.attrs.offset), cursor);
      const connected = c.attrs.lane !== undefined && c.attrs.lane !== '0';
      const content = holds && (!connected || (c.name === 'audio' && Number(c.attrs.lane) < 0));
      const made = item(c, start + (offset - local), { at: start, local, lane, muted, window: content ? (container ? inner : w.window) : undefined }, depth + 1);
      if (content) own.push(...made);
      if (!connected) cursor = offset + or(rational(c.attrs.duration), 0);
    }
    return own;
  };

  /** A spine: items one after another, and the transitions centred on their cuts. */
  const spine = (el: XmlEl, w: Where, depth: number): void => {
    let cursor = w.local;
    let before: RawClip[] = [];
    let pending: { from: number; to: number; before: RawClip[] } | undefined;
    const settle = (after: RawClip[]): void => {
      if (!pending) return;
      const { from, to } = pending;
      for (const kind of ['video', 'audio'] as const) {
        const a = pending.before.filter((c) => c.kind === kind);
        const b = after.filter((c) => c.kind === kind);
        for (let i = 0; i < Math.max(a.length, b.length) && i < 8; i++) {
          join(a[i], b[i], from, to);
          const p = b[i] && a[i] ? placed.find((x) => x.clip === b[i]) : undefined;
          if (p) p.from = a[i];
        }
      }
      pending = undefined;
    };
    for (const c of el.children) {
      const offset = or(rational(c.attrs.offset), cursor);
      const start = w.at + (offset - w.local);
      const duration = or(rational(c.attrs.duration), 0);
      if (c.name === 'transition') {
        settle([]);
        const from = or(rational(c.attrs.offset), cursor - duration / 2);
        pending = { from: w.at + (from - w.local), to: w.at + (from - w.local) + duration, before };
        notes.transition(c.attrs.name ?? '', `${pending.from}:${pending.to}`);
        continue;
      }
      if (!STORY.has(c.name)) continue;
      const own = item(c, start, w, depth);
      settle(own);
      before = own;
      cursor = offset + duration;
    }
    settle([]);
  };

  const tcStart = or(rational(seq.el.attrs.tcStart), 0);
  const top = child(seq.el, 'spine')!;
  const first = or(rational(top.children.find((c) => STORY.has(c.name))?.attrs.offset), tcStart);
  spine(top, { at: 0, local: first < tcStart - 1e-6 ? 0 : tcStart, lane: 0, muted: false }, 0);
  layTracks(placed);

  return { format: 'FCPXML', title: seq.name || fileName.replace(/\.[^.]*$/, ''), fps, clips, sources, notes };
}

/** Video: lower lanes first. Sound: the spine's, then below, then above. Clips of one lane that would cover each other get their own track. */
function layTracks(placed: Placed[]): void {
  for (const kind of ['video', 'audio'] as const) {
    const lanes = new Map<number, Placed[]>();
    for (const p of placed) {
      if (p.clip.kind !== kind) continue;
      if (!lanes.has(p.lane)) lanes.set(p.lane, []);
      lanes.get(p.lane)!.push(p);
    }
    const rank = (l: number): number => (kind === 'video' ? l : l <= 0 ? -l : 1e6 + l);
    let base = 0;
    for (const lane of [...lanes.keys()].sort((a, b) => rank(a) - rank(b))) {
      const last: RawClip[] = [];
      for (const p of lanes.get(lane)!.sort((a, b) => a.clip.start - b.clip.start)) {
        let i = last.findIndex((c) => c === p.from || c.start + c.duration <= p.clip.start + 1e-6);
        if (i < 0) i = Math.min(last.length, 63);
        last[i] = p.clip;
        p.clip.track = base + i;
      }
      base += last.length;
    }
  }
}
