/**
 * The website's HTML and CSS as strings. The export writes them as files and the viewer's preview puts the very same ones into a
 * shadow root, so what you see is what you get. Pure. All user text is escaped; there is no script, no raw HTML and no outside
 * request. Links were already checked in model.ts (safeHref).
 */
import type { Site, SiteBlock, SitePage, SiteSource } from './model';

export type PageMedia =
  | { kind: 'image'; src: string }
  | { kind: 'video'; src: string; poster?: string }
  /** A live drawing surface (preview only). */
  | { kind: 'canvas'; width: number; height: number }
  /** A music player. No `src` yet in the preview while the sound is being made. */
  | { kind: 'audio'; src?: string };

export interface RenderOptions {
  /** What to show for a wired source (slot 0 = the music); null shows the empty box. */
  media(source: SiteSource, slot: number): PageMedia | null;
}

export const EMPTY_MEDIA_TEXT = 'Wire a picture or video here';
export const EMPTY_MUSIC_TEXT = 'Wire a sound here';

export function escapeHtml(s: string): string {
  return s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
}

const lines = (s: string) => escapeHtml(s).replace(/\r?\n/g, '<br>');

export const slug = (s: string) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40);

/** index.html for the root, then a slug per title, never clashing. */
export function pageFileNames(site: Site): string[] {
  const used = new Set(['index']);
  return site.pages.map((p, i) => {
    if (i === 0) return 'index.html';
    const base = slug(p.title) || 'page';
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}-${n}`;
    used.add(name);
    return `${name}.html`;
  });
}

function mediaHtml(b: Extract<SiteBlock, { type: 'media' }>, o: RenderOptions): string {
  const m = b.source ? o.media(b.source, b.slot) : null;
  if (!m) return `<div class="pg-empty"><span>${EMPTY_MEDIA_TEXT}</span><small>Media ${b.slot}</small></div>`;
  if (m.kind === 'canvas') return `<canvas class="pg-media" data-slot="${b.slot}" width="${Math.round(m.width)}" height="${Math.round(m.height)}"></canvas>`;
  if (m.kind === 'audio') return '';
  if (m.kind === 'image') return `<img class="pg-media" src="${escapeHtml(m.src)}" alt="">`;
  return `<video class="pg-media" autoplay muted loop playsinline${m.poster ? ` poster="${escapeHtml(m.poster)}"` : ''} src="${escapeHtml(m.src)}"></video>`;
}

/** The projects as plain text and links (a page without a live picture: no script, no pictures). */
function sectionsHtml(b: Extract<SiteBlock, { type: 'sections' }>): string {
  return b.items
    .map((s) => {
      const video = s.video ? (s.video.kind === 'youtube' ? `https://www.youtube.com/watch?v=${s.video.id}` : s.video.src) : null;
      const links = [...(video ? [{ label: 'Watch', href: video }] : []), ...s.links];
      return `<section class="pg-project" id="${escapeHtml(s.slug)}"><h2>${escapeHtml(s.title)}</h2>${s.line ? `<p>${lines(s.line)}</p>` : ''}${s.text ? `<p>${lines(s.text)}</p>` : ''}${links.length ? `<p>${links.map((l) => linkHtml(l.label, l.href)).join(' ')}</p>` : ''}</section>`;
    })
    .join('');
}

export const linkHtml = (label: string, href: string, cls = ''): string =>
  `<a${cls ? ` class="${cls}"` : ''} href="${escapeHtml(href)}"${/^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${escapeHtml(label)}</a>`;

/** Never autoplays; the sound file is only fetched when the visitor presses play. */
function musicHtml(b: Extract<SiteBlock, { type: 'music' }>, o: RenderOptions): string {
  const m = b.source ? o.media(b.source, 0) : null;
  if (m?.kind !== 'audio') return `<div class="pg-empty pg-empty--music"><span>${EMPTY_MUSIC_TEXT}</span><small>Music</small></div>`;
  return `<audio class="pg-audio" controls loop preload="none"${m.src ? ` src="${escapeHtml(m.src)}"` : ''}></audio>`;
}

function blockHtml(b: SiteBlock, o: RenderOptions, files: string[]): string {
  switch (b.type) {
    case 'heading':
      return `<h1>${lines(b.text)}</h1>`;
    case 'text':
      return b.text.trim() ? `<p>${lines(b.text)}</p>` : '';
    case 'media':
      return mediaHtml(b, o);
    case 'music':
      return musicHtml(b, o);
    case 'sections':
      return sectionsHtml(b);
    case 'button': {
      const label = escapeHtml(b.label.trim() || 'Button');
      if (b.page !== null) return `<div class="pg-row"><a class="pg-btn" href="${escapeHtml(files[b.page])}" data-page="${b.page}">${label}</a></div>`;
      if (b.href === null) return `<div class="pg-row"><span class="pg-nolink">${label}</span></div>`;
      const out = /^https?:/i.test(b.href) ? ' target="_blank" rel="noopener noreferrer"' : '';
      return `<div class="pg-row"><a class="pg-btn" href="${escapeHtml(b.href)}"${out}>${label}</a></div>`;
    }
  }
}

/** The page itself (inside <body>, or inside the preview's shadow root). */
export function pageBody(site: Site, index: number, o: RenderOptions): string {
  const page: SitePage = site.pages[index];
  const files = pageFileNames(site);
  const nav = site.pages.length > 1
    ? `<nav>${site.pages.map((p, i) => `<a href="${escapeHtml(files[i])}" data-page="${i}"${i === index ? ' aria-current="page"' : ''}>${escapeHtml(p.title)}</a>`).join('')}</nav>`
    : '';
  const blocks = [...page.blocks];
  let hero = '';
  if (page.layout === 'cover') {
    const at = blocks.findIndex((b) => b.type === 'media');
    if (at >= 0) hero = `<div class="pg-hero">${blockHtml(blocks.splice(at, 1)[0], o, files)}</div>`;
  }
  return `<div class="pg pg-${page.look} pg-${page.layout}" style="--pg-accent:${page.accent}">${nav}${hero}<main>${blocks.map((b) => blockHtml(b, o, files)).join('')}</main></div>`;
}

export function pageDocument(site: Site, index: number, o: RenderOptions, cssHref = 'style.css'): string {
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="script-src 'none'; object-src 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapeHtml(site.pages[index].title)}</title>
<link rel="stylesheet" href="${escapeHtml(cssHref)}">
</head>
<body>
${pageBody(site, index, o)}
</body>
</html>
`;
}

/** Container queries, not media queries: a narrow preview pane lays out like a phone. */
export const SITE_CSS = `html, body { margin: 0; padding: 0; }
body { min-height: 100vh; display: grid; }
.pg { container-type: inline-size; min-height: 100%; width: 100%; font: 16px/1.6 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; -webkit-text-size-adjust: 100%; }
.pg * { box-sizing: border-box; }
.pg-dark { background: #0f1012; color: #e9eaee; }
.pg-light { background: #f7f7f5; color: #17181b; }
.pg nav { display: flex; flex-wrap: wrap; justify-content: center; gap: 4px 20px; padding: 14px 16px 0; }
.pg nav a { color: inherit; text-decoration: none; opacity: 0.7; padding: 8px 0; }
.pg nav a[aria-current] { opacity: 1; border-bottom: 2px solid var(--pg-accent); }
.pg main { max-width: 720px; margin: 0 auto; padding: 32px 16px 48px; display: flex; flex-direction: column; gap: 20px; text-align: center; }
.pg h1 { margin: 0; font-size: 30px; line-height: 1.15; overflow-wrap: anywhere; }
.pg p { margin: 0; overflow-wrap: anywhere; }
.pg-media { display: block; width: 100%; height: auto; border-radius: 10px; }
.pg-hero .pg-media, .pg-hero .pg-empty { border-radius: 0; }
.pg-hero video.pg-media, .pg-hero img.pg-media, .pg-hero canvas.pg-media { max-height: 75vh; object-fit: cover; }
.pg-empty { display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; aspect-ratio: 16 / 9; width: 100%; padding: 16px; border: 2px dashed; border-color: color-mix(in srgb, currentColor 30%, transparent); border-radius: 10px; opacity: 0.75; }
.pg-empty--music { aspect-ratio: auto; min-height: 64px; }
.pg-audio { display: block; width: 100%; max-width: 480px; margin: 0 auto; }
.pg-dark .pg-audio { color-scheme: dark; }
.pg-row { display: flex; justify-content: center; }
.pg-btn { display: inline-block; max-width: 100%; min-height: 44px; padding: 10px 26px; border-radius: 999px; background: var(--pg-accent); color: #fff; font-weight: 600; text-decoration: none; overflow-wrap: anywhere; text-shadow: 0 0 3px rgba(0, 0, 0, 0.45); }
.pg-nolink { padding: 10px 0; opacity: 0.75; }
@container (min-width: 700px) {
  .pg h1 { font-size: 48px; }
  .pg p { font-size: 18px; }
  .pg main { padding-top: 56px; gap: 28px; }
}
`;
