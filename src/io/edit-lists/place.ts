/**
 * Fitting a read edit list to the files the person has: which file each source is, and where in that file its times fall (an EDL's
 * source times are timecodes, which may start at 01:00:00:00 or a time of day while the file starts at 0). Pure.
 */
import type { EditList, ListClip, ListSource } from './model';

export interface FileFacts {
  /** Seconds. */
  duration: number;
  hasAudio: boolean;
  kind: string;
}

const TOLERANCE = 0.5;

/** The stretch of the source a clip uses. */
const used = (c: ListClip): [number, number] => {
  const other = c.in + c.duration * c.speed;
  return [Math.min(c.in, other), Math.max(c.in, other)];
};

export function placeEditList(list: EditList, files: ReadonlyMap<string, FileFacts | undefined>): { clips: ListClip[]; notes: string[] } {
  const notes: string[] = [];
  const shift = new Map<string, number>();
  const silent = new Set<string>();
  const uses = new Map<string, ListClip[]>();
  for (const c of list.clips) {
    if (!uses.has(c.source)) uses.set(c.source, []);
    uses.get(c.source)!.push(c);
  }
  for (const source of list.sources) {
    const clips = uses.get(source.key);
    if (!clips) continue;
    const file = files.get(source.key);
    if (file && !file.hasAudio && clips.some((c) => c.kind === 'audio')) {
      silent.add(source.key);
      notes.push(`${source.name}: the file has no sound, so its sound clips were left out`);
    }
    if (!source.timecode) continue;
    let lo = Infinity;
    let hi = -Infinity;
    for (const c of clips) {
      const [a, b] = used(c);
      lo = Math.min(lo, a);
      hi = Math.max(hi, b);
    }
    let hour = source.hour ?? 3600;
    // an hour that was counted slightly short (drop frame) is still an hour
    let hours = Math.floor((lo + TOLERANCE) / hour);
    if (hours === 0 && lo >= 3599) [hour, hours] = [3600, 1];
    const whole = hours * hour;
    if (!file || !(file.duration > 0)) {
      shift.set(source.key, whole);
      continue;
    }
    const fits = (by: number): boolean => lo - by >= -TOLERANCE && hi - by <= file.duration + TOLERANCE;
    if (fits(0)) continue;
    if (fits(whole)) shift.set(source.key, whole);
    else {
      shift.set(source.key, lo);
      notes.push(`${source.name}: its source times do not match the file, so it starts at the file's beginning`);
    }
  }
  const clips = list.clips.filter((c) => !(c.kind === 'audio' && silent.has(c.source))).map((c) => ({ ...c, in: Math.max(0, c.in - (shift.get(c.source) ?? 0)) }));
  return { clips, notes };
}

export interface MediaItem {
  id: string;
  name: string;
  kind: string;
  duration?: number;
}

const plain = (s: string): string => s.normalize('NFC').toLowerCase();
const stem = (s: string): string => s.replace(/\.[a-z0-9]{1,5}$/, '');
const loose = (s: string): string => stem(s).replace(/[\s_-]+/g, ' ').trim();

const fits = (source: ListSource, kind: string): boolean => (source.kind === 'audio' ? kind === 'audio' || kind === 'video' : kind === 'video' || kind === 'image');

/** Source key -> media id: the exact file name, then without extensions, then with spaces, underscores and dashes alike. */
export function matchFiles(sources: readonly ListSource[], media: readonly MediaItem[]): Map<string, string> {
  const names = media.map((m) => {
    const name = plain(m.name);
    return { id: m.id, kind: m.kind, name, stem: stem(name), loose: loose(name) };
  });
  const out = new Map<string, string>();
  for (const source of sources) {
    const name = plain(source.name);
    const usable = names.filter((m) => fits(source, m.kind));
    const exact = usable.find((m) => m.name === name);
    if (exact) {
      out.set(source.key, exact.id);
      continue;
    }
    let found = usable.filter((m) => m.stem === name || m.name === stem(name) || m.stem === stem(name));
    if (!found.length) found = usable.filter((m) => m.loose === loose(name));
    if (found.length === 1) out.set(source.key, found[0].id);
  }
  return out;
}
