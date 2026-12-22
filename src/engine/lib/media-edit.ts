/**
 * The edit of the Media Timeline node: clips placed on tracks, and every question the picture and the sound ask about it.
 * Pure (no imports), seconds throughout, so the node, its audio kernel, the editor UI and the tests share one definition.
 *
 *   video clip  picks wire `source` of the `clips` input, shows source time `in + (t - start)` for `duration` seconds
 *   audio clip  either plays `asset` (decoded sound of a file, read at `in + (t - start)`) or, with no asset, passes wire `source`
 *               of the `sounds` input (gated and faded; a live wire cannot be time-shifted)
 *
 * Video tracks stack: a higher `track` is drawn over a lower one; on one track a later clip is drawn over an earlier one. `level` is
 * opacity for video and linear gain for audio. Fades are linear ramps. When a clip starts inside another clip of the same track the
 * overlap is a cross-dissolve: the later clip fades in over the overlap (video), both clips ramp (audio).
 */

/** Node type id the editor and the wire bookkeeping recognise. */
export const MEDIA_TIMELINE_ID = 'media-timeline';

export type EditKind = 'video' | 'audio';

export interface EditClip {
  id: string;
  kind: EditKind;
  /** Wire index of the source (video: `clips` input, audio: `sounds` input). -1 = none (audio that plays its `asset`). */
  source: number;
  /** Lane within its kind, 0 = bottom (video) / first (audio). */
  track: number;
  /** Position on the timeline, seconds. */
  start: number;
  /** Where in the source the clip begins, seconds. */
  in: number;
  duration: number;
  fadeIn: number;
  fadeOut: number;
  /** Opacity (video) or linear gain (audio). 1 = unchanged. */
  level: number;
  /** Audio only: asset whose sound this clip plays. */
  asset?: string;
  /** Clips with the same link move, trim, split and delete together (a video and its own sound). */
  link?: string;
  /** Label shown on the block (the source node's title). */
  name?: string;
  mute?: boolean;
  /**
   * Audio only: takes the file of its source node once one is chosen (an imported edit list whose file was missing). The source node is the
   * one wired into `sounds` as `source`, else the one of the linked picture clip. Silent meanwhile.
   */
  waits?: true;
}

/**
 * A custom transition at a cut: the picture of wire `source` of the `transitions` input (a frame of nodes fed by the node's Outgoing,
 * Incoming and Progress outputs) replaces the two clips around the cut for `duration` seconds, centred on the cut.
 */
export interface EditTransition {
  id: string;
  /** Id of the INCOMING clip: the cut is at its `start`. */
  at: string;
  /** Wire index into the `transitions` input. */
  source: number;
  /** Seconds, centred on the cut: the window is [cut - duration / 2, cut + duration / 2]. */
  duration: number;
}

export interface MediaEdit {
  clips: EditClip[];
  /** Custom transitions. Absent or empty = none (an edit that had none never gets the key). */
  transitions?: EditTransition[];
}

export const MAX_TRANSITION_SECONDS = 60;

export const MIN_DURATION = 0.04;

const num = (v: unknown, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** Make any stored value a valid edit: bad clips are dropped, numbers clamped, ids made unique. Never throws. */
export function normalizeEdit(raw: unknown): MediaEdit {
  const list = raw && typeof raw === 'object' && Array.isArray((raw as MediaEdit).clips) ? (raw as MediaEdit).clips : [];
  const seen = new Set<string>();
  const clips: EditClip[] = [];
  for (const r of list as Partial<EditClip>[]) {
    if (!r || typeof r !== 'object') continue;
    const duration = num(r.duration, 0);
    if (!(duration > 0)) continue;
    let id = typeof r.id === 'string' && r.id ? r.id : 'c';
    if (seen.has(id)) id = `${id}_${seen.size}`;
    seen.add(id);
    const kind: EditKind = r.kind === 'audio' ? 'audio' : 'video';
    const d = Math.max(MIN_DURATION, duration);
    const c: EditClip = {
      id,
      kind,
      source: Math.round(num(r.source, kind === 'audio' ? -1 : 0)),
      track: Math.max(0, Math.round(num(r.track, 0))),
      start: Math.max(0, num(r.start, 0)),
      in: Math.max(0, num(r.in, 0)),
      duration: d,
      fadeIn: Math.min(d, Math.max(0, num(r.fadeIn, 0))),
      fadeOut: Math.min(d, Math.max(0, num(r.fadeOut, 0))),
      level: Math.max(0, num(r.level, 1)),
    };
    if (kind === 'audio' && typeof r.asset === 'string' && r.asset) c.asset = r.asset;
    if (typeof r.link === 'string' && r.link) c.link = r.link;
    if (typeof r.name === 'string' && r.name) c.name = r.name;
    if (r.mute === true) c.mute = true;
    if (kind === 'audio' && r.waits === true && !c.asset) c.waits = true;
    clips.push(c);
  }
  const out: MediaEdit = { clips };
  const trs = normalizeTransitions((raw as MediaEdit | null | undefined)?.transitions, clips);
  if (trs.length) out.transitions = trs;
  return out;
}

/** Valid transitions only: the incoming clip must exist (a video clip), one per cut, unique ids, duration clamped. */
function normalizeTransitions(raw: unknown, clips: readonly EditClip[]): EditTransition[] {
  if (!Array.isArray(raw)) return [];
  const ids = new Set<string>();
  const cuts = new Set<string>();
  const out: EditTransition[] = [];
  for (const r of raw as Partial<EditTransition>[]) {
    if (!r || typeof r !== 'object' || typeof r.at !== 'string') continue;
    if (!clips.some((c) => c.id === r.at && c.kind === 'video')) continue;
    if (cuts.has(r.at)) continue;
    let id = typeof r.id === 'string' && r.id ? r.id : 't';
    if (ids.has(id)) id = `${id}_${ids.size}`;
    ids.add(id);
    cuts.add(r.at);
    out.push({ id, at: r.at, source: Math.max(0, Math.round(num(r.source, 0))), duration: Math.min(MAX_TRANSITION_SECONDS, Math.max(MIN_DURATION, num(r.duration, 1))) });
  }
  return out;
}

export const clipEnd = (c: Pick<EditClip, 'start' | 'duration'>): number => c.start + c.duration;

/** End of the last clip (of one kind, or of everything). 0 for an empty edit. */
export function editEnd(edit: MediaEdit, kind?: EditKind): number {
  let end = 0;
  for (const c of edit.clips) if ((!kind || c.kind === kind) && !c.mute) end = Math.max(end, clipEnd(c));
  return end;
}

/** Effective fades per clip: the stored fades, extended by the cross-dissolve rule for clips that overlap on the same track. */
export function resolveFades(edit: MediaEdit): Map<string, { fadeIn: number; fadeOut: number }> {
  const out = new Map<string, { fadeIn: number; fadeOut: number }>();
  for (const c of edit.clips) out.set(c.id, { fadeIn: c.fadeIn, fadeOut: c.fadeOut });
  for (const b of edit.clips) {
    for (const a of edit.clips) {
      if (a === b || a.kind !== b.kind || a.track !== b.track || a.mute || b.mute) continue;
      // b starts strictly inside a: the stretch both are present is a dissolve from a to b.
      if (!(b.start > a.start + 1e-9 && b.start < clipEnd(a) - 1e-9)) continue;
      const overlap = Math.min(clipEnd(a), clipEnd(b)) - b.start;
      const fb = out.get(b.id)!;
      fb.fadeIn = Math.min(b.duration, Math.max(fb.fadeIn, overlap));
      if (b.kind === 'audio' && clipEnd(b) > clipEnd(a)) {
        const fa = out.get(a.id)!;
        fa.fadeOut = Math.min(a.duration, Math.max(fa.fadeOut, overlap));
      }
    }
  }
  return out;
}

/** Opacity / gain of a clip at timeline time t: level times the fade ramps. 0 outside the clip. */
export function weightAt(c: EditClip, t: number, fades: { fadeIn: number; fadeOut: number } = c): number {
  if (t < c.start || t >= clipEnd(c)) return 0;
  const up = fades.fadeIn > 0 ? Math.min(1, (t - c.start) / fades.fadeIn) : 1;
  const down = fades.fadeOut > 0 ? Math.min(1, (clipEnd(c) - t) / fades.fadeOut) : 1;
  return c.level * Math.max(0, Math.min(up, down));
}

/** Source seconds shown / heard at timeline time t. */
export const sourceTime = (c: EditClip, t: number): number => c.in + Math.max(0, t - c.start);

export interface ActiveClip {
  clip: EditClip;
  /** Seconds into the source to pull / read. */
  local: number;
  /** Opacity / gain right now (> 0). */
  weight: number;
}

/** Clips of one kind present at time t, bottom first (track ascending, then start ascending). Zero-weight clips are left out. */
export function activeAt(edit: MediaEdit, kind: EditKind, t: number): ActiveClip[] {
  const fades = resolveFades(edit);
  const list: ActiveClip[] = [];
  for (const clip of edit.clips) {
    if (clip.kind !== kind || clip.mute) continue;
    const weight = weightAt(clip, t, fades.get(clip.id));
    if (weight > 0) list.push({ clip, local: sourceTime(clip, t), weight });
  }
  list.sort((a, b) => a.clip.track - b.clip.track || a.clip.start - b.clip.start);
  return list;
}

/** Clips whose source is needed at t (video clips with a wire). Used by the node to pull ONLY these. */
export const activeVideo = (edit: MediaEdit, t: number): ActiveClip[] => activeAt(edit, 'video', t);

/* ----------------------------------------------------------------------- */
/* Custom transitions                                                        */
/* ----------------------------------------------------------------------- */

export interface TransitionAt {
  tr: EditTransition;
  /** The clip on the same track that ends at (or overlaps) the cut: the latest-ending one. */
  outgoing: EditClip;
  incoming: EditClip;
  /** 0 at the start of the window, 1 at its end (0.5 for `nearestTransition` outside every window). */
  progress: number;
  /**
   * Source seconds to pull for each clip at the asked time (`clip.in + (t - clip.start)`). Not clamped: it may run past the outgoing
   * clip's end or before the incoming clip's in point, and may be negative. The caller pulls it anyway; a file source returns what it has,
   * and when a pull returns null the caller holds the edge frame (the outgoing clip's last frame, the incoming clip's first).
   */
  aSeconds: number;
  bSeconds: number;
}

interface Resolved { tr: EditTransition; outgoing: EditClip; incoming: EditClip; cut: number; lo: number; hi: number }

/** The clip a transition on `incoming` comes from: on the same track, the latest-ending one that ends at or overlaps the cut. */
export function outgoingOf(edit: MediaEdit, incoming: EditClip): EditClip | undefined {
  const cut = incoming.start;
  let outgoing: EditClip | undefined;
  for (const c of edit.clips) {
    if (c === incoming || c.kind !== 'video' || c.mute || c.track !== incoming.track) continue;
    if (!(c.start < cut - 1e-9) || clipEnd(c) < cut - 1e-9) continue;
    if (!outgoing || clipEnd(c) > clipEnd(outgoing) + 1e-9 || (Math.abs(clipEnd(c) - clipEnd(outgoing)) <= 1e-9 && c.start > outgoing.start)) outgoing = c;
  }
  return outgoing;
}

/** Every transition that has both clips, with its cut and window. Order of the edit's list. */
function resolveTransitions(edit: MediaEdit): Resolved[] {
  const out: Resolved[] = [];
  for (const tr of edit.transitions ?? []) {
    const incoming = edit.clips.find((c) => c.id === tr.at && c.kind === 'video' && !c.mute);
    if (!incoming) continue;
    const cut = incoming.start;
    const outgoing = outgoingOf(edit, incoming);
    if (!outgoing) continue; // no clip to come from: the transition is ignored
    out.push({ tr, outgoing, incoming, cut, lo: cut - tr.duration / 2, hi: cut + tr.duration / 2 });
  }
  return out;
}

const shape = (r: Resolved, t: number, progress: number): TransitionAt => ({
  tr: r.tr,
  outgoing: r.outgoing,
  incoming: r.incoming,
  progress,
  aSeconds: r.outgoing.in + (t - r.outgoing.start),
  bSeconds: r.incoming.in + (t - r.incoming.start),
});

const activeTransitions = (edit: MediaEdit, t: number): Resolved[] => {
  const list = resolveTransitions(edit).filter((r) => t >= r.lo - 1e-9 && t <= r.hi + 1e-9);
  // the lower track wins; on one track the earlier cut
  list.sort((a, b) => a.incoming.track - b.incoming.track || a.cut - b.cut);
  return list;
};

/**
 * The custom transition running at time t (window [cut - d/2, cut + d/2]), or null. Used by BOTH parts of the node (the early part for the
 * Outgoing / Incoming / Progress outputs, the main part to decide what to draw), so they always agree. When two are active at once the one
 * on the LOWER track wins; the other is in `transitionsShadowedAt`.
 */
export function transitionAt(edit: MediaEdit, t: number): TransitionAt | null {
  const r = activeTransitions(edit, t)[0];
  return r ? shape(r, t, Math.min(1, Math.max(0, (t - r.lo) / r.tr.duration))) : null;
}

/** Transitions that are inside their window at t but lose to a lower track (their clips fall back to the normal overlap dissolve). */
export function transitionsShadowedAt(edit: MediaEdit, t: number): EditTransition[] {
  return activeTransitions(edit, t).slice(1).map((r) => r.tr);
}

/**
 * The opacity of a running custom transition's picture: the two clips' levels, mixed by progress. Each side keeps its own fade that is away
 * from the cut (the outgoing clip's fade in, the incoming clip's fade out); the fades AT the cut are replaced by the transition.
 * Exactly 1 for two clips at full level without such fades, so the picture is then handed on untouched.
 */
export function transitionWeight(a: TransitionAt, t: number): number {
  const { outgoing: o, incoming: i } = a;
  const ramp = (seconds: number, into: number): number => (seconds > 0 ? Math.min(1, Math.max(0, into / seconds)) : 1);
  const from = o.level * ramp(o.fadeIn, t - o.start);
  const to = i.level * ramp(i.fadeOut, clipEnd(i) - t);
  return from + (to - from) * a.progress;
}

/** The designing rule: outside every window, the transition whose cut is nearest to t, held at progress 0.5. Null when the edit has none. */
export function nearestTransition(edit: MediaEdit, t: number): TransitionAt | null {
  let best: Resolved | null = null;
  let bd = Infinity;
  for (const r of resolveTransitions(edit)) {
    const d = Math.abs(r.cut - t);
    if (d < bd - 1e-9 || (Math.abs(d - bd) <= 1e-9 && best && r.incoming.track < best.incoming.track)) {
      bd = d;
      best = r;
    }
  }
  return best ? shape(best, t, 0.5) : null;
}

/* ----------------------------------------------------------------------- */
/* Sound of the clips (with the crossfade across a transition)               */
/* ----------------------------------------------------------------------- */

/** How close a sound's edge must be to the cut to belong to it. */
const CUT_TOLERANCE = 0.001;

/** One sound clip as it is heard. */
export interface SoundClip {
  /** The clip. Across a transition a copy that plays half the transition longer at that edge (`start`, `in`, `duration` moved; `in` may be negative: silence there). */
  clip: EditClip;
  /** Linear fades (see `resolveFades`). */
  fades: { fadeIn: number; fadeOut: number };
  /** Equal power rise (sin) across a transition window: from `from`, `seconds` long. */
  rise?: { from: number; seconds: number };
  /** Equal power fall (cos) across a transition window. */
  fall?: { from: number; seconds: number };
}

/**
 * The unmuted sound clips as they are heard. A transition crossfades the linked sounds of its two clips: the sound that ends at the cut
 * plays half the transition longer and falls (cos), the one that starts there begins half the transition earlier and rises (sin). Each side
 * is judged on its own: a sound whose edge is not at the cut (J/L cut) is left alone, and an edge that already has a fade (set by the user,
 * or an overlap dissolve) keeps exactly that. Without transitions this is every sound clip with its `resolveFades`.
 */
export function soundClips(edit: MediaEdit): SoundClip[] {
  const fades = resolveFades(edit);
  const list: SoundClip[] = edit.clips.filter((c) => c.kind === 'audio' && !c.mute && !c.waits).map((c) => ({ clip: c, fades: fades.get(c.id)! }));
  const byId = new Map(edit.clips.map((c) => [c.id, c]));
  for (const { tr, outgoing, incoming, cut, lo } of resolveTransitions(edit)) {
    const half = tr.duration / 2;
    const window = { from: lo, seconds: tr.duration };
    for (const s of list) {
      const own = byId.get(s.clip.id)!; // as stored: the edge tests must not see an earlier transition's extension
      if (!own.link) continue;
      if (own.link === outgoing.link && !s.fall && Math.abs(clipEnd(own) - cut) <= CUT_TOLERANCE && own.fadeOut <= 0 && s.fades.fadeOut <= CUT_TOLERANCE) {
        s.fall = window;
        s.fades = { ...s.fades, fadeOut: 0 };
        s.clip = { ...s.clip, duration: cut + half - s.clip.start };
      }
      if (own.link === incoming.link && !s.rise && Math.abs(own.start - cut) <= CUT_TOLERANCE && own.fadeIn <= 0 && s.fades.fadeIn <= CUT_TOLERANCE) {
        const earlier = s.clip.start - lo;
        s.rise = window;
        s.fades = { ...s.fades, fadeIn: 0 };
        s.clip = { ...s.clip, start: lo, in: s.clip.in - earlier, duration: s.clip.duration + earlier };
      }
    }
  }
  return list;
}

const progressIn = (w: { from: number; seconds: number }, t: number): number => Math.min(1, Math.max(0, (t - w.from) / w.seconds));

/** Gain of a sound at timeline time t: level, the fades and the transition crossfades. 0 outside the (extended) clip. */
export function soundWeightAt(s: SoundClip, t: number): number {
  let g = weightAt(s.clip, t, s.fades);
  if (s.rise) g *= Math.sin((progressIn(s.rise, t) * Math.PI) / 2);
  if (s.fall) g *= Math.cos((progressIn(s.fall, t) * Math.PI) / 2);
  return g;
}

/** "00:12.5": minutes:seconds with one decimal. */
export function formatTime(seconds: number): string {
  const s = Math.max(0, seconds);
  const m = Math.floor(s / 60);
  const r = s - m * 60;
  return `${String(m).padStart(2, '0')}:${r.toFixed(1).padStart(4, '0')}`;
}

/* ----------------------------------------------------------------------- */
/* Editing (pure: every function returns a new edit)                         */
/* ----------------------------------------------------------------------- */

export function nextId(edit: MediaEdit): string {
  let n = 0;
  for (const c of edit.clips) {
    const m = /^c(\d+)$/.exec(c.id);
    if (m) n = Math.max(n, Number(m[1]));
  }
  return `c${n + 1}`;
}

/** The clip and everything linked to it. */
export function groupOf(edit: MediaEdit, id: string): EditClip[] {
  const c = edit.clips.find((x) => x.id === id);
  if (!c) return [];
  return c.link ? edit.clips.filter((x) => x.link === c.link) : [c];
}

const mapGroup = (edit: MediaEdit, id: string, fn: (c: EditClip) => EditClip): MediaEdit => {
  const ids = new Set(groupOf(edit, id).map((c) => c.id));
  return { ...edit, clips: edit.clips.map((c) => (ids.has(c.id) ? fn(c) : c)) };
};

export function updateClip(edit: MediaEdit, id: string, patch: Partial<EditClip>): MediaEdit {
  return {
    ...edit,
    clips: edit.clips.map((c) => {
      if (c.id !== id) return c;
      const n = { ...c, ...patch };
      n.duration = Math.max(MIN_DURATION, n.duration);
      n.fadeIn = Math.min(Math.max(0, n.fadeIn), n.duration);
      n.fadeOut = Math.min(Math.max(0, n.fadeOut), n.duration);
      n.level = Math.max(0, n.level);
      return n;
    }),
  };
}

/** Move a clip (with its linked clips) so it starts at `start`; `track` puts only the grabbed clip on another lane. */
export function moveClip(edit: MediaEdit, id: string, start: number, track?: number): MediaEdit {
  const c = edit.clips.find((x) => x.id === id);
  if (!c) return edit;
  const group = groupOf(edit, id);
  const dt = Math.max(start - c.start, -Math.min(...group.map((g) => g.start)));
  return {
    ...edit,
    clips: edit.clips.map((x) => {
      if (!group.includes(x)) return x;
      const moved = { ...x, start: x.start + dt };
      if (x.id === id && track !== undefined) moved.track = Math.max(0, Math.round(track));
      return moved;
    }),
  };
}

/** Drag the left edge to `newStart`: the source in point moves with it. Linked clips follow. Clamped by the source start and the minimum length. */
export function trimStart(edit: MediaEdit, id: string, newStart: number): MediaEdit {
  const c = edit.clips.find((x) => x.id === id);
  if (!c) return edit;
  const group = groupOf(edit, id);
  const lo = Math.max(...group.map((g) => Math.max(-g.in, -g.start)));
  const hi = Math.min(...group.map((g) => g.duration - MIN_DURATION));
  const d = Math.min(hi, Math.max(lo, newStart - c.start));
  return mapGroup(edit, id, (x) => ({ ...x, start: x.start + d, in: x.in + d, duration: x.duration - d, fadeIn: Math.min(x.fadeIn, x.duration - d), fadeOut: Math.min(x.fadeOut, x.duration - d) }));
}

/** Drag the right edge to `newEnd`. Linked clips follow. */
export function trimEnd(edit: MediaEdit, id: string, newEnd: number): MediaEdit {
  const c = edit.clips.find((x) => x.id === id);
  if (!c) return edit;
  const group = groupOf(edit, id);
  const lo = Math.max(...group.map((g) => MIN_DURATION - g.duration));
  const d = Math.max(lo, newEnd - clipEnd(c));
  return mapGroup(edit, id, (x) => ({ ...x, duration: x.duration + d, fadeIn: Math.min(x.fadeIn, x.duration + d), fadeOut: Math.min(x.fadeOut, x.duration + d) }));
}

/** Cut the clip (and its linked clips) at timeline time t. Returns the new edit and the ids of the right-hand halves. */
export function splitAt(edit: MediaEdit, id: string, t: number): { edit: MediaEdit; right: string[] } {
  const group = groupOf(edit, id).filter((g) => t > g.start + MIN_DURATION / 2 && t < clipEnd(g) - MIN_DURATION / 2);
  if (group.length === 0) return { edit, right: [] };
  let counter = Number(nextId(edit).slice(1));
  const relink = new Map<string, string>();
  const clips: EditClip[] = [];
  const right: string[] = [];
  for (const c of edit.clips) {
    if (!group.includes(c)) {
      clips.push(c);
      continue;
    }
    const cut = t - c.start;
    const rid = `c${counter++}`;
    let link = c.link;
    if (link) {
      if (!relink.has(link)) relink.set(link, `${link}s${counter}`);
      link = relink.get(link);
    }
    clips.push({ ...c, duration: cut, fadeOut: 0, fadeIn: Math.min(c.fadeIn, cut) });
    clips.push({ ...c, id: rid, start: t, in: c.in + cut, duration: c.duration - cut, fadeIn: 0, fadeOut: Math.min(c.fadeOut, c.duration - cut), link });
    right.push(rid);
  }
  return { edit: { ...edit, clips }, right };
}

/** Delete a clip and everything linked to it. */
export function removeClip(edit: MediaEdit, id: string): MediaEdit {
  const gone = new Set(groupOf(edit, id).map((c) => c.id));
  return withClips(edit, edit.clips.filter((c) => !gone.has(c.id)));
}

/** Closest of `targets` to t within `threshold` seconds, else t unchanged. */
export function snapTime(t: number, targets: readonly number[], threshold: number): number {
  let best = t;
  let bd = threshold;
  for (const x of targets) {
    const d = Math.abs(x - t);
    if (d <= bd) {
      bd = d;
      best = x;
    }
  }
  return best;
}

/** Edges worth snapping to: starts and ends of the other clips, zero, the playhead, and any `extra` times (loop marks). */
export function snapTargets(edit: MediaEdit, except: ReadonlySet<string>, playhead: number, extra: readonly number[] = []): number[] {
  const out = [0, playhead, ...extra];
  for (const c of edit.clips) {
    if (except.has(c.id)) continue;
    out.push(c.start, clipEnd(c));
  }
  return out;
}

export interface SourceInfo {
  /** Label for the block. */
  name: string;
  /** Natural length in seconds (5 when unknown). */
  duration: number;
  /** The file this source reads (Media In): its sound can then be played directly with a time offset. */
  asset?: string;
  /** Where the file's sound starts for the source's own time 0 (Media In's trim start), seconds. */
  assetIn?: number;
  /** The asset has a sound track. */
  hasAudio?: boolean;
  /** The file the source node holds, whatever its kind (for clips that wait for one, see `EditClip.waits`). */
  file?: { id: string; hasAudio: boolean };
  /**
   * The source is a sequence of shots (Stop Motion): one cut per part, in order. `start` and `duration` are seconds of the SOURCE's own
   * time, so each cut shows `in = start` for `duration`.
   */
  parts?: { start: number; duration: number }[];
}

export const DEFAULT_CLIP_SECONDS = 5;

/**
 * A new source was wired: append it at the end of the timeline. `clips` wires make a video clip (plus a linked sound clip when the
 * source is a file with sound); `sounds` wires make a sound clip.
 */
export function appendSource(edit: MediaEdit, port: 'clips' | 'sounds', wire: number, info: SourceInfo): MediaEdit {
  const duration = info.duration > 0 ? info.duration : DEFAULT_CLIP_SECONDS;
  const clips = [...edit.clips];
  let counter = Number(nextId(edit).slice(1));
  const base = { in: 0, duration, fadeIn: 0, fadeOut: 0, level: 1, name: info.name };
  if (port === 'clips' && info.parts && info.parts.length > 0) {
    // a sequence of shots: one cut per shot, laid end to end, each reading its own span of the source
    let start = editEnd(edit, 'video');
    info.parts.forEach((part, k) => {
      clips.push({ ...base, id: `c${counter++}`, kind: 'video', source: wire, track: 0, start, in: part.start, duration: Math.max(MIN_DURATION, part.duration), name: `${info.name} ${k + 1}` });
      start += Math.max(MIN_DURATION, part.duration);
    });
    return withClips(edit, clips.map((c) => (c.link === undefined ? stripLink(c) : c)));
  }
  if (port === 'clips') {
    const start = editEnd(edit, 'video');
    const link = info.asset && info.hasAudio ? `l${counter}` : undefined;
    clips.push({ ...base, id: `c${counter++}`, kind: 'video', source: wire, track: 0, start, link });
    if (link) clips.push({ ...base, id: `c${counter++}`, kind: 'audio', source: -1, track: 0, start, in: info.assetIn ?? 0, asset: info.asset, link });
  } else {
    // A file whose sound already plays through its picture clip is not added a second time.
    if (info.asset && edit.clips.some((c) => c.kind === 'audio' && c.asset === info.asset)) return edit;
    const start = editEnd(edit, 'audio');
    clips.push({ ...base, id: `c${counter++}`, kind: 'audio', source: wire, track: 0, start, in: info.asset ? (info.assetIn ?? 0) : 0, asset: info.asset });
  }
  return withClips(edit, clips.map((c) => (c.link === undefined ? stripLink(c) : c)));
}
/** The edit with other clips, keeping its transitions (only those whose incoming clip is still there). */
function withClips(edit: MediaEdit, clips: EditClip[]): MediaEdit {
  const trs = edit.transitions?.filter((t) => clips.some((c) => c.id === t.at));
  return trs && trs.length ? { clips, transitions: trs } : { clips };
}
function stripLink(c: EditClip): EditClip {
  const { link: _l, ...rest } = c;
  return rest as EditClip;
}

/**
 * The wires of an input changed (ids in wire order before and after): keep every clip pointing at the same source. Wires that are gone
 * take their clips (and linked clips) with them; reordered wires renumber the clips; new wires are NOT handled here (see `appendSource`).
 */
export function remapSources(edit: MediaEdit, port: 'clips' | 'sounds' | 'transitions', before: readonly string[], after: readonly string[]): MediaEdit {
  if (port === 'transitions') {
    if (!edit.transitions?.length) return edit;
    const trs: EditTransition[] = [];
    for (const t of edit.transitions) {
      const wireId = before[t.source];
      const now = wireId === undefined ? -1 : after.indexOf(wireId);
      if (now >= 0) trs.push(now === t.source ? t : { ...t, source: now });
    }
    return trs.length ? { ...edit, transitions: trs } : { clips: edit.clips };
  }
  const kind: EditKind = port === 'clips' ? 'video' : 'audio';
  const gone = new Set<string>();
  const clips: EditClip[] = [];
  for (const c of edit.clips) {
    if (c.kind !== kind || c.source < 0) {
      clips.push(c);
      continue;
    }
    const wireId = before[c.source];
    const now = wireId === undefined ? -1 : after.indexOf(wireId);
    if (now < 0) {
      gone.add(c.id);
      if (c.link) gone.add(`link:${c.link}`);
    } else clips.push(now === c.source ? c : { ...c, source: now });
  }
  const kept = clips.filter((c) => !(c.link && gone.has(`link:${c.link}`)));
  return withClips(edit, kept);
}

/**
 * Bring the cuts of a sequence source (Stop Motion wired into `clips` as wire `wire`) in step with its shots, keeping what was edited:
 * a part that still has a cut (any clip of this wire whose `in` lies inside the part's span: trimmed, moved or split cuts count) keeps
 * it; a part without one gets a new cut at the end of the video track; a cut that reads outside every part (its shot was deleted or
 * moved) is removed. Pure.
 */
export function syncParts(edit: MediaEdit, wire: number, info: Pick<SourceInfo, 'name' | 'parts'>): MediaEdit {
  const parts = info.parts ?? [];
  const eps = 1e-6;
  const inPart = (t: number) => parts.findIndex((p) => t >= p.start - eps && t < p.start + p.duration - eps);
  const clips = edit.clips.filter((c) => !(c.kind === 'video' && c.source === wire && inPart(c.in) < 0));
  const have = new Set<number>();
  for (const c of clips) if (c.kind === 'video' && c.source === wire) have.add(inPart(c.in));
  let counter = Number(nextId({ clips }).slice(1));
  let start = editEnd({ clips }, 'video');
  parts.forEach((part, k) => {
    if (have.has(k)) return;
    const duration = Math.max(MIN_DURATION, part.duration);
    clips.push({ id: `c${counter++}`, kind: 'video', source: wire, track: 0, start, in: part.start, duration, fadeIn: 0, fadeOut: 0, level: 1, name: `${info.name} ${k + 1}` });
    start += duration;
  });
  return withClips(edit, clips);
}
