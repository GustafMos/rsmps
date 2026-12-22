/** OpenTimelineIO (JSON). Tracks run from 0; the first video track is the bottom one. */
import { baseName, broken, EditListError, join, newClip, Notes, push, sourceFor, tooBig, LIMITS, type ListSource, type RawClip, type Read } from './model';
import { nominalRate, realRate } from './timecode';

type Obj = Record<string, unknown>;

const obj = (v: unknown): Obj | undefined => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Obj) : undefined);
const list = (v: unknown): Obj[] => (Array.isArray(v) ? v.map(obj).filter((o): o is Obj => !!o) : []);
const str = (v: unknown): string => (typeof v === 'string' ? v : '');
/** "Clip.2" is a "Clip". */
const schema = (o: Obj | undefined): string => str(o?.OTIO_SCHEMA).split('.')[0];

const rateOf = (v: unknown): number => {
  const r = obj(v)?.rate;
  return typeof r === 'number' && r > 0 && r <= 1e6 ? r : 0;
};
function seconds(v: unknown): number {
  const value = obj(v)?.value;
  const rate = rateOf(v);
  return typeof value === 'number' && rate ? value / realRate(rate) : NaN;
}
function range(v: unknown): { start: number; duration: number } | undefined {
  const o = obj(v);
  if (!o) return undefined;
  const start = seconds(o.start_time);
  const duration = seconds(o.duration);
  return Number.isFinite(start) && duration >= 0 ? { start, duration } : undefined;
}

/** Refuse nesting that would overflow the JSON parser, before it sees the text. */
function checkDepth(text: string): void {
  let depth = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    if (c === 34) {
      for (i++; i < text.length && text.charCodeAt(i) !== 34; i++) if (text.charCodeAt(i) === 92) i++;
    } else if (c === 123 || c === 91) {
      if (++depth > LIMITS.maxDepth) throw tooBig();
    } else if (c === 125 || c === 93) depth--;
  }
}

export function readOtio(text: string, fileName: string): Read {
  checkDepth(text);
  let root: Obj | undefined;
  try {
    root = obj(JSON.parse(text));
  } catch {
    throw broken();
  }
  const notes = new Notes();
  if (schema(root) === 'SerializableCollection') {
    const timelines = list(root!.children).filter((c) => schema(c) === 'Timeline');
    for (let i = 1; i < timelines.length; i++) notes.add('sequence');
    root = timelines[0];
  }
  if (schema(root) !== 'Timeline') throw new EditListError('This file has no timeline in it, so there is nothing to open.');
  const stack = obj(root!.tracks);
  const sources = new Map<string, ListSource>();
  const clips: RawClip[] = [];
  let firstRate = 0;
  const marks = (o: Obj): void => {
    for (const _ of list(o.markers)) notes.add('marker');
  };
  if (stack) marks(stack);

  const counts = { video: 0, audio: 0 };
  list(stack?.children).forEach((track, t) => {
    if (schema(track) !== 'Track') return notes.add('nested');
    const kind = str(track.kind).toLowerCase() === 'audio' ? 'audio' : 'video';
    const number = counts[kind]++;
    marks(track);
    for (const _ of list(track.effects)) notes.add('effect');
    const window = range(track.source_range);
    const made: RawClip[] = [];
    let cursor = 0;
    let before: RawClip | undefined;
    let pending: { from: number; to: number; before?: RawClip } | undefined;
    const settle = (after?: RawClip): void => {
      if (pending) join(pending.before, after, pending.from, pending.to);
      pending = undefined;
    };
    list(track.children).forEach((item, i) => {
      const type = schema(item);
      if (type === 'Transition') {
        settle();
        const into = seconds(item.in_offset) || 0;
        const out = seconds(item.out_offset) || 0;
        pending = { from: cursor - into, to: cursor + out, before };
        const name = str(item.transition_type) === 'SMPTE_Dissolve' ? '' : str(item.name) || str(item.transition_type);
        notes.transition(name, `${pending.from}:${pending.to}`);
        return;
      }
      marks(item);
      const reference = obj(obj(item.media_references)?.[str(item.active_media_reference_key) || 'DEFAULT_MEDIA']) ?? obj(item.media_reference);
      const own = range(item.source_range);
      const available = range(reference?.available_range);
      const duration = (own ?? available)?.duration ?? 0;
      let clip: RawClip | undefined;
      const refType = schema(reference);
      if (type === 'Stack' || type === 'Track') notes.add('nested');
      else if (type === 'Clip' && refType === 'GeneratorReference') notes.add('generator', `${t}|${i}`);
      else if (type === 'Clip' && refType === 'ImageSequenceReference') notes.add('imageSequence', `${t}|${i}`);
      else if (type === 'Clip') {
        firstRate ||= rateOf(obj(obj(item.source_range)?.duration));
        let speed = 1;
        for (const e of list(item.effects)) {
          if (schema(e) === 'FreezeFrame') speed = 0;
          else if (schema(e) === 'LinearTimeWarp' && typeof e.time_scalar === 'number') speed = e.time_scalar;
          else notes.add('effect');
        }
        const url = str(reference?.target_url);
        const file = (url && baseName(url, true)) || baseName(str(item.name)) || baseName(str(reference?.name));
        const rate = rateOf(obj(obj(item.source_range)?.start_time)) || 25;
        // without the file's own range the start may be a timecode
        const extra: Partial<ListSource> = available ? {} : { timecode: true, hour: (nominalRate(rate) * 3600) / realRate(rate) };
        const source = sourceFor(sources, file, extra);
        const inPoint = own ? own.start - (available?.start ?? 0) : 0;
        clip = push(clips, newClip({ kind, source, track: number, start: cursor, in: inPoint, duration, speed, name: str(item.name) || sources.get(source)!.name }));
        if (item.enabled === false || track.enabled === false) clip.mute = true;
        made.push(clip);
      }
      settle(clip);
      before = clip;
      cursor += duration;
    });
    settle();
    if (window) {
      for (const c of made) {
        const from = Math.max(c.start, window.start);
        const to = Math.min(c.start + c.duration, window.start + window.duration);
        c.in += (from - c.start) * c.speed;
        c.start = from - window.start;
        c.duration = Math.max(0, to - from);
      }
    }
  });

  const fps = realRate(rateOf(root!.global_start_time) || firstRate) || null;
  return { format: 'OTIO', title: str(root!.name) || fileName.replace(/\.[^.]*$/, ''), fps, clips, sources, notes };
}
