/**
 * The HTML of a project opened as a disc menu: a big title and a list (Play, Scenes, Credits, Next, Close) over the picture, and
 * the views the list leads to. All user text is escaped. Without script every view shows, one after the other.
 */
import { escapeHtml, linkHtml } from './html';
import type { SiteSection } from './model';

/** The page of this site a section only leads to (no video, its first link is "#route"), or ''. */
export const doorOf = (s: SiteSection): string => (!s.video && s.links[0]?.href.startsWith('#') ? s.links[0].href.slice(1) : '');

/** `words` = the menu's own: play, scenes, credits, next, close, back. `cls` = extra classes of the article. */
export function discHtml(s: SiteSection, i: number, all: SiteSection[], stills: readonly string[], words: readonly string[], cls: string): string {
  const [play, scenes, credits, next, close, back] = words.map(escapeHtml);
  const [line, more] = (() => {
    const at = s.line.indexOf('\n');
    return at < 0 ? [s.line, ''] : [s.line.slice(0, at).trim(), s.line.slice(at + 1).trim()];
  })();
  const item = (go: string, label: string, extra = '') => `<li><button type="button" class="pl-item" data-go="${go}"${extra}>${label}</button></li>`;
  const href = s.video ? (s.video.kind === 'youtube' ? `https://www.youtube.com/watch?v=${s.video.id}` : s.video.src) : '';
  const data = s.video ? (s.video.kind === 'youtube' ? `data-youtube="${escapeHtml(s.video.id)}"` : `data-video="${escapeHtml(s.video.src)}"`) : '';
  const hasText = !!(s.text || more || s.links.length);
  // Next goes to the next film: a section that only leads to a page is passed over
  const other = [...all.slice(i + 1), ...all.slice(0, i)].find((x) => !doorOf(x)) ?? all[(i + 1) % all.length];
  const list = [
    s.video ? item('play', play) : s.links.length ? `<li>${linkHtml(s.links[0].label || words[0], s.links[0].href, 'pl-item')}</li>` : '',
    stills.length ? item('scenes', scenes) : '',
    hasText ? item('credits', credits) : '',
    all.length > 1 ? `<li><a class="pl-item" data-turn href="#${escapeHtml(other.slug)}">${next}</a></li>` : '',
    item('close', close),
  ].join('');
  const view = (name: string, body: string) => `<div class="pl-view pl-view-${name}">${body}</div>`;
  const foot = (...items: string[]) => `<ul class="pl-menu pl-foot-menu">${items.join('')}</ul>`;
  const videos = s.video?.kind === 'youtube' ? (s.videos ?? []).flatMap((v) => (v.video.kind === 'youtube' ? [{ name: v.name, id: v.video.id }] : [])) : [];
  const more_ = videos.length > 1 ? videos.map((v, n) => `<li${n === 1 ? '' : ' hidden'}><button type="button" class="pl-item pl-vid" data-go="play" data-video="${n}" data-youtube="${escapeHtml(v.id)}" data-href="https://www.youtube.com/watch?v=${escapeHtml(v.id)}">${escapeHtml(v.name || `${words[0]} ${n + 1}`)}</button></li>`) : [];
  const out = s.video?.kind === 'youtube' ? `<li><a class="pl-item pl-yt" href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">YouTube</a></li>` : '';
  const reel = / pl-m-strip\b/.test(cls) && stills.length > 1 ? `<ul class="pl-reel">${stills.slice(1, 5).map((src, n) => `<li><button type="button" class="pl-frame" data-go="shot" data-picture="${n + 1}" aria-label="${scenes} ${n + 2}"><img data-src="${escapeHtml(src)}" alt=""></button></li>`).join('')}</ul>` : '';
  const grid = stills
    .map((src, n) => `<li><button type="button" class="pl-item pl-scene" data-go="shot" data-picture="${n}"><img data-src="${escapeHtml(src)}" alt="${escapeHtml(`${s.title}, picture ${n + 1}`)}"><noscript><img src="${escapeHtml(src)}" alt="" loading="lazy"></noscript></button></li>`)
    .join('');
  const views = [
    view('main', `<header class="pl-head"><h2>${escapeHtml(s.title)}</h2>${line ? `<p class="pl-by">${escapeHtml(line)}</p>` : ''}</header>${reel}<ul class="pl-menu pl-main-menu">${list}</ul>`),
    stills.length ? view('scenes', `<h3>${scenes}</h3><ul class="pl-grid">${grid}</ul>${foot(item('main', back))}`) : '',
    stills.length ? view('shot', foot(item('prev', '&#8592;', ' aria-label="Previous"'), item('scenes', back), item('next', '&#8594;', ' aria-label="Next picture"'))) : '',
    hasText ? view('credits', `<div class="pl-text"><h3>${escapeHtml(s.title)}</h3>${line ? `<p class="pl-by">${escapeHtml(line)}</p>` : ''}${more ? `<p class="pl-more">${escapeHtml(more).replace(/\n/g, '<br>')}</p>` : ''}${s.text.split(/\n\s*\n/).filter((x) => x.trim()).map((x) => `<p>${escapeHtml(x.trim()).replace(/\n/g, '<br>')}</p>`).join('')}${s.links.length ? `<p class="pl-links">${s.links.map((l) => linkHtml(l.label, l.href, 'pl-word')).join('')}</p>` : ''}${s.video ? `<button type="button" class="pl-item" data-go="play">${play}</button>` : ''}</div>${foot(item('main', back))}`) : '',
    s.video ? view('play', `<p class="pl-video"><a class="pl-word pl-play" ${data} href="${escapeHtml(href)}"${/^https?:/i.test(href) ? ' target="_blank" rel="noopener noreferrer"' : ''}>${play}</a></p>${foot(item('main', back), ...more_, out)}`) : '',
  ].join('');
  const door = doorOf(s);
  return `<article class="pl-page pl-work pl-discwork${cls}"${door ? ` data-door="${escapeHtml(door)}"` : ''} id="${escapeHtml(s.slug)}" data-route="${escapeHtml(s.slug)}" data-line="${escapeHtml(s.line)}" data-view="main">${views}</article>`;
}
