/**
 * A small, safe XML reader for the edit list formats. Elements, attributes, text, CDATA, comments, processing instructions; a DOCTYPE
 * is skipped, so entities a file declares are never expanded (only the five standard ones and numeric ones). No recursion, no DOM.
 */
import { broken, LIMITS, tooBig } from './model';

export interface XmlEl {
  name: string;
  attrs: Record<string, string>;
  children: XmlEl[];
  /** Text directly inside, trimmed. */
  text: string;
}

const NAMED: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decode = (s: string): string =>
  s.indexOf('&') < 0
    ? s
    : s.replace(/&(#x[0-9a-fA-F]{1,6}|#\d{1,7}|amp|lt|gt|quot|apos);/g, (all, e: string) => {
        if (e[0] !== '#') return NAMED[e];
        const code = e[1] === 'x' ? parseInt(e.slice(2), 16) : Number(e.slice(1));
        return code <= 0x10ffff ? String.fromCodePoint(code) : all;
      });

const MAX_ELEMENTS = 1_000_000;

/** End of a DOCTYPE starting at `i`, stepping over its internal subset and quoted strings. */
function skipDoctype(src: string, i: number): number {
  let brackets = 0;
  for (let p = i + 2; p < src.length; p++) {
    const c = src[p];
    if (c === '"' || c === "'") {
      p = src.indexOf(c, p + 1);
      if (p < 0) break;
    } else if (c === '[') brackets++;
    else if (c === ']') brackets--;
    else if (c === '>' && brackets <= 0) return p + 1;
  }
  throw broken();
}

/** The root element. Throws `EditListError` for a broken file. */
export function parseXml(src: string): XmlEl {
  const top: XmlEl = { name: '', attrs: {}, children: [], text: '' };
  const stack: XmlEl[] = [top];
  const texts: string[][] = [[]];
  const tag = /<([^\s/<>"'=]+)/y;
  const attr = /\s*([^\s/<>"'=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/y;
  const close = /\s*(\/?)>/y;
  let count = 0;
  let i = 0;
  const after = (mark: string, from: number): number => {
    const p = src.indexOf(mark, from);
    if (p < 0) throw broken();
    return p + mark.length;
  };
  while (i < src.length) {
    const lt = src.indexOf('<', i);
    const end = lt < 0 ? src.length : lt;
    if (end > i) texts[texts.length - 1].push(decode(src.slice(i, end)));
    if (lt < 0) break;
    if (src.startsWith('<!--', lt)) i = after('-->', lt + 4);
    else if (src.startsWith('<![CDATA[', lt)) {
      i = after(']]>', lt + 9);
      texts[texts.length - 1].push(src.slice(lt + 9, i - 3));
    } else if (src.startsWith('<?', lt)) i = after('?>', lt + 2);
    else if (src.startsWith('<!', lt)) i = skipDoctype(src, lt);
    else if (src[lt + 1] === '/') {
      i = after('>', lt + 2);
      const el = stack.pop()!;
      if (stack.length === 0 || el.name !== src.slice(lt + 2, i - 1).trim()) throw broken();
      el.text = texts.pop()!.join('').trim();
    } else {
      tag.lastIndex = lt;
      const t = tag.exec(src);
      if (!t) throw broken();
      const el: XmlEl = { name: t[1], attrs: Object.create(null), children: [], text: '' };
      let p = tag.lastIndex;
      for (;;) {
        attr.lastIndex = p;
        const a = attr.exec(src);
        if (!a) break;
        el.attrs[a[1]] = decode(a[2] ?? a[3]);
        p = attr.lastIndex;
      }
      close.lastIndex = p;
      const c = close.exec(src);
      if (!c) throw broken();
      i = close.lastIndex;
      if (++count > MAX_ELEMENTS) throw tooBig();
      stack[stack.length - 1].children.push(el);
      if (!c[1]) {
        if (stack.length > LIMITS.maxDepth) throw tooBig();
        stack.push(el);
        texts.push([]);
      }
    }
  }
  if (stack.length !== 1 || top.children.length === 0) throw broken();
  return top.children[0];
}

export const child = (el: XmlEl | undefined, name: string): XmlEl | undefined => el?.children.find((c) => c.name === name);
export const all = (el: XmlEl | undefined, name: string): XmlEl[] => el?.children.filter((c) => c.name === name) ?? [];
/** Text of a child, '' when absent. */
export const textOf = (el: XmlEl | undefined, name: string): string => child(el, name)?.text ?? '';
