/**
 * The common shape every edit list from another editor (EDL, Final Cut XML, FCPXML, OTIO) is read into, and the rules they share: the
 * cross-dissolve as an overlap, plain-word notes, stereo pairs, links. Pure: no DOM. All times in seconds.
 */

export interface ListSource {
  key: string;
  /** File name only, never a path. */
  name: string;
  kind: 'video' | 'audio' | 'unknown';
  /** The clips' `in` values may be timecodes of the file: `placeEditList` fits them to the file. */
  timecode?: true;
  /** Seconds one hour of that timecode lasts (3603.6 for non-drop 29.97). 3600 when absent. */
  hour?: number;
  reel?: string;
}

export interface ListClip {
  kind: 'video' | 'audio';
  /** Key of the source. */
  source: string;
  /** 0-based lane within its kind. */
  track: number;
  start: number;
  /** Seconds in the source's own time. */
  in: number;
  /** Seconds on the timeline. */
  duration: number;
  fadeIn: number;
  fadeOut: number;
  level: number;
  /** 1 = normal, 0 = freeze frame at `in`, negative = reversed. */
  speed: number;
  name: string;
  link?: string;
  mute?: boolean;
}

export type EditListFormat = 'EDL' | 'Final Cut Pro 7 XML' | 'FCPXML' | 'OTIO';

export interface EditList {
  format: EditListFormat;
  title: string;
  /** null = the file does not say. */
  fps: number | null;
  clips: ListClip[];
  sources: ListSource[];
  /** Plain-word lines, each once, with counts, of what did not come across. */
  notes: string[];
}

export const LIMITS = { maxChars: 20 * 1024 * 1024, maxClips: 20000, maxDepth: 200, maxSeconds: 1e7, maxSpeed: 1000 };

/** Its message is one plain sentence for the person who opened the file. */
export class EditListError extends Error {}

export const broken = (): EditListError => new EditListError('This file is damaged or cut off, so it cannot be read.');
export const tooBig = (): EditListError => new EditListError('This edit list is too big to open.');

/** A clip while it is being read. `group` is a link the file itself states. */
export type RawClip = ListClip & { group?: string };

export function newClip(p: Pick<RawClip, 'kind' | 'source' | 'track' | 'start' | 'in' | 'duration' | 'name'> & Partial<RawClip>): RawClip {
  return { fadeIn: 0, fadeOut: 0, level: 1, speed: 1, ...p };
}

/** Add a clip to a list being read, within the clip limit. */
export function push(list: RawClip[], c: RawClip): RawClip {
  if (list.length >= LIMITS.maxClips) throw tooBig();
  list.push(c);
  return c;
}

/** The last part of a path or URL: the file name. */
export function baseName(path: string, url = false): string {
  let s = path.slice(-4000);
  if (url) s = s.replace(/[?#].*$/, '');
  const parts = s.split(/[\\/]/).filter(Boolean);
  let last = parts[parts.length - 1] ?? '';
  if (url) {
    try {
      last = decodeURIComponent(last);
    } catch {
      // a stray % stays as written
    }
    last = last.split(/[\\/]/).pop() ?? '';
  }
  return last.replace(/[\u0000-\u001f]/g, '').trim().slice(0, 255);
}

/** The source for a file name, made on first use. */
export function sourceFor(sources: Map<string, ListSource>, name: string, extra: Partial<ListSource> = {}): string {
  const clean = name || 'unnamed clip';
  const key = clean.normalize('NFC').toLowerCase();
  if (!sources.has(key)) sources.set(key, { key, name: clean, kind: 'unknown', ...extra });
  return key;
}

/* ------------------------------------------------------------------------------------------------------------------------------- */
/* Notes                                                                                                                           */
/* ------------------------------------------------------------------------------------------------------------------------------- */

const s = (n: number, word: string): string => `${n} ${word}${n === 1 ? '' : 's'}`;
const left = (word: string) => (n: number) => `${s(n, word)} ${n === 1 ? 'was' : 'were'} left out`;

const NOTE_TEXT = {
  title: left('title'),
  generator: left('generated picture'),
  adjustment: left('adjustment layer'),
  effect: left('effect'),
  nested: left('nested sequence'),
  compound: left('compound clip'),
  multicam: left('multicam clip'),
  marker: left('marker'),
  sequence: left('other sequence'),
  imageSequence: left('image sequence'),
  keyframes: (n: number) => `${s(n, 'volume or opacity change')} over time ${n === 1 ? 'was' : 'were'} left out`,
  speed: (n: number) => `${s(n, 'changing speed')} did not come across; ${n === 1 ? 'that clip plays' : 'those clips play'} at normal speed`,
  wipe: (n: number) => `${s(n, 'wipe')} came in as ${n === 1 ? 'a cross-dissolve' : 'cross-dissolves'}`,
  transition: (n: number) => `${s(n, 'other transition')} came in as ${n === 1 ? 'a cross-dissolve' : 'cross-dissolves'}`,
  key: (n: number) => `${s(n, 'key effect')} came in as ${n === 1 ? 'a plain cut' : 'plain cuts'} on the second video track`,
};

export type NoteKind = keyof typeof NOTE_TEXT;

/** Counts what did not come across. A `key` counts one thing once however often it is met (both sides of a stereo pair). */
export class Notes {
  private counts = new Map<NoteKind, number>();
  private seen = new Set<string>();

  add(kind: NoteKind, key?: string): void {
    if (key !== undefined) {
      const k = `${kind}|${key}`;
      if (this.seen.has(k)) return;
      this.seen.add(k);
    }
    this.counts.set(kind, (this.counts.get(kind) ?? 0) + 1);
  }

  lines(): string[] {
    return [...this.counts].map(([kind, n]) => NOTE_TEXT[kind](n));
  }

  /** A transition by its name: dissolves and fades are what we do anyway, anything else gets a note. */
  transition(name: string, key: string): void {
    if (/wipe/i.test(name)) this.add('wipe', key);
    else if (name && !/dissolve|fade/i.test(name)) this.add('transition', key);
  }
}

/* ------------------------------------------------------------------------------------------------------------------------------- */
/* Dissolves                                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------------------- */

/**
 * A transition over [from, to] between the outgoing clip `a` and the incoming clip `b` (either may be missing: black or a gap).
 * With both, they end up overlapping, which is how our editor cross-dissolves; with one, it fades.
 */
export function join(a: RawClip | undefined, b: RawClip | undefined, from: number, to: number): void {
  if (!(to > from)) return;
  if (a) {
    a.duration = Math.max(0, to - a.start);
    if (!b) a.fadeOut = Math.min(a.duration, to - from);
  }
  if (b) {
    let shift = Math.max(0, b.start - Math.max(0, from));
    // not enough source before the in point: the dissolve gets shorter on this side
    if (shift > 0 && b.speed > 0) shift = Math.min(shift, Math.max(0, b.in) / b.speed);
    b.start -= shift;
    b.in = Math.max(0, b.in - shift * b.speed);
    b.duration += shift;
    if (!a) b.fadeIn = Math.max(0, Math.min(b.duration, to - b.start));
  }
}

/* ------------------------------------------------------------------------------------------------------------------------------- */
/* Finishing                                                                                                                       */
/* ------------------------------------------------------------------------------------------------------------------------------- */

const ok = (n: number): boolean => Number.isFinite(n) && Math.abs(n) <= LIMITS.maxSeconds;
const tidy = (n: number): number => Math.round(n * 1e6) / 1e6;

/** One of each stereo pair (the same file, place and time on two tracks). */
function withoutStereoCopies(clips: RawClip[]): RawClip[] {
  const kept = new Map<string, RawClip>();
  const out: RawClip[] = [];
  for (const c of [...clips].sort((a, b) => a.track - b.track)) {
    if (c.kind !== 'audio') {
      out.push(c);
      continue;
    }
    const key = [c.source, c.start.toFixed(4), c.in.toFixed(4), c.duration.toFixed(4), c.speed].join('|');
    const first = kept.get(key);
    if (first) first.group ??= c.group;
    else {
      kept.set(key, c);
      out.push(c);
    }
  }
  return out;
}

/** Give a picture clip and its sound the same `link`: the file's own links first, then the same source playing in sync. */
function linkClips(clips: RawClip[], frame: number): void {
  let n = 0;
  const groups = new Map<string, RawClip[]>();
  for (const c of clips) {
    if (!c.group) continue;
    const g = groups.get(c.group);
    if (g) g.push(c);
    else groups.set(c.group, [c]);
  }
  for (const g of groups.values()) {
    const video = g.find((c) => c.kind === 'video');
    const sounds = g.filter((c) => c.kind === 'audio');
    if (!video || !sounds.length) continue;
    const link = `l${++n}`;
    video.link = link;
    for (const c of sounds) c.link = link;
  }

  const videos = new Map<string, { list: RawClip[]; reach: number[] }>();
  for (const c of clips.filter((v) => v.kind === 'video').sort((a, b) => a.start - b.start)) {
    let v = videos.get(c.source);
    if (!v) videos.set(c.source, (v = { list: [], reach: [] }));
    v.reach.push(Math.max(v.reach[v.reach.length - 1] ?? 0, c.start + c.duration));
    v.list.push(c);
  }
  for (const a of clips) {
    if (a.kind !== 'audio' || a.link) continue;
    const v = videos.get(a.source);
    if (!v) continue;
    const end = a.start + a.duration;
    let lo = 0;
    let hi = v.list.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (v.list[mid].start < end) lo = mid + 1;
      else hi = mid;
    }
    let best: RawClip | undefined;
    let most = 1e-6;
    // back from the last picture that starts before the sound ends, while any earlier one can still reach it
    for (let i = lo - 1, steps = 0; i >= 0 && v.reach[i] > a.start && steps < 500; i--, steps++) {
      const c = v.list[i];
      const overlap = Math.min(end, c.start + c.duration) - Math.max(a.start, c.start);
      if (overlap <= most || c.speed !== a.speed || Math.abs(c.start - c.in - (a.start - a.in)) > frame + 1e-6) continue;
      best = c;
      most = overlap;
    }
    if (!best) continue;
    best.link ??= `l${++n}`;
    a.link = best.link;
  }
}

export interface Read {
  format: EditListFormat;
  title: string;
  fps: number | null;
  clips: RawClip[];
  sources: Map<string, ListSource>;
  notes: Notes;
}

/** Drop what cannot be a clip, pair up stereo, renumber the tracks, link, and order. `frameRate` sets the sync tolerance. */
export function finish(read: Read, frameRate: number): EditList {
  let clips = read.clips.filter((c) => ok(c.start) && ok(c.in) && ok(c.duration) && ok(c.start + c.duration) && c.duration > 1e-6);
  for (const c of clips) {
    c.start = tidy(Math.max(0, c.start));
    c.in = tidy(Math.max(0, c.in));
    c.duration = tidy(c.duration);
    c.fadeIn = tidy(Math.min(c.duration, Math.max(0, c.fadeIn || 0)));
    c.fadeOut = tidy(Math.min(c.duration, Math.max(0, c.fadeOut || 0)));
    c.level = Number.isFinite(c.level) ? Math.min(100, Math.max(0, c.level)) : 1;
    c.speed = Number.isFinite(c.speed) ? Math.min(LIMITS.maxSpeed, Math.max(-LIMITS.maxSpeed, c.speed)) : 1;
  }
  clips = withoutStereoCopies(clips);
  for (const kind of ['video', 'audio'] as const) {
    const used = [...new Set(clips.filter((c) => c.kind === kind).map((c) => c.track))].sort((a, b) => a - b);
    const number = new Map(used.map((t, i) => [t, i]));
    for (const c of clips) if (c.kind === kind) c.track = number.get(c.track)!;
  }
  linkClips(clips, 1 / (frameRate > 0 ? frameRate : 25));
  clips.sort((a, b) => (a.kind === b.kind ? a.track - b.track || a.start - b.start : a.kind === 'video' ? -1 : 1));

  const seenIn = new Map<string, Set<string>>();
  for (const c of clips) {
    if (!seenIn.has(c.source)) seenIn.set(c.source, new Set());
    seenIn.get(c.source)!.add(c.kind);
  }
  const sources = [...read.sources.values()]
    .filter((src) => seenIn.has(src.key))
    .map((src): ListSource => ({ ...src, kind: seenIn.get(src.key)!.has('video') ? 'video' : 'audio' }));
  return {
    format: read.format,
    title: read.title.slice(0, 200),
    fps: read.fps,
    clips: clips.map(({ group: _g, ...c }) => c),
    sources,
    notes: read.notes.lines(),
  };
}
