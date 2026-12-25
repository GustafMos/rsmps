/**
 * The HTML and CSS of a live website: the running picture fills the window and the project's words lie over it. Every word is real
 * text in the HTML, so without script the page is simply a long page a search engine reads; src/live/page-ui.ts turns it into the
 * overlay. Pure. All user text is escaped, links were checked in model.ts and only a parsed video id ever reaches YouTube.
 */
import { inkOn } from '../../engine/lib/page-blocks';
import { LIVE_LOOK_CSS, titleFontCss } from './live-looks';
import { discHtml, doorOf } from './live-disc';
import { configHtml, extraClasses, extraLookCss, signHtml } from './live-extras';
import { EMPTY_MEDIA_TEXT, escapeHtml, linkHtml, type PageMedia } from './html';
import { routeSlug, type Site, type SiteBlock, type SitePage, type SiteSection, type SiteSource } from './model';

export interface LiveWords {
  /** Still pictures of a project's own page, by project address. */
  stills: ReadonlyMap<string, readonly string[]>;
  /** Pictures and sounds wired into sub pages. */
  media(source: SiteSource, slot: number): PageMedia | null;
  /** The caption's place in each section, a letter each (live/caption-place.ts), for wide and for tall windows. */
  places?: { wide: string; tall: string };
}

export interface FontFile {
  url: string;
  format: 'woff2' | 'woff' | 'truetype' | 'opentype';
  /** An italic file: said to the browser, which would else slant it a second time. */
  italic?: boolean;
  /** For running text, not the titles. */
  body?: boolean;
  /** For the bold name in the corner. */
  name?: boolean;
  /** A project's own title font: its place among them. */
  title?: number;
}

const lines = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>');
/** The first line of a project's line, and what follows it (a third caption line, such as roles). */
const splitLine = (s: string): [string, string] => {
  const at = s.indexOf('\n');
  return at < 0 ? [s, ''] : [s.slice(0, at).trim(), s.slice(at + 1).trim()];
};

const paragraphs = (s: string, cls = '') => s.split(/\n\s*\n/).filter((x) => x.trim()).map((x) => `<p${cls ? ` class="${cls}"` : ''}>${lines(x.trim())}</p>`).join('');

/** Projects of the root page, in order. */
export const sectionsOf = (site: Site): SiteSection[] => site.pages[0].blocks.flatMap((b) => (b.type === 'sections' ? b.items : []));

/** Addresses of the sub pages, never the same as a project's or "index". */
export function subRoutes(site: Site): string[] {
  const used = new Set(['index', ...sectionsOf(site).map((s) => s.slug)]);
  return site.pages.slice(1).map((p) => {
    const base = routeSlug(p.title) || 'page';
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}-${n}`;
    used.add(name);
    return name;
  });
}

/**
 * A picture of a page that is not open yet: page-ui.ts gives it its address when the page opens, so none is fetched before (a
 * browser's own lazy loading fetches the first ones at once). Without script the plain copy shows.
 */
const later = (cls: string, src: string, alt: string, plain = true): string => {
  const rest = `${cls ? ` class="${cls}"` : ''} alt="${alt}"`;
  return `<img data-src="${src}"${rest}>${plain ? `<noscript><img src="${src}"${rest} loading="lazy"></noscript>` : ''}`;
};

function blockHtml(b: SiteBlock, words: LiveWords, routes: string[], heading: string): string {
  switch (b.type) {
    case 'heading':
      return `<${heading}>${lines(b.text)}</${heading}>`;
    case 'text':
      return paragraphs(b.text);
    case 'button': {
      const label = b.label.trim() || 'Link';
      if (b.page !== null) return `<p><a class="pl-word" href="#${b.page === 0 ? '' : routes[b.page - 1]}">${escapeHtml(label)}</a></p>`;
      return b.href === null ? `<p>${escapeHtml(label)}</p>` : `<p>${linkHtml(label, b.href, 'pl-word')}</p>`;
    }
    case 'media': {
      const m = b.source ? words.media(b.source, b.slot) : null;
      if (!m || m.kind === 'audio' || m.kind === 'canvas') return '';
      return m.kind === 'image'
        ? later('pl-media', escapeHtml(m.src), '')
        : `<video class="pl-media" muted loop playsinline controls preload="none"${m.poster ? ` poster="${escapeHtml(m.poster)}"` : ''} src="${escapeHtml(m.src)}"></video>`;
    }
    case 'music': {
      const m = b.source ? words.media(b.source, 0) : null;
      return m?.kind === 'audio' && m.src ? `<audio class="pl-audio" controls loop preload="none" src="${escapeHtml(m.src)}"></audio>` : '';
    }
    default:
      return '';
  }
}

/** The title fonts, each file once: a project's `n` in the class pl-tn. */
export const titleFontIds = (page: SitePage): string[] => [...new Set(page.words.titleFonts ?? [])];

/** One button for each of the project's videos, with its name when it has one. */
function videoHtml(s: SiteSection, label = 'Play', tab = false): string {
  const list = s.videos ?? (s.video ? [{ name: '', video: s.video }] : []);
  const buttons = list.map(({ name, video }, k) => {
    const href = video.kind === 'youtube' ? `https://www.youtube.com/watch?v=${video.id}` : video.src;
    const data = video.kind === 'youtube' ? `data-youtube="${escapeHtml(video.id)}"` : `data-video="${escapeHtml(video.src)}"`;
    const out = tab || /^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : '';
    return `<p class="pl-video"><a class="pl-word pl-play" ${data}${tab ? ' data-tab' : ''} href="${escapeHtml(href)}"${out}>${escapeHtml(name || (list.length > 1 ? `${label} ${k + 1}` : label))}</a></p>`;
  });
  return buttons.length > 1 ? `<div class="pl-several">${buttons.join('')}</div>` : (buttons[0] ?? '');
}

/** A link named like the Watch button, on a project with no video of its own: it is that button. */
const watchLinks = (s: SiteSection, watch?: string): SiteSection['links'] => (watch && !s.video && !s.videos?.length ? s.links.filter((l) => l.label.trim() === watch && l.href !== null) : []);
const watchHtml = (links: SiteSection['links']): string => links.map((l) => `<p class="pl-video"><a class="pl-word pl-play" data-tab href="${escapeHtml(l.href!)}" target="_blank" rel="noopener noreferrer">${escapeHtml(l.label.trim())}</a></p>`).join('');

/** The class that carries a project's own colours (the rules are in the stylesheet: the page allows no style attributes). */
const colored = (s: SiteSection, i: number): string => (s.color || s.ink || s.edge ? ` pl-c${i}` : '');

/** The place (from 0) of the still on a project's tile. */
const tileStill = (w: SitePage['words'] | null, item: number, count: number): number => Math.max(0, Math.min(count, w?.tileStills?.[item] ?? 1) - 1);

/** The words a project shares with others: who it was made for, and the jobs (its first paragraph). */
const tiesOf = (s: SiteSection): { who: string; year: string; jobs: string[] } => {
  const line = splitLine(s.line)[0];
  const [, who, year] = /^(.*?)(?:,\s*((?:19|20)\d\d))?$/.exec(line) ?? ['', line, ''];
  const jobs = s.text.split(/\n\s*\n/)[0].split(',').map((x) => x.trim()).filter((x) => x && x.length < 40);
  return { who: who.trim(), year: year ?? '', jobs };
};

/** Up to four projects that share the most with one: the same maker first, then the rarest shared jobs, then the year. */
export function relatedTo(all: SiteSection[], i: number): { at: number; why: string }[] {
  const ties = all.map(tiesOf);
  const how = (job: string) => ties.filter((t) => t.jobs.includes(job)).length;
  const mine = ties[i];
  return ties
    .map((t, at) => {
      if (at === i || doorOf(all[at])) return { at, score: 0, why: '' };
      const jobs = mine.jobs.filter((j) => t.jobs.includes(j)).sort((a, b) => how(a) - how(b));
      const same = !!t.who && t.who === mine.who;
      const year = !!t.year && t.year === mine.year;
      return { at, score: (same ? 100 : 0) + jobs.reduce((n, j) => n + 10 / how(j) + 1, 0) + (year ? 1 : 0), why: same ? t.who : (jobs[0] ?? t.year) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, 4)
    .map(({ at, why }) => ({ at, why }));
}

/** The projects that share something with this one, as round pictures with what they share. */
function relatedHtml(all: SiteSection[], i: number, words: LiveWords, w: SitePage['words']): string {
  const tiles = relatedTo(all, i).map(({ at, why }) => {
    const theirs = words.stills.get(all[at].slug) ?? [];
    const src = theirs[tileStill(w, at, theirs.length)];
    return `<li><a class="pl-kin${colored(all[at], at)}" href="#${escapeHtml(all[at].slug)}"><span class="pl-cloud">${src ? later(w.focus?.[at] ? `pl-f${at}` : '', escapeHtml(src), '', false) : ''}</span><span><b>${escapeHtml(all[at].title)}</b><i>${escapeHtml(why)}</i></span></a></li>`;
  });
  return tiles.length ? `<ul class="pl-related" aria-label="Related projects">${tiles.join('')}</ul>` : '';
}

function projectHtml(s: SiteSection, i: number, all: SiteSection[], words: LiveWords, w: SitePage['words']): string {
  const beside = !!w.beside;
  const watched = watchLinks(s, w.watch);
  const links = s.links.filter((l) => !watched.includes(l));
  const onPicture = w.openAs === 'picture' ? (w.open ?? '') : undefined;
  // a picture that stays live can be picked from
  const thumbs = !w.facts && (beside || onPicture !== undefined || !!w.keepLive);
  // on the picture a single still is the picture itself
  const shown = onPicture !== undefined && (words.stills.get(s.slug)?.length ?? 0) < 2 ? [] : (words.stills.get(s.slug) ?? []);
  const stills = shown
    .map((src, n) => {
      // without script one picture of a project is enough (every copy makes the page longer to load)
      const picture = later(n === tileStill(w, i, shown.length) && w.focus?.[i] ? `pl-f${i}` : '', escapeHtml(src), escapeHtml(`${s.title}, picture ${n + 1}`), n === 0);
      return thumbs ? `<button type="button" class="pl-thumb" data-picture="${n}" aria-pressed="${n === 0}">${picture}</button>` : `<figure>${picture}</figure>`;
    })
    .join('');
  const turn = (to: SiteSection, label: string) => `<a class="pl-turn" data-turn href="#${escapeHtml(to.slug)}"><small>${label}</small><span>${escapeHtml(to.title)}</span></a>`;
  const other = (by: number) => all[(i + all.length + by) % all.length];
  const step = (by: number, label: string, mark: string) => `<a class="pl-word pl-step" data-turn data-dir="${by}" href="#${escapeHtml(other(by).slug)}" aria-label="${label}: ${escapeHtml(other(by).title)}">${mark}</a>`;
  // beside the picture the panel has its own bar at the top: close, previous, next
  const bar = beside ? `<div class="pl-bar"><button type="button" class="pl-word pl-shut">Close</button>${all.length > 1 ? `<span>${step(-1, 'Previous', '&#8592;')}${step(1, 'Next', '&#8594;')}</span>` : ''}</div>` : '';
  const next = (!beside || w.turnTitles) && all.length > 1 ? `<nav class="pl-turns" aria-label="Other projects">${onPicture === undefined ? turn(other(-1), 'Back') : ''}${turn(other(1), 'Next')}</nav>` : '';
  let after = `${videoHtml(s, w.watch || onPicture || undefined, w.videoTab)}${watchHtml(watched)}`;
  let more = links.length ? `<p class="pl-links">${links.map((l) => linkHtml(l.label, l.href, 'pl-word')).join('')}</p>` : '';
  // (the soft panel puts the video right under what was done, before the longer words)
  const card = w.buttons === 'falling';
  // (the tags: the video hangs right under the jobs, then what was done)
  const tags = w.buttons === 'tags';
  // (the sheet of paper: the video, then the pictures as prints, stand before the longer words)
  const sheet = w.buttons === 'paper' && beside;
  let prints = '';
  let said = w.panelSoft || card || tags || sheet || w.buttons === 'faces' ? paragraphs(s.text).replace(/<p>\* /g, '<p class="pl-aside">') : paragraphs(s.text);
  if (w.panelSoft || card || tags || sheet) {
    // several videos stand under a word that says what they are
    if (w.panelSoft && after.startsWith('<div class="pl-several">')) after = `<p class="pl-which">${escapeHtml(w.watch || 'Play')}</p>${after}`;
    // what was done (the first plain paragraph after the roles) reads larger than the longer words after it
    const parts = said.split(/(?<=<\/p>)/);
    const at = parts.findIndex((p, k) => k > 0 && !p.includes('pl-aside'));
    if (at > 0) {
      for (let k = at; k < parts.length; k++) parts[k] = parts[k].replace('<p>', `<p class="${k === at ? 'pl-did' : 'pl-text'}">`);
      if (card) {
        // (the card: what kind of work it is stands with the name; links stand under the video)
        parts[0] = parts[0].replace('<p>', '<p class="pl-kind">');
        after += more;
        more = '';
      }
      if (tags) {
        parts[0] = parts[0].replace('<p>', '<p class="pl-kind">');
        after += more;
        more = '';
      }
      if (sheet) {
        parts[0] = parts[0].replace('<p>', '<p class="pl-kind">');
        after += more;
        more = '';
        prints = stills ? `<div class="pl-stills pl-thumbs" role="group" aria-label="Pictures">${stills}</div>` : '';
        let to = at + 1;
        while (parts[to]?.includes('pl-aside')) to++;
        parts.splice(to, 0, after + prints);
      } else if (after) parts.splice(tags ? 1 : at + 1, 0, after);
      said = parts.join('');
      after = '';
    }
  }
  after += more;
  // facts and grid: the first paragraph stands beside the rest
  const [lead, ...rest] = s.text.split(/\n\s*\n/).filter((x) => x.trim());
  const words_ = w.facts ? `<div class="pl-cols"><div class="pl-lead">${rest.length ? paragraphs(lead) : ''}</div><div>${paragraphs(rest.length ? rest.join('\n\n') : (lead ?? ''))}${after}</div></div>` : said + after;
  return `<article class="pl-page pl-work${colored(s, i)}" id="${escapeHtml(s.slug)}" data-route="${escapeHtml(s.slug)}" data-line="${escapeHtml(s.line)}">${bar}<h2>${escapeHtml(s.title)}</h2>${s.line ? `<p class="pl-by">${escapeHtml(splitLine(s.line)[0])}</p>` : ''}${splitLine(s.line)[1] ? `<p class="pl-more">${lines(splitLine(s.line)[1])}</p>` : ''}${words_}${stills && !prints ? `<div class="pl-stills${thumbs ? ' pl-thumbs' : ''}"${thumbs ? ' role="group" aria-label="Pictures"' : ''}>${stills}</div>` : ''}${next}${w.related ? relatedHtml(all, i, words, w) : ''}</article>`;
}

function indexHtml(all: SiteSection[], words: LiveWords, after: string, flick: boolean, list = false, numbered = false, worksOnly = list, own: SitePage['words'] | null = null, roles = false, top = '', foot = ''): string {
  /** The line under a title; in a list the year stands on its own at the right. */
  const said = (s: SiteSection): string => {
    const first = s.line ? splitLine(s.line)[0] : '';
    const year = list ? /^(.*), ((?:19|20)\d\d)$/.exec(first) : null;
    const under = roles ? splitLine(s.line)[1] : '';
    return year ? `<span>${escapeHtml(year[1])}</span><i>${year[2]}</i>` : first ? `<span>${escapeHtml(first)}</span>${under ? `<span>${lines(under)}</span>` : ''}` : '';
  };
  // the numbers given come first, in their order; the rest follow as on the page
  const first = (own?.indexOrder ?? []).map((n) => n - 1).filter((i) => i < all.length);
  const wide = own?.wideTiles;
  const tiles = [...first, ...all.map((_, i) => i).filter((i) => !first.includes(i))]
    .map((i) => {
      const s = all[i];
      // (a list is of the works: a section that only leads to a page of this site is left out; the numbers stay)
      if (worksOnly && s.links[0]?.href.startsWith('#')) return '';
      // (a numbered list leaves out the sections that only lead to a page)
      if (numbered && doorOf(s)) return '';
      const theirs = words.stills.get(s.slug) ?? [];
      const src = theirs[tileStill(own, i, theirs.length)];
      // (the drifting mist flicks through a project's pictures under the mouse)
      const more = flick && src ? [src, ...theirs.filter((x) => x !== src)].slice(0, 8) : [];
      return `<li${wide?.includes(i + 1) ? ' class="pl-wide"' : ''}><a class="pl-tile${colored(s, i)}" href="#${escapeHtml(s.slug)}" data-item="${i}"${more.length > 1 ? ` data-flick="${escapeHtml(more.join(' '))}"` : ''}><span class="pl-cloud">${src ? later(own?.focus?.[i] ? `pl-f${i}` : '', escapeHtml(src), '', false) : ''}</span><span class="pl-name"><b>${escapeHtml(s.title)}</b>${said(s)}</span></a></li>`;
    })
    .join('');
  return `<section class="pl-page pl-index" id="index" data-route="index">${top}<h2 class="pl-unseen">Index</h2><ul class="pl-wall${wide ? ' pl-own-wide' : ''}">${tiles}</ul>${after ? `<div class="pl-after">${after}</div>` : ''}${foot}</section>`;
}

const arrow = (dir: -1 | 1, label: string): string =>
  `<button type="button" class="pl-arrow" data-step="${dir}" aria-label="${label}"><svg viewBox="0 0 44 24" width="54" height="30" aria-hidden="true"><path d="${dir < 0 ? 'M42 12H3M13 3 3 12l10 9' : 'M2 12h39M31 3l10 9-10 9'}" fill="none" stroke="currentColor" stroke-width="3"/></svg></button>`;

/** A page about a person: the first picture as a portrait; lists as chips, a question large; mail and social buttons. */
function aboutHtml(p: SitePage, html: (blocks: SiteBlock[]) => string, soft = false, titled = false, petals = ''): string {
  // (teletext: the first heading is the bar over both columns)
  const title = titled ? p.blocks.find((b) => b.type === 'heading') : undefined;
  const pic = p.blocks.find((b) => b.type === 'media');
  let said = '';
  let social: string[] = [];
  let form = !!p.mailForm;
  const word = (i: number, plain: string) => escapeHtml(p.mailWords?.[i] || plain);
  const choices = p.mailChoices ? `<fieldset>${p.mailChoices.ask ? `<legend>${escapeHtml(p.mailChoices.ask)}</legend>` : ''}${p.mailChoices.answers.map((a) => `<label class="pl-pick"><input type="radio" name="kind" value="${escapeHtml(a)}"><span>${escapeHtml(a)}</span></label>`).join('')}</fieldset>` : '';
  const under = p.mailWords?.[4] ? `<p class="pl-note">${escapeHtml(p.mailWords[4])}</p>` : '';
  const flush = () => {
    if (social.length) said += `<p class="pl-social">${social.join('')}</p>`;
    social = [];
  };
  for (const b of p.blocks) {
    if (b === pic || b === title) continue;
    if (b.type === 'button' && b.href && !/^mailto:/i.test(b.href)) {
      social.push(linkHtml(b.label.trim() || 'Link', b.href, 'pl-word'));
      continue;
    }
    flush();
    if (b.type === 'button' && b.href) {
      const to = b.href.slice(7).split('?')[0];
      said += `<p class="pl-mail"><a class="pl-word pl-mailto" href="${escapeHtml(b.href)}">${soft ? escapeHtml(b.label.trim() || to).replace('@', '@<wbr>') : escapeHtml(b.label.trim() || to)}</a><button type="button" class="pl-word pl-copy" data-copy="${escapeHtml(to)}">${word(3, 'Copy address')}</button></p>`;
      if (form) {
        form = false;
        said += `<form class="pl-form" data-to="${escapeHtml(to)}">${choices}<label>${word(0, 'Your name')}<input name="who"${p.mailWords?.[0] ? ` data-ask="${escapeHtml(p.mailWords[0])}"` : ''}${p.mailWords?.[0] ? '' : ' autocomplete="name"'}></label><label>${word(1, 'Message')}<textarea name="what" rows="4"></textarea></label><button type="submit" class="pl-word">${word(2, 'Write mail')}</button>${under}</form>`;
      }
    } else if (b.type === 'text') {
      for (const part of b.text.split(/\n\s*\n/).map((x) => x.trim()).filter(Boolean)) {
        const rows = part.split(/\r?\n/);
        if (rows.every((r) => /^[-\u2022\u2013]\s*\S/.test(r))) said += `<ul class="pl-chips">${rows.map((r) => `<li>${escapeHtml(r.replace(/^[-\u2022\u2013]\s*/, ''))}</li>`).join('')}</ul>`;
        else said += part.endsWith('?') ? `<p class="pl-ask">${lines(part)}</p>` : `<p>${lines(part)}</p>`;
      }
    } else said += b.type === 'button' ? html([b]).replace(/^<p[^>]*>/, '<p class="pl-door">') : html([b]);
  }
  flush();
  return `${title ? html([title]) : ''}<div class="pl-both">${pic ? `<div class="pl-pic">${petals}${html([pic])}</div>` : ''}<div class="pl-said">${said}</div></div>`;
}

/** Everything inside the page, apart from the picture. */
export function liveBody(site: Site, words: LiveWords): string {
  const root = site.pages[0];
  const all = sectionsOf(site);
  const routes = subRoutes(site);
  const at = root.blocks.findIndex((b) => b.type === 'sections');
  const before = at < 0 ? root.blocks : root.blocks.slice(0, at);
  const after = at < 0 ? [] : root.blocks.slice(at + 1);
  const firstMedia = root.blocks.find((b) => b.type === 'media');
  const opening = before
    .filter((b) => b !== firstMedia)
    .map((b) => {
      if (b.type !== 'heading') return blockHtml(b, words, routes, 'h2');
      const parts = b.text.trim().split(/\s+/);
      return `<h1${parts.length <= 3 ? ' class="pl-stack"' : ''}>${parts.map((w) => `<span>${escapeHtml(w)}</span>`).join(' ')}</h1>`;
    })
    .join('');
  const rest = after.filter((b) => b !== firstMedia).map((b) => blockHtml(b, words, routes, 'h3')).join('');
  const nav = [
    ...(all.length ? ['<a href="#index">Index</a>'] : []),
    ...site.pages.slice(1).flatMap((p, i) => (p.unlisted ? [] : [`<a href="#${routes[i]}">${escapeHtml(p.title)}</a>`])),
  ].join('');
  // pages linked small in the bottom corner
  const foot = site.pages.slice(1).flatMap((p, i) => (p.foot ? [`<a href="#${routes[i]}">${escapeHtml(p.title)}</a>`] : [])).join('');
  // pages left out of the menu are linked at the end of the index and of the other sub pages (About)
  const quiet = site.pages.slice(1).flatMap((p, i) => (p.unlisted && !p.foot ? [`<a class="pl-word" href="#${routes[i]}">${escapeHtml(p.title)}</a>`] : [])).join('');
  // with less on phones the corner links are also at the end of the index and the other sub pages, for phones only
  const moved = root.words.less ? site.pages.slice(1).flatMap((p, i) => (p.foot ? [`<a class="pl-word" href="#${routes[i]}">${escapeHtml(p.title)}</a>`] : [])).join('') : '';
  const extra = `${quiet ? `<p class="pl-links pl-quiet">${quiet}</p>` : ''}${moved ? `<p class="pl-links pl-onlyphone">${moved}</p>` : ''}`;
  const listed = site.pages.slice(1).some((p) => !p.unlisted);
  // teletext: a line with the page number, the name and a short word at the top, two keys at the bottom
  const tele = root.words.index === 'teletext';
  const short = root.blocks.find((b) => b.type === 'text' && b.text.trim().length <= 24);
  const firstHead = root.blocks.find((b) => b.type === 'heading');
  const teleTop = (n: number) => (tele ? `<div class="pl-ttop"><span>P${n}</span><span>${escapeHtml(firstHead?.type === 'heading' && firstHead.text.trim() ? firstHead.text.trim().split('\n')[0] : root.title)}</span><span>${short?.type === 'text' ? escapeHtml(short.text.trim()) : ''}</span></div>` : '');
  const about = site.pages.slice(1).findIndex((p) => !p.unlisted);
  const teleFoot = (to: string, label: string) => (tele ? `<nav class="pl-tfoot" aria-label="Keys">${to ? `<a href="#${to}">${escapeHtml(label)}</a>` : ''}<button type="button" class="pl-shut">Close</button></nav>` : '');
  const subs = site.pages
    .slice(1)
    .map((p: SitePage, i) => {
      const html = (blocks: SiteBlock[]) => blocks.map((b) => blockHtml(b, words, routes, 'h2')).join('');
      const title = p.blocks.some((b) => b.type === 'heading') ? '' : `<h2>${escapeHtml(p.title)}</h2>`;
      const end = `${p.unlisted ? '' : extra}${teleFoot(all.length ? 'index' : '', 'Index')}`;
      // (the road sign page names its boards at the top)
      const named = root.words.buttons === 'signs' || root.words.buttons === 'falling' ? ` data-title="${escapeHtml(p.title)}"` : '';
      const open = (cls: string) => `<article class="pl-page pl-sub${cls}" id="${routes[i]}" data-route="${routes[i]}"${named}>${teleTop((i + 2) * 100)}`;
      const pic = p.poster ? p.blocks.find((b) => b.type === 'media') : undefined;
      // (the tags: a flower of ten petals in the colours of the projects opens behind the portrait)
      const petals = root.words.buttons === 'tags' ? Array.from({ length: 10 }, (_, k) => `<i class="pl-petal${colored(all[(k * 3) % Math.max(1, all.length)] ?? ({} as SiteSection), (k * 3) % Math.max(1, all.length))}"></i>`).join('') : '';
      if (p.about) return `${open(` pl-about${p.mailForm ? ' pl-asks' : ''}`)}${title}${aboutHtml(p, html, !!root.words.panelSoft, tele || root.words.buttons === 'paper', petals)}${end}</article>`;
      if (!p.poster) return `${open('')}${title}${html(p.blocks)}${end}</article>`;
      const head = p.blocks[0]?.type === 'heading' ? p.blocks.slice(0, 1) : [];
      const said = p.blocks.filter((b) => b !== pic && !head.includes(b));
      return `${open(` pl-poster pl-p${i}`)}${title}${html(head)}<div class="pl-both">${pic ? `<div class="pl-pic">${html([pic])}</div>` : ''}<div class="pl-said">${html(said)}${end}</div></div></article>`;
    })
    .join('');
  const w = root.words;
  const front = w.wordsAt === 'front';
  // the front panel always has its key
  const label = w.open || (front ? 'Open' : '');
  const go = label ? `<a class="pl-go" href="#index">${escapeHtml(label)}</a>` : '';
  const sideButton = (dir: -1 | 1, label: string) => `<button type="button" class="pl-arrow pl-side" data-step="${dir}" aria-label="${label}"></button>`;
  const one = w.sides ? sideButton : arrow;
  const arrows = w.arrows && all.length > 1 ? `<div class="pl-arrows${w.sides ? ' pl-sides' : ''}" hidden>${one(-1, 'Previous project')}${one(1, 'Next project')}</div>` : '';
  const hint = w.hint || w.touchHint ? `<p class="pl-hint"${w.touchHint ? ` data-touch="${escapeHtml(w.touchHint)}"` : ''} hidden>${escapeHtml(w.hint ?? '')}</p>` : '';
  // without an index or a listed sub page the quiet links would be nowhere
  const tail = all.length ? rest + extra : listed ? rest : rest + extra;
  const heading = root.blocks.find((b) => b.type === 'heading');
  const big = w.bigTitle ? `<div class="pl-big pl-big-${w.bigTitle}" data-name="${escapeHtml(heading?.type === 'heading' ? heading.text.trim() : root.title)}" aria-hidden="true" hidden></div>` : '';
  const tag = w.tag ? '<div class="pl-tag" aria-hidden="true" hidden><b></b><small></small></div>' : '';
  const fonts = titleFontIds(root);
  const project = (s: SiteSection, i: number): string =>
    w.openAs === 'disc'
      ? discHtml(s, i, all, words.stills.get(s.slug) ?? [], w.menu!, `${colored(s, i)}${w.titleFonts?.[i] ? ` pl-t${fonts.indexOf(w.titleFonts[i])}` : ''}${w.menuLooks ? ` pl-m-${w.menuLooks[i % w.menuLooks.length]}` : ''}`)
      : projectHtml(s, i, all, words, w).replace('class="pl-page pl-work', w.openAs ? `class="pl-page pl-work pl-onwork` : 'class="pl-page pl-work');
  return `<header class="pl-me">${opening}</header>${nav ? `<nav class="pl-nav" aria-label="Pages">${nav}</nav>` : ''}<div class="pl-cap"${w.light ? ` data-light="${w.light.join(',')}"` : ''} hidden>${front ? '<div class="pl-station">' : ''}<h2><a href="#index"></a></h2><p></p>${front ? '</div>' : ''}${go}</div>${arrows}${hint}${foot ? `<nav class="pl-foot" aria-label="More pages">${foot}</nav>` : ''}<div class="pl-sheet" tabindex="-1"><main>${all.map(project).join('')}${subs}${all.length ? indexHtml(all, words, tail, w.index === 'dream', w.index === 'list', w.index === 'teletext', w.index === 'list' || (w.index === 'rows' && w.buttons === 'faces'), w, w.index === 'boards', teleTop(100), teleFoot(about >= 0 ? routes[about] : '', site.pages[about + 1]?.title ?? '')) : tail}</main></div><button class="pl-close" type="button" hidden>Close</button>${big}${tag}${w.signpost ? signHtml(heading?.type === 'heading' && heading.text.trim() ? heading.text.trim() : root.title, root.blocks.flatMap((b) => (b.type === 'text' ? [b.text.trim()] : []))[0] ?? '') : ''}${configHtml(w, words.places)}`;
}

/** The classes of the element around `liveBody` (and the preview's). */
export const liveClasses = (page: SitePage): string => {
  const w = page.words;
  return `pl pl-${page.look} pl-at-${w.wordsAt}${w.corner ? ' pl-corner' : ''}${w.beside ? ' pl-beside' : ''}${w.keys ? ' pl-keys' : ''}${w.wall ? ' pl-screens' : ''}${w.top ? ' pl-top' : ''}${w.openAs === 'picture' ? ' pl-onpic' : ''}${w.openAs === 'disc' ? ' pl-disc' : ''}${w.noName ? ' pl-noname' : ''}${w.middle ? ' pl-mid' : ''}${w.tight ? ' pl-tight' : ''}${w.bigTitle ? ' pl-bigt' : ''}${w.liquid ? ' pl-liquid' : ''}${w.lens ? ' pl-lensed' : ''}${w.fly ? ' pl-fly' : ''}${w.trailer ? ' pl-trailing' : ''}${w.boldName ? ' pl-boldname' : ''}${w.less ? ' pl-less' : ''}${extraClasses(w)}`;
};

/** Rules of the extras a page asks for. */
function moreCss(w: SitePage['words']): string {
  let css = '';
  if (w.liquid) css += `.pl.pl-chromed :is(.pl-go, .pl-play, .pl-close, .pl-shut, .pl-nav a:hover, .pl-nav a:focus-visible) { color: transparent; background: var(--pl-chrome) 0 0 / 150px 150px; -webkit-background-clip: text; background-clip: text; -webkit-text-stroke: 1.2px #000; text-shadow: none; text-decoration: none; letter-spacing: -0.035em; transform-origin: 20% 70%; animation: pl-flow 5s linear infinite; transition: transform 0.2s cubic-bezier(0.3, 2, 0.4, 1); }
.pl.pl-chromed :is(.pl-go, .pl-play):hover { animation-duration: 1.1s; transform: skewX(-9deg) scale(1.07, 1.12); }
.pl.pl-chromed :is(.pl-go, .pl-play):active { transform: skewX(6deg) scale(0.96, 0.86); }
.pl.pl-chromed :is(.pl-go, .pl-play, .pl-close, .pl-shut) { font-style: normal; font-weight: 700; }
.pl.pl-chromed :is(.pl-close, .pl-shut) { font-size: clamp(40px, 4cqi, 48px); }
.pl.ui.pl-chromed.pl-open .pl-nav { right: calc(max(14px, 1.6cqi) + 140px); max-width: calc(100% - 164px); }
@keyframes pl-flow { to { background-position: 150px 150px; } }
@media (prefers-reduced-motion: reduce) { .pl.pl-chromed :is(.pl-go, .pl-play, .pl-close, .pl-shut, .pl-nav a) { animation: none; transition: none; } }
`;
  if (w.lens) css += `.pl-lens { position: absolute; inset: 0; z-index: 8; width: 100%; height: 100%; pointer-events: none; }
@media (pointer: fine) { .pl-lensed .pl-page img, .pl-lensed .pl-tile { cursor: none; } }
`;
  if (w.fly) css += `.pl-cinema { position: absolute; inset: 0; z-index: 10; overflow: hidden; touch-action: none; color: #f4f2ed; }
.pl-cinema > canvas { position: absolute; z-index: 3; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.pl-cinema.pl-clear > canvas { z-index: 1; }
.pl-hall { position: absolute; inset: 0; opacity: 0; }
.pl-screen { position: absolute; z-index: 2; opacity: 0; background: #0c0b0a; }
.pl-screen > * { display: block; width: 100%; height: 100%; border: 0; object-fit: contain; }
.pl-under { position: absolute; z-index: 4; left: 0; right: 0; display: flex; justify-content: center; flex-wrap: wrap; gap: 0 30px; opacity: 0; pointer-events: none; transition: opacity 0.4s 0.3s; }
.pl-under.on { opacity: 1; pointer-events: auto; }
.pl-under .pl-word { text-shadow: 0 0 6px #0f0d0c, 0 0 12px #0f0d0c; }
.pl-closing .pl-under { opacity: 0; pointer-events: none; transition: opacity 0.15s; }
`;
  if (w.trailer) css += `.pl-trail { position: absolute; z-index: 1; object-fit: cover; pointer-events: none; }
`;
  if (w.boldName) css += `.pl-boldname .pl-me h1 { font-weight: 800; font-style: normal; ${w.nameFont ? 'font-family: PageName, var(--pl-font); ' : ''}}
.pl.ui.pl-boldname.pl-small.pl-boldname .pl-me h1 { font-size: 21px; line-height: 1.12; }
@container (max-width: 700px) { .pl.ui.pl-boldname.pl-small.pl-boldname .pl-me h1 { font-size: 18px; } .pl.ui.pl-boldname.pl-small.pl-boldname .pl-me { max-width: 40cqi; } }
`;
  css += `.pl-onlyphone { display: none; }
`;
  if (w.less) css += `@container (max-width: 700px) { .pl.ui.pl-less .pl-cap.pl-has-go p small, .pl.ui.pl-less .pl-foot { display: none; } .pl-less .pl-onlyphone { display: flex; margin-top: 28px; } }
`;
  return css;
}

/** Words over a picture that is dark at the moment. */
const LIGHT_WORDS_CSS = `.pl.pl-deep:not(.pl-open) > :is(.pl-me, .pl-cap, .pl-nav, .pl-hint, .pl-foot, .pl-big) { --pl-ink: #f7f2f4; --pl-halo: 12 8 20; color: var(--pl-ink); }
.pl > :is(.pl-me, .pl-cap, .pl-nav, .pl-hint, .pl-foot) { transition: color 0.8s; }
`;

/** The colours of the projects that have their own. */
function colorCss(site: Site): string {
  const posters = site.pages
    .slice(1)
    .map((p, i) => (p.poster ? `.pl .pl-p${i} { --pl-bg: ${p.accent}; --pl-fg: ${inkOn(p.accent)}; }\n` : ''))
    .join('');
  return posters + sectionsOf(site)
    .map((s, i) => {
      if (!s.color && !s.ink && !s.edge) return '';
      const ink = s.ink ?? (s.color ? inkOn(s.color) : '');
      return `.pl .pl-c${i} { ${s.color ? `--pl-bg: ${s.color}; ` : ''}${ink ? `--pl-fg: ${ink}; ` : ''}${s.edge ? `--pl-edge: ${s.edge}; ` : ''}}\n`;
    })
    .join('');
}

export const EMPTY_LIVE_TEXT = EMPTY_MEDIA_TEXT;

/** `object-position` that brings the point `at` as near the middle of a cropped picture as it goes (for a tile showing about 3/5 of the picture). */
const centred = (at: number): number => Math.round(Math.min(1, Math.max(0, 0.5 + (at - 0.5) * 2.5)) * 1000) / 10;

/** The first stills keep their subject in view where they are cropped. */
const focusCss = (focus: SitePage['words']['focus']): string => (focus ?? []).map((at, i) => (at ? `.pl img.pl-f${i} { object-position: ${centred(at[0])}% ${centred(at[1])}%; }\n` : '')).join('');

/** Rules only for the settings a page uses, so pages without them are written as before. */
function extraCss(page: SitePage & { hasMore: boolean; hasFoot: boolean }): string {
  const w = page.words;
  let css = '';
  const title = w.titleSize;
  if (title) css += `.pl-cap h2 { font-size: max(15px, calc(clamp(28px, 6.6cqi, 104px) * var(--pl-size) * ${title})); }\n@container (max-width: 700px) { .pl-cap h2 { font-size: max(15px, calc(clamp(28px, 14cqi, 76px) * var(--pl-size) * ${title})); } }\n`;
  if (w.lineSize) css += `.pl-cap p { font-size: max(12px, calc(18px * var(--pl-size) * ${w.lineSize})); }\n`;
  if (w.open) css += `.pl-go { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; margin-top: 4px; font-weight: 700; font-size: max(20px, calc(52px * var(--pl-size))); line-height: 1.1; text-decoration: none; pointer-events: auto; }\n.pl-go:hover { text-decoration: underline; text-decoration-thickness: 2px; text-underline-offset: 6px; }\n.pl:not(.ui) .pl-go, .pl-cap:not(.on) .pl-go { visibility: hidden; pointer-events: none; }\n`;
  if (w.arrows && w.sides) {
    css += `.pl.ui .pl-sides { z-index: 1; inset: 0; pointer-events: none; }
.pl-side { position: absolute; top: 28cqh; height: 44cqh; width: 24cqi; padding: 0; background: none; border: 0; cursor: pointer; pointer-events: auto; }
.pl-side[data-step="-1"] { left: 0; }
.pl-side[data-step="1"] { right: 0; }
.pl.ui.pl-open .pl-sides { visibility: hidden; }
@container (max-width: 700px) { .pl-side { top: 70cqh; height: 14cqh; width: 32cqi; } }
.pl-updown .pl-side.pl-side { left: 34cqi; right: auto; width: 32cqi; height: 14cqh; }
.pl-updown .pl-side.pl-side[data-step="-1"] { top: 0; }
.pl-updown .pl-side.pl-side[data-step="1"] { top: auto; bottom: 0; }
`;
  } else if (w.arrows) {
    css += `.pl.ui .pl-arrows { display: flex; gap: 8px; z-index: 2; right: max(8px, 2cqi); bottom: calc(env(safe-area-inset-bottom) + 7cqh); }
.pl-arrow { display: grid; place-items: center; width: 64px; height: 44px; padding: 0; background: none; border: 0; color: inherit; cursor: pointer; }
.pl-arrow:hover svg { transform: scale(1.15); }
.pl-updown .pl-arrow svg { width: 44px; height: 24px; rotate: 90deg; }
.pl.ui.pl-open .pl-arrows { visibility: hidden; }
.pl.ui.pl-at-bottom-right .pl-cap { bottom: calc(7cqh + 56px); }
@container (max-width: 700px) { .pl.ui .pl-arrows { bottom: calc(env(safe-area-inset-bottom) + 18px); } .pl.ui .pl-cap { bottom: calc(env(safe-area-inset-bottom) + ${w.open ? 18 : 74}px) !important; } }
`;
  }
  if (w.hint) {
    css += `.pl.ui .pl-hint { z-index: 2; margin: 0; left: 50%; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 7cqh + 12px); white-space: nowrap; font-size: 14px; opacity: 0.75; pointer-events: none; transition: opacity 0.4s; }
.pl.ui .pl-hint.pl-gone, .pl.ui.pl-open .pl-hint { opacity: 0; }
@container (max-width: 700px) { .pl.ui .pl-hint { left: auto; right: 16px; transform: none; bottom: calc(env(safe-area-inset-bottom) + ${w.arrows ? 74 : 8}px); } .pl.ui.pl-at-bottom-left .pl-cap p { max-width: 60cqi; } }
`;
  }
  if (w.wordsAt === 'low') {
    // a quiet caption low in the corner, a large Open button, and the small name at the top that steps aside when the caption says it
    css += `.pl.ui.pl-at-low .pl-cap { left: 2.5cqi; bottom: 4cqh; max-width: 30cqi; }
.pl-at-low .pl-cap h2 { font-size: max(15px, calc(clamp(26px, 2.3cqi, 36px) * var(--pl-size) * ${w.titleSize ?? 1})); }
.pl-at-low .pl-cap p { font-size: max(12px, calc(15px * var(--pl-size) * ${w.lineSize ?? 1})); margin-top: 2px; }
.pl-at-low .pl-go { display: flex; width: fit-content; font: italic 400 calc(44px * var(--pl-size))/1.1 var(--pl-font); text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 8px; }
.pl.ui.pl-at-low.pl-same .pl-me { visibility: hidden; }
.pl.ui.pl-at-low .pl-cap h2 a { display: inline-block; border-bottom: 1px solid; }
.pl.ui.pl-at-low .pl-cap h2::after { content: ' \\2192'; color: var(--pl-accent); font-size: 0.6em; }
.pl.ui.pl-at-low .pl-cap:not(.on) h2::after { visibility: hidden; }
.pl.ui.pl-at-low .pl-nav a { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 7px; }
.pl.ui.pl-at-low .pl-hint { left: auto; right: max(14px, 1.8cqi); transform: none; bottom: calc(env(safe-area-inset-bottom) + 7cqh); font-style: italic; font-size: max(14px, 1.45cqi); opacity: 1; }
.pl.ui.pl-at-low .pl-hint.pl-gone, .pl.ui.pl-at-low.pl-open .pl-hint { opacity: 0; }
@container (max-width: 700px) {
  .pl.ui.pl-at-low .pl-hint { right: auto; left: 50%; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 21cqh); font-size: 19px; }
  .pl.ui.pl-at-low .pl-cap { right: 16px; left: 16px !important; bottom: calc(env(safe-area-inset-bottom) + ${page.hasFoot ? 38 : 16}px) !important; max-width: none; }
  .pl-at-low .pl-cap h2 { font-size: max(15px, calc(26px * var(--pl-size) * ${w.titleSize ?? 1} / 0.9)); }
  .pl-at-low .pl-go { position: absolute; right: 0; bottom: 0; }
  .pl-at-low .pl-cap p { max-width: min(62cqi, calc(100% - 132px)); }
  .pl.ui.pl-at-low.pl-small .pl-me { max-width: 32cqi; }
  .pl.ui.pl-at-low.pl-small .pl-me h1 { font-size: 13px; line-height: 1.15; }
  .pl.ui.pl-at-low.pl-small:not(.pl-open) .pl-nav { top: calc(env(safe-area-inset-top) + 4px); left: auto; right: 14px; max-width: 62cqi; justify-content: flex-end; }
}
`;
  }
  if (w.body) {
    // (a file of one's own falls back to the system's plain letters, as running text on a web page does: many font files carry only some letters)
    const sans = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
    const family = w.body.font === 'serif' ? `'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif` : w.body.font === 'file' ? `PageBody, ${sans}` : sans;
    css += `.pl-me p, .pl-page p:not(.pl-by):not(.pl-links):not(.pl-video), .pl-cap p small { font-family: ${family}; }\n`;
    const small = [w.beside && '.pl-work .pl-by', w.wordsAt === 'front' && '.pl-station p', w.wordsAt === 'front' && '.pl-hint', w.wall && '.pl-name span', w.index === 'dream' && '.pl-name span'].filter(Boolean);
    if (small.length) css += `${small.map((x) => `.pl ${x}`).join(', ')} { font-family: ${family}; }\n`;
  }
  if (page.hasMore) css += `.pl-cap p small { display: block; font-size: 0.82em; font-style: normal; }\n`;
  if (page.hasFoot) css += `.pl-foot { display: flex; gap: 0 16px; justify-content: flex-end; }
.pl-foot a { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; justify-content: center; font: italic 400 15px/1.2 var(--pl-font); text-underline-offset: 4px; text-shadow: 0 0 6px rgb(var(--pl-halo)); }
.pl.ui .pl-foot { z-index: 2; right: max(14px, 1.6cqi); bottom: env(safe-area-inset-bottom); }
.pl.ui.pl-open .pl-foot { display: none; }
@container (max-width: 700px) { .pl.ui .pl-foot { right: 10px; gap: 0 4px; } .pl.ui .pl-foot a { min-height: 34px; font-size: 13px; } }
`;
  return css;
}

/** The settings of this page as CSS variables, plus its own fonts. */
export function liveVars(page: SitePage, fonts: readonly FontFile[], site?: Site): string {
  const has = { hasMore: !!site && sectionsOf(site).some((s) => s.line.includes('\n')), hasFoot: !!site && site.pages.some((p) => p.foot) };
  const own = fonts.map((f) => `@font-face { font-family: ${f.title !== undefined ? `PageTitle${f.title}` : f.body ? 'PageBody' : f.name ? 'PageName' : 'PageFont'}; ${f.italic ? 'font-style: italic; ' : ''}src: url("${f.url}") format("${f.format}"); font-display: swap; }\n`).join('');
  const family = page.words.font === 'sans' ? "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif" : `${fonts.some((f) => !f.body && !f.name && f.title === undefined) ? 'PageFont, ' : ''}'Iowan Old Style', 'Palatino Linotype', Palatino, Georgia, serif`;
  const w = page.words;
  // only the looks in use are written, so pages without them are as before
  const looks = [w.beside && LIVE_LOOK_CSS.beside, w.panelSoft && LIVE_LOOK_CSS.soft, w.hintTop && LIVE_LOOK_CSS.hintTop, w.wordsAt === 'front' && LIVE_LOOK_CSS.front, w.wall && LIVE_LOOK_CSS.screens, w.top && `.pl { --pl-on-accent: ${inkOn(page.accent)}; }\n${LIVE_LOOK_CSS.top}`, w.keys && LIVE_LOOK_CSS.keys, site?.pages.slice(1).some((p) => p.poster) && LIVE_LOOK_CSS.poster, w.openAs === 'picture' && LIVE_LOOK_CSS.onPicture, w.openAs === 'disc' && LIVE_LOOK_CSS.disc + titleFontCss(titleFontIds(page).length), w.menuLooks && LIVE_LOOK_CSS.menus, w.bigTitle && LIVE_LOOK_CSS.big, w.tag && LIVE_LOOK_CSS.tag, w.wordsAt === 'none' && LIVE_LOOK_CSS.noCaption, w.noName && LIVE_LOOK_CSS.noName, w.middle && LIVE_LOOK_CSS.middle, w.tight && LIVE_LOOK_CSS.tight].filter(Boolean).join('');
  const more = w.liquid || w.lens || w.fly || w.trailer || w.boldName || w.less ? moreCss(w) : '';
  return `${own}.pl { --pl-font: ${family}; --pl-size: ${page.words.textSize}; --pl-halo-on: ${page.words.halo}; --pl-accent: ${page.accent}; }\n${extraCss({ ...page, ...has })}${looks}${site ? colorCss(site) : ''}${focusCss(w.focus)}${w.light ? LIGHT_WORDS_CSS : ''}${more}${extraLookCss(w, !!site && site.pages.some((p) => p.about), !!site && sectionsOf(site).some((s) => (s.videos?.length ?? 0) > 1))}`;
}

/** Rules for the page around the words: the still, the canvas and the hand-over between them. */
export const LIVE_FRAME_CSS = `html, body { margin: 0; padding: 0; min-height: 100%; background: #0b0910; }
#live { position: fixed; inset: 0; }
#live img, #live canvas { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; display: block; }
#live canvas { opacity: 0; transition: opacity 0.6s; }
.live-on #live canvas { opacity: 1; }
.live-on #live img { visibility: hidden; transition: visibility 0s 0.6s; }
.live-on, .live-on body, .live-stills, .live-stills body { overflow: hidden; touch-action: none; overscroll-behavior: none; }
.live-hold, .live-hold body { -webkit-user-select: none; user-select: none; -webkit-touch-callout: none; }
.live-hold .pl-page { -webkit-user-select: text; user-select: text; }
`;

/** The words. `.ui` is set by page-ui.ts; without it everything flows as one readable page. */
export const LIVE_WORDS_CSS = `.pl { position: relative; z-index: 1; container-type: inline-size; min-height: 100%; color: var(--pl-ink); font-family: var(--pl-font); line-height: 1.55; -webkit-text-size-adjust: 100%; }
.pl * { box-sizing: border-box; }
.pl h1, .pl h2, .pl h3, .pl p, .pl ul, .pl figure { margin: 0; padding: 0; }
.pl h1, .pl h2, .pl h3 { font-weight: 400; line-height: 1.1; text-wrap: balance; }
.pl a { color: inherit; }
.pl [hidden] { display: none !important; }
.pl :focus-visible { outline: 2px solid currentColor; outline-offset: 4px; border-radius: 3px; }
.pl-dark { --pl-ink: #f7f2f4; --pl-halo: 12 8 20; --pl-fog: 16 12 24; color-scheme: dark; }
.pl-light { --pl-ink: #1b1526; --pl-halo: 238 234 240; --pl-fog: 235 231 236; color-scheme: light; }
.pl-unseen { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }

/* without script: one page over the still */
.pl:not(.ui) { background: rgb(var(--pl-fog) / 0.82); padding: 24px 20px 60px; }
.pl:not(.ui) .pl-page { max-width: 720px; margin: 56px auto 0; }
.pl:not(.ui) .pl-nav, .pl:not(.ui) .pl-me { max-width: 720px; margin: 0 auto; }
/* while the program is on its way the first picture stays clear of the long text; if it never comes, the text does */
@media (scripting: enabled) {
  .pl:not(.ui) { background: none; animation: pl-fog 0s 12s forwards; }
  .pl:not(.ui) .pl-sheet { visibility: hidden; animation: pl-late 0s 12s forwards; }
}
@keyframes pl-late { to { visibility: visible; } }
@keyframes pl-fog { to { background: rgb(var(--pl-fog) / 0.82); } }

.pl-me h1 { font-size: calc(clamp(30px, 8.4cqi, 132px) * var(--pl-size)); line-height: 1.02; }
.pl-me h1 span { display: inline-block; }
.pl-me h1.pl-stack span { display: block; }
.pl-me h1.pl-stack span + span { padding-left: 0.45em; }
.pl-me h1.pl-stack span + span + span { padding-left: 0.9em; }
.pl-me p, .pl-me h2 { font-size: calc(17px * var(--pl-size)); max-width: 34em; margin-top: 12px; }
.pl-me .pl-word { font-size: calc(26px * var(--pl-size)); }

.pl-nav { display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 4px 26px; }
.pl-nav a, .pl-close, .pl-word { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; padding: 0 2px; font: italic 400 26px/1.1 var(--pl-font); text-decoration: none; background: none; border: 0; color: inherit; cursor: pointer; text-shadow: 0 0 6px rgb(var(--pl-halo)), 0 0 16px rgb(var(--pl-halo)); transition: letter-spacing 0.22s; }
.pl-nav a:hover, .pl-close:hover, .pl-word:hover { letter-spacing: 0.04em; text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 7px; }

.pl-page h2 { font-size: calc(clamp(40px, 7cqi, 84px) * var(--pl-size)); }
.pl-page h3 { font-size: calc(26px * var(--pl-size)); margin-top: 32px; }
.pl-page p { font-size: calc(17px * var(--pl-size)); margin-top: 14px; max-width: 36em; overflow-wrap: anywhere; }
.pl-page .pl-by { font-style: italic; font-size: calc(22px * var(--pl-size)); }
.pl-page .pl-word { font-size: calc(24px * var(--pl-size)); }
.pl-links { display: flex; flex-wrap: wrap; gap: 4px 30px; }
.pl-page .pl-play { font-size: calc(64px * var(--pl-size)); min-height: 72px; }
.pl-video iframe, .pl-video video { display: block; width: 100%; aspect-ratio: 16 / 9; border: 0; background: #000; }
.pl-video { max-width: none !important; }
.pl-media, .pl-audio { display: block; width: 100%; max-width: 520px; height: auto; margin-top: 20px; }
.pl-stills { display: grid; gap: 16px; margin-top: 34px; }
.pl-stills img { display: block; width: 100%; height: auto; -webkit-mask: linear-gradient(#0000, #000 5%, #000 95%, #0000), linear-gradient(90deg, #0000, #000 4%, #000 96%, #0000); -webkit-mask-composite: source-in; mask: linear-gradient(#0000, #000 5%, #000 95%, #0000), linear-gradient(90deg, #0000, #000 4%, #000 96%, #0000); mask-composite: intersect; }
.pl-turns { display: flex; justify-content: space-between; gap: 16px; margin-top: 44px; }
.pl-turn { display: flex; flex-direction: column; min-height: 52px; max-width: 48%; text-decoration: none; }
.pl-turn:last-child { text-align: right; margin-left: auto; }
.pl-turn small { font-size: 14px; font-style: italic; }
.pl-turn span { font-size: calc(24px * var(--pl-size)); line-height: 1.2; }

.pl-wall { list-style: none; display: grid; grid-template-columns: repeat(auto-fit, minmax(min(42cqi, 260px), 1fr)); gap: 0; }
.pl-wall li { position: relative; aspect-ratio: 4 / 3; }
.pl a.pl-tile { position: absolute; inset: 0; display: block; color: #fff; text-decoration: none; transition: opacity 0.6s; }
.pl-cloud { position: absolute; inset: -13%; overflow: hidden; background: #241c33; -webkit-mask: var(--m, radial-gradient(closest-side, #000 62%, #0000)) center / 100% 100% no-repeat; mask: var(--m, radial-gradient(closest-side, #000 62%, #0000)) center / 100% 100% no-repeat; transition: transform 0.8s cubic-bezier(0.2, 0.9, 0.25, 1); }
.pl-cloud img { width: 100%; height: 100%; object-fit: cover; display: block; }
.pl-name { position: absolute; z-index: 1; left: 12%; right: 8%; bottom: 10%; text-shadow: 0 0 3px #150e22, 0 0 10px #150e22, 0 1px 22px #150e22; }
.pl-name b { display: block; font-weight: 400; font-size: calc(22px * var(--pl-size)); line-height: 1.2; }
.pl-name span { display: block; font-size: 13px; }
.pl-wall li:has(.pl-tile:hover), .pl-wall li:has(.pl-tile:focus-visible) { z-index: 3; }
.pl-wall:has(.pl-tile:hover) .pl-tile:not(:hover) { opacity: 0.5; }
.pl-tile:hover .pl-cloud, .pl-tile:focus-visible .pl-cloud { transform: scale(1.3); }
.pl-tile:focus-visible { outline: none; }
.pl-tile:focus-visible b { text-decoration: underline; }
.pl-after { padding: 40px 20px; }
.pl img[data-src] { visibility: hidden; }

/* the live overlay */
.pl.ui { position: fixed; inset: 0; min-height: 0; overflow: hidden; overflow: clip; container-type: size; }
.pl.ui > * { position: absolute; }
.pl.ui .pl-me, .pl.ui .pl-cap { z-index: 2; isolation: isolate; }
.pl.ui .pl-nav::before { content: ''; position: absolute; inset: -22px -60px; z-index: -1; pointer-events: none; opacity: var(--pl-halo-on); background: radial-gradient(closest-side, rgb(var(--pl-halo) / 0.5) 20%, rgb(var(--pl-halo) / 0.28) 60%, rgb(var(--pl-halo) / 0)); }
.pl.ui .pl-me, .pl.ui .pl-cap { text-shadow: 0 0 6px rgb(var(--pl-halo) / var(--pl-halo-on)), 0 1px 22px rgb(var(--pl-halo) / var(--pl-halo-on)); }
.pl.ui .pl-nav { isolation: isolate; }
.pl.ui.pl-open .pl-nav::before { display: none; }
.pl-me::before, .pl-cap::before { content: ''; position: absolute; inset: -30% -16%; z-index: -1; pointer-events: none; opacity: var(--pl-halo-on); background: radial-gradient(closest-side, rgb(var(--pl-halo) / 0.9) 35%, rgb(var(--pl-halo) / 0.65) 65%, rgb(var(--pl-halo) / 0)); }
.pl.ui .pl-me:not(:is(.pl-small *)) { left: max(18px, 4cqi); right: 18px; bottom: calc(env(safe-area-inset-bottom) + 5cqh); width: fit-content; max-width: min(92cqi, 900px); }
.pl.ui.pl-small .pl-me { left: max(16px, 2cqi); right: auto; bottom: auto; top: calc(env(safe-area-inset-top) + 10px); max-width: 55cqi; }
.pl.ui.pl-small .pl-me h1 { font-size: calc(22px * var(--pl-size)); line-height: 44px; }
.pl.ui.pl-small .pl-me h1 span { display: inline; padding: 0; animation: none; }
.pl.ui.pl-small .pl-me > :not(h1) { display: none; }
.pl.ui .pl-me h1 span { animation: pl-gather 1.5s cubic-bezier(0.2, 0.9, 0.25, 1.1) backwards; }
.pl.ui .pl-me h1 span + span { animation-delay: 0.18s; }
.pl.ui .pl-me h1 span + span + span { animation-delay: 0.34s; }
@keyframes pl-gather { from { filter: blur(6px); opacity: 0; transform: translateY(10px) scale(1.03); } }
.pl.ui .pl-nav { z-index: 4; top: calc(env(safe-area-inset-top) + 10px); right: max(14px, 1.6cqi); max-width: 100%; }
.pl.ui.pl-small .pl-nav { max-width: 45cqi; }
.pl.ui .pl-cap { max-width: min(52cqi, 760px); pointer-events: none; }
.pl.ui.pl-at-bottom-left .pl-cap { left: 4cqi; bottom: 7cqh; }
.pl.ui.pl-at-bottom-right .pl-cap { right: 4cqi; bottom: 7cqh; text-align: right; }
.pl.ui.pl-at-top-left .pl-cap { left: 4cqi; top: 16cqh; }
.pl-cap::before { transition: opacity 1s; }
.pl-cap:not(.on)::before { opacity: 0; }
.pl-cap h2 { font-size: calc(clamp(28px, 6.6cqi, 104px) * var(--pl-size)); line-height: 1.16; }
.pl-cap h2 a { display: block; text-decoration: none; pointer-events: auto; }
.pl-cap:not(.on) h2 a { pointer-events: none; visibility: hidden; transition: visibility 0s 0.7s; }
.pl-cap p { font-size: calc(18px * var(--pl-size)); margin-top: 8px; opacity: 0; transition: opacity 0.5s; }
.pl-cap.on p { opacity: 1; transition: opacity 1s 0.7s; }
.pl-letters { display: inline-block; white-space: nowrap; }
.pl-ch { display: inline-block; opacity: 0; filter: blur(16px); transform: translate(0, -26px) scale(1.5); transition: opacity 0.5s, filter 0.6s, transform 0.8s; }
.pl-cap.on .pl-ch { opacity: 1; filter: blur(0); transform: none; transition: opacity 1.1s, filter 1.3s, transform 1.6s cubic-bezier(0.2, 0.9, 0.2, 1.15); }
.pl.ui .pl-sheet { z-index: 3; inset: 0; overflow: auto; overscroll-behavior: contain; touch-action: pan-y; visibility: hidden; opacity: 0; transition: opacity 0.45s, visibility 0s 0.45s; outline: none; background: rgb(var(--pl-fog) / 0.9); -webkit-backdrop-filter: blur(10px); backdrop-filter: blur(10px); }
.pl.ui.pl-open .pl-sheet { visibility: visible; opacity: 1; transition: opacity 0.6s; }
.pl.ui .pl-page { display: none; padding: 90px max(18px, 6cqi) 70px; }
.pl.ui .pl-page.pl-on { display: block; }
.pl.ui .pl-work, .pl.ui .pl-sub { max-width: 940px; margin: 0 auto; }
.pl.ui .pl-index { padding: 80px 0 30px; }
.pl.ui.pl-open .pl-me, .pl.ui.pl-open .pl-cap { visibility: hidden; }
.pl.ui.pl-open .pl-sheet::before { content: ''; position: sticky; display: block; top: 0; height: 70px; margin-bottom: -70px; z-index: 5; background: linear-gradient(rgb(var(--pl-fog)) 55%, rgb(var(--pl-fog) / 0)); }
.pl.ui.pl-open .pl-nav { right: calc(max(14px, 1.6cqi) + 96px); max-width: calc(100% - 120px); }
.pl.ui.pl-open-work .pl-nav { display: none; }
.pl.ui .pl-close { z-index: 6; top: calc(env(safe-area-inset-top) + 10px); right: max(14px, 1.6cqi); }

@container (max-width: 700px) {
  .pl-nav { gap: 0 14px; }
  .pl-nav a, .pl-close { font-size: 19px; }
  .pl.ui.pl-open .pl-index { padding-top: 112px; }
  .pl.ui.pl-open-index .pl-sheet::before, .pl.ui.pl-open .pl-sheet::before { height: 104px; margin-bottom: -104px; }
  .pl.ui.pl-open-work .pl-sheet::before { height: 70px; margin-bottom: -70px; }
  .pl.ui.pl-small .pl-me { max-width: calc(100cqi - 32px); }
  .pl.ui.pl-small .pl-me h1 { font-size: 17px; line-height: 30px; }
  .pl.ui.pl-small .pl-nav { top: calc(env(safe-area-inset-top) + 40px); right: auto; left: 16px; max-width: calc(100cqi - 32px); justify-content: flex-start; }
  .pl.ui:not(.pl-small) .pl-nav { justify-content: flex-end; }
  .pl.ui.pl-open .pl-nav { top: calc(env(safe-area-inset-top) + 10px); left: 16px; right: auto; justify-content: flex-start; max-width: calc(100cqi - 120px); }
  .pl.ui .pl-me h1 { font-size: calc(clamp(32px, 16cqi, 84px) * var(--pl-size)); }
  .pl.ui .pl-cap { left: 16px !important; right: 16px !important; bottom: calc(env(safe-area-inset-bottom) + 30px) !important; top: auto !important; max-width: none; text-align: left !important; }
  .pl-cap h2 { font-size: calc(clamp(28px, 14cqi, 76px) * var(--pl-size)); }
  .pl-name b { font-size: 18px; }
  .pl.ui .pl-page h2 { font-size: calc(46px * var(--pl-size)); }
}
@media (hover: none) { .pl-name span { opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .pl *, .pl *::before { animation: none !important; transition-duration: 0.01s !important; transition-delay: 0s !important; } }
`;

export const liveCss = (page: SitePage, fonts: readonly FontFile[], site?: Site): string => LIVE_FRAME_CSS + LIVE_WORDS_CSS + liveVars(page, fonts, site);

/**
 * Only our own files run; nothing outside is contacted until the visitor asks: YouTube only as a frame made after a click, a video
 * file address only when Play is pressed. `data:` and `blob:` are the page's own small pictures.
 */
export const LIVE_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; media-src 'self' blob: https:; connect-src 'self' data: blob:; font-src 'self'; frame-src https://www.youtube-nocookie.com; base-uri 'none'; form-action 'none'; object-src 'none'";

export interface LiveDocument {
  /** The page starts with nothing open: no words until something is. */
  free?: boolean;
  site: Site;
  words: LiveWords;
  /** The first picture, a data URL (shown until the live one runs, and when it cannot). */
  still: string;
  /** The same picture drawn upright, shown instead on a tall window. */
  tall?: string;
  /** The graph, media list and shader file name for src/live/main.ts. */
  data: unknown;
  /** Scripts: `module` for the app's chunks, `classic` for one bundled file. */
  script: { src: string; module: boolean };
  preload?: readonly string[];
}

const TALL = '(orientation: portrait)';

/** The first picture, the upright one on a tall window. */
export function stillHtml(still: string, tall?: string): string {
  const img = `<img alt="" src="${escapeHtml(still)}">`;
  return tall ? `<picture><source media="${TALL}" srcset="${escapeHtml(tall)}">${img}</picture>` : img;
}

/** Ask for the right one at once, ahead of the program. */
export function stillPreload(still: string, tall?: string): string {
  if (!tall || still.startsWith('data:')) return '';
  const link = (href: string, media: string) => `<link rel="preload" as="image" href="${escapeHtml(href)}" media="${media}" fetchpriority="high">\n`;
  return link(tall, TALL) + link(still, '(orientation: landscape)');
}

export function liveDocument(d: LiveDocument): string {
  const page = d.site.pages[0];
  const first = sectionsOf(d.site);
  const description = [...page.blocks.flatMap((b) => (b.type === 'text' ? [b.text] : [])), ...first.map((s) => s.title)].join(' ').replace(/\s+/g, ' ').trim().slice(0, 200);
  const json = JSON.stringify(d.data).replace(/</g, '\\u003c');
  const preload = (d.preload ?? []).map((f) => `<link rel="modulepreload" href="${escapeHtml(f)}">`).join('\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="${escapeHtml(LIVE_CSP)}">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="referrer" content="strict-origin-when-cross-origin">
<title>${escapeHtml(page.title)}</title>
${description ? `<meta name="description" content="${escapeHtml(description)}">\n` : ''}${stillPreload(d.still, d.tall)}<link rel="stylesheet" href="style.css">
<link rel="preload" href="shaders.json" as="fetch" crossorigin fetchpriority="low">
${preload}
</head>
<body>
<div id="live">${stillHtml(d.still, d.tall)}<canvas aria-hidden="true"></canvas></div>
<div class="${liveClasses(page)}" id="page"${d.free ? ' data-free' : ''}>
${liveBody(d.site, d.words)}
</div>
<script type="application/json" id="live-data">${json}</script>
<script ${d.script.module ? 'type="module"' : 'defer'} fetchpriority="low" src="${escapeHtml(d.script.src)}"></script>
</body>
</html>
`;
}
