/**
 * The content of a Page node: a stacked list of blocks (no free positioning). Project files are untrusted, so everything here is
 * parsed with caps and the link check runs when the page is built, not only when typing. Pure: no DOM, no UI, no io.
 */
import type { GraphDoc } from '../types';

export type BlockType = 'heading' | 'text' | 'media' | 'button' | 'music';
export interface HeadingBlock { id: string; type: 'heading'; text: string }
export interface TextBlock { id: string; type: 'text'; text: string }
/** Shows what is wired into `media<slot>` of the Page node. */
export interface MediaBlock { id: string; type: 'media'; slot: number }
/** `link` is an address, or `page:<node id>` for a sub page wired into this page. */
export interface ButtonBlock { id: string; type: 'button'; label: string; link: string }
/** A player for what is wired into `music`. One per page. */
export interface MusicBlock { id: string; type: 'music' }
export type PageBlock = HeadingBlock | TextBlock | MediaBlock | ButtonBlock | MusicBlock;

export const PAGE_TYPE = 'page';
export const MUSIC_PORT = 'music';
export const MEDIA_SLOTS = 8;
export const SUBPAGE_SLOTS = 6;
export const MAX_BLOCKS = 60;
export const MAX_TEXT = 4000;
export const MAX_LABEL = 80;
export const MAX_LINK = 2048;
export const DEFAULT_ACCENT = '#4c8dff';
export const PAGE_LINK_PREFIX = 'page:';

/** A new page: a heading (empty = the page title), a line of text and one empty picture slot. */
export const DEFAULT_BLOCKS: readonly PageBlock[] = [
  { id: 'b1', type: 'heading', text: '' },
  { id: 'b2', type: 'text', text: 'A short line about your work.' },
  { id: 'b3', type: 'media', slot: 1 },
];

const str = (v: unknown, max: number): string => (typeof v === 'string' ? v.slice(0, max) : '');

/** The blocks of a `blocks` param: unknown kinds dropped, counts and lengths capped, ids unique. Not a list at all: the default page. */
export function parseBlocks(raw: unknown): PageBlock[] {
  if (!Array.isArray(raw)) return DEFAULT_BLOCKS.map((b) => ({ ...b }));
  const out: PageBlock[] = [];
  const ids = new Set<string>();
  for (const r of raw.slice(0, MAX_BLOCKS * 2)) {
    if (out.length >= MAX_BLOCKS) break;
    if (!r || typeof r !== 'object') continue;
    const b = r as Record<string, unknown>;
    let id = str(b.id, 24);
    if (!id || ids.has(id)) id = freshBlockId(ids);
    let block: PageBlock;
    if (b.type === 'heading' || b.type === 'text') block = { id, type: b.type, text: str(b.text, MAX_TEXT) };
    else if (b.type === 'media') {
      const slot = Math.round(Number(b.slot));
      if (!(slot >= 1 && slot <= MEDIA_SLOTS)) continue;
      block = { id, type: 'media', slot };
    } else if (b.type === 'button') block = { id, type: 'button', label: str(b.label, MAX_LABEL), link: str(b.link, MAX_LINK) };
    else if (b.type === 'music' && !out.some((x) => x.type === 'music')) block = { id, type: 'music' };
    else continue;
    ids.add(id);
    out.push(block);
  }
  return out;
}

export function freshBlockId(used: ReadonlySet<string> | readonly { id: string }[]): string {
  const ids = used instanceof Set ? used : new Set((used as readonly { id: string }[]).map((b) => b.id));
  let n = ids.size + 1;
  while (ids.has(`b${n}`)) n++;
  return `b${n}`;
}

/**
 * A link that is safe to put on a page: http(s), mailto, or a relative address. Anything else (javascript:, data:, file:, a
 * protocol-relative `//host`, backslashes, hidden control characters) gives null and the button is shown as plain text.
 */
export function safeHref(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const s = raw.trim();
  // browsers drop tabs and new lines inside a scheme ("java\tscript:") and read "\" as "/", so neither is allowed at all
  // eslint-disable-next-line no-control-regex
  if (!s || s.length > MAX_LINK || /[\u0000-\u0020\u007f-\u009f\\]/.test(s)) return null;
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(s);
  if (scheme) return ['http', 'https', 'mailto'].includes(scheme[1].toLowerCase()) ? s : null;
  if (s.startsWith('//')) return null;
  // no scheme: a colon before the first / ? # would still be read as one
  return /^[^/?#]*:/.test(s) ? null : s;
}

/** `#rgb` or `#rrggbb`, else the default accent. */
export function safeColor(raw: unknown): string {
  return typeof raw === 'string' && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(raw) ? raw : DEFAULT_ACCENT;
}

export const mediaPort = (slot: number): string => `media${slot}`;
export const subPagePort = (n: number): string => `pages${n}`;

/** The first slot no media block uses, preferring one that has a wire. Null when all are used. */
export function nextMediaSlot(blocks: readonly PageBlock[], wired: ReadonlySet<number> = new Set()): number | null {
  const used = new Set(blocks.flatMap((b) => (b.type === 'media' ? [b.slot] : [])));
  const free = Array.from({ length: MEDIA_SLOTS }, (_, i) => i + 1).filter((n) => !used.has(n));
  return free.find((n) => wired.has(n)) ?? free[0] ?? null;
}

/** Every new wire onto a media or music socket of a Page without a block for it gets that block (same undo step). */
export function addBlocksForNewWires(before: GraphDoc, after: GraphDoc): GraphDoc {
  if (before === after) return after;
  const had = new Set(before.edges.map((e) => `${e.to.node}.${e.to.port}`));
  let nodes = after.nodes;
  for (const e of after.edges) {
    const m = /^(?:media([1-8])|music)$/.exec(e.to.port);
    if (!m || had.has(`${e.to.node}.${e.to.port}`)) continue;
    const node = nodes.find((n) => n.id === e.to.node);
    if (node?.type !== PAGE_TYPE) continue;
    const blocks = parseBlocks(node.params.blocks);
    const slot = m[1] ? Number(m[1]) : null;
    if (blocks.length >= MAX_BLOCKS || blocks.some((b) => (slot === null ? b.type === 'music' : b.type === 'media' && b.slot === slot))) continue;
    const id = freshBlockId(blocks);
    const next: PageBlock[] = [...blocks, slot === null ? { id, type: 'music' } : { id, type: 'media', slot }];
    nodes = nodes.map((n) => (n === node ? { ...n, params: { ...n.params, blocks: next } } : n));
  }
  return nodes === after.nodes ? after : { ...after, nodes };
}
