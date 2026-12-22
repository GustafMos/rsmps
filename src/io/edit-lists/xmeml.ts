/** Final Cut Pro 7 XML ("xmeml"), as written by Premiere and Resolve. */
import { baseName, EditListError, join, LIMITS, newClip, Notes, push, sourceFor, type ListSource, type RawClip, type Read } from './model';
import { all, child, textOf, type XmlEl } from './xml';

const number = (el: XmlEl | undefined, name: string, fallback = NaN): number => {
  const t = textOf(el, name);
  return t === '' ? fallback : Number(t);
};
const isFalse = (el: XmlEl | undefined, name: string): boolean => /^false$/i.test(textOf(el, name));

function rateOf(el: XmlEl | undefined, fallback: number): number {
  const rate = child(el, 'rate');
  const base = number(rate, 'timebase');
  if (!(base > 0) || base > 1000) return fallback;
  return /^true$/i.test(textOf(rate, 'ntsc')) ? (base * 1000) / 1001 : base;
}

interface Walk {
  /** Full `<file>` definitions by id. */
  files: Map<string, XmlEl>;
  /** Sequences that are not inside another one. */
  sequences: XmlEl[];
}

function walk(el: XmlEl, out: Walk, inSequence: boolean): void {
  if (el.name === 'file' && el.attrs.id && el.children.length && !out.files.has(el.attrs.id)) out.files.set(el.attrs.id, el);
  if (el.name === 'sequence' && !inSequence && el.children.length) out.sequences.push(el);
  for (const c of el.children) walk(c, out, inSequence || el.name === 'sequence');
}

const hasMedia = (seq: XmlEl): boolean =>
  ['video', 'audio'].some((k) => all(child(child(seq, 'media'), k), 'track').some((t) => t.children.some((c) => /item$/.test(c.name))));

/** Speed, level and what else the filters of a clip say. */
function filters(item: XmlEl, kind: 'video' | 'audio', notes: Notes, key: string): { speed: number; level: number } {
  let speed = 1;
  let level = 1;
  for (const f of all(item, 'filter')) {
    const effect = child(f, 'effect');
    const id = textOf(effect, 'effectid').toLowerCase();
    const params = all(effect, 'parameter');
    const param = (name: string) => params.find((p) => textOf(p, 'parameterid').toLowerCase() === name);
    if (isFalse(f, 'enabled')) continue;
    if (id === 'timeremap') {
      if (/^true$/i.test(textOf(param('variablespeed'), 'value')) || textOf(param('variablespeed'), 'value') === '1') {
        notes.add('speed', key);
        continue;
      }
      const percent = number(param('speed'), 'value', 100);
      if (Number.isFinite(percent)) speed = percent / 100;
      if (/^true$/i.test(textOf(param('reverse'), 'value'))) speed = -Math.abs(speed);
    } else if ((id === 'opacity' && kind === 'video') || (id === 'audiolevels' && kind === 'audio')) {
      const p = param(kind === 'video' ? 'opacity' : 'level');
      if (child(p, 'keyframe')) notes.add('keyframes', key);
      else {
        const v = number(p, 'value');
        if (Number.isFinite(v)) level = kind === 'video' ? v / 100 : v;
      }
    } else notes.add('effect', `${key}|${id}`);
  }
  return { speed, level };
}

interface Item {
  clip: RawClip;
  /** Position in the track's list of elements. */
  at: number;
}

export function readXmeml(root: XmlEl, fileName: string): Read {
  const found: Walk = { files: new Map(), sequences: [] };
  walk(root, found, false);
  const usable = found.sequences.filter(hasMedia);
  const seq = usable[0];
  if (!seq) throw new EditListError('This file has no timeline with clips in it.');
  const notes = new Notes();
  for (let i = 1; i < usable.length; i++) notes.add('sequence');
  const fps = rateOf(seq, 25);
  const sources = new Map<string, ListSource>();
  const clips: RawClip[] = [];
  /** clipitem id -> clip, and the pairs the file links. */
  const byId = new Map<string, RawClip>();
  const links: [string, string][] = [];
  for (const m of all(seq, 'marker')) notes.add('marker', `${textOf(m, 'in')}|${textOf(m, 'name')}`);

  for (const kind of ['video', 'audio'] as const) {
    all(child(child(seq, 'media'), kind), 'track').forEach((track, t) => {
      const muted = isFalse(track, 'enabled');
      const elements = track.children.filter((c) => c.name === 'clipitem' || c.name === 'transitionitem' || c.name === 'generatoritem');
      const span = (tr: XmlEl | undefined): { from: number; to: number } | undefined => {
        if (tr?.name !== 'transitionitem') return undefined;
        const from = number(tr, 'start') / fps;
        const to = number(tr, 'end') / fps;
        return to > from ? { from, to } : undefined;
      };
      const items = new Map<number, Item>();
      elements.forEach((el, at) => {
        const key = `${kind}${t}|${at}`;
        if (el.name === 'generatoritem') {
          const what = `${textOf(el, 'name')} ${textOf(child(el, 'effect'), 'effectid')}`;
          notes.add(/text|title/i.test(what) ? 'title' : 'generator', key);
          return;
        }
        if (el.name !== 'clipitem') return;
        for (const m of all(el, 'marker')) notes.add('marker', `${textOf(m, 'in')}|${textOf(m, 'name')}`);
        if (child(el, 'sequence')) {
          notes.add('nested', `${textOf(el, 'name')}|${textOf(el, 'start')}`);
          return;
        }
        const ref = child(el, 'file');
        const file = ref && (ref.children.length ? ref : found.files.get(ref.attrs.id ?? ''));
        const clipName = textOf(el, 'name');
        const url = textOf(file, 'pathurl');
        if (!url && /adjustment layer/i.test(clipName)) return notes.add('adjustment', `${clipName}|${textOf(el, 'start')}`);
        if (!file || (!url && child(file, 'mediaSource'))) return notes.add('generator', `${clipName}|${textOf(el, 'start')}`);

        const own = rateOf(el, fps);
        const inFrames = number(el, 'in', 0);
        const outFrames = number(el, 'out');
        let start = number(el, 'start') / fps;
        let end = number(el, 'end') / fps;
        // -1: the edge lies inside the transition beside it, and `in` / `out` already include the handle it uses.
        if (start < 0) start = span(elements[at - 1])?.from ?? NaN;
        if (end < 0) end = span(elements[at + 1])?.to ?? NaN;
        const length = (outFrames - inFrames) / own;
        if (!Number.isFinite(end)) end = start + length;
        if (!Number.isFinite(start)) start = end - length;
        if (!Number.isFinite(start) || !Number.isFinite(end) || Math.abs(start) > LIMITS.maxSeconds) return;

        const { speed, level } = filters(el, kind, notes, key);
        const duration = end - start;
        let inPoint = inFrames / own;
        if (speed !== 1 && speed !== 0) {
          const rate = Math.abs(speed);
          // Some writers count `in` / `out` in the retimed clip (as long as it is on the timeline), others in the file's own frames.
          const retimed = Math.abs(length - duration) <= Math.abs(length - duration * rate);
          const whole = number(file, 'duration') / rateOf(file, own);
          if (speed > 0) inPoint = retimed ? inPoint * rate : inPoint;
          else if (retimed) inPoint = whole > 0 ? whole - inPoint * rate : (outFrames / own) * rate;
          else inPoint = outFrames / own;
        }
        const name = (url && baseName(url, true)) || baseName(textOf(file, 'name')) || baseName(clipName);
        const clip = newClip({ kind, source: sourceFor(sources, name), track: t, start, in: inPoint, duration, speed, level, name: clipName || name });
        if (muted || isFalse(el, 'enabled')) clip.mute = true;
        push(clips, clip);
        items.set(at, { clip, at });
        const id = el.attrs.id;
        if (id) byId.set(id, clip);
        for (const l of all(el, 'link')) {
          const other = textOf(l, 'linkclipref');
          if (id && other && other !== id && links.length < 100000) links.push([id, other]);
        }
      });
      elements.forEach((el, at) => {
        const s = span(el);
        if (!s) return;
        const alignment = textOf(el, 'alignment').toLowerCase();
        const before = items.get(at - 1)?.clip;
        const after = items.get(at + 1)?.clip;
        const a = before && alignment !== 'start-black' && before.start + before.duration >= s.from - 1e-6 ? before : undefined;
        const b = after && alignment !== 'end-black' && after.start <= s.to + 1e-6 ? after : undefined;
        join(a, b, s.from, s.to);
        const effect = child(el, 'effect');
        notes.transition(textOf(effect, 'name') || textOf(effect, 'effectid'), `${s.from}:${s.to}`);
      });
    });
  }

  // linked clipitems form one group
  const parent = new Map<string, string>();
  const top = (id: string): string => {
    let r = id;
    while (parent.has(r)) r = parent.get(r)!;
    // point the whole chain at the top, so long chains stay quick
    for (let p = id; p !== r; ) {
      const next = parent.get(p)!;
      parent.set(p, r);
      p = next;
    }
    return r;
  };
  for (const [a, b] of links) {
    const x = top(a);
    const y = top(b);
    if (x !== y) parent.set(x, y);
  }
  const linked = new Set(links.flat());
  for (const [id, clip] of byId) if (linked.has(id)) clip.group = top(id);

  return { format: 'Final Cut Pro 7 XML', title: textOf(seq, 'name') || fileName.replace(/\.[^.]*$/, ''), fps, clips, sources, notes };
}
