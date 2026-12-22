/** CMX 3600 EDL. Its times are timecodes and it does not state a frame rate: that comes from the caller (25 when unknown). */
import { baseName, join, LIMITS, tooBig, Notes, newClip, push, sourceFor, type ListSource, type RawClip, type Read } from './model';
import { nominalRate, parseTimecode, realRate, TIMECODE } from './timecode';

const EVENT = new RegExp(
  String.raw`^\s*(\d{1,6})\s+(\S.*?)\s+(NONE|AA\/V|A\d*\/V|AA|A\d*|V\d*|B)\s+(C|D|W\d*|K(?:\s+[BO])?)(?:\s+(\d{1,6}))?\s+(${TIMECODE})\s+(${TIMECODE})\s+(${TIMECODE})\s+(${TIMECODE})`,
  'i',
);
const MOTION = new RegExp(String.raw`^\s*M2\s+(\S.*?)\s+(-?\d{1,6}(?:\.\d+)?)\s+(${TIMECODE})`, 'i');
const NAME = /^\s*\*\s*(FROM\s+|TO\s+)?(CLIP NAME|SOURCE FILE NAME|SOURCE FILE|FILE NAME)\s*:\s*(\S.*)$/i;
const SOURCE_LINE = /^\s*>>>\s*SOURCE(?:\s+FILE)?\s*:?\s*(\S.*)$/i;
const BLACK = /^(BL|BLK|BLACK)$/i;
const GENERIC = /^(AX|BL|BLK|BLACK)$/i;
const MAX_LINE = 2000;

export const looksLikeEdl = (text: string): boolean => text.split(/\r\n?|\n/).some((l) => l.length <= MAX_LINE && EVENT.test(l.replace(/\s+/g, ' ')));

interface Line {
  num: number;
  reel: string;
  /** Video track, -1 = none. */
  v: number;
  a: number[];
  type: string;
  /** Transition length, frames. */
  length: number;
  tc: string[];
  srcIn: number;
  srcOut: number;
  recIn: number;
  recOut: number;
  drop: boolean;
  clipName?: string;
  file?: string;
  motion?: number;
}

function tracks(t: string): { v: number; a: number[] } {
  const u = t.toUpperCase();
  if (u === 'NONE') return { v: -1, a: [] };
  if (u === 'B') return { v: 0, a: [0] };
  if (u.startsWith('V')) return { v: Math.max(0, Number(u.slice(1) || 1) - 1), a: [] };
  const [audio, picture] = u.split('/');
  const a = audio === 'AA' ? [0, 1] : [Math.max(0, Number(audio.slice(1) || 1) - 1)];
  return { v: picture ? 0 : -1, a };
}

/** Read the lines, their comments, motion effects and extra audio channels. */
function parseLines(text: string, fps: number): { title: string; lines: Line[] } {
  const lines: Line[] = [];
  let title = '';
  let drop = false;
  /** First line of the current event number. */
  let first = 0;
  let files: string[] = [];
  const settle = (): void => {
    const run = lines.slice(first);
    if (run.length && files.length) {
      const head = run[0];
      const tail = run[run.length - 1];
      if (run.length > 1 && files.length > 1) {
        head.file = files[0];
        tail.file = files[1];
      } else {
        const stem = (n: string) => n.toLowerCase().replace(/\.[a-z0-9]{1,5}$/, '');
        const from = run.length > 1 && head.clipName && stem(head.clipName) === stem(files[0]);
        (from ? head : tail).file = files[0];
      }
    }
    files = [];
  };
  for (const raw of text.split(/\r\n?|\n/)) {
    if (raw.length > MAX_LINE) continue;
    const line = raw.replace(/^\uFEFF/, '').trimEnd();
    let m: RegExpExecArray | null;
    // runs of spaces made single, so the patterns stay quick on any line
    const flat = line.replace(/\s+/g, ' ');
    if ((m = EVENT.exec(flat))) {
      const num = Number(m[1]);
      if (!lines.length || lines[lines.length - 1].num !== num) {
        settle();
        first = lines.length;
      }
      const tc = [m[6], m[7], m[8], m[9]];
      const [srcIn, srcOut, recIn, recOut] = tc.map((t) => parseTimecode(t, fps, drop)!);
      if (lines.length >= LIMITS.maxClips * 3) throw tooBig();
      lines.push({ num, reel: m[2], ...tracks(m[3]), type: m[4].toUpperCase().replace(/\s+/g, ' '), length: Number(m[5] ?? 0), tc, srcIn, srcOut, recIn, recOut, drop });
    } else if ((m = /^\s*FCM\s*:\s*(.*)$/i.exec(line))) drop = /^DROP/i.test(m[1]);
    else if ((m = /^\s*TITLE\s*:\s*(.*)$/i.exec(line))) title = m[1].trim();
    else if (!lines.length) continue;
    else if ((m = MOTION.exec(flat))) {
      const run = lines.slice(Math.max(first, lines.length - 50));
      const reel = m[1].toLowerCase();
      const target = [...run].reverse().find((l) => l.reel.toLowerCase() === reel) ?? run[run.length - 1];
      target.motion = Number(m[2]);
    } else if ((m = /^\s*AUD\s+(\d)(?:\s+(\d))?\s*$/i.exec(line))) {
      const last = lines[lines.length - 1];
      for (const n of [m[1], m[2]]) if (n && !last.a.includes(Number(n) - 1)) last.a = [...last.a, Math.max(0, Number(n) - 1)];
    } else if ((m = NAME.exec(line))) {
      const value = baseName(m[3]);
      if (/CLIP/i.test(m[2])) (/^FROM/i.test(m[1] ?? '') ? lines[first] : lines[lines.length - 1]).clipName = value;
      else files.push(value);
    } else if ((m = SOURCE_LINE.exec(line))) {
      const reel = lines[lines.length - 1].reel;
      const value = m[1].startsWith(`${reel} `) ? m[1].slice(reel.length) : m[1];
      files.push(baseName(value.trim()));
    }
  }
  settle();
  return { title, lines };
}

export function readEdl(text: string, fileName: string, fps?: number): Read {
  const rate = realRate(fps && fps > 0 && fps <= 1000 ? fps : 25);
  const frame = 1 / rate;
  const { title, lines } = parseLines(text, rate);
  const notes = new Notes();
  const sources = new Map<string, ListSource>();
  const clips: RawClip[] = [];

  // A line without a comment takes the name its reel had elsewhere, when the reel is a real one with a single name.
  const byReel = new Map<string, Set<string>>();
  for (const l of lines) {
    const name = l.file ?? l.clipName;
    if (!name || GENERIC.test(l.reel)) continue;
    if (!byReel.has(l.reel)) byReel.set(l.reel, new Set());
    byReel.get(l.reel)!.add(name);
  }
  const nameOf = (l: Line): string => {
    const known = byReel.get(l.reel);
    return l.file || l.clipName || (known?.size === 1 ? [...known][0] : l.reel);
  };

  // Timeline zero is the first record in; a programme starting shortly after a whole hour keeps that gap.
  let zero = Infinity;
  let zeroLine: Line | undefined;
  for (const l of lines) if (l.recIn < zero) [zero, zeroLine] = [l.recIn, l];
  if (zeroLine) {
    const tc = zeroLine.tc[2];
    const hour = parseTimecode(`${tc.slice(0, tc.indexOf(':'))}:00:00${/[;.]/.test(tc) ? ';' : ':'}00`, rate, zeroLine.drop)!;
    if (zero - hour <= 60) zero = hour;
  }

  const source = (l: Line): string => {
    const hour = parseTimecode('01:00:00:00', rate, l.drop)!;
    return sourceFor(sources, nameOf(l), { timecode: true, hour, ...(GENERIC.test(l.reel) ? {} : { reel: l.reel }) });
  };
  const speedOf = (l: Line): number => {
    if (l.motion !== undefined) return l.motion / nominalRate(rate);
    const rec = l.recOut - l.recIn;
    const src = l.srcOut - l.srcIn;
    if (!(rec > frame * 1.5) || src < 0 || Math.abs(src - rec) <= frame * 1.5) return 1;
    return src <= frame * 1.5 ? 0 : src / rec;
  };

  /** Clips of each track in the order they were read. */
  const laid = new Map<string, RawClip[]>();
  const trackOf = (key: string): RawClip[] => laid.get(key) ?? laid.set(key, []).get(key)!;
  const endingAt = (list: RawClip[], t: number): RawClip | undefined => {
    for (let i = list.length - 1; i >= 0 && i >= list.length - 50; i--) if (Math.abs(list[i].start + list[i].duration - t) <= frame * 1.01) return list[i];
    return undefined;
  };
  const make = (l: Line, kind: 'video' | 'audio', track: number, start: number, duration: number): RawClip => {
    const key = source(l);
    return newClip({ kind, source: key, track, start, in: l.srcIn, duration, speed: speedOf(l), name: l.clipName ?? sources.get(key)!.name });
  };

  let previous: Line | undefined;
  for (const l of lines) {
    const before = previous?.num === l.num ? previous : undefined;
    previous = l;
    const transition = l.type.startsWith('D') || l.type.startsWith('W');
    const keyed = l.type === 'K' || l.type === 'K O';
    const start = l.recIn - zero;
    const duration = l.recOut - l.recIn;
    const end = start + l.length / rate;
    const targets: ['video' | 'audio', number][] = [];
    if (l.v >= 0) targets.push(['video', keyed ? 1 : l.v]);
    for (const a of l.a) targets.push(['audio', a]);
    if (keyed) notes.add('key', `${l.num}`);
    if (l.type.startsWith('W')) notes.add('wipe', `${l.num}`);
    for (const [kind, track] of targets) {
      const list = trackOf(`${kind}${track}`);
      if (BLACK.test(l.reel)) {
        if (transition) join(endingAt(list, start), undefined, start, end);
        continue;
      }
      if (!transition) {
        if (duration > 1e-6) list.push(push(clips, make(l, kind, track, start, duration)));
        continue;
      }
      let out: RawClip | undefined;
      if (!before || !BLACK.test(before.reel)) {
        out = endingAt(list, start);
        if (!out && before) out = push(clips, make(before, kind, track, start, 0));
      }
      const incoming = push(clips, make(l, kind, track, start, duration));
      join(out, incoming, start, end);
      list.push(incoming);
    }
  }
  return { format: 'EDL', title: title || fileName.replace(/\.[^.]*$/, ''), fps: null, clips, sources, notes };
}
