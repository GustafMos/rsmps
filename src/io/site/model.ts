/**
 * Graph -> the pages of a website. Follows wires only: a picture appears on a page only when it is wired into that Page node, and a
 * page is part of the site only when it is wired (directly or through other pages) into the root page. Pure: no DOM, no GPU.
 */
import type { Registry } from '../../engine/define';
import { inlineGraph } from '../../engine/lib/part-inline';
import { inlineProjects } from '../../engine/lib/project-list-inline';
import { MUSIC_PORT, PAGE_LINK_PREFIX, PAGE_TYPE, STILLS_PORT, SUBPAGE_SLOTS, mediaPort, parseBlocks, safeColor, safeHref, subPagePort, videoOf, type SectionItem, type Video } from '../../engine/lib/page-blocks';
import type { GraphDoc, NodeInstance } from '../../engine/types';

export interface SiteSource {
  node: string;
  port: string;
}
export type SiteBlock =
  | { id: string; type: 'heading' | 'text'; text: string }
  | { id: string; type: 'media'; slot: number; source: SiteSource | null }
  | { id: string; type: 'music'; source: SiteSource | null }
  | { id: string; type: 'sections'; items: SiteSection[] }
  /** `page` = index of the target page in the site; `href` = a safe outside address. Both null: shown as plain text. */
  | { id: string; type: 'button'; label: string; href: string | null; page: number | null };

export interface SiteSection {
  /** The project's own address part (#slug), unique in the site. */
  slug: string;
  title: string;
  line: string;
  text: string;
  /** Unsafe addresses are dropped here. */
  links: { label: string; href: string }[];
  video: Video | null;
  /** All videos with their names, when the project has more than one or a name for it (`video` is the first). */
  videos?: { name: string; video: Video }[];
  /** Which item of the Stills wires (0 = the first). */
  still: number;
  /** The project's own colour and the text on it. */
  color?: string;
  ink?: string;
  /** A second colour beside the panel's own: its pocket and its mark in the list. */
  edge?: string;
}

/** How a live page sets its words. */
export interface WordStyle {
  font: 'serif' | 'sans' | 'file';
  /** Asset ids of the font files (only with font = 'file'). */
  fontFiles: string[];
  textSize: number;
  wordsAt: 'bottom-left' | 'bottom-right' | 'top-left' | 'low' | 'front' | 'none';
  /** A project opens with its words on the live picture, or as a disc menu. */
  openAs?: 'picture' | 'disc';
  /** The disc menu's words: play, scenes, credits, next, close, back. */
  menu?: string[];
  /** A disc menu's own layout for each project (list, stair, glow, pop, strip, studio), and the word that bounces when it is left alone. */
  menuLooks?: string[];
  saver?: string;
  /** Asset ids of the title fonts, one per project. */
  titleFonts?: string[];
  /** A very large name over the picture: the page's, or the one of the project in the middle. */
  bigTitle?: 'name' | 'picture';
  /** A name label on the thing under the mouse. */
  tag?: boolean;
  /** No opening words in the corner. */
  noName?: boolean;
  /** The low caption stands in the middle. */
  middle?: boolean;
  /** The halo is a tight shadow round the letters, not a cloud. */
  tight?: boolean;
  /** A project opens as a panel beside the picture, which stays live. */
  beside?: boolean;
  /** Buttons look like the keys of an old set. */
  keys?: boolean;
  /** The index is a wall of little screens. */
  wall?: boolean;
  /** The big opening words stand centred at the top and shrink into the corner on the first move. */
  top?: boolean;
  halo: number;
  /** The opening words stay small in the corner from the start. */
  corner?: boolean;
  /** Times the size of the current project's title and of the line under it. Unset = 1. */
  titleSize?: number;
  lineSize?: number;
  /** Previous and next buttons. */
  arrows?: boolean;
  /** Words of the button that opens the current project. */
  open?: string;
  /** Words that go away after the first input. */
  hint?: string;
  /** Previous and next are unseen areas at the left and right of the picture, not buttons in the corner. */
  sides?: boolean;
  /** The part of every section (from, to) in which the words over the picture are light on dark. */
  light?: [number, number];
  /** Button words filled with moving chrome, a lens over pictures, a flight into videos, stills on hover. */
  liquid?: boolean;
  lens?: boolean;
  fly?: boolean;
  trailer?: boolean;
  /** A large bold name in the corner; less on a phone. */
  boldName?: boolean;
  less?: boolean;
  /** Asset ids of the bold name's own font. */
  nameFont?: string[];
  /** Words of the button that plays a project's video (unset = Play). */
  watch?: string;
  /** Watch leaves the page for the video in a new tab. */
  videoTab?: boolean;
  /** How many of the wired Stills each project has, in order (unset: item n of every wire is project n's). */
  stillCounts?: number[];
  /** Seconds before a project's next picture (unset: it stays). */
  nextPicture?: number;
  /** The picture stays live behind an open project, the index and sub pages. */
  keepLive?: boolean;
  /** The live picture lies over the open pages (a picture without a background). */
  pictureOver?: boolean;
  videoOnPicture?: boolean;
  /** The panel beside the picture: at the right, its width (% of the window) and on a phone its height. */
  panelRight?: boolean;
  panelWidth?: number;
  panelHeight?: number;
  /** The panel ends with the titles of the previous and next project. */
  turnTitles?: boolean;
  /** A project ends with the ones that share its maker or its jobs. */
  related?: boolean;
  /** The panel beside the picture is a soft fade with a Close word, not a sheet with a bar. */
  panelSoft?: boolean;
  /** The hint stands at the top left, under the name. */
  hintTop?: boolean;
  /** When the caption shows, how it arrives, and above which speed (sections a second) it hides. */
  captionWhen?: 'always' | 'ahead';
  captionMove?: 'slide' | 'fade';
  captionHide?: number;
  /** The caption stands in the corner with the most room on each picture. */
  captionPlace?: true;
  /** Large titles that gather out of mist, a small quiet second line. */
  mistWords?: boolean;
  /** A named look of the buttons. */
  buttons?: ButtonLook;
  /** The opening words stand on a sign on two posts that the picture passes under. */
  signpost?: boolean;
  /** The name on one line, an upright bold menu and a large Open button. */
  boldWords?: boolean;
  /** Open pages are solid sheets with a strip of the live picture under them. */
  paper?: boolean;
  /** A project page: facts beside the words, then every still in a grid. */
  facts?: boolean;
  /** A named look of the index. */
  index?: IndexLook;
  /** The list of all projects: numbers (from 1, as on the page) in the order shown, and those with a wide tile. */
  indexOrder?: number[];
  wideTiles?: number[];
  /** Which still (from 1) stands on each project's tile. */
  tileStills?: number[];
  /** Where the subject of each project's tile still is (0..1 across and down), for where it is cropped. */
  focus?: ([number, number] | null)[];
  /** A click on the name in the corner. */
  nameLink?: 'home' | 'about';
  /** The hint of a touch screen, when it differs. */
  touchHint?: string;
  /** The hint bobs and leaves by itself. */
  hintMoves?: boolean;
  /** A ring where a tap landed. */
  farFlash?: boolean;
  tapRing?: boolean;
  /** The font of running text, when it is not the title font. */
  body?: { font: 'serif' | 'sans' | 'file'; files: string[] };
}

export const BUTTON_LOOKS = ['signs', 'falling', 'faces', 'tags', 'paper', 'mist', 'green'] as const;
export type ButtonLook = (typeof BUTTON_LOOKS)[number];
export const INDEX_LOOKS = ['exits', 'rows', 'boards', 'pop', 'cards', 'dream', 'list', 'teletext'] as const;
export type IndexLook = (typeof INDEX_LOOKS)[number];

export interface SitePage {
  nodeId: string;
  title: string;
  look: 'dark' | 'light';
  layout: 'column' | 'cover' | 'live';
  words: WordStyle;
  /** Pictures wired into Stills, in wire order. */
  stills: SiteSource[];
  accent: string;
  mediaSize: number;
  blocks: SiteBlock[];
  /** A sub page left out of the top menu. */
  unlisted?: boolean;
  /** A sub page on its accent colour, its picture beside the words. */
  poster?: boolean;
  /** ... and linked small in the bottom corner instead. */
  foot?: boolean;
  /** A sub page set out as a page about a person: portrait, chips, question, mail and social links. */
  about?: boolean;
  /** ... with a short form that writes a mail. */
  mailForm?: boolean;
  /** ... a question above it with answers to tap ("What is it? Film, Photo"). */
  mailChoices?: { ask: string; answers: string[] };
  /** ... the form's own words: name field, message field, send, copy, a small line. */
  mailWords?: string[];
}
export interface Site {
  /** The root page first. */
  pages: SitePage[];
}

const MAX_PAGES = 40;
const MAX_BUTTON = 24;
const MAX_HINT = 80;

export const MENU_LOOKS = ['list', 'stair', 'glow', 'pop', 'strip', 'studio'];
export const MENU_WORDS = ['Play', 'Scenes', 'Credits', 'Next', 'Close', 'Back', '', ''];

const fontIds = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 4) : []);

/** Settings of the live words that are only there when they differ from their default. */
function liveExtras(p: Record<string, unknown>): Partial<WordStyle> {
  const size = (v: unknown, min: number, max: number): number => Math.min(max, Math.max(min, Number(v ?? 1) || 1));
  const words = (v: unknown, max: number): string => (typeof v === 'string' ? v.trim().slice(0, max) : '');
  const titleSize = size(p.titleSize, 0.4, 1.5);
  const lineSize = size(p.lineSize, 0.6, 1.6);
  const open = words(p.openText, MAX_BUTTON);
  const hint = words(p.hint, MAX_HINT);
  const given = words(p.menuWords, 200).split(',').map((s) => s.trim().slice(0, MAX_BUTTON));
  const number = (v: unknown, min: number, max: number, off: number): number | null => {
    const n = Number(v ?? off);
    return Number.isFinite(n) && n !== off ? Math.min(max, Math.max(min, n)) : null;
  };
  const watch = words(p.watchText, MAX_BUTTON);
  const stillCounts = words(p.stillCounts, 1000).split(/[\s,]+/).filter(Boolean).slice(0, 100).map((x) => Math.min(48, Math.max(0, Math.round(Number(x)) || 0)));
  const numbers = (v: unknown): number[] => [...new Set(words(v, 1000).split(/[\s,;]+/).map(Number).filter((n) => Number.isInteger(n) && n > 0 && n <= 1000))];
  const indexOrder = numbers(p.indexOrder);
  const wideTiles = numbers(p.wideTiles);
  const tileStills = words(p.tileStills, 1000).split(/[\s,;]+/).filter(Boolean).slice(0, 100).map((n) => Math.min(48, Math.max(1, Math.round(Number(n)) || 1)));
  const focus = words(p.pictureFocus, 4000).split(/[,;\n]/).slice(0, 100).map((pair): [number, number] | null => {
    const [x, y] = pair.trim().split(/\s+/).map((n) => (n === '' ? NaN : Number(n)));
    return Number.isFinite(x) && Number.isFinite(y) ? [Math.min(1, Math.max(0, x)), Math.min(1, Math.max(0, y))] : null;
  });
  const menuLooks = words(p.menuLooks, 1000).toLowerCase().split(/[\s,]+/).filter(Boolean).slice(0, 100).map((x) => (MENU_LOOKS.includes(x) ? x : 'glow'));
  const nextPicture = number(p.nextPicture, 0.2, 60, 0);
  const panelWidth = number(p.panelWidth, 20, 65, 41);
  const panelHeight = number(p.panelHeight, 30, 80, 56);
  const captionHide = number(p.captionHide, 0.05, 40, 0);
  const touchHint = words(p.touchHint, MAX_HINT);
  const titleFonts = Array.isArray(p.titleFonts) ? p.titleFonts.filter((x): x is string => typeof x === 'string').slice(0, 60) : [];
  return {
    ...(p.projects === 'beside' ? { beside: true } : {}),
    ...(p.projects === 'on' ? { openAs: 'picture' as const } : {}),
    ...(p.projects === 'disc' ? { openAs: 'disc' as const, menu: MENU_WORDS.map((w, i) => given[i] || w) } : {}),
    ...(p.projects === 'disc' && titleFonts.length ? { titleFonts } : {}),
    ...(p.projects === 'disc' && menuLooks.length ? { menuLooks } : {}),
    ...(p.projects === 'disc' && words(p.saverText, MAX_BUTTON) ? { saver: words(p.saverText, MAX_BUTTON) } : {}),
    ...(p.bigTitle === 'name' || p.bigTitle === 'picture' ? { bigTitle: p.bigTitle } : {}),
    ...(p.nameTag === true ? { tag: true } : {}),
    ...(p.haloShape === 'letters' ? { tight: true } : {}),
    ...(p.buttons === 'keys' ? { keys: true } : {}),
    ...(p.indexLook === 'wall' ? { wall: true } : {}),
    ...(Number(p.lightTo) > Number(p.lightFrom ?? 0) ? { light: [Number(p.lightFrom) || 0, Number(p.lightTo)] as [number, number] } : {}),
    ...(titleSize !== 1 ? { titleSize } : {}),
    ...(lineSize !== 1 ? { lineSize } : {}),
    ...(p.arrows === true ? { arrows: true } : {}),
    ...(p.arrows === true && p.arrowsAt === 'sides' ? { sides: true } : {}),
    ...(p.bodyFont === 'sans' || p.bodyFont === 'serif' || p.bodyFont === 'file' ? { body: { font: p.bodyFont, files: p.bodyFont === 'file' ? fontIds(p.bodyFile) : [] } } : {}),
    ...(p.wordFill === 'liquid' ? { liquid: true } : {}),
    ...(p.lens === true ? { lens: true } : {}),
    ...(p.flyIn === true ? { fly: true } : {}),
    ...(p.trailer === true ? { trailer: true } : {}),
    ...(p.boldName === true ? { boldName: true, ...(fontIds(p.nameFont).length ? { nameFont: fontIds(p.nameFont) } : {}) } : {}),
    ...(p.lessOnPhone === true ? { less: true } : {}),
    ...(open ? { open } : {}),
    ...(hint ? { hint } : {}),
    ...(watch ? { watch } : {}),
    ...(p.videoOpens === 'tab' ? { videoTab: true } : {}),
    ...(p.videoOnPicture === true ? { videoOnPicture: true } : {}),
    ...(stillCounts.length ? { stillCounts } : {}),
    ...(nextPicture !== null && nextPicture > 0 ? { nextPicture } : {}),
    ...(p.keepLive === true ? { keepLive: true } : {}),
    ...(p.pictureOver === true && p.keepLive === true && p.openPages === 'paper' ? { pictureOver: true } : {}),
    ...(p.panelSide === 'right' ? { panelRight: true } : {}),
    ...(panelWidth !== null ? { panelWidth } : {}),
    ...(panelHeight !== null ? { panelHeight } : {}),
    ...(p.turnTitles === true ? { turnTitles: true } : {}),
    ...(p.related === true && p.projects === 'beside' ? { related: true } : {}),
    ...(p.projects === 'beside' && p.panelLook === 'soft' ? { panelSoft: true } : {}),
    ...(p.hintPlace === 'top' ? { hintTop: true } : {}),
    ...(p.captionWhen === 'always' || p.captionWhen === 'ahead' ? { captionWhen: p.captionWhen } : {}),
    ...(p.captionMove === 'slide' || p.captionMove === 'fade' ? { captionMove: p.captionMove } : {}),
    ...(captionHide !== null && captionHide > 0 ? { captionHide } : {}),
    ...(BUTTON_LOOKS.includes(p.buttons as ButtonLook) ? { buttons: p.buttons as ButtonLook } : {}),
    ...(p.opening === 'sign' ? { signpost: true } : {}),
    ...(INDEX_LOOKS.includes(p.indexLook as IndexLook) ? { index: p.indexLook as IndexLook } : {}),
    ...(indexOrder.length ? { indexOrder } : {}),
    ...(wideTiles.length ? { wideTiles } : {}),
    ...(tileStills.some((n) => n > 1) ? { tileStills } : {}),
    ...(focus.some(Boolean) ? { focus } : {}),
    ...(p.nameLink === 'home' || p.nameLink === 'about' ? { nameLink: p.nameLink } : {}),
    ...(touchHint ? { touchHint } : {}),
    ...(p.hintMoves === true ? { hintMoves: true } : {}),
    ...(p.tapRing === true ? { tapRing: true } : {}),
    ...(p.farFlash === true ? { farFlash: true } : {}),
    ...(p.wordsStyle === 'bold' ? { boldWords: true } : {}),
    ...(p.wordsStyle === 'mist' ? { mistWords: true } : {}),
    ...(p.captionPlace === 'empty' ? { captionPlace: true as const } : {}),
    ...(p.openPages === 'paper' ? { paper: true } : {}),
    ...(p.workLayout === 'facts' ? { facts: true } : {}),
  };
}

const sourceOf = (graph: GraphDoc, node: string, port: string): SiteSource | null => {
  const e = graph.edges.find((x) => x.to.node === node && x.to.port === port);
  return e && graph.nodes.some((n) => n.id === e.from.node) ? { node: e.from.node, port: e.from.port } : null;
};

/**
 * The site rooted at a Page node, or null when `rootId` is not one. Each page appears once, so loops of wires end.
 * A Page wired to a Project List gets its projects from the list, one wired to parts their settings.
 */
export function buildSite(source: GraphDoc, rootId: string, registry?: Registry): Site | null {
  // without a registry only the list is written in; a caller with parts to see passes one, or a graph already inlined
  const graph = registry ? inlineGraph(source, registry) : inlineProjects(source);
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
  return { pages: uniqueSlugs(ids.map((id) => readPage(graph, byId.get(id)!, ids))) };
}

/** An address part from a title: accents dropped ("Säbel" -> "sabel"), everything else not a letter or digit becomes "-". */
export const routeSlug = (s: string): string =>
  s.normalize('NFKD').replace(/\p{M}+/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** One address each for projects and sub pages; "index" is the wall of pictures. */
function uniqueSlugs(pages: SitePage[]): SitePage[] {
  const used = new Set(['index', 'live', 'live-data', 'sheet', 'page', 'me', 'cap']);
  for (const p of pages) {
    for (const b of p.blocks) {
      if (b.type !== 'sections') continue;
      for (const s of b.items) {
        // (a section that only leads to #about leaves that name to the page)
        const door = !s.video && !s.videos?.length && s.links[0]?.href === `#${s.slug}`;
        const base = door ? `${s.slug}-part` : s.slug || 'project';
        let name = base;
        for (let n = 2; used.has(name); n++) name = `${base}-${n}`;
        used.add(name);
        s.slug = name;
      }
    }
  }
  return pages;
}

/** The videos of a project: the first one and up to three more; addresses that are no video are dropped. */
function videosOf(s: SectionItem): Pick<SiteSection, 'video' | 'videos'> {
  const all = [{ label: s.videoName ?? '', link: s.video }, ...(s.videos ?? [])].flatMap((v) => {
    const video = videoOf(v.link);
    return video ? [{ name: v.label.trim(), video }] : [];
  });
  return { video: all[0]?.video ?? null, ...(all.length > 1 || all[0]?.name ? { videos: all } : {}) };
}

const readSection = (s: SectionItem, i: number): SiteSection => ({
  slug: routeSlug(s.title),
  title: s.title.trim() || `Project ${i + 1}`,
  line: s.line.trim(),
  text: s.text.trim(),
  links: s.links.flatMap((l) => {
    const href = safeHref(l.link);
    return href ? [{ label: l.label.trim() || href, href }] : [];
  }),
  ...videosOf(s),
  still: s.still > 0 ? s.still - 1 : i,
  ...(s.color ? { color: s.color } : {}),
  ...(s.ink ? { ink: s.ink } : {}),
  ...(s.edge ? { edge: s.edge } : {}),
});

const stillsOf = (graph: GraphDoc, node: string): SiteSource[] =>
  graph.edges.filter((e) => e.to.node === node && e.to.port === STILLS_PORT && graph.nodes.some((n) => n.id === e.from.node)).map((e) => ({ node: e.from.node, port: e.from.port }));

/** The answers to tap and the words of the message form. */
function mailExtras(p: Record<string, unknown>): Pick<SitePage, 'mailChoices' | 'mailWords'> {
  const choices = typeof p.mailChoices === 'string' ? p.mailChoices.trim() : '';
  const words = typeof p.mailWords === 'string' ? p.mailWords.split('|').map((w) => w.trim()) : [];
  const at = choices.indexOf('?') + 1;
  const answers = choices.slice(at).split(',').map((a) => a.trim()).filter(Boolean).slice(0, 12);
  return { ...(answers.length ? { mailChoices: { ask: choices.slice(0, at).trim(), answers } } : {}), ...(words.some(Boolean) ? { mailWords: words } : {}) };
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
    layout: p.layout === 'cover' || p.layout === 'live' ? p.layout : 'column',
    words: {
      font: p.font === 'sans' || p.font === 'file' ? p.font : 'serif',
      fontFiles: p.font === 'file' ? fontIds(p.fontFile) : [],
      textSize: Math.min(1.6, Math.max(0.6, Number(p.textSize ?? 1) || 1)),
      wordsAt: p.wordsAt === 'bottom-right' || p.wordsAt === 'top-left' || p.wordsAt === 'low' || p.wordsAt === 'front' || p.wordsAt === 'none' ? p.wordsAt : p.wordsAt === 'low-centre' ? 'low' : 'bottom-left',
      ...(p.wordsAt === 'low-centre' ? { middle: true } : {}),
      halo: Math.min(1, Math.max(0, Number.isFinite(Number(p.halo ?? 0.7)) ? Number(p.halo ?? 0.7) : 0.7)),
      ...(p.opening === 'corner' || p.opening === 'none' || p.opening === 'sign' ? { corner: true } : {}),
      ...(p.opening === 'none' ? { noName: true } : {}),
      ...(p.opening === 'top' ? { top: true } : {}),
      ...liveExtras(p),
    },
    ...(p.menuLink === 'bottom' || p.menuLink === 'index' ? { unlisted: true } : {}),
    ...(p.menuLink === 'bottom' ? { foot: true } : {}),
    ...(p.subLook === 'poster' ? { poster: true } : {}),
    ...(p.subLook === 'about' ? { about: true } : {}),
    ...(p.subLook === 'about' && p.mailForm === true ? { mailForm: true, ...mailExtras(p) } : {}),
    stills: stillsOf(graph, node.id),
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
      if (b.type === 'sections') return { id: b.id, type: 'sections', items: b.items.map(readSection) };
      return { ...b, text: b.type === 'heading' && !b.text.trim() ? title : b.text };
    }),
  };
}
