/**
 * Graph -> the pages of a website. Follows wires only: a picture appears on a page only when it is wired into that Page node, and a
 * page is part of the site only when it is wired (directly or through other pages) into the root page. Pure: no DOM, no GPU.
 */
import { MUSIC_PORT, PAGE_LINK_PREFIX, PAGE_TYPE, SUBPAGE_SLOTS, mediaPort, parseBlocks, safeColor, safeHref, subPagePort } from '../../engine/lib/page-blocks';
import type { GraphDoc, NodeInstance } from '../../engine/types';

export interface SiteSource {
  node: string;
  port: string;
}
export type SiteBlock =
  | { id: string; type: 'heading' | 'text'; text: string }
  | { id: string; type: 'media'; slot: number; source: SiteSource | null }
  | { id: string; type: 'music'; source: SiteSource | null }
  /** `page` = index of the target page in the site; `href` = a safe outside address. Both null: shown as plain text. */
  | { id: string; type: 'button'; label: string; href: string | null; page: number | null };

export interface SitePage {
  nodeId: string;
  title: string;
  look: 'dark' | 'light';
  layout: 'column' | 'cover';
  accent: string;
  mediaSize: number;
  blocks: SiteBlock[];
}
export interface Site {
  /** The root page first. */
  pages: SitePage[];
}

const MAX_PAGES = 40;

const sourceOf = (graph: GraphDoc, node: string, port: string): SiteSource | null => {
  const e = graph.edges.find((x) => x.to.node === node && x.to.port === port);
  return e && graph.nodes.some((n) => n.id === e.from.node) ? { node: e.from.node, port: e.from.port } : null;
};

/** The site rooted at a Page node, or null when `rootId` is not one. Each page appears once, so loops of wires end. */
export function buildSite(graph: GraphDoc, rootId: string): Site | null {
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const isPage = (id: string) => byId.get(id)?.type === PAGE_TYPE;
  if (!isPage(rootId)) return null;
  const ids = [rootId];
  for (let i = 0; i < ids.length; i++) {
    for (let k = 1; k <= SUBPAGE_SLOTS && ids.length < MAX_PAGES; k++) {
      const src = sourceOf(graph, ids[i], subPagePort(k));
      if (src && isPage(src.node) && !ids.includes(src.node)) ids.push(src.node);
    }
  }
  return { pages: ids.map((id) => readPage(graph, byId.get(id)!, ids)) };
}

function readPage(graph: GraphDoc, node: NodeInstance, ids: readonly string[]): SitePage {
  const p = node.params;
  const own = typeof p.title === 'string' ? p.title.trim().slice(0, 120) : '';
  const title = own || graph.name?.trim() || 'My page';
  const size = Number(p.mediaSize ?? 1280);
  return {
    nodeId: node.id,
    title,
    look: p.look === 'light' ? 'light' : 'dark',
    layout: p.layout === 'cover' ? 'cover' : 'column',
    accent: safeColor(p.accent),
    mediaSize: [720, 1280, 1920].includes(size) ? size : 1280,
    blocks: parseBlocks(p.blocks).map((b): SiteBlock => {
      if (b.type === 'media') return { ...b, source: sourceOf(graph, node.id, mediaPort(b.slot)) };
      if (b.type === 'music') return { ...b, source: sourceOf(graph, node.id, MUSIC_PORT) };
      if (b.type === 'button') {
        if (b.link.startsWith(PAGE_LINK_PREFIX)) {
          const at = ids.indexOf(b.link.slice(PAGE_LINK_PREFIX.length));
          return { id: b.id, type: 'button', label: b.label, href: null, page: at >= 0 ? at : null };
        }
        return { id: b.id, type: 'button', label: b.label, href: safeHref(b.link), page: null };
      }
      return { ...b, text: b.type === 'heading' && !b.text.trim() ? title : b.text };
    }),
  };
}
