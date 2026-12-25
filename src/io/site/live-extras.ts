/**
 * The HTML and CSS of the optional settings of a live page: its own panel side, caption motion, button looks, index looks,
 * the About page, the road sign opening, the tap ring. Written only when a setting asks for it. All user text is escaped and
 * nothing here uses a style attribute (the page allows none).
 */
import { TV_BOX, TV_BOX_LOW, TV_BOX_TALL, TV_LED_X, TV_LED_Y } from './live-tv';
import { CARD_PLAYER_CSS } from '../../live/card-player';
import { escapeHtml } from './html';
import type { SitePage, WordStyle } from './model';

/** What src/live/page-ui.ts needs to know, as data attributes of one hidden element. Empty = nothing to say. */
export function configHtml(w: WordStyle, places?: { wide: string; tall: string }): string {
  const at: string[] = [];
  const put = (name: string, value?: string | number) => at.push(value === undefined ? `data-${name}` : `data-${name}="${escapeHtml(String(value))}"`);
  if (w.nextPicture) put('next', w.nextPicture);
  if (w.keepLive) put('keep');
  if (w.captionWhen) put('when', w.captionWhen);
  if (w.captionMove) put('move', w.captionMove);
  if (w.captionHide) put('fast', w.captionHide);
  if (w.signpost) put('sign');
  if (w.nameLink) put('name', w.nameLink);
  // (the road sign page: closing goes back to the picture, not to the page before)
  if (w.buttons === 'signs') put('flat');
  if (w.hintMoves) put('bob');
  if (w.tapRing) put('ring');
  if (w.saver) put('saver', w.saver);
  if (w.farFlash) put('flash');
  if ((w.paper || w.buttons === 'faces') && w.keepLive) put('cover');
  // (the pulled out sheet: the picture moves aside for every page, and shows the section that leads to it)
  if (w.buttons === 'paper' && w.beside && w.keepLive) put('behind');
  if (w.videoOnPicture) put('oncard');
  if (w.captionPlace && places) {
    put('places', places.wide);
    put('tall', places.tall);
  }
  return at.length ? `<div class="pl-cfg" hidden ${at.join(' ')}></div>` : '';
}

export const extraClasses = (w: WordStyle): string =>
  `${w.panelSoft ? ' pl-soft' : ''}${w.hintTop ? ' pl-hint-top' : ''}${w.keepLive ? ' pl-keep' : ''}${w.panelRight ? ' pl-right' : ''}${w.captionMove ? ` pl-move-${w.captionMove}` : ''}${w.buttons ? ` pl-btn pl-btn-${w.buttons}` : ''}${w.index ? ` pl-ix pl-ix-${w.index}` : ''}${w.signpost ? ' pl-signed' : ''}${w.boldWords ? ' pl-words-bold' : ''}${w.paper ? ' pl-paper' : ''}${w.pictureOver ? ' pl-over' : ''}${w.facts ? ' pl-factual' : ''}${w.mistWords ? ' pl-words-mist' : ''}${w.captionPlace ? ' pl-placed' : ''}`;

/** The plate on two posts that the picture passes under. */
export const signHtml = (name: string, line: string): string => {
  const [first, ...rest] = name.split(/\s+/);
  const two = rest.length ? `${escapeHtml(first)} <em>${escapeHtml(rest.join(' '))}</em>` : escapeHtml(first);
  return `<div class="pl-post" aria-hidden="true" hidden><i></i><i></i><div class="pl-plate"><div><b>${two}</b>${line ? `<span>${escapeHtml(line)}</span>` : ''}</div></div></div>`;
};

const PHONE = '@container (max-aspect-ratio: 9/10)';

/** The picture goes on behind an open page: the words stand on a soft wall at the left, or under the picture on a tall window. */
const KEEP = `.pl.ui.pl-keep.pl-open .pl-sheet { background: linear-gradient(90deg, rgb(var(--pl-fog) / 0.93), rgb(var(--pl-fog) / 0.82) 45%, rgb(var(--pl-fog) / 0.12) 70%); -webkit-backdrop-filter: none; backdrop-filter: none; }
.pl.ui.pl-keep.pl-open .pl-sheet::before { display: none; }
.pl.ui.pl-keep .pl-work, .pl.ui.pl-keep .pl-sub:not(.pl-poster) { max-width: min(640px, 62cqi); margin: 0; }
.pl.ui.pl-keep.pl-open-index .pl-sheet { background: rgb(var(--pl-fog) / 0.6); }
${PHONE} {
  .pl.ui.pl-keep.pl-open:not(.pl-open-index) .pl-sheet { background: none; }
  .pl.ui.pl-keep .pl-work, .pl.ui.pl-keep .pl-sub:not(.pl-poster) { max-width: none; margin-top: 44cqh; scroll-margin-top: 44cqh; padding-top: 24px; min-height: 56cqh; background: rgb(var(--pl-fog) / 0.93); }
}
`;

/** The panel beside the picture: its side and size. */
function panelCss(w: WordStyle): string {
  let css = '';
  if (w.panelWidth) css += `@container (min-aspect-ratio: 9/10) { .pl.ui.pl-beside.pl-panel .pl-sheet { width: max(340px, ${w.panelWidth}cqi); } }\n`;
  if (w.panelRight) css += `@container (min-aspect-ratio: 9/10) { .pl.ui.pl-beside.pl-panel.pl-right .pl-sheet { inset: 0 0 0 auto; box-shadow: -20px 0 50px rgb(0 0 0 / 0.4); } .pl.ui.pl-beside.pl-panel.pl-right:not(.pl-open) .pl-sheet { transform: translateX(106%); } }\n`;
  if (w.panelHeight) css += `${PHONE} { .pl.ui.pl-beside.pl-panel .pl-sheet { height: ${w.panelHeight}cqh; } }\n`;
  if (w.turnTitles) css += `.pl.ui.pl-beside .pl-work .pl-turns { margin-top: 30px; }\n`;
  return css;
}

/** The marked picture of a project, wherever pictures can be picked. */
const STILLS = `.pl.ui .pl-thumb[aria-pressed="true"] { outline: 4px solid currentColor; outline-offset: 2px; }
.pl.ui .pl-thumb { cursor: pointer; }
.pl.ui.pl-keep:not(.pl-beside):not(.pl-onpic) .pl-thumbs { grid-template-columns: repeat(auto-fill, minmax(130px, 1fr)); gap: 10px; }
.pl-several { display: flex; flex-wrap: wrap; gap: 0 26px; }
.pl .pl-several .pl-video { width: auto; margin-top: 0; }
.pl .pl-several .pl-play { font-size: calc(36px * var(--pl-size)); min-height: 56px; }
.pl-several .pl-video:has(iframe, video) { flex: 1 1 100%; }
`;

const CAPTION = {
  slide: `.pl.pl-move-slide .pl-cap .pl-letters { overflow: hidden; vertical-align: bottom; padding: 0 0.04em 0.12em; }
.pl.pl-move-slide .pl-cap .pl-ch { opacity: 1; filter: none; transform: translateY(125%); transition: transform 0.7s cubic-bezier(0.2, 1.5, 0.35, 1); }
.pl.pl-move-slide .pl-cap.on .pl-ch { transform: none; }
.pl.pl-move-slide .pl-cap::before { transition-duration: 0.2s; }
`,
  fade: `.pl.pl-move-fade .pl-cap.on > * { animation: pl-fadeup 0.45s ease both; }
.pl.pl-move-fade .pl-cap p { transition: none; }
.pl.pl-move-fade .pl-cap:not(.on) h2 a { transition: none; }
@keyframes pl-fadeup { from { opacity: 0; transform: translateY(7px); } }
`,
};

/** Every button and menu word of the page. */
const KEY = ':is(.pl-nav a, .pl-go, .pl-shut, .pl-close, .pl-step, .pl-play, .pl-page .pl-links .pl-word, .pl-sub .pl-word)';
const BIG = ':is(.pl-go, .pl-play)';

/** A plate with a pointed end, a white line inside it. `face` = its colour. */
const arrowPlate = (sel: string) =>
  `${sel} { position: relative; isolation: isolate; border: 0; background: var(--face); color: var(--said, #fff); text-shadow: none; text-decoration: none; letter-spacing: normal; font-style: normal; font-weight: 800; clip-path: polygon(0 0, calc(100% - var(--a)) 0, 100% 50%, calc(100% - var(--a)) 100%, 0 100%); transition: transform 0.16s ease-out; }
${sel}::before, ${sel}::after { content: ''; position: absolute; z-index: -1; inset: 3px; background: var(--edge, #fff); clip-path: polygon(0 0, calc(100% - var(--a) + 2px) 0, 100% 50%, calc(100% - var(--a) + 2px) 100%, 0 100%); }
${sel}::after { inset: 6px; background: var(--face); clip-path: polygon(0 0, calc(100% - var(--a) + 3px) 0, 100% 50%, calc(100% - var(--a) + 3px) 100%, 0 100%); }
${sel}:hover { transform: translateX(7px); letter-spacing: normal; text-decoration: none; }
`;

const SIGN_PHONE = '@container (max-width: 760px)';
const SIGN_WIDE = '@container (min-width: 761px) and (min-aspect-ratio: 1/1)';
/** The pill: the caption with its button, a sign that pops up from below and slides away when there is nothing to name. */
const PILL = '.pl.ui.pl-btn-signs.pl-btn-signs .pl-cap:has(.pl-go:not([hidden]))';
/** An open index or sub page: a board of its own that scrolls inside its frame. */
const BOARD = '.pl.ui.pl-btn-signs.pl-open .pl-sheet .pl-page.pl-on:is(.pl-index, .pl-sub:not(.pl-poster))';
/** The panel of an open project. */
const PANEL = '.pl.ui.pl-btn-signs.pl-beside.pl-panel.pl-btn-signs .pl-sheet';
const FRAME = 'border: 3px solid #fff; border-radius: 16px; box-shadow: 0 0 0 8px #0f4bab, 0 24px 70px 8px rgb(0 0 0 / 0.5);';
const HEAD = 'display: block; position: sticky; top: 0; z-index: 2; width: auto; height: auto; overflow: visible; clip-path: none; margin: 0 -16px 14px; padding: 12px 16px; box-sizing: content-box; min-height: 76px; font: 900 32px/76px var(--pl-font); color: #fff; background: #0f4bab; border-bottom: 3px solid #fff;';

const SIGNS = `.pl.pl-btn-signs { --face: #0f4bab; --a: 22px; }
${arrowPlate(`.pl.pl-btn-signs.pl-btn-signs :is(.pl-nav a, .pl-page .pl-links .pl-word, .pl-sub .pl-word)`)}
.pl.pl-btn-signs.pl-btn-signs :is(.pl-nav a, .pl-page .pl-links .pl-word, .pl-sub .pl-word) { display: inline-flex; align-items: center; min-height: 48px; padding: 3px 30px 0 16px; font: 900 21px/1.1 var(--pl-font); }
.pl.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-nav a { --a: 22px; min-width: 148px; min-height: 50px; padding: 3px 38px 0 18px; font-size: 27px; line-height: 1; }
.pl.ui.pl-btn-signs.pl-btn-signs .pl-nav { flex-direction: column; align-items: stretch; gap: 5px; top: calc(env(safe-area-inset-top) + 12px); left: auto; right: 12px; }
.pl.ui.pl-btn-signs .pl-nav::before { display: none; }
.pl.ui.pl-btn-signs.pl-btn-signs.pl-small .pl-me { left: 12px; top: calc(env(safe-area-inset-top) + 12px); max-width: 55cqi; }
.pl.ui.pl-btn-signs.pl-btn-signs.pl-small .pl-me h1 { display: block; box-sizing: border-box; min-height: 44px; padding: 11px 16px 11px; font-size: 19px; font-weight: 900; line-height: 1.12; color: #111; background: #fff; border-radius: 4px; text-shadow: none; box-shadow: inset 0 0 0 2px #fff, inset 0 0 0 5px #111; }
.pl.ui.pl-btn-signs.pl-small .pl-me::before { display: none; }
${arrowPlate(`.pl.pl-btn-signs.pl-btn-signs .pl-play`)}
.pl.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-play { --face: #ffd618; --said: #111; --edge: #111; --a: 44px; display: flex; align-items: center; justify-content: center; min-height: 92px; width: 100%; padding: 8px 44px 0 20px; font: 900 calc(54px * var(--pl-size))/1 var(--pl-font); }
.pl.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-several .pl-play { --a: 26px; width: auto; min-height: 62px; font-size: calc(20px * var(--pl-size)); padding: 8px 32px 6px 14px; }
.pl.pl-btn-signs.pl-btn-signs :is(.pl-shut, .pl-close) { isolation: isolate; display: inline-flex; align-items: center; justify-content: center; width: 76px; height: 76px; min-height: 76px; padding: 3px 0 0; border: 0; color: #fff; background: #fff; font: 900 22px/1 var(--pl-font); text-shadow: none; text-decoration: none; letter-spacing: normal; clip-path: polygon(29.3% 0, 70.7% 0, 100% 29.3%, 100% 70.7%, 70.7% 100%, 29.3% 100%, 0 70.7%, 0 29.3%); outline-offset: -8px; }
.pl.pl-btn-signs.pl-btn-signs .pl-shut { position: relative; }
.pl.pl-btn-signs.pl-btn-signs :is(.pl-shut, .pl-close)::before { content: ''; position: absolute; inset: 4px; z-index: -1; background: #cc160f; clip-path: polygon(29.3% 0, 70.7% 0, 100% 29.3%, 100% 70.7%, 70.7% 100%, 29.3% 100%, 0 70.7%, 0 29.3%); }
.pl.pl-btn-signs.pl-btn-signs :is(.pl-shut, .pl-close):hover { transform: rotate(-7deg) scale(1.07); }
.pl.pl-btn-signs.pl-btn-signs .pl-step { width: 64px; height: 50px; min-height: 50px; justify-content: center; border-radius: 4px; background: #cc160f; color: #fff; text-shadow: none; text-decoration: none; box-shadow: inset 0 0 0 2px #fff; }
.pl.ui.pl-btn-signs .pl-bar .pl-shut { order: 2; margin-left: auto; }
.pl.pl-btn-signs.pl-btn-signs .pl-bar .pl-step { font-size: 0; }
.pl.pl-btn-signs.pl-btn-signs .pl-bar .pl-step::after { content: '\\00ab'; font: 900 46px/0.8 var(--pl-font); }
.pl.pl-btn-signs.pl-btn-signs .pl-bar .pl-step[data-dir="1"]::after { content: '\\00bb'; }
${PILL} { display: flex; flex-direction: column; align-items: flex-start; justify-content: center; width: max-content; min-width: 290px; max-width: calc(100% - 24px); min-height: 88px; padding: 10px 58px 8px 80px; left: 50% !important; right: auto !important; bottom: calc(env(safe-area-inset-bottom) + 51px) !important; text-align: left !important; text-shadow: none; color: #fff; background: #0f4bab; clip-path: polygon(0 0, calc(100% - 40px) 0, 100% 50%, calc(100% - 40px) 100%, 0 100%); box-shadow: inset 4px 4px 0 #fff, inset 0 -4px 0 #fff; pointer-events: auto; transform: translateX(-50%); transition: transform 0.45s cubic-bezier(0.2, 1.7, 0.4, 1), opacity 0.2s, visibility 0.2s; }
${PILL}:not(.on) { opacity: 0; visibility: hidden; pointer-events: none; transform: translateX(-50%) translateY(160%) scale(0.6); }
${PILL}::before { display: none; }
${PILL}::after { content: ''; position: absolute; left: 20px; top: 50%; width: 44px; height: 44px; margin-top: -22px; background: #fff; clip-path: polygon(30% 11%, 89% 11%, 89% 70%, 70% 51%, 30% 93%, 7% 70%, 49% 30%); }
${PILL} .pl-go { order: -1; margin: 0; min-height: 0; font: 900 31px/1.15 var(--pl-font); color: #fff; text-decoration: none; text-shadow: none; visibility: inherit; }
${PILL} .pl-go::after { content: ''; position: absolute; inset: 0; }
${PILL} h2 { font-size: 18px; line-height: 1.15; max-width: 56cqi; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
${PILL} h2 a { text-decoration: none; visibility: inherit; transition: none; }
${PILL} h2 a::after { content: none; }
${PILL} .pl-ch { opacity: 1; filter: none; transform: none; transition: none; }
${PILL} p { display: none; }
.pl.ui.pl-btn-signs.pl-btn-signs .pl-hint { left: 50%; right: auto; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 16px); font-style: normal; font-size: 17px; line-height: 25px; white-space: nowrap; opacity: 1; text-shadow: 0 0 3px #0b0722, 0 0 6px #0b0722, 0 1px 2px #000; }
.pl.ui.pl-btn-signs.pl-btn-signs .pl-hint.pl-gone, .pl.ui.pl-btn-signs.pl-btn-signs.pl-open .pl-hint { opacity: 0; }
${SIGN_WIDE} {
  ${PILL} { left: auto !important; right: 22px !important; transform: none; }
  ${PILL}:not(.on) { transform: translateY(160%) scale(0.6); }
  .pl.ui.pl-btn-signs.pl-btn-signs .pl-hint { left: auto; right: 22px; transform: none; }
}
@container (min-width: 1240px) and (min-aspect-ratio: 1/1) {
  .pl.ui.pl-btn-signs.pl-open.pl-open:not(.pl-open-work) .pl-nav { display: flex; right: 12px; max-width: none; }
}
@container (min-width: 1560px) and (min-aspect-ratio: 1/1) { .pl.ui.pl-btn-signs.pl-small.pl-open:not(.pl-open-work) .pl-me { visibility: visible; } }
.pl.ui.pl-btn-signs.pl-open:not(.pl-open-work) .pl-sheet { overflow: hidden; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
.pl.ui.pl-btn-signs.pl-open:not(.pl-open-work) .pl-sheet::before { display: none; }
.pl.ui.pl-btn-signs.pl-open:not(.pl-open-work) .pl-nav { display: none; }
${BOARD} { box-sizing: border-box; position: absolute; inset: 20px max(20px, calc(50% - 472px)); width: auto; max-width: none; min-height: 0; margin: 0; padding: 0 16px 20px; overflow: auto; overscroll-behavior: contain; color: #fff; --pl-ink: #fff; text-shadow: none; background: #0f4bab; ${FRAME} }
${BOARD}.pl-sub { inset-inline: max(20px, calc(50% - 312px)); }
.pl.ui.pl-btn-signs .pl-index > h2.pl-unseen { ${HEAD} }
.pl.ui.pl-btn-signs .pl-sub.pl-on[data-title]::before { content: attr(data-title); ${HEAD} }
.pl.ui.pl-btn-signs.pl-open:not(.pl-open-work) .pl-close { top: calc(env(safe-area-inset-top) + 35px); right: calc(max(20px, 50% - 312px) + 19px); }
.pl.ui.pl-btn-signs.pl-btn-signs.pl-open:has(.pl-index.pl-on) .pl-close { right: calc(max(20px, 50% - 472px) + 19px); }
.pl.pl-btn-signs.pl-ix-exits .pl-wall li { filter: drop-shadow(2px 0 0 #fff); }
.pl.ui.pl-btn-signs .pl-about .pl-both { display: block; }
.pl.ui.pl-btn-signs .pl-about .pl-pic { float: right; width: 40%; max-width: none; margin: -6px -6px 8px 10px; }
.pl.ui.pl-btn-signs .pl-about .pl-pic img { max-width: none; }
.pl.ui.pl-btn-signs .pl-about h2 { font-size: 32px; line-height: 1.1; }
.pl.ui.pl-btn-signs .pl-about p { font-size: 17px; line-height: 1.45; margin-top: 10px; }
.pl.ui.pl-btn-signs.pl-btn-signs .pl-about .pl-ask { clear: both; margin-top: 20px; font: 900 24px/1.25 var(--pl-font); }
.pl.ui.pl-btn-signs .pl-chips { display: block; margin-top: 12px !important; }
.pl.ui.pl-btn-signs .pl-chips li { display: inline; padding: 0; border: 0; font-family: PageBody, var(--pl-font); font-size: 17px; }
.pl.ui.pl-btn-signs .pl-chips li:not(:last-child)::after { content: ', '; }
.pl.ui.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-sub.pl-about .pl-copy { display: none; }
.pl.ui.pl-btn-signs .pl-about .pl-social { gap: 8px 14px; }
.pl.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-sub.pl-about .pl-social .pl-word { --a: 18px; }
.pl.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-sub.pl-about .pl-mail .pl-mailto { --face: #ffd618; --said: #111; --edge: #111; --a: 26px; display: flex; align-items: center; justify-content: center; width: 100%; min-height: 62px; padding: 8px 32px 6px 14px; font-size: 20px; }
${PANEL} { inset: 26px 26px 26px auto; padding: 0; background: #0f4bab; ${FRAME} transform: translateX(calc(100% + 60px)); }
.pl.ui.pl-btn-signs.pl-beside.pl-panel.pl-btn-signs.pl-open .pl-sheet { transform: none; }
.pl.ui.pl-btn-signs.pl-beside.pl-panel .pl-page.pl-work { padding: 0 16px 20px; }
.pl.ui.pl-btn-signs .pl-bar { align-items: center; gap: 10px; margin: 0 -16px 14px; padding: 8px 10px 8px 14px; background: #0f4bab; border-bottom: 3px solid #fff; }
.pl.ui.pl-btn-signs.pl-beside .pl-page.pl-work h2 { font-size: calc(32px * var(--pl-size)); line-height: 1.1; }
.pl.ui.pl-btn-signs .pl-work p { font-size: 16px; line-height: 1.45; }
.pl.ui.pl-btn-signs .pl-work .pl-by { font-size: 18px; margin-top: 4px; }
.pl.ui.pl-btn-signs .pl-work .pl-video { margin-top: 14px; }
.pl.ui.pl-btn-signs .pl-thumbs { grid-template-columns: repeat(3, 1fr); gap: 8px; margin-top: 14px; }
.pl.ui.pl-btn-signs .pl-thumb { aspect-ratio: 16 / 10; border: 0; border-radius: 3px; background: #0a2f70; box-shadow: 0 0 0 2px #ffffff55; }
.pl.ui.pl-btn-signs .pl-thumb[aria-pressed="true"] { outline: 0; box-shadow: 0 0 0 4px #ffd618; }
${SIGN_PHONE} {
  .pl.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-sub.pl-about .pl-mail .pl-mailto { font-size: 17px; }
  .pl.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-nav a { min-width: 122px; min-height: 46px; padding: 3px 34px 0 15px; font-size: 22px; }
  .pl.ui.pl-btn-signs.pl-btn-signs.pl-small .pl-me h1 { width: min-content; min-width: 7.6em; }
  ${PILL} { min-width: 260px; min-height: 82px; }
  ${PILL} .pl-go { font-size: 27px; }
  .pl.pl-btn-signs.pl-btn-signs :is(.pl-shut, .pl-close) { width: 64px; height: 64px; min-height: 64px; font-size: 19px; }
  .pl.ui.pl-btn-signs .pl-index > h2.pl-unseen, .pl.ui.pl-btn-signs .pl-sub.pl-on[data-title]::before { min-height: 64px; line-height: 64px; }
  .pl.pl-btn-signs.pl-btn-signs.pl-btn-signs .pl-play { min-height: 72px; padding-top: 4px; font-size: calc(42px * var(--pl-size)); }
  .pl.ui.pl-btn-signs.pl-beside .pl-page.pl-work h2 { font-size: calc(27px * var(--pl-size)); }
  ${PANEL} { inset: auto 16px calc(16px + env(safe-area-inset-bottom)) 16px; width: auto; height: calc(54cqh - 24px); transform: translateY(calc(100% + 60px)); }
  .pl.ui.pl-btn-signs.pl-beside.pl-panel.pl-open .pl-nav { display: flex !important; flex-direction: row; gap: 12px; right: 18px; }
  .pl.pl-btn-signs.pl-btn-signs.pl-btn-signs.pl-open-work .pl-nav a { min-width: 0; }
}
`;

const FALLING = `.pl.pl-btn-falling.pl-btn-falling ${KEY} { --r: -4deg; display: inline-flex; align-items: center; justify-content: center; min-height: 48px; min-width: 48px; padding: 0 5px; background: none; border: 0; border-radius: 6px; font: 400 28px/1 var(--pl-font); font-weight: 900; text-decoration: none; letter-spacing: normal; color: #ffd21a; -webkit-text-stroke: 0.14em #5c0903; paint-order: stroke fill; text-shadow: 0.035em 0.045em 0 #c01c0d, 0.07em 0.09em 0 #c01c0d, 0.105em 0.135em 0 #c01c0d, 0.14em 0.18em 0 #c01c0d, 0.17em 0.24em 0.2em rgb(3 24 40 / 0.55); transform: rotate(var(--r)); transition: transform 0.22s cubic-bezier(0.3, 2, 0.5, 1), text-shadow 0.15s; }
.pl.pl-btn-falling.pl-btn-falling .pl-nav a { color: #fff; }
.pl.pl-btn-falling.pl-btn-falling .pl-nav a:nth-of-type(even) { --r: 5deg; }
.pl.pl-btn-falling.pl-btn-falling ${KEY}:is(:hover, :focus-visible) { transform: translateY(6px) rotate(calc(var(--r) * -2.2)); text-decoration: none; }
.pl.pl-btn-falling.pl-btn-falling ${KEY}:active { transform: translate(0.09em, calc(6px + 0.12em)) rotate(var(--r)); text-shadow: 0.01em 0.015em 0 #c01c0d, 0.02em 0.03em 0 #c01c0d; transition-duration: 0.12s; }
.pl.pl-btn-falling.pl-btn-falling ${BIG} { font-size: calc(48px * var(--pl-size)); min-height: 64px; }
.pl.pl-btn-falling .pl-nav::before { display: none; }
.pl.ui.pl-btn-falling .pl-nav { gap: 18px; padding-right: 4px; }
@container (max-width: 700px) { .pl.pl-btn-falling.pl-btn-falling .pl-nav a { font-size: 23px; }  }
.pl.pl.ui.pl-btn-falling.pl-btn-falling .pl-me h1 { font: 400 22px/1.12 var(--pl-font); letter-spacing: normal; text-transform: none; color: #ffd21a; -webkit-text-stroke: 0.14em #5c0903; paint-order: stroke fill; text-shadow: 0.05em 0.07em 0 #c01c0d, 0.1em 0.14em 0 #c01c0d; white-space: nowrap; }
.pl.pl.ui.pl-btn-falling.pl-btn-falling .pl-me h1 span { display: inline; font: inherit; padding: 0; letter-spacing: inherit; text-transform: none; }
.pl.ui.pl-btn-falling .pl-me { transition: opacity 0.3s, visibility 0.3s; }
.pl.ui.pl-btn-falling.pl-begin:not(.pl-open) .pl-me { opacity: 0; visibility: hidden; }
@container (max-width: 700px) { .pl.pl.ui.pl-btn-falling.pl-btn-falling .pl-me h1 { font-size: 18px; white-space: normal; width: min-content; min-width: 7.6em; } }
.pl.ui.pl-btn-falling .pl-cap::before { display: none; }
.pl.pl.ui.pl-btn-falling.pl-btn-falling.pl-btn-falling:not(.pl-open) .pl-nav { flex-wrap: nowrap; max-width: none; }
.pl.pl.ui.pl-btn-falling.pl-btn-falling .pl-hint { left: 50%; right: auto; transform: translateX(-50%); text-align: center; white-space: nowrap; bottom: calc(84px + env(safe-area-inset-bottom)); font-style: normal; font-weight: 700; }
.pl.pl.ui.pl-btn-falling.pl-btn-falling.pl-btn-falling .pl-hint { color: #fff; font: 700 15px/1.3 var(--pl-body, system-ui, sans-serif); text-shadow: 0 0 2px #0a2a45, 0 0 8px #0a2a45, 0 0 14px #0a2a45, 0 1px 3px #0a2a45; -webkit-text-stroke: 0; }
.pl.pl.ui.pl-btn-falling.pl-btn-falling .pl-cap h2 { font-family: var(--pl-font); font-size: calc(clamp(32px, 6cqi, 84px) * var(--pl-size)); line-height: 1; font-weight: 900; color: #ffd21a; -webkit-text-stroke: 0.09em #06212f; paint-order: stroke fill; text-shadow: 0 0.03em 0 #b3180d, 0 0.06em 0 #b3180d, 0 0.09em 0 #b3180d, 0 0.12em 0 #b3180d, 0 0.2em 0.25em rgb(0 0 0 / 0.45); }
.pl.pl.ui.pl-btn-falling.pl-btn-falling .pl-cap p { font-size: 17px; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 1; overflow: hidden; color: #fff; font-weight: 700; text-shadow: 0 0 2px #06212f, 0 0 6px #06212f, 0 0 12px #06212f; }
`;

const L = '.pl.ui.pl-btn-falling.pl-btn-falling';
/** The card of an open project, and of a page about someone, at the side of the picture. */
const FALL_CARD = `${L}.pl-beside.pl-panel.pl-btn-falling .pl-sheet`;
const FALL_SUB = `${L}.pl-open:not(.pl-open-work) .pl-sheet .pl-page.pl-sub.pl-on:not(.pl-poster)`;
const EXTRUDED = 'color: #ffd21a; text-shadow: 0.03em 0.03em 0 #b3180d, 0.06em 0.06em 0 #b3180d;';
const FALL_PAGES = `${L}${L.replace('.pl.ui', '')} .pl-cap h2 a { display: block; border-bottom: 0; text-decoration: none; }
${L}${L.replace('.pl.ui', '')} .pl-cap h2::after { content: none; }
${L}${L.replace('.pl.ui', '')} .pl-cap p { font: 700 17px/1.3 PageBody, system-ui, sans-serif; -webkit-line-clamp: 2; }
${L} .pl-cap p small { display: none; }
${L}${L.replace('.pl.ui', '')} .pl-nav a { color: #fff; }
${L}${L.replace('.pl.ui', '')} .pl-me h1.pl-namelink { color: #fff; }
${L} .pl-me::before { display: none; }
${L}${L.replace('.pl.ui', '')} .pl-nav a:nth-of-type(even) { --r: 5deg; }
@container (max-width: 700px) { ${L}${L.replace('.pl.ui', '')} .pl-nav a { font-size: 23px; } }
${L}.pl-open .pl-me { visibility: visible; opacity: 1; z-index: 8; }
${L}.pl-open.pl-open .pl-nav, ${L}.pl-beside.pl-panel.pl-open.pl-open .pl-nav { display: flex !important; flex-wrap: nowrap; left: auto; right: 12px; max-width: none; }
${L} .pl-page { text-shadow: none; }
${L} .pl-page p { max-width: 62ch; }
${FALL_CARD} { inset: 74px 2.5cqi 2.5cqh auto; width: min(38cqi, 560px); max-width: none; height: auto; border-radius: 28px; box-shadow: 0 10px 0 #ffd21a, 0 30px 60px rgb(0 0 0 / 0.35); transform: translateX(120%) rotate(6deg); }
${L}.pl-beside.pl-panel.pl-open.pl-btn-falling .pl-sheet { transform: none; transition: transform 0.6s cubic-bezier(0.2, 1.25, 0.3, 1); }
${L}.pl-beside .pl-page.pl-work.pl-on { box-sizing: border-box; display: flex; flex-direction: column; align-items: flex-start; padding: 28px 30px 40px; }
${L} .pl-bar { display: contents; }
${L} .pl-bar .pl-shut { --r: 7deg; order: -4; position: sticky; top: 14px; z-index: 2; align-self: flex-end; margin: -12px -8px -36px 0; font-size: 26px; }
${L}.pl-beside .pl-page.pl-work > h2 { order: -3; }
${L}.pl-beside .pl-page.pl-work > .pl-by { order: -2; }
${L}.pl-beside .pl-page.pl-work > .pl-kind { order: -1; }
${L} .pl-bar > span { order: 3; display: flex; gap: 24px; margin-top: 18px; }
${L}.pl-beside .pl-page.pl-work h2 { font-family: var(--pl-font); font-weight: 400; font-size: clamp(30px, 3.6cqi, 56px); line-height: 1.02; margin: 0 90px 12px 0; ${EXTRUDED} }
${L}.pl-beside .pl-work p:not(.pl-video):not(.pl-links) { font-size: 16px; line-height: 1.5; margin: 0 0 14px; }
${L}.pl-beside .pl-work p.pl-by, ${L}.pl-beside .pl-work p.pl-kind { font-size: 18px; font-weight: 700; }
${L}.pl-beside .pl-work p.pl-by:has(~ .pl-kind) { margin: 0; }
${L}.pl-beside .pl-work p.pl-more { font-size: 17px; font-weight: 400; }
${L}.pl-beside .pl-work p.pl-aside { font-size: 18px; font-weight: 700; color: var(--pl-accent); }
${L} .pl-work .pl-video { margin: 0 0 24px; }
${L} .pl-work .pl-video .pl-play { font-size: 68px; }
${L} .pl-work .pl-several { gap: 4px 30px; }
${L} .pl-work .pl-several .pl-play { font-size: 34px; }
${L} .pl-work .pl-links { display: flex; flex-wrap: wrap; gap: 14px 30px; margin: 0 0 24px; }
${L} .pl-page .pl-links .pl-word { font-size: 30px; }
${L}.pl-beside .pl-work .pl-thumbs { order: 2; display: block; width: 100%; margin: 0; }
${L}.pl-beside .pl-work .pl-thumb { display: block; box-sizing: border-box; width: 100%; height: auto; aspect-ratio: auto; margin: 0 0 12px; border: 4px solid #fff5dc; border-radius: 6px; background: #0004; overflow: hidden; }
${L}.pl-beside .pl-work .pl-thumb.pl-tall { display: inline-block; width: calc(50% - 6px); margin-right: 6px; vertical-align: top; }
${L}.pl-beside .pl-work .pl-thumb img { display: block; width: 100%; height: auto; min-height: 90px; }
${L}.pl-beside .pl-work .pl-thumb[aria-pressed="true"] { outline: 0; border-color: #ffd21a; }
${L}.pl-open:not(.pl-open-work) .pl-sheet { overflow: hidden; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; }
${L}.pl-open:not(.pl-open-work) .pl-sheet::before { display: none; }
${FALL_SUB} { box-sizing: border-box; position: absolute; inset: 74px 2.5cqi calc(2.5cqh + 10px) auto; width: min(38cqi, 560px); max-width: none; min-height: 0; margin: 0; padding: 28px 30px 40px; overflow: auto; overscroll-behavior: contain; color: #fff5dc; background: #0b4766; border-radius: 28px; box-shadow: 0 10px 0 #ffd21a, 0 30px 60px rgb(0 0 0 / 0.35); animation: pl-swing 0.6s cubic-bezier(0.2, 1.25, 0.3, 1); }
@keyframes pl-swing { from { transform: translateX(120%) rotate(6deg); } }
${L} .pl-sub.pl-on[data-title]::before { content: attr(data-title); display: block; margin: 0 60px 12px 0; font: 400 clamp(30px, 3.6cqi, 56px)/1.02 var(--pl-font); ${EXTRUDED} }
${L}.pl-open:not(.pl-open-work) .pl-close { --r: 7deg; top: 90px; right: calc(2.5cqi + 22px); font-size: 26px; }
${L} .pl-about .pl-both { display: block; }
${L} .pl-about .pl-pic { width: 60%; max-width: 280px; margin: 0 auto 18px; }
${L} .pl-about .pl-pic img { max-width: none; filter: drop-shadow(8px 8px 0 #b3180d); }
${L} .pl-sub h2 { font: 700 18px/1.5 PageBody, system-ui, sans-serif; }
${L} .pl-sub p { font-size: 16px; line-height: 1.5; margin: 0 0 14px; }
${L} .pl-about .pl-said > h2:first-child + p:not(.pl-ask) { font-size: 18px; font-weight: 700; }
${L} .pl-chips { display: block; margin: 0 0 14px !important; }
${L} .pl-chips li { display: inline; padding: 0; border: 0; font: 400 16px/1.5 PageBody, system-ui, sans-serif; }
${L} .pl-chips li:not(:last-child)::after { content: ', '; }
${L} .pl-sub.pl-about p.pl-ask { font-size: 16px; font-weight: 700; line-height: 1.5; margin: 0; }
${L} .pl-sub.pl-about .pl-mail { margin: 0; }
${L}${L.replace('.pl.ui', '')} .pl-sub.pl-about .pl-mail .pl-mailto { display: block; min-height: 0; padding: 10px 0; font: 400 clamp(17px, 2cqi, 24px)/1.3 var(--pl-font); text-decoration: underline; -webkit-text-stroke: 0; text-shadow: none; transform: none; color: #ffd21a; }
${L} .pl-sub.pl-about .pl-mail .pl-copy { display: none; }
${L} .pl-sub.pl-about .pl-social { gap: 14px 30px; margin: 10px 0 0; padding-left: 4px; }
${L} .pl-sub.pl-about .pl-social .pl-word { font-size: 30px; }
${L} :is(.pl-links, .pl-social) .pl-word:nth-child(even) { --r: 5deg; }
${L}.pl-open:not(.pl-open-work):has(.pl-index.pl-on) .pl-sheet { overflow: auto; background: #0d5c88; -webkit-backdrop-filter: none; backdrop-filter: none; animation: pl-rise 0.65s cubic-bezier(0.25, 1.15, 0.35, 1); }
@keyframes pl-rise { from { transform: translateY(104%); } }
${L}.pl-ix .pl-index { max-width: none; padding: 74px max(14px, 4cqi) 60px; }
${L} .pl-index > h2.pl-unseen { position: static; width: auto; height: auto; overflow: visible; clip-path: none; margin: 6px 0 22px; font: 400 clamp(40px, 8cqi, 110px)/1 var(--pl-font); color: #ffd21a; text-shadow: 0.04em 0.04em 0 #b3180d, 0.07em 0.07em 0 #b3180d; }
${L}.pl-ix-boards a.pl-tile { color: #fff5dc; }
${L}.pl-ix-boards a.pl-tile:is(:hover, :focus-visible) { background: #b3180d; }
${L}.pl-ix-boards .pl-name span { font-family: PageBody, system-ui, sans-serif; font-weight: 400; }
${L}.pl-ix-boards .pl-name b { color: #ffd21a; }
${PHONE} {
  ${FALL_CARD} { inset: 42cqh 0 0 0; width: auto; height: auto; border-radius: 26px 26px 0 0; box-shadow: 0 -8px 0 #ffd21a; transform: translateY(115%); }
  ${L}.pl-beside .pl-page.pl-work.pl-on { padding: 20px 20px calc(40px + env(safe-area-inset-bottom)); }
  ${L}.pl-beside .pl-page.pl-work h2 { font-size: clamp(28px, 8.6cqi, 48px); margin-right: 104px; }
  ${L} .pl-bar .pl-shut { font-size: 22px; }
  ${L} .pl-work .pl-video .pl-play { font-size: 50px; }
  ${L} .pl-work .pl-several .pl-play { font-size: 28px; }
  ${L} .pl-page .pl-links .pl-word, ${L} .pl-sub.pl-about .pl-social .pl-word { font-size: 24px; }
  ${FALL_SUB} { inset: 66px 0 0 0; width: auto; padding: 20px 20px calc(40px + env(safe-area-inset-bottom)); border-radius: 26px 26px 0 0; box-shadow: 0 -8px 0 #ffd21a; animation-name: pl-rise; }
  ${L} .pl-sub.pl-on[data-title]::before { font-size: clamp(28px, 8.6cqi, 48px); margin-right: 104px; }
  ${L}.pl-open:not(.pl-open-work) .pl-close { top: 82px; right: 14px; font-size: 22px; }
}
`;

/** Words with two faces: italic on a thin rule, turning round to come back upright and bold. */
const FACES = `.pl.pl-btn-faces.pl-light { --pl-fog: 217 213 205; }
.pl-two { position: relative; display: inline-block; perspective: 500px; line-height: 1.2; }
.pl-two > span { display: inline-block; font-style: italic; font-weight: 500; border-bottom: 1px solid currentColor; transition: transform 0.12s ease-out 0.12s; }
.pl-two::after { content: attr(data-t); position: absolute; left: 50%; top: 0; translate: -50% 0; white-space: nowrap; font-style: normal; font-weight: 800; letter-spacing: -0.02em; border-bottom: 1px solid currentColor; transform: rotateY(90deg); visibility: hidden; transition: transform 0.12s ease-in, visibility 0s 0.12s; }
.pl.pl-btn-faces.pl-btn-faces ${KEY} { text-decoration: none; letter-spacing: normal; }
.pl.pl-btn-faces :is(a, button):is(:hover, :focus-visible) .pl-two > span { transform: rotateY(90deg); visibility: hidden; transition: transform 0.12s ease-in, visibility 0s 0.12s; }
.pl.pl-btn-faces :is(a, button):is(:hover, :focus-visible) .pl-two::after { transform: none; visibility: visible; transition: transform 0.12s ease-out 0.12s, visibility 0s 0.12s; }
.pl.pl-btn-faces :is(a, button):active .pl-two { color: var(--pl-accent); scale: 0.86 1; }
.pl.pl-btn-faces.pl-btn-faces .pl-nav a { font-size: 31px; min-width: 48px; padding: 0 12px; }
.pl.pl-btn-faces.pl-btn-faces ${BIG} { font-size: calc(54px * var(--pl-size)); min-height: 56px; }
.pl.pl-btn-faces .pl-nav::before { display: none; }
@container (max-width: 700px) { .pl.ui.pl-btn-faces.pl-btn-faces.pl-btn-faces .pl-nav { left: auto; right: 0; top: env(safe-area-inset-top); width: auto; max-width: none; justify-content: flex-end; } .pl.pl-btn-faces.pl-btn-faces .pl-nav a { font-size: 22px; padding: 0 7px; } .pl.pl-btn-faces.pl-btn-faces ${BIG} { font-size: calc(42px * var(--pl-size)); } }
.pl.pl-btn-faces.pl-btn-faces .pl-page h2 { font-family: PageName, var(--pl-font); font-style: normal; font-weight: 800; }
.pl.ui.pl-btn-faces.pl-btn-faces.pl-open .pl-close { top: calc(env(safe-area-inset-top) + 10px); left: max(10px, 2.6cqi); right: auto; font-size: 32px; font-style: italic; }
.pl.ui.pl-btn-faces.pl-ix-rows .pl-index.pl-on { display: flex; flex-direction: column; }
.pl.ui.pl-btn-faces.pl-ix-rows .pl-index > h2.pl-unseen { position: static; width: auto; height: auto; clip-path: none; margin: 0 0 8px; font-size: clamp(44px, 5.6cqi, 88px); }
.pl.ui.pl-btn-faces.pl-ix-rows .pl-index .pl-after { display: contents; }
.pl.ui.pl-btn-faces.pl-ix-rows .pl-index .pl-quiet { order: -1; margin: 0 0 8px; }
.pl.ui.pl-btn-faces.pl-ix-rows .pl-index > h2.pl-unseen { order: -2; }
.pl.ui.pl-btn-faces.pl-btn-faces.pl-keep .pl-thumbs { display: flex; flex-direction: column; align-items: flex-start; gap: 14px; }
.pl.ui.pl-btn-faces.pl-btn-faces .pl-thumb { width: 74%; height: auto; aspect-ratio: auto; border: 0; padding: 0; transition: width 0.5s cubic-bezier(0.2, 1.5, 0.4, 1); }
.pl.ui.pl-btn-faces.pl-btn-faces .pl-thumb img { display: block; width: 100%; height: auto; }
.pl.ui.pl-btn-faces.pl-btn-faces .pl-thumb[aria-pressed="true"] { width: 100%; outline-offset: 0; }
@container (max-width: 700px) {
  .pl.ui.pl-btn-faces.pl-btn-faces.pl-btn-faces:not(.pl-open) .pl-nav { flex-wrap: nowrap; max-width: none; right: 2px; gap: 0 4px; }
  .pl.ui.pl-btn-faces.pl-btn-faces.pl-btn-faces.pl-open .pl-nav { display: none; }
  .pl.ui.pl-btn-faces.pl-btn-faces .pl-cap h2 { font-style: italic; font-weight: 500; font-size: 29px; line-height: 1.1; }
  .pl.ui.pl-btn-faces.pl-btn-faces .pl-cap p { font-style: italic; font-weight: 500; font-size: 15px; line-height: 1.3; }
  .pl.ui.pl-btn-faces.pl-btn-faces .pl-cap:not(:has(a[href="#about"])) p small { display: none; }
  .pl.ui.pl-btn-faces.pl-btn-faces.pl-btn-faces.pl-small .pl-me h1 { font-size: 14px; }
}
`;

/** A pale room of two walls and a floor, in any colour of the page: shades only. */
const ROOM = `url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 100 100' preserveAspectRatio='none'%3E%3Cdefs%3E%3ClinearGradient id='a'%3E%3Cstop stop-color='%2346403a' stop-opacity='.13'/%3E%3Cstop offset='1' stop-color='%2346403a' stop-opacity='.035'/%3E%3C/linearGradient%3E%3ClinearGradient id='b' x1='1' x2='0'%3E%3Cstop stop-color='%2346403a' stop-opacity='.13'/%3E%3Cstop offset='1' stop-color='%2346403a' stop-opacity='.035'/%3E%3C/linearGradient%3E%3C/defs%3E%3Cpath fill='url(%23a)' d='M0 0h31v73L0 88z'/%3E%3Cpath fill='url(%23b)' d='M100 0H69v73l31 15z'/%3E%3C/svg%3E") 0 0 / 100% 100% no-repeat, radial-gradient(60% 42% at 50% 38%, rgb(255 255 255 / 0.55), rgb(255 255 255 / 0)), linear-gradient(rgb(70 60 48 / 0.03), rgb(255 255 255 / 0.12) 62%, rgb(70 60 48 / 0.1) 73%, rgb(70 60 48 / 0.01) 86%, rgb(255 255 255 / 0.1)), rgb(var(--pl-fog))`;
const PLAIN_BODY = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
const F = '.pl.ui.pl-btn-faces.pl-btn-faces';
/** The pages of the look with two faces: large upright names, italic lines, ruled lists and a ruled form. */
const FACE_PAGES = `.pl.pl-btn-faces.pl-light { --pl-ink: #161412; --pl-soft: #47423c; --pl-halo: 217 213 205; }
.pl.pl-btn-faces.pl-dark { --pl-soft: color-mix(in srgb, var(--pl-ink) 74%, transparent); }
${F} .pl-page, ${F} .pl-page .pl-word { text-shadow: none; }
${F} .pl-page:is(.pl-sub, .pl-index).pl-on { box-sizing: border-box; width: calc(max(24px, 4cqi) + min(40cqi, 540px)); max-width: none; margin: 0; padding: 84px 0 40px max(24px, 4cqi); background: none; }
${F}.pl-ix-rows .pl-index.pl-on { width: calc(max(24px, 4cqi) + min(43cqi, 640px)); }
${F}.pl-keep.pl-open .pl-sheet { background: none; }
${F} .pl-page { --pl-size: 1; }
${F} .pl-onwork .pl-more { color: var(--pl-soft); opacity: 1; }
${F} .pl-onwork .pl-play { font-size: 86px; line-height: 1; }
${F} .pl-onwork .pl-several .pl-play { font-size: 42px; }
@container (min-width: 701px) { ${F}.pl-open .pl-nav { right: 14px; } }
${F}.pl-keep.pl-open:not(.pl-open-work) .pl-sheet::before { display: block; width: calc(max(24px, 4cqi) + min(43cqi, 640px)); height: 92px; margin-bottom: -92px; background: linear-gradient(rgb(var(--pl-fog)) 66%, rgb(var(--pl-fog) / 0)); }
${F}.pl-ix-rows .pl-page:is(.pl-sub, .pl-index) h2:not(h2 ~ h2) { font-size: clamp(44px, 5.6cqi, 88px); line-height: 0.95; letter-spacing: -0.02em; margin: 8px 0 16px; }
${F} .pl-sub h2 ~ h2 { font-size: 25px; line-height: 1.2; margin: 32px 0 10px; }
${F} .pl-sub p { font-size: 17px; line-height: 1.6; margin-top: 14px; }
${F} .pl-sub.pl-about p { font-size: 18px; line-height: 1.55; margin-top: 16px; }
${F} .pl-sub.pl-about .pl-said > h2:first-child + p:not(.pl-ask) { font: italic 500 25px/1.3 var(--pl-font); margin: 0; }
${F} .pl-sub.pl-about .pl-said > h2:first-child + p:not(.pl-ask) + p { font-size: 15px; line-height: 1.5; font-weight: 700; color: var(--pl-soft); margin: 6px 0 24px; }
${F} .pl-about .pl-chips { gap: 0 22px; margin: 22px 0 22px !important; }
${F} .pl-about .pl-chips li { padding: 0; border: 0; font: 800 28px/1.25 PageName, var(--pl-font); }
${F} .pl-sub.pl-about p.pl-ask { font: italic 500 30px/1.25 var(--pl-font); margin: 18px 0 0; }
${F} .pl-sub.pl-about p.pl-door { margin: 6px 0 20px; }
${F} .pl-sub.pl-about .pl-door .pl-word { font-size: 60px; line-height: 1.1; padding: 4px 0; }
${F} .pl-sub.pl-about .pl-social { gap: 0 22px; margin: 0 0 22px; }
${F} .pl-social .pl-word { padding: 0; font: 700 15px/1.5 ${PLAIN_BODY}; text-decoration: underline; text-underline-offset: 4px; }
${F} .pl-social .pl-two > span { font-style: normal; font-weight: 700; border: 0; text-decoration: underline; text-underline-offset: 4px; }
${F} .pl-social .pl-two::after, ${F} .pl-mailto .pl-two::after { display: none; }
${F} :is(.pl-social, .pl-mail) :is(.pl-word, .pl-mailto):is(:hover, :focus-visible) .pl-two > span:only-child { transform: none; visibility: visible; }
${F} .pl-page .pl-links:is(.pl-quiet, .pl-onlyphone) { gap: 0 28px; }
${F} .pl-page .pl-links:is(.pl-quiet, .pl-onlyphone) .pl-word { font-size: 27px; min-height: 48px; padding: 0; }
${F} .pl-sub.pl-about .pl-mail { gap: 0 24px; margin: 14px 0 28px; }
${F} .pl-mailto.pl-word { font: 800 clamp(27px, 2.5cqi, 40px)/1.2 PageName, var(--pl-font); padding: 0; white-space: nowrap; }
${F} .pl-mailto .pl-two > span { font: inherit; border-bottom-width: 2px; }
${F} .pl-copy.pl-word { font-size: 30px; padding: 0 4px; }
.pl.pl-btn-faces .pl-form { display: block; max-width: none; margin: 0 0 28px; padding-top: 22px; border-top: 2px solid; }
.pl.pl-btn-faces .pl-form fieldset { display: flex; flex-wrap: wrap; gap: 4px 26px; min-width: 0; margin: 0 0 22px; padding: 0; border: 0; }
.pl.pl-btn-faces .pl-form legend, .pl.pl-btn-faces .pl-form > label { display: block; margin: 0 0 18px; padding: 0; font: italic 500 21px/1.3 var(--pl-font); }
.pl.pl-btn-faces .pl-form legend { margin-bottom: 4px; }
.pl.pl-btn-faces .pl-form .pl-pick { position: relative; display: inline-flex; align-items: center; min-height: 48px; font: italic 500 30px/1.2 var(--pl-font); cursor: pointer; }
.pl.pl-btn-faces .pl-form .pl-pick input { position: absolute; inset: 0; width: 100%; height: 100%; margin: 0; opacity: 0; cursor: pointer; }
.pl.pl-btn-faces .pl-form .pl-pick span { border-bottom: 1px solid; }
.pl.pl-btn-faces .pl-form .pl-pick input:checked + span { font: 800 1em/1.2 PageName, var(--pl-font); letter-spacing: -0.02em; color: var(--pl-accent); border-bottom-width: 4px; }
.pl.pl-btn-faces .pl-form .pl-pick input:focus-visible + span { outline: 3px solid var(--pl-accent); outline-offset: 3px; }
.pl.pl-btn-faces .pl-form > label :is(input, textarea) { display: block; margin-top: 4px; padding: 8px 0; font: 18px/27px ${PLAIN_BODY}; background: none; border: 0; border-bottom: 2px solid; border-radius: 0; }
.pl.pl-btn-faces .pl-form > label textarea { resize: vertical; background: repeating-linear-gradient(transparent 0 26px, rgb(128 128 128 / 0.4) 26px 27px) 0 8px local; }
${F} .pl-form button.pl-word { font-size: 66px; line-height: 1.1; padding: 6px 0; }
${F} .pl-sub.pl-about .pl-note { font-size: 14px; line-height: 1.5; color: var(--pl-soft); margin: 0; }
${F}.pl-ix-rows .pl-index .pl-wall { max-width: none; margin: 8px 0 34px; border-top: 2px solid; }
${F}.pl-ix-rows a.pl-tile { min-height: 0; padding: 9px 0; }
${F} .pl-onwork p.pl-aside { font: italic 500 21px/1.35 var(--pl-font); color: var(--pl-accent); }
${F}.pl-ix-rows a.pl-tile:is(:hover, :focus-visible) { translate: none; }
${F}.pl-ix-rows a.pl-tile:is(:hover, :focus-visible) b { text-decoration: none; font: 800 25.5px/1.2 PageName, var(--pl-font); letter-spacing: -0.02em; }
${F}.pl-ix-rows .pl-cloud img { transition: transform 0.45s cubic-bezier(0.2, 1.8, 0.4, 1); }
${F}.pl-ix-rows a.pl-tile:hover .pl-cloud img { transform: scale(1.1) rotate(-2deg); }
${F}.pl-ix-rows .pl-cloud { overflow: visible; }
${F}.pl-ix-rows .pl-name b { font: italic 500 29px/1.05 var(--pl-font); }
${F}.pl-ix-rows .pl-name span { margin-top: 2px; font: 13px/1.35 ${PLAIN_BODY}; color: var(--pl-soft); }
@media (hover: hover) { ${F}.pl-keep.pl-open .pl-sheet:has(.pl-index.pl-on) { overflow-x: hidden; } }
@container (max-width: 700px) {
  ${F}.pl-ix-rows .pl-page:is(.pl-sub, .pl-index).pl-on { width: auto; min-height: 100%; margin: 0; padding: 64px 18px 24px; }
  ${F}.pl-keep.pl-open:not(.pl-open-work) .pl-sheet { background: ${ROOM}; }
  ${F}.pl-keep.pl-open:not(.pl-open-work) .pl-sheet::before { width: auto; height: 84px; margin-bottom: -84px; background: linear-gradient(rgb(var(--pl-fog)) 68%, rgb(var(--pl-fog) / 0)); }
  ${F}.pl-ix-rows .pl-page:is(.pl-sub, .pl-index) h2:not(h2 ~ h2) { font-size: 13.5cqi; }
  ${F}.pl-keep.pl-open .pl-sheet:has(.pl-about.pl-on:not(.pl-asks)) { inset: 44cqh 0 0 0; box-shadow: 0 -10px 20px -14px rgb(40 30 20 / 0.5); }
  ${F}.pl-keep.pl-open:not(.pl-open-work) .pl-sheet:has(.pl-about.pl-on:not(.pl-asks))::before { display: none; }
  ${F}.pl-ix-rows .pl-page.pl-about.pl-on:not(.pl-asks) { padding-top: 14px; }
  ${F}.pl-onpic.pl-open-work .pl-sheet { inset: 44cqh 0 0 0; -webkit-mask: none; mask: none; background: ${ROOM}; background-size: 100% 100cqh; background-position: 0 100%; box-shadow: 0 -10px 20px -14px rgb(40 30 20 / 0.5); }
  ${F}.pl-keep.pl-open .pl-sheet:has(.pl-about.pl-on:not(.pl-asks)) { background-size: 100% 100cqh; background-position: 0 100%; }
  ${F} .pl-onwork .pl-play { font-size: 52px; }
  ${F} .pl-onwork .pl-several .pl-play { font-size: 33px; }
  ${F}.pl-open .pl-close { left: 8px; padding: 0 12px; font-size: 27px; }
  ${F} .pl-mailto.pl-word { font-size: clamp(20px, 6.4cqi, 30px); }
  .pl.ui.pl-btn-faces.pl-btn-faces.pl-btn-faces.pl-small .pl-me h1 span { display: inline; padding: 0; }
  .pl.ui.pl-btn-faces.pl-btn-faces.pl-btn-faces.pl-small .pl-me h1 { width: min-content; min-width: 7.6em; font-size: 12px; line-height: 1.05; }
  ${F}.pl-less.pl-mid .pl-cap { left: 0 !important; right: 0 !important; bottom: 0 !important; max-width: none; width: auto; padding: 30px 14px max(8px, env(safe-area-inset-bottom)); background: linear-gradient(rgb(238 235 229 / 0), rgb(238 235 229 / 0.86) 45%, rgb(238 235 229 / 0.95)); }
  ${F}.pl-less.pl-mid .pl-cap p { display: none; }
  ${F}.pl-less:not(.pl-mid) .pl-cap { left: 14px !important; right: 14px !important; bottom: max(8px, env(safe-area-inset-bottom)) !important; }
  ${F}.pl-ix-rows a.pl-tile { gap: 12px; }
  ${F}.pl-ix-rows .pl-cloud { width: 88px; height: 58px; }
  ${F}.pl-ix-rows .pl-name b { font-size: 23px; }
}
`;

const STRIPES = 'repeating-linear-gradient(135deg, #2b0a22 0 4px, #fff 4px 8px)';
const TAGS = `.pl.pl-btn-tags.pl-btn-tags :is(.pl-nav a, .pl-go, .pl-play, .pl-close, .pl-shut, .pl-page .pl-links .pl-word, .pl-sub .pl-word) { position: relative; z-index: 0; display: inline-flex; align-items: center; justify-content: center; border: 0; background: none; font: 900 26px/1 var(--pl-font); text-decoration: none; letter-spacing: normal; text-shadow: none; color: #2b0a22; --paper: #fff3df; filter: drop-shadow(2px 4px 0 rgb(43 10 34 / 0.28)); transition: transform 0.22s cubic-bezier(0.3, 2.2, 0.5, 1); }
.pl.pl-btn-tags.pl-btn-tags :is(.pl-nav a, .pl-go, .pl-play, .pl-close, .pl-shut, .pl-page .pl-links .pl-word, .pl-sub .pl-word)::before { content: ''; position: absolute; inset: 0; z-index: -1; background: radial-gradient(circle at 15px 50%, #2b0a22 0 3.5px, #f6f4f8 4px 5px, #8b8792 6px, #dcd9e2 7px, #0000 7.6px), var(--paper); clip-path: polygon(16px 0, 100% 0, 100% 100%, 16px 100%, 0 calc(100% - 16px), 0 16px); }
.pl.pl-btn-tags.pl-btn-tags :is(.pl-go, .pl-play, .pl-page .pl-links .pl-word, .pl-sub .pl-word) { min-height: 58px; padding: 0 22px 4px 36px; margin-left: 30px; transform-origin: 15px 50%; transform: rotate(-3deg); --paper: #ffd60a; font-size: 32px; }
.pl.pl-btn-tags.pl-btn-tags :is(.pl-go, .pl-play, .pl-page .pl-links .pl-word, .pl-sub .pl-word)::after { content: ''; position: absolute; height: 5px; width: 34px; top: calc(50% - 2.5px); right: calc(100% - 15px); border-radius: 3px; background: ${STRIPES}; }
.pl.pl-btn-tags.pl-btn-tags :is(.pl-go, .pl-play, .pl-page .pl-links .pl-word, .pl-sub .pl-word):hover { transform: rotate(-9deg); }
.pl.pl-btn-tags.pl-btn-tags :is(.pl-close, .pl-shut) { min-height: 48px; padding: 0 18px 4px 32px; --paper: #2b0a22; color: #fff3df; }
.pl.ui.pl-btn-tags .pl-nav { top: env(safe-area-inset-top); right: 12px; align-items: flex-start; gap: 8px; }
.pl.ui.pl-btn-tags .pl-nav::before { display: none; }
.pl.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-nav a { min-width: 80px; margin-top: 18px; padding: 25px 14px 11px; transform-origin: 50% 13px; font-size: 28px; }
.pl.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-nav a::before { background: radial-gradient(circle at 50% 13px, #2b0a22 0 3.5px, #f6f4f8 4px 5px, #8b8792 6px, #dcd9e2 7px, #0000 7.6px), var(--paper); clip-path: polygon(15px 0, calc(100% - 15px) 0, 100% 15px, 100% 100%, 0 100%, 0 15px); }
.pl.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-nav a::after { content: ''; position: absolute; left: calc(50% - 2.5px); width: 5px; bottom: calc(100% - 13px); height: calc(52px + env(safe-area-inset-top)); border-radius: 3px; background: ${STRIPES}; }
.pl.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-nav a:nth-of-type(2) { margin-top: 24px; }
.pl.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-nav a:is(:hover, :focus-visible) { transform: rotate(8deg); }
.pl.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-nav a:active { transform: translateY(6px); }
.pl.ui.pl-btn-tags.pl-open .pl-nav { top: env(safe-area-inset-top); }
@container (max-width: 700px) { .pl.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-nav a { font-size: 23px; min-width: 72px; margin-top: 12px; padding: 24px 10px 9px; } }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-cap { display: grid; grid-template-columns: auto auto; align-items: center; column-gap: 30px; left: 50% !important; right: auto !important; top: auto; bottom: max(14px, env(safe-area-inset-bottom)) !important; width: max-content; max-width: calc(100% - 24px); margin: 0; text-align: left !important; color: #2b0a22; text-shadow: none; visibility: hidden; transform: translate(-50%, 160%); transition: transform 0.45s cubic-bezier(0.3, 1.7, 0.5, 1), visibility 0.45s; }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-cap.on { visibility: visible; transform: translate(-50%, 0); pointer-events: auto; }
.pl.ui.pl-btn-tags .pl-cap::before, .pl.ui.pl-btn-tags .pl-cap h2::after { display: none; }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-cap :is(h2, p) { grid-column: 1; justify-self: stretch; margin: 0; padding: 8px 22px 0; min-width: 0; max-width: none; overflow: hidden; background: #fff3df; font: 900 28px/1 var(--pl-font); }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-cap p { padding: 2px 22px 11px; font: 600 17px/1.1 PageBody, var(--pl-font); }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-cap h2 a { border: 0; text-decoration: none; }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-cap .pl-go { grid-column: 2; grid-row: 1 / span 2; position: relative; right: auto; bottom: auto; margin: 0 0 0 4px; font-size: 34px; }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-cap:not(.on) .pl-go { visibility: hidden; }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-me { display: block; left: 16px; right: auto; top: auto; bottom: max(14px, env(safe-area-inset-bottom)); width: max-content; max-width: calc(100% - 32px); transition: opacity 0.25s, transform 0.4s; }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-me::before, .pl.ui.pl-btn-tags.pl-btn-tags .pl-me h1 { display: none; }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-me p { display: block; margin: 0; color: #2b0a22; font: 900 22px/1.1 var(--pl-font); text-shadow: 0 0 2px #fff3df, 0 0 5px #fff3df, 0 0 10px #fff3df, 0 0 16px #fff3df; }
.pl.ui.pl-btn-tags.pl-btn-tags:is(.pl-focus, .pl-open) .pl-me { opacity: 0; transform: translateY(30px); pointer-events: none; }
.pl.ui.pl-btn-tags.pl-btn-tags .pl-hint { top: 14px; left: 16px; color: #2b0a22; font: 900 23px/1 var(--pl-font); text-shadow: 0 0 2px #fff3df, 0 0 5px #fff3df, 0 0 10px #fff3df; }
.pl.ui.pl-btn-tags.pl-focus .pl-foot { display: none; }
@container (max-width: 700px) {
  .pl.ui.pl-btn-tags.pl-btn-tags .pl-cap { width: calc(100% - 24px); grid-template-columns: minmax(0, 1fr) auto; column-gap: 26px; }
  .pl.ui.pl-btn-tags.pl-btn-tags .pl-cap h2 { font-size: 25px; padding-left: 14px; }
  .pl.ui.pl-btn-tags.pl-btn-tags .pl-cap p { font-size: 15px; padding-left: 14px; }
  .pl.ui.pl-btn-tags.pl-btn-tags .pl-cap .pl-go { font-size: 28px; }
  .pl.ui.pl-btn-tags.pl-btn-tags .pl-me { left: 14px; right: 14px; width: auto; max-width: none; text-align: center; bottom: max(34px, env(safe-area-inset-bottom)); }
  .pl.ui.pl-btn-tags.pl-btn-tags .pl-me p { font-size: 18px; }
  .pl.ui.pl-btn-tags.pl-btn-tags .pl-hint { font-size: 21px; }
}
/* an open project is a sheet inside the frame the picture makes round the window */
.pl.ui.pl-btn-tags.pl-beside.pl-panel.pl-open-work .pl-sheet, .pl.ui.pl-btn-tags.pl-beside.pl-panel:not(.pl-open) .pl-sheet { inset: 96px max(84px, 8.5cqi) 30px; width: auto; height: auto; border-radius: 28px; background: #fff6ea; box-shadow: none; }
.pl.ui.pl-btn-tags.pl-beside.pl-panel:not(.pl-open) .pl-sheet { opacity: 0; visibility: hidden; transform: scale(0.94); }
.pl.ui.pl-btn-tags.pl-beside.pl-panel.pl-open .pl-sheet { transform: none; transition: opacity 0.25s 0.3s, transform 0.5s 0.3s cubic-bezier(0.3, 1.6, 0.5, 1); animation: pl-tagsheet 0.55s backwards; }
@keyframes pl-tagsheet { 0%, 55% { opacity: 0; transform: scale(0.94); } }
.pl.ui.pl-btn-tags.pl-beside .pl-page.pl-work { background: none; color: #2b0a22; padding: 0 22px 30px; }
.pl.ui.pl-btn-tags.pl-beside .pl-work .pl-bar { display: none; }
/* Close hangs beside Index and About */
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open .pl-nav { display: flex !important; top: env(safe-area-inset-top); right: 12px; left: auto; max-width: none; }
@container (max-width: 700px) { .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open .pl-close:not([hidden]) { right: 172px; min-width: 72px; margin-top: 12px; padding: 24px 10px 9px; font-size: 23px; } }
/* the about page in larger letters */
.pl.pl-btn-tags.pl-btn-tags .pl-about p { font-size: 22px; line-height: 1.3; }
.pl.pl-btn-tags.pl-btn-tags .pl-about .pl-mail .pl-word { font-size: 22px; overflow-wrap: anywhere; }
@container (max-width: 700px) { .pl.pl-btn-tags.pl-btn-tags .pl-about p { font-size: 19px; } }
/* the index: round pictures in a ring of their colour */
.pl.pl-btn-tags.pl-btn-tags.pl-ix-list a.pl-tile { grid-template-columns: 96px 1.3fr 1.2fr 60px; min-height: 92px; }
.pl.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-cloud { width: 72px; height: 72px; margin-left: 8px; box-shadow: 0 0 0 5px var(--pl-bg), 0 0 0 8px #2b0a22; }
.pl.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-name b { font-weight: 900; font-size: 25px; }
.pl.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-name span { font-size: 17px; }
@container (max-width: 700px) { .pl.pl-btn-tags.pl-btn-tags.pl-ix-list a.pl-tile { grid-template-columns: 80px 1fr auto; gap: 0 14px; } .pl.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-cloud { width: 66px; height: 66px; } }

.pl.ui.pl-btn-tags.pl-btn-tags.pl-open:not(.pl-open-work) .pl-sheet { inset: 96px max(84px, 8.5cqi) 30px; border-radius: 28px; background: #fff6ea; -webkit-backdrop-filter: none; backdrop-filter: none; color: #2b0a22; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-open:not(.pl-open-work) .pl-sheet::before { display: none; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-open .pl-page.pl-on:not(.pl-work) { color: #2b0a22; margin-top: 0; padding-top: 30px; text-shadow: none; }
@container (max-aspect-ratio: 9/10) { .pl.ui.pl-btn-tags.pl-btn-tags.pl-open:not(.pl-open-work) .pl-sheet { inset: 84px 14px 16px; border-radius: 24px; } }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open .pl-close:not([hidden]) { display: inline-flex !important; position: absolute; z-index: 7; top: env(safe-area-inset-top); right: 214px; min-width: 80px; margin: 18px 0 0; padding: 25px 14px 11px; font-size: 28px; transform: none; transform-origin: 50% 13px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open .pl-close:not([hidden]) { --paper: #2b0a22; color: #fff3df; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open .pl-close::after { content: ''; position: absolute; left: calc(50% - 2.5px); width: 5px; bottom: calc(100% - 13px); height: calc(52px + env(safe-area-inset-top)); border-radius: 3px; background: ${STRIPES}; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open .pl-close::before { background: radial-gradient(circle at 50% 13px, #2b0a22 0 3.5px, #f6f4f8 4px 5px, #8b8792 6px, #dcd9e2 7px, #0000 7.6px), var(--paper); clip-path: polygon(15px 0, calc(100% - 15px) 0, 100% 15px, 100% 100%, 0 100%, 0 15px); }
.pl.ui.pl-btn-tags.pl-beside .pl-work h2 { font: 900 clamp(46px, 6.4cqi, 104px)/0.86 var(--pl-font); letter-spacing: -0.025em; }
.pl.ui.pl-btn-tags.pl-beside .pl-work .pl-by { font: 900 26px/1.1 var(--pl-font); }
.pl.ui.pl-btn-tags.pl-beside .pl-work p { font-size: 22px; line-height: 1.25; max-width: 30em; }
.pl.ui.pl-btn-tags.pl-beside .pl-work .pl-thumbs { grid-template-columns: repeat(2, 1fr); gap: 14px; margin-top: 26px; }
.pl.ui.pl-btn-tags.pl-beside .pl-work .pl-thumb { border: 0; border-radius: 18px; outline: none; }
.pl.ui.pl-btn-tags.pl-beside .pl-work .pl-thumb:first-child { grid-column: 1 / -1; }
@container (min-width: 900px) {
  .pl.ui.pl-btn-tags.pl-beside .pl-page.pl-work.pl-on { display: grid; grid-template-columns: minmax(0, min(520px, 40%)) minmax(0, 1fr); grid-auto-rows: max-content; column-gap: 28px; align-content: start; padding-top: 22px; }
  .pl.ui.pl-btn-tags.pl-beside .pl-work > * { grid-column: 1; }
  .pl.ui.pl-btn-tags.pl-beside .pl-work > .pl-bar { grid-column: 1 / -1; grid-row: 1; margin: 0 0 -44px; padding-top: 0; justify-content: flex-end; z-index: 3; }
  .pl.ui.pl-btn-tags.pl-beside .pl-work > .pl-stills { grid-column: 2; grid-row: 1 / span 30; margin-top: 0; align-content: start; }
}
/* the first picture lies wide across the top of the sheet */
.pl.ui.pl-btn-tags.pl-beside .pl-page.pl-work:has(.pl-thumb) { position: relative; padding-top: calc(min(46cqh, 480px) + 46px); }
.pl.ui.pl-btn-tags.pl-beside .pl-work .pl-thumb:first-child { position: absolute; top: 22px; left: 22px; right: 22px; width: auto; height: min(46cqh, 480px); aspect-ratio: auto; }
@container (max-aspect-ratio: 9/10) {
  .pl.ui.pl-btn-tags.pl-beside .pl-page.pl-work:has(.pl-thumb) { padding-top: calc(36cqh + 22px); }
  .pl.ui.pl-btn-tags.pl-beside .pl-work .pl-thumb:first-child { top: 10px; left: 10px; right: 10px; height: 36cqh; }
  .pl.ui.pl-btn-tags.pl-beside.pl-panel.pl-open-work .pl-sheet, .pl.ui.pl-btn-tags.pl-beside.pl-panel:not(.pl-open) .pl-sheet { inset: 84px 14px 16px; height: auto; border-radius: 24px; }
  .pl.ui.pl-btn-tags.pl-beside .pl-page.pl-work { padding: 0 16px 24px; }
  .pl.ui.pl-btn-tags.pl-beside .pl-work h2 { font-size: clamp(34px, 12cqi, 54px); }
  .pl.ui.pl-btn-tags.pl-beside .pl-work p { font-size: 20px; }
}
/* the project's words: name, line, jobs, the video on a big tag, what was done, a prize, the longer words */
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work h2 { margin: 0 0 12px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-by { margin: 0 0 14px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kind { margin: 0 0 14px; font: 900 21px/1.15 var(--pl-font); }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-video { margin: 0 0 18px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-play { min-height: 80px; padding: 0 44px 8px 48px; font-size: 58px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-several .pl-play { min-height: 60px; padding: 0 30px 6px 40px; font-size: 34px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-did { margin: 0 0 16px; font-size: 24px; line-height: 1.22; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-aside { margin: 0 0 16px; color: #a81e12; font: 900 23px/1.12 var(--pl-font); }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-text { margin: 0 0 12px; font-size: 19px; line-height: 1.38; max-width: 34em; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-thumbs { grid-template-columns: 1fr; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-thumb:first-child { grid-column: auto; width: calc(100% - 44px); }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-thumb:not(:first-child) { width: 100%; height: auto; aspect-ratio: auto; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-thumb:not(:first-child) img { width: 100%; height: auto; display: block; }
/* the related projects hang on a striped cord */
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work > .pl-related { grid-column: 1 / -1; grid-row: auto; position: relative; list-style: none; display: flex; justify-content: space-around; gap: 10px; margin: 28px 0 0; padding: 20px 0 8px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work > .pl-related::before { content: ''; position: absolute; left: 0; right: 0; top: 78px; height: 16px; border-radius: 9px; background: repeating-linear-gradient(115deg, #2b0a22 0 16px, var(--pl-bg) 16px 32px); box-shadow: inset 0 4px 3px #ffffff55, inset 0 -4px 4px #0004; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-related li { position: relative; flex: 1; min-width: 0; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kin { display: flex; flex-direction: column; align-items: center; gap: 10px; text-align: center; text-decoration: none; color: #2b0a22; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kin > span:last-child { display: flex; flex-direction: column; min-width: 0; max-width: 100%; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kin b { font: 900 25px/1 var(--pl-font); overflow-wrap: break-word; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kin i { font: 600 17px/1.15 PageBody, var(--pl-font); }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kin .pl-cloud { width: 112px; height: 112px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags :is(.pl-kin, .pl-tile) .pl-cloud { position: relative; inset: auto; background: var(--pl-bg); flex: none; overflow: hidden; border-radius: 50%; box-shadow: 0 0 0 5px var(--pl-bg), 0 0 0 8px #2b0a22; transition: transform 0.45s cubic-bezier(0.3, 2.6, 0.5, 1), border-radius 0.35s; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags :is(.pl-kin, .pl-tile) .pl-cloud::after { content: ''; position: absolute; inset: 0; border-radius: inherit; box-shadow: inset -8px -10px 18px #0006, inset 9px 9px 14px #fff6; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags :is(.pl-kin, .pl-tile) .pl-cloud img { width: 100%; height: 100%; object-fit: cover; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags :is(.pl-kin, .pl-tile):is(:hover, :focus-visible) .pl-cloud { transform: scale(1.16) rotate(8deg); border-radius: 38% 62% 46% 54% / 56% 42% 58% 44%; }
/* the index: as many columns of buds as fit */
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-index { max-width: none; padding: 30px 34px 40px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-index > h2 { font: 900 clamp(56px, 9cqi, 130px)/0.85 var(--pl-font); letter-spacing: -0.03em; margin: 0 0 26px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-wall { display: grid; grid-template-columns: repeat(auto-fill, minmax(300px, 1fr)); gap: 22px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-wall li { border: 0; margin: 0; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list a.pl-tile { display: flex; align-items: center; gap: 20px; min-height: 76px; padding: 0; border: 0; transform: none; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-tile .pl-cloud { width: 72px; height: 72px; margin-left: 8px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-name { display: block; min-width: 0; line-height: 1.15; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-name b { display: block; font: 900 25px/1 var(--pl-font); letter-spacing: normal; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-name :is(span, i) { display: inline; font: 600 17px/1.15 PageBody, var(--pl-font); color: inherit; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-name i::before { content: ', '; }
/* the about page: the portrait in a flower */
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about { max-width: none; padding: 30px 34px 40px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-both { display: flex; flex-direction: row; gap: 40px; align-items: center; min-height: calc(100cqh - 200px); }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-pic { position: relative; order: 0; flex: none; width: min(40%, 440px); aspect-ratio: 1; margin: 0; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-pic .pl-media { position: absolute; left: 12%; top: 2%; width: 76%; height: auto; max-height: none; filter: drop-shadow(0 8px 14px #0005); }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-said { flex: 1; max-width: 42em; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-said h2 { font: 900 clamp(56px, 9cqi, 130px)/0.85 var(--pl-font); letter-spacing: -0.03em; margin: 0 0 26px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-said p { font-size: 24px; line-height: 1.25; margin: 0 0 14px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-said p:has(+ .pl-ask) { font: 900 21px/1.15 var(--pl-font); }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-said .pl-ask { margin-top: 22px; font: 900 34px/1 var(--pl-font); }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-copy { display: none; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-mail .pl-mailto { min-height: 58px; padding: 4px 18px 8px 40px; font-size: min(25px, 5.6cqi); white-space: nowrap; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-social { display: flex; flex-wrap: wrap; gap: 0 20px; margin-top: 14px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-social .pl-word { min-height: 44px; margin: 0; padding: 0; transform: none; filter: none; font: 900 22px/1 var(--pl-font); text-decoration: underline; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-social .pl-word::before, .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-social .pl-word::after { display: none; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-petal { position: absolute; left: 50%; top: 50%; width: 30%; height: 49%; margin-left: -15%; border-radius: 50%; background: var(--pl-bg); box-shadow: inset -8px -8px 18px #0003, inset 8px 8px 16px #fff7; transform-origin: 50% 0; transform: rotate(var(--turn, 0deg)); animation: pl-petal 3.4s ease-in-out infinite; }
@keyframes pl-petal { 50% { transform: rotate(calc(var(--turn, 0deg) + 9deg)) scaleY(0.92); } }
${Array.from({ length: 9 }, (_, k) => `.pl .pl-petal:nth-of-type(${k + 2}) { --turn: ${(k + 1) * 36}deg; }`).join('\n')}
/* with one page in the menu Close hangs one tag nearer */
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open:not(:has(.pl-nav a:nth-of-type(2))) .pl-close:not([hidden]) { right: 116px; }
.pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open .pl-cap { visibility: hidden; opacity: 0; }
@media (prefers-reduced-motion: reduce) { .pl .pl-petal { animation: none; } }
@container (max-width: 700px) {
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open .pl-close:not([hidden]) { right: 172px; min-width: 72px; margin-top: 12px; padding: 24px 10px 9px; font-size: 23px; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-nav a:nth-of-type(2) { margin-top: 17px; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-open:not(:has(.pl-nav a:nth-of-type(2))) .pl-close:not([hidden]) { right: 92px; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-thumb:first-child { width: calc(100% - 20px); }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-play { min-height: 68px; font-size: 46px; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work > .pl-related { flex-direction: column; gap: 18px; padding: 12px 8px 16px; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work > .pl-related::before { left: 52px; right: auto; top: 10px; bottom: 10px; width: 14px; height: auto; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kin { flex-direction: row; gap: 18px; text-align: left; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kin > span:last-child { background: #fff6ea; border-radius: 12px; padding: 4px 10px 7px; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-beside .pl-work .pl-kin .pl-cloud { width: 88px; height: 88px; margin-left: 8px; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-index, .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about { padding: 22px 16px 30px; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-ix-list .pl-wall { grid-template-columns: 1fr; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-both { flex-direction: column; align-items: stretch; gap: 30px; min-height: 0; }
  .pl.ui.pl-btn-tags.pl-btn-tags.pl-btn-tags.pl-btn-tags .pl-about .pl-pic { align-self: center; width: 88%; }
}
`;

const PAPER = `.pl.pl-btn-paper.pl-btn-paper :is(.pl-nav a, .pl-go, .pl-play, .pl-close, .pl-shut, .pl-step, .pl-page .pl-links .pl-word, .pl-sub .pl-word) { display: inline-flex; align-items: center; justify-content: center; border: 0; background: #1a1550; color: #fff6e3; font: 400 28px/1 var(--pl-font); text-decoration: none; letter-spacing: normal; text-shadow: none; }
.pl.pl-btn-paper.pl-btn-paper ${BIG} { min-height: 66px; padding: 8px 34px; transform: rotate(-1.4deg); clip-path: polygon(0 6%, 98% 0, 100% 92%, 1% 100%); font-size: calc(46px * var(--pl-size)); transition: transform 0.2s cubic-bezier(0.3, 1.8, 0.5, 1), letter-spacing 0.2s; }
.pl.pl-btn-paper.pl-btn-paper ${BIG}:hover { transform: rotate(1.2deg) scale(1.05); letter-spacing: 0.04em; }
.pl.pl-btn-paper.pl-btn-paper :is(.pl-page .pl-links .pl-word, .pl-sub .pl-word, .pl-close, .pl-shut, .pl-step) { min-height: 48px; min-width: 56px; padding: 4px 18px; clip-path: polygon(0 4%, 100% 0, 98% 100%, 2% 96%); font-size: 22px; }
.pl.pl-btn-paper.pl-btn-paper :is(.pl-close, .pl-shut) { background: #fff6e3; color: #1a1550; padding-left: 34px; clip-path: polygon(0 50%, 26px 0, 100% 0, 100% 100%, 26px 100%); }
.pl.ui.pl-btn-paper .pl-nav { top: 0; right: 14px; align-items: flex-start; gap: 12px; flex-wrap: nowrap; }
.pl.ui.pl-btn-paper .pl-nav::before { display: none; }
.pl.pl-btn-paper.pl-btn-paper .pl-nav a { align-items: flex-end; min-width: 96px; height: calc(104px + env(safe-area-inset-top)); padding: 0 14px 30px; font-size: 27px; color: #1a1550; background-color: #ffd92e; background-image: linear-gradient(90deg, #0000 7px, rgb(255 255 255 / 0.55) 7px 9px, #0000 9px calc(100% - 9px), rgb(255 255 255 / 0.55) calc(100% - 9px) calc(100% - 7px), #0000 0); clip-path: polygon(0 0, 100% 0, 100% 100%, 50% calc(100% - 20px), 0 100%); transition: height 0.2s cubic-bezier(0.3, 1.8, 0.5, 1); }
.pl.pl-btn-paper.pl-btn-paper .pl-nav a:nth-of-type(even) { height: calc(128px + env(safe-area-inset-top)); background-color: #ff8fc0; }
.pl.pl-btn-paper.pl-btn-paper .pl-nav a:hover { height: calc(140px + env(safe-area-inset-top)); }
.pl.ui.pl-btn-paper .pl-cap.on { padding: 12px 22px 14px; color: #1a1550; background: #fff6e3; text-shadow: none; pointer-events: auto; clip-path: polygon(14px 0, 100% 0, 100% calc(100% - 14px), calc(100% - 14px) 100%, 0 100%, 0 14px); animation: pl-paperpop 0.5s cubic-bezier(0.2, 1.5, 0.4, 1); }
.pl.ui.pl-btn-paper .pl-cap::before { display: none; }
@keyframes pl-paperpop { from { translate: 0 14px; rotate: -2deg; scale: 0.94; } }
.pl.pl.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-nav a { background-color: #ffd92e; color: #1a1550; min-height: 0; }
.pl.pl.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-nav a:nth-of-type(even) { background-color: #ff8fc0; }
.pl.ui.pl-btn-paper .pl-me h1 { display: inline-block; padding: 10px 20px 9px; margin: 0; background: #fff6e3; color: #1a1550; font: 400 21px/1.12 var(--pl-font); text-shadow: none; rotate: -1.6deg; clip-path: polygon(0 9%, 7% 2%, 31% 6%, 52% 0, 78% 5%, 100% 1%, 98% 38%, 100% 66%, 97% 100%, 72% 94%, 47% 99%, 22% 93%, 2% 98%, 3% 62%); }
@container (max-width: 599px) { .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-me h1 span { display: inline; } .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-me h1 { font-size: 19px; width: min-content; min-width: 9.4em; max-width: none; line-height: 1.12; padding: 10px 14px; box-sizing: border-box; } }
.pl.ui.pl-btn-paper.pl-shut-book > :is(.pl-me, .pl-arrows, .pl-hint) { visibility: hidden; }
/* the caption: a strip of the project's own colour between two dog-eared corners, Open a tongue pulled out of it */
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-cap { left: 50% !important; right: auto !important; top: auto !important; transform: translateX(-50%); width: min(430px, calc(100cqi - 16px - 2 * 66px)); max-width: none; min-height: 66px; bottom: max(14px, env(safe-area-inset-bottom)) !important; margin: 0; text-align: left !important; display: flex; flex-direction: column; justify-content: center; }
.pl.ui.pl-btn-paper .pl-cap.on { padding: 9px 20px 9px 22px; background: var(--pl-tab, #fff6e3); color: var(--pl-tabink, #1a1550); clip-path: none; overflow: visible; }
.pl.ui.pl-btn-paper .pl-cap h2 { margin: 0; font-size: 23px; line-height: 1.15; }
.pl.ui.pl-btn-paper .pl-cap h2 a { color: inherit; text-shadow: none; border: 0; }
.pl.ui.pl-btn-paper .pl-cap p { margin: 0; font: 600 13px/1.3 var(--pl-body, sans-serif); color: inherit; text-shadow: none; }
.pl.ui.pl-btn-paper .pl-cap::after, .pl.ui.pl-btn-paper .pl-cap h2::after { content: none; }
.pl.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-cap .pl-go { position: absolute; right: 20px; bottom: calc(100% - 4px); width: 128px; min-height: 0; height: 58px; margin: 0; padding: 6px 0 0; font-size: 30px; transform: none; background: var(--pl-tabink, #1a1550); color: var(--pl-tab, #fff6e3); clip-path: none; border-radius: 10px 10px 0 0; -webkit-mask: radial-gradient(circle 15px at 50% 0, #0000 97%, #000); mask: radial-gradient(circle 15px at 50% 0, #0000 97%, #000); transition: height 0.2s cubic-bezier(0.3, 1.8, 0.5, 1); }
.pl.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-cap .pl-go:hover { height: 74px; }
.pl.ui.pl-btn-paper .pl-arrows:not(.pl-sides) { position: absolute; left: 50%; right: auto; transform: translateX(-50%); width: min(590px, calc(100cqi - 16px)); justify-content: space-between; bottom: max(14px, env(safe-area-inset-bottom)); pointer-events: none; }
.pl.ui.pl-btn-paper .pl-arrows:not(.pl-sides) .pl-arrow { width: 60px; height: 66px; pointer-events: auto; color: #1a1550; background: linear-gradient(225deg, #0000 15px, #fff6e3 15px); filter: drop-shadow(0 4px 4px rgb(8 4 50 / 0.45)); transition: translate 0.16s; }
.pl.ui.pl-btn-paper .pl-arrows:not(.pl-sides) .pl-arrow:first-child { background: linear-gradient(135deg, #0000 15px, #fff6e3 15px); }
.pl.ui.pl-btn-paper .pl-arrows:not(.pl-sides) .pl-arrow:hover { translate: 0 -5px; }
.pl.ui.pl-btn-paper .pl-arrow svg { width: 30px; height: 18px; }
.pl.ui.pl-btn-paper .pl-arrows:not(.pl-sides) .pl-arrow::after { content: ''; position: absolute; top: 0; right: 0; width: 22px; height: 22px; background: linear-gradient(45deg, #d9c79c 50%, #0000 50%); }
.pl.ui.pl-btn-paper .pl-arrows:not(.pl-sides) .pl-arrow:first-child::after { right: auto; left: 0; background: linear-gradient(-45deg, #d9c79c 50%, #0000 50%); }
.pl.ui.pl-btn-paper .pl-cap.on { isolation: isolate; background: none; filter: drop-shadow(0 4px 5px rgb(8 4 50 / 0.45)); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-cap.on::before { content: ''; display: block; position: absolute; inset: 0; z-index: -1; opacity: 1; background: var(--pl-tab, #fff6e3); -webkit-mask: none; mask: none; clip-path: polygon(0 9%, 7% 2%, 31% 6%, 52% 0, 78% 5%, 100% 1%, 98% 38%, 100% 66%, 97% 100%, 72% 94%, 47% 99%, 22% 93%, 2% 98%, 3% 62%); }
@container (max-width: 700px) { .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-cap { width: calc(100cqi - 16px - 2 * 54px); } .pl.ui.pl-btn-paper .pl-arrows:not(.pl-sides) .pl-arrow { width: 48px; } .pl.ui.pl-btn-paper .pl-cap h2 { font-size: 20px; } .pl.ui.pl-btn-paper .pl-cap .pl-go { right: 10px; } .pl.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-cap .pl-go { right: 10px; width: 112px; height: 54px; font-size: 26px; } }
.pl.ui.pl-btn-paper .pl-hint { left: 50%; right: auto; bottom: calc(env(safe-area-inset-bottom) + 118px); font: 700 16px/1.3 var(--pl-body, sans-serif); color: #fff; opacity: 1; white-space: nowrap; text-shadow: 0 1px 3px #0a0540, 0 0 8px #0a0540; animation: pl-sway 2.4s ease-in-out infinite; }
.pl.ui.pl-btn-paper .pl-hint.pl-gone, .pl.ui.pl-btn-paper.pl-open .pl-hint { opacity: 0; }
@keyframes pl-sway { 0%, 100% { translate: calc(-50% - 7px) 0; } 50% { translate: calc(-50% + 7px) 0; } }
.pl.ui.pl-btn-paper .pl-hint { transform: none; translate: -50% 0; }
.pl.ui.pl-btn-paper .pl-hint { bottom: calc(env(safe-area-inset-bottom) + 90px); left: calc(50% - 110px); }
@container (max-width: 700px) { .pl.ui.pl-btn-paper.pl-btn-paper .pl-hint { left: 50%; bottom: calc(env(safe-area-inset-bottom) + 144px); } }
.pl.ui.pl-btn-paper.pl-btn-paper .pl-oncard .pl-under > * { min-width: 112px; min-height: 52px; display: flex; align-items: center; justify-content: center; padding: 6px 22px 8px; border: 0; background: #fff6e3; color: #1a1550; font: 400 26px/1 var(--pl-font); text-decoration: none; text-shadow: none; cursor: pointer; clip-path: polygon(0 9%, 7% 2%, 31% 6%, 52% 0, 78% 5%, 100% 1%, 98% 38%, 100% 66%, 97% 100%, 72% 94%, 47% 99%, 22% 93%, 2% 98%, 3% 62%); }
@container (max-width: 700px) { .pl.ui.pl-btn-paper .pl-nav { gap: 8px; right: 10px; } .pl.pl.pl.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-nav a { min-width: 66px; padding-left: 8px; padding-right: 8px; } }
@container (max-width: 700px) { .pl.pl.pl.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-nav a { font-size: 21px; letter-spacing: normal; } .pl.pl-btn-paper.pl-btn-paper .pl-nav a { min-width: 66px; font-size: 21px; height: calc(78px + env(safe-area-inset-top)); padding-bottom: 26px; } .pl.pl-btn-paper.pl-btn-paper .pl-nav a:nth-of-type(even) { height: calc(94px + env(safe-area-inset-top)); } }
/* an open page is a sheet of paper pulled out of its pocket, beside the picture */
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-sheet { inset: 126px 18px -4px auto; width: min(540px, 44cqi); min-width: 0; max-width: none; height: auto; overflow-x: hidden; opacity: 1; background: #fffaf0; box-sizing: border-box; border: 10px solid #fffaf0; border-bottom: 0; border-radius: 16px 16px 0 0; box-shadow: 0 18px 50px rgb(8 4 50 / 0.55); -webkit-backdrop-filter: none; backdrop-filter: none; transform: rotate(0.6deg); transition: none; animation: pl-pocket 0.65s cubic-bezier(0.24, 1.35, 0.42, 1); }
@keyframes pl-pocket { from { transform: translateY(106%) rotate(3deg); } }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper:not(.pl-open) .pl-sheet { transition: none; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-sheet::before { display: none; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-sheet main { display: flex; flex-direction: column; min-height: 100%; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on { --pl-ink: var(--pl-fg, #1a1550); flex: 1 0 auto; box-sizing: border-box; display: block; width: 100%; max-width: none; min-height: 0; margin: 0; padding: 22px 26px 0; color: var(--pl-fg, #1a1550); background: radial-gradient(rgb(0 0 0 / 0.05) 1.2px, #0000 1.4px) 0 0 / 9px 9px var(--pl-bg, #fff6e3); text-shadow: none; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-sub.pl-on { --pl-edge: #2f6bff; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-index.pl-on { --pl-bg: #ffd92e; --pl-edge: #fff6e3; }
/* the pocket's edge stays at the foot of the window */
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on::after { content: ''; display: block; position: sticky; bottom: 0; z-index: 2; height: 30px; margin: 34px -40px 0; box-sizing: border-box; background: var(--pl-edge, #ff4f9a); border-top: 4px solid #fffaf0; border-radius: 50% 50% 0 0 / 18px 18px 0 0; box-shadow: 0 -8px 16px rgb(8 4 50 / 0.3); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on > .pl-bar { display: none; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on :is(h2, h2.pl-unseen) { position: static; width: auto; height: auto; clip-path: none; overflow: visible; margin: 0 0 10px; font: 400 clamp(32px, 4.4cqi, 52px)/1.02 var(--pl-font); letter-spacing: normal; overflow-wrap: break-word; color: inherit; text-shadow: none; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on p { margin: 0 0 14px; max-width: 62ch; font: 500 16px/1.5 PageBody, system-ui, sans-serif; color: inherit; text-shadow: none; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on p.pl-by { margin: 0 0 14px; font-size: 17px; line-height: 1.4; font-weight: 700; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on p.pl-kind { font-weight: 700; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on p.pl-did { font-size: 19px; line-height: 1.45; font-weight: 600; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on p.pl-aside { color: #a3102c; font: 400 21px/1.3 var(--pl-font); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-play, .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-mailto { display: flex; width: max-content; max-width: 100%; box-sizing: border-box; min-height: 86px; margin: 4px 0 22px; padding: 10px 40px 8px; background: var(--pl-fg, #1a1550); color: var(--pl-bg, #fff6e3); font: 400 62px/1 var(--pl-font); text-decoration: none; clip-path: polygon(0 9%, 7% 2%, 31% 6%, 52% 0, 78% 5%, 100% 1%, 98% 38%, 100% 66%, 97% 100%, 72% 94%, 47% 99%, 22% 93%, 2% 98%, 3% 62%); transform: rotate(-1.4deg); transition: transform 0.2s cubic-bezier(0.3, 1.8, 0.5, 1), letter-spacing 0.2s; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on :is(.pl-play, .pl-mailto):hover { transform: rotate(1.2deg) scale(1.05); letter-spacing: 0.04em; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-several .pl-play { min-height: 60px; padding: 8px 28px; font-size: 30px; margin-bottom: 10px; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-mailto { min-height: 58px; padding: 8px 24px; font-size: min(20px, 4.6cqi); white-space: nowrap; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-copy { display: none; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on :is(.pl-links, .pl-social) { display: flex; flex-wrap: wrap; gap: 4px 18px; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on :is(.pl-links, .pl-social) .pl-word { display: inline-flex; min-width: 0; min-height: 44px; margin: 0; padding: 0; align-items: center; background: none; color: inherit; clip-path: none; transform: none; font: 700 16px/1.2 PageBody, system-ui, sans-serif; text-decoration: underline; }
/* prints with a white border, each lying a little askew */
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-thumbs { display: flex; flex-direction: column; gap: 22px; margin: 8px 0 26px; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-thumb { display: block; width: 100%; aspect-ratio: auto; padding: 0; overflow: visible; background: #fff; border: 9px solid #fffaf0; border-radius: 0; box-sizing: border-box; box-shadow: 0 7px 16px rgb(8 4 50 / 0.35); transform: rotate(-1.1deg); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-thumb[aria-pressed] { border-color: #fffaf0; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-thumb:nth-child(even) { transform: rotate(1.3deg); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-thumb img { display: block; width: 100%; height: auto; min-height: 60px; }
/* about: the portrait cut out with a white edge */
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-both { display: block; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-pic { width: auto; max-width: none; margin: 0; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-pic img { display: block; width: 58%; max-width: none; height: auto; margin: 0 auto 6px; filter: drop-shadow(3px 0 0 #fff) drop-shadow(-3px 0 0 #fff) drop-shadow(0 8px 10px rgb(0 0 0 / 0.3)); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-said { max-width: none; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-said > p:first-child { font-size: 17px; line-height: 1.4; font-weight: 700; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-chips { display: block; list-style: none; margin: 0 0 14px; padding: 0; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-chips li { display: inline; padding: 0; border: 0; background: none; font: 700 16px/1.5 PageBody, system-ui, sans-serif; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-chips li:not(:last-child)::after { content: ', '; }
/* the index: strips of paper with the edge colour of each project */
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-wall { display: grid; grid-template-columns: 1fr; gap: 10px; margin: 8px 0 18px; padding: 0; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-wall li { margin: 0; border: 0; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on a.pl-tile { display: flex; gap: 12px; align-items: center; min-height: 62px; margin: 0; padding: 7px; box-sizing: border-box; background: #fff; color: #1a1550; border: 0; border-left: 12px solid var(--pl-edge, var(--pl-fg, #ff4f9a)); border-radius: 1px; box-shadow: 0 3px 8px rgb(8 4 50 / 0.18); text-shadow: none; transition: transform 0.2s cubic-bezier(0.3, 2, 0.5, 1); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on li:nth-child(odd) a.pl-tile { rotate: -0.5deg; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on li:nth-child(even) a.pl-tile { rotate: 0.5deg; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on a.pl-tile:is(:hover, :focus-visible) { transform: translateX(-6px) rotate(-0.6deg); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-tile .pl-cloud { position: relative; inset: auto; flex: none; width: 88px; height: auto; aspect-ratio: 16 / 9; margin: 0; border-radius: 4px; background: var(--pl-bg); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-tile .pl-name { display: block; min-width: 0; line-height: 1.3; color: #1a1550; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-tile .pl-name b { display: block; font: 400 21px/1.15 var(--pl-font); letter-spacing: normal; color: inherit; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-tile .pl-name :is(span, i) { display: inline; font: 500 13px/1.3 PageBody, system-ui, sans-serif; color: inherit; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-tile .pl-name i::before { content: ', '; }
/* the ribbons draw back; Close is a flap of the sheet, folded over at its left */
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-nav { display: flex !important; flex-wrap: nowrap; justify-content: flex-end; top: 0; left: auto; right: 14px; max-width: none; padding-right: 14px; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-nav a { height: calc(76px + env(safe-area-inset-top)); padding-bottom: 26px; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-nav a:nth-of-type(even) { height: calc(90px + env(safe-area-inset-top)); }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-me { display: block; opacity: 1; visibility: visible; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-close:not([hidden]) { display: inline-flex !important; position: absolute; z-index: 7; top: 100px; right: 12px; left: auto; min-width: 132px; min-height: 56px; padding: 6px 22px 6px 42px; box-sizing: border-box; background: linear-gradient(90deg, #d9c79c, #fff6e3) 0 0 / 28px 100% no-repeat, linear-gradient(#1a1550, #1a1550) 28px 0 no-repeat; color: #fff; font: 400 29px/1 var(--pl-font); clip-path: polygon(0 50%, 28px 0, 100% 4%, 98% 96%, 28px 100%); filter: none; transform-origin: 100% 50%; transition: transform 0.18s; }
.pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-close:hover { transform: rotate(-3deg) scale(1.05); }
@container (max-aspect-ratio: 9/10) {
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-sheet { inset: 36cqh 8px 0 8px; width: auto; }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open:has(.pl-index.pl-on) .pl-sheet { top: 126px; }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on { padding: 20px 18px 0; }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on :is(h2, h2.pl-unseen) { font-size: 32px; }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper .pl-page.pl-page.pl-on .pl-play { min-height: 74px; padding: 8px 32px; font-size: 48px; }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-nav { right: 10px; padding-right: 0; }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-nav a { height: calc(66px + env(safe-area-inset-top)); padding-bottom: 22px; }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-nav a:nth-of-type(even) { height: calc(78px + env(safe-area-inset-top)); }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-close:not([hidden]) { top: calc(36cqh - 26px); right: 2px; min-width: 116px; min-height: 52px; font-size: 25px; }
  .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open:has(.pl-index.pl-on) .pl-close:not([hidden]) { top: 100px; }
}
@media (prefers-reduced-motion: reduce) { .pl.ui.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-btn-paper.pl-open .pl-sheet { animation: none; } }
`;

const MIST_WORDS = ':is(.pl-nav a, .pl-go, .pl-play, .pl-close, .pl-shut, .pl-page .pl-links .pl-word, .pl-sub .pl-word)';
const MIST = `.pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS} { position: relative; isolation: isolate; font: italic 400 30px/1 var(--pl-font); letter-spacing: 0.08em; filter: blur(0.55px); text-decoration: none; text-shadow: 0 0 6px rgb(var(--pl-halo)), 0 0 14px rgb(var(--pl-halo)); transition: filter 0.22s, letter-spacing 0.22s, scale 0.22s; }
.pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS}::before { content: ''; position: absolute; inset: -18px -26px; z-index: -1; pointer-events: none; background: radial-gradient(closest-side, rgb(var(--pl-halo) / 0.94) 28%, rgb(var(--pl-halo) / 0.66) 60%, rgb(var(--pl-halo) / 0)); filter: blur(5px); transition: opacity 0.22s, scale 0.22s; }
.pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS}:is(:hover, :focus-visible) { filter: none; letter-spacing: -0.005em; text-decoration: none; }
.pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS}:is(:hover, :focus-visible)::before { scale: 0.82 0.9; }
.pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS}:active { scale: 0.94; }
.pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS}${BIG} { font-size: calc(72px * var(--pl-size)); min-height: 88px; }
.pl.ui.pl-btn-mist .pl-nav { gap: 22px; }
.pl.ui.pl-btn-mist.pl-btn-mist.pl-btn-mist.pl-btn-mist.pl-btn-mist > .pl-close { position: absolute; }
.pl.ui.pl-btn-mist .pl-nav::before { display: none; }
.pl.pl-btn-mist.pl-btn-mist.pl-deep:not(.pl-open) .pl-nav a::before { opacity: 0.72; }
.pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS}:is(.pl-nav a, .pl-close) { justify-content: center; min-width: 56px; padding: 0 6px; }
.pl.pl-btn-mist.pl-btn-mist:not(.pl-open) .pl-nav a { color: color-mix(in srgb, var(--pl-ink) 86%, rgb(var(--pl-halo))); }
.pl.pl-btn-mist.pl-btn-mist:not(.pl-open) .pl-nav a:is(:hover, :focus-visible) { color: var(--pl-ink); }
.pl.ui.pl-btn-mist.pl-btn-mist.pl-btn-mist .pl-nav, .pl.ui.pl-btn-mist.pl-btn-mist.pl-soft.pl-small:not(.pl-open) .pl-nav { top: calc(env(safe-area-inset-top) + 10px); right: max(12px, 1.4cqi); left: auto; }
.pl.ui.pl-btn-mist.pl-btn-mist.pl-btn-mist.pl-open:not(.pl-open-work) .pl-nav { z-index: 7; left: auto; right: calc(max(16px, 1.6cqi) + 114px); }
@container (max-width: 700px) { .pl.ui.pl-btn-mist.pl-btn-mist .pl-nav { gap: 8px; } .pl.ui.pl-btn-mist.pl-btn-mist.pl-btn-mist.pl-open:not(.pl-open-work) .pl-nav { right: calc(max(16px, 1.6cqi) + 86px); } .pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS}:is(.pl-nav a, .pl-close) { font-size: 23px; min-width: 48px; padding: 0 3px; } .pl.pl-btn-mist.pl-btn-mist ${MIST_WORDS}${BIG} { font-size: calc(54px * var(--pl-size)); } }
`;

const GREEN = `@container (max-width: 700px) { .pl.ui.pl-btn-green.pl-btn-green .pl-hint { font-size: 24px; } }
.pl.ui.pl-btn-green .pl-hint { font: 400 34px/1 PageBody, ui-monospace, 'Cascadia Mono', 'Courier New', monospace; }
.pl.pl-btn-green.pl-btn-green ${KEY} { font: 400 34px/1 PageBody, ui-monospace, 'Cascadia Mono', 'Courier New', monospace; color: #7dff9a; background: none; border: 0; text-decoration: none; letter-spacing: normal; text-shadow: -2px -2px 0 #000, 2px -2px 0 #000, -2px 2px 0 #000, 2px 2px 0 #000, 0 0 10px #000, 0 0 7px rgb(43 255 106 / 0.47); }
.pl.pl-btn-green.pl-btn-green ${KEY}::before { content: ''; width: 16px; height: 20px; margin-right: 9px; flex: none; background: currentColor; clip-path: polygon(0 0, 100% 50%, 0 100%); visibility: hidden; }
.pl.pl-btn-green.pl-btn-green ${KEY}:is(:hover, :focus-visible) { color: #eafff0; text-decoration: none; }
.pl.pl-btn-green.pl-btn-green ${KEY}:is(:hover, :focus-visible)::before { visibility: visible; animation: pl-blink 1s steps(1) infinite; }
.pl.pl-btn-green.pl-btn-green ${KEY}:active { transform: translateY(3px); }
.pl.pl-btn-green.pl-btn-green ${BIG} { font-size: calc(48px * var(--pl-size)); }
.pl.pl-btn-green .pl-nav::before { display: none; }
@keyframes pl-blink { 50% { opacity: 0; } }
@container (max-width: 700px) { .pl.pl-btn-green.pl-btn-green ${KEY} { font-size: 30px; } }
`;

export const BUTTON_CSS: Record<string, string> = { signs: SIGNS, falling: FALLING + FALL_PAGES, faces: FACES + FACE_PAGES, tags: TAGS, paper: PAPER, mist: MIST, green: GREEN };

/* ---- index looks: the same list as the tiles, set out differently ---- */
const PLAIN_LIST = `.pl.ui.pl-ix .pl-index { padding: 84px clamp(14px, 4cqi, 60px) 50px; }
.pl.pl-ix .pl-wall { gap: 8px 24px; }
.pl.pl-ix .pl-wall li { aspect-ratio: auto; }
.pl.pl-ix a.pl-tile { position: static; color: inherit; }
.pl.pl-ix .pl-cloud { position: static; display: block; -webkit-mask: none; mask: none; transform: none; }
.pl.pl-ix .pl-tile:hover .pl-cloud, .pl.pl-ix .pl-tile:focus-visible .pl-cloud { transform: none; }
.pl.pl-ix .pl-name { position: static; text-shadow: none; min-width: 0; }
.pl.pl-ix .pl-name b { font-size: calc(19px * var(--pl-size)); overflow-wrap: anywhere; }
.pl.pl-ix .pl-wall:has(.pl-tile:hover) .pl-tile:not(:hover) { opacity: 1; }
`;

const INDEX_CSS: Record<string, string> = {
  exits: `${PLAIN_LIST}.pl.pl-ix-exits .pl-wall { grid-template-columns: repeat(auto-fill, minmax(min(340px, 100%), 1fr)); column-gap: 28px; }
.pl.pl-ix-exits .pl-wall li { padding: 0 0 0 26px; }
.pl.pl-ix-exits .pl-wall li::before { content: ''; position: absolute; left: 5px; top: -4px; bottom: -4px; width: 6px; background: currentColor; }
.pl.pl-ix-exits .pl-wall li::after { content: ''; position: absolute; left: 5px; top: 50%; width: 21px; height: 6px; margin-top: -3px; background: currentColor; }
.pl.pl-ix-exits a.pl-tile { position: relative; isolation: isolate; display: flex; align-items: center; gap: 12px; min-height: 76px; padding: 10px 32px 10px 12px; color: #fff; background: #0f4bab; clip-path: polygon(0 0, calc(100% - 26px) 0, 100% 50%, calc(100% - 26px) 100%, 0 100%); box-shadow: inset 4px 4px 0 #fff, inset 0 -4px 0 #fff; transition: transform 0.16s ease-out; }
.pl.pl-ix-exits a.pl-tile:is(:hover, :focus-visible) { transform: translateX(6px); background: #fff; color: #0f4bab; }
.pl.pl-ix-exits .pl-cloud { flex: none; width: 86px; height: 56px; border-radius: 3px; }
`,
  rows: `${PLAIN_LIST}.pl.pl-ix-rows .pl-wall { display: flex; flex-direction: column; gap: 0; max-width: 560px; }
.pl.pl-ix-rows a.pl-tile { display: flex; align-items: center; gap: 16px; min-height: 80px; padding: 7px 0; border-bottom: 1px solid rgb(128 128 128 / 0.35); transition: translate 0.2s; }
.pl.pl-ix-rows a.pl-tile:is(:hover, :focus-visible) { translate: 14px 0; }
.pl.pl-ix-rows a.pl-tile:is(:hover, :focus-visible) b { text-decoration: underline; text-underline-offset: 5px; }
.pl.pl-ix-rows .pl-cloud { flex: none; width: 104px; height: 66px; }
.pl.ui.pl-keep.pl-ix-rows.pl-open-index .pl-sheet { background: linear-gradient(90deg, rgb(var(--pl-fog) / 0.93), rgb(var(--pl-fog) / 0.85) 45%, rgb(var(--pl-fog) / 0.1) 70%); }
${PHONE} { .pl.ui.pl-keep.pl-ix-rows.pl-open-index .pl-sheet { background: rgb(var(--pl-fog) / 0.85); } }
`,
  boards: `${PLAIN_LIST}.pl.pl-ix-boards .pl-wall { grid-template-columns: repeat(auto-fill, minmax(min(100%, 390px), 1fr)); gap: 12px; }
.pl.pl-ix-boards a.pl-tile { box-sizing: border-box; display: flex; align-items: center; gap: 14px; height: 100%; min-height: 86px; padding: 8px; border-radius: 14px; background: rgb(0 0 0 / 0.45); color: #fff; transition: transform 0.4s cubic-bezier(0.2, 2, 0.4, 1), background-color 0.2s; }
.pl.pl-ix-boards a.pl-tile:is(:hover, :focus-visible) { transform: rotate(-1.5deg) scale(1.03); }
.pl.pl-ix-boards .pl-cloud { flex: none; width: 124px; height: 70px; border-radius: 8px; overflow: hidden; }
.pl.pl-ix-boards .pl-name b { font-size: 18px; line-height: 1.15; }
.pl.pl-ix-boards .pl-name span { font-size: 13px; line-height: 1.35; margin-top: 4px; opacity: 1; }
.pl.pl-ix-boards .pl-name span + span { margin-top: 0; }
`,
  pop: `${PLAIN_LIST}.pl.pl-ix-pop .pl-wall { grid-template-columns: repeat(auto-fill, minmax(min(40cqi, 210px), 1fr)); gap: 18px; }
.pl.pl-ix-pop a.pl-tile { display: block; padding: 10px 10px 12px; border-radius: 22px; background: var(--pl-bg, #3a2a33); color: var(--pl-fg, #fff); animation: pl-popin 0.6s cubic-bezier(0.25, 1.3, 0.4, 1) backwards; transition: transform 0.4s cubic-bezier(0.3, 2, 0.4, 1); }
.pl.pl-ix-pop li:nth-child(3n+2) a { animation-delay: 0.08s; }
.pl.pl-ix-pop li:nth-child(3n) a { animation-delay: 0.16s; }
.pl.pl-ix-pop a.pl-tile:is(:hover, :focus-visible) { transform: scale(1.05) rotate(-1.2deg); }
.pl.pl-ix-pop .pl-cloud { aspect-ratio: 16 / 9; margin-bottom: 8px; border-radius: 9% / 15%; box-shadow: 0 0 0 4px #100a0c; }
.pl.pl-ix-pop .pl-name b { font-size: 14px; }
@keyframes pl-popin { from { scale: 0.2; opacity: 0; } }
`,
  cards: `${PLAIN_LIST}.pl.pl-ix-cards .pl-wall { grid-template-columns: repeat(auto-fill, minmax(min(40cqi, 260px), 1fr)); gap: 16px; }
.pl.pl-ix-cards a.pl-tile { display: block; height: 100%; padding: 8px 8px 12px; border-radius: 22px; background: #fff6ea; color: #241016; box-shadow: 0 10px 24px rgb(0 0 0 / 0.35); transition: transform 0.22s cubic-bezier(0.3, 2, 0.5, 1), background 0.15s; }
.pl.pl-ix-cards a.pl-tile:is(:hover, :focus-visible) { transform: rotate(-1.5deg) scale(1.03); background: #d8301c; color: #fff; }
.pl.pl-ix-cards .pl-cloud { aspect-ratio: 16 / 10; margin-bottom: 9px; border-radius: 16px; }
`,
  list: `${PLAIN_LIST}.pl.pl-ix-list .pl-index > h2.pl-unseen { position: static; width: auto; height: auto; overflow: visible; clip-path: none; margin: 0 0 30px; font-size: clamp(38px, 6cqi, 76px); font-weight: 700; line-height: 1; letter-spacing: -0.035em; text-shadow: none; }
.pl.pl-ix-list .pl-wall { display: block; }
.pl.pl-ix-list a.pl-tile { display: grid; grid-template-columns: 84px 1.3fr 1.2fr 60px; gap: 0 20px; align-items: center; min-height: 72px; padding: 7px 0; color: inherit; transition: transform 0.45s cubic-bezier(0.2, 2, 0.4, 1); }
.pl.pl-ix-list a.pl-tile:is(:hover, :focus-visible) { transform: translateX(14px); }
.pl.pl-ix-list .pl-cloud { width: 64px; height: 64px; border-radius: 50%; overflow: hidden; }
.pl.pl-ix-list .pl-cloud img { width: 100%; height: 100%; object-fit: cover; }
.pl.pl-ix-list .pl-name { display: contents; }
.pl.pl-ix-list .pl-name b { font-size: clamp(20px, 2.6cqi, 34px); line-height: 1.08; letter-spacing: -0.022em; }
.pl.pl-ix-list .pl-name span { font-size: 15px; }
.pl.pl-ix-list .pl-name i { font-style: normal; text-align: right; font-size: 15px; }
@container (max-width: 700px) {
  .pl.pl-ix-list a.pl-tile { grid-template-columns: 56px 1fr auto; gap: 0 14px; padding: 9px 0; }
  .pl.pl-ix-list .pl-cloud { width: 52px; height: 52px; grid-row: span 2; }
  .pl.pl-ix-list .pl-name b { grid-column: 2; align-self: end; }
  .pl.pl-ix-list .pl-name span { grid-column: 2; grid-row: 2; align-self: start; font-size: 13px; }
  .pl.pl-ix-list .pl-name i { grid-column: 3; grid-row: 1 / span 2; }
  .pl.pl-ix-list a.pl-tile:is(:hover, :focus-visible) { transform: none; }
}
`,
  // the index and the sub pages stand on the screen of a television: the sheet is the glass, its shadows are the case
  teletext: `.pl.ui.pl-ix-teletext.pl-open:has(:is(.pl-index, .pl-sub).pl-on) .pl-sheet { ${TV_BOX} container-type: size; z-index: 5; background: #000; -webkit-backdrop-filter: none; backdrop-filter: none; scrollbar-width: thin; scrollbar-color: #fff5 transparent;
  box-shadow: 0 0 0 3px #120504, 0 0 0 7px #2a0d08, 0 11px 3px 13px #3d110b, 0 7px 0 17px #7a2216, 0 5px 1px 18px #a8402c, 0 6px 60px 30px rgb(120 30 20 / 0.28), 0 0 0 200vmax #050406; }
.pl.ui.pl-ix-teletext.pl-open:has(:is(.pl-index, .pl-sub).pl-on)::after { content: ''; position: absolute; z-index: 6; width: 7px; height: 7px; border-radius: 50%; background: #59ff80; box-shadow: 0 0 9px 1px #1f9c46; right: ${TV_LED_X}; bottom: ${TV_LED_Y}; pointer-events: none; }
.pl.ui.pl-ix-teletext.pl-open:has(:is(.pl-index, .pl-sub).pl-on) :is(.pl-nav, .pl-close, .pl-foot, .pl-me, .pl-hint) { display: none !important; }
.pl.ui.pl-ix-teletext.pl-open .pl-sheet:has(:is(.pl-index, .pl-sub).pl-on)::before { content: ''; display: block; position: sticky; top: 0; z-index: 6; height: 100cqh; margin-bottom: -100cqh; pointer-events: none; background: repeating-linear-gradient(#0000 0 2px, #00000024 2px 3px); box-shadow: inset 0 0 50px #000a; }
.pl.ui.pl-ix-teletext .pl-sheet:has(:is(.pl-index, .pl-sub).pl-on) main { min-height: 100%; }
.pl.ui.pl-ix-teletext :is(.pl-index, .pl-sub) { --tt: PageBody, VT323, ui-monospace, 'Courier New', monospace; box-sizing: border-box; display: none; flex-direction: column; min-height: 100cqh; max-width: none; margin: 0; padding: 18px 5cqi 0; color: #fff; font: 400 22px/1.2 var(--tt); letter-spacing: normal; text-shadow: 0 0 3px currentColor; }
.pl.ui.pl-ix-teletext :is(.pl-index, .pl-sub).pl-on { display: flex; }
.pl.pl-ix-teletext .pl-ttop { display: flex; justify-content: space-between; gap: 10px; font-size: 22px; }
.pl.pl-ix-teletext .pl-ttop span:nth-child(2) { color: #3f6; }
.pl.pl-ix-teletext .pl-ttop span:nth-child(3) { color: #ff0; }
.pl.ui.pl-ix-teletext :is(.pl-index, .pl-sub) h2 { position: static; width: auto; height: auto; clip-path: none; margin: 6px 0 10px; padding: 2px 14px; background: #1420d8; color: #ff0; font: 400 clamp(44px, 9cqh, 80px)/1 var(--tt); letter-spacing: normal; text-shadow: inherit; }
.pl.ui.pl-ix-teletext .pl-sub h2 ~ h2, .pl.ui.pl-ix-teletext .pl-sub .pl-said h2 { margin: 14px 0 6px; padding: 0; background: none; color: #ff0; font-size: 28px; }
.pl.ui.pl-ix-teletext .pl-sub :is(p, li) { max-width: none; margin: 0 0 10px; color: #fff; font: 400 clamp(20px, 2.9cqh, 25px)/1.2 var(--tt); text-shadow: inherit; }
.pl.ui.pl-ix-teletext.ui.pl-ix-teletext .pl-sub .pl-word { display: inline-flex; align-items: center; min-width: 0; min-height: 44px; margin: 0 !important; padding: 0 !important; border: 0; background: none; box-shadow: none; color: #fff; font: inherit; text-decoration: underline; text-underline-offset: 3px; text-shadow: inherit; }
.pl.ui.pl-ix-teletext .pl-about .pl-both { display: grid; grid-template-columns: minmax(0, 4fr) minmax(0, 6fr); gap: 4cqi; align-items: end; max-width: none; margin: 0; }
.pl.ui.pl-ix-teletext .pl-about .pl-pic { width: auto; max-width: none; margin: 0; align-self: end; }
.pl.ui.pl-ix-teletext .pl-about .pl-pic img { display: block; width: 100%; max-width: none; max-height: none; height: auto; margin: 0; image-rendering: pixelated; -webkit-mask: none; mask: none; filter: none; }
.pl.ui.pl-ix-teletext .pl-sub.pl-about .pl-said > p:first-child { color: #ff0; }
.pl.ui.pl-ix-teletext .pl-sub.pl-about p.pl-ask { color: #3f6; }
.pl.ui.pl-ix-teletext .pl-about .pl-chips { display: block; margin: 0 0 10px; padding: 0; list-style: none; }
.pl.ui.pl-ix-teletext .pl-sub.pl-about .pl-chips li { display: inline; margin: 0; padding: 0; border: 0; background: none; color: #3ff; }
.pl.ui.pl-ix-teletext .pl-about .pl-chips li:not(:last-child)::after { content: ' \\25a0  '; color: #f4f; }
.pl.ui.pl-ix-teletext .pl-sub.pl-about .pl-mail { display: block; margin: 0 0 10px; }
.pl.ui.pl-ix-teletext.ui.pl-ix-teletext .pl-sub.pl-about .pl-mail .pl-mailto { color: #3ff; font-size: 1.15em; overflow-wrap: anywhere; }
.pl.ui.pl-ix-teletext.ui.pl-ix-teletext .pl-sub.pl-about .pl-mail .pl-copy { display: none; }
.pl.ui.pl-ix-teletext .pl-about .pl-social { display: flex; flex-wrap: wrap; gap: 0 16px; margin: 0; }
.pl.pl-ix-teletext .pl-tfoot { position: sticky; bottom: 0; z-index: 2; display: flex; justify-content: space-around; margin-top: auto; padding: 8px 0 14px; background: #000; }
.pl.ui.pl-ix-teletext.pl-ix-teletext.pl-ix-teletext.pl-ix-teletext .pl-tfoot :is(a, button) { position: relative; display: flex; align-items: center; min-height: 48px; min-width: 64px; padding: 4px 20px; border: 0; background: none; box-shadow: none; color: #ff5a5a; font: 400 34px/1.1 var(--tt); letter-spacing: normal; text-decoration: none; text-shadow: -1px -1px 0 #000, 1px -1px 0 #000, -1px 1px 0 #000, 1px 1px 0 #000, 0 0 8px #000, 0 0 14px #000; cursor: pointer; }
.pl.ui.pl-ix-teletext.pl-ix-teletext.pl-ix-teletext .pl-tfoot :is(a, button):last-child { color: #3f6; }
.pl.ui.pl-ix-teletext.pl-ix-teletext .pl-page .pl-tfoot :is(a, button):is(:hover, :focus-visible)::before { display: block; visibility: visible; margin: 0; content: ''; position: absolute; left: 0; width: 13px; height: 17px; background: currentColor; clip-path: polygon(0 0, 100% 50%, 0 100%); }
.pl.ui.pl-ix-teletext.pl-ix-teletext .pl-tfoot :is(a, button):focus-visible { outline: none; }
.pl.pl-ix-teletext .pl-wall { display: block; columns: 2; column-gap: 3cqi; padding: 0; margin: 0; counter-reset: pl-page 100; }
.pl.pl-ix-teletext .pl-wall li { display: block; aspect-ratio: auto; margin: 0; break-inside: avoid; counter-increment: pl-page; }
.pl.pl-ix-teletext a.pl-tile { position: static; display: flex; align-items: center; justify-content: space-between; gap: 10px; min-height: 46px; padding: 4px 6px; color: #fff; }
.pl.pl-ix-teletext a.pl-tile::after { content: counter(pl-page); color: #3f6; font-size: 24px; }
.pl.pl-ix-teletext a.pl-tile:is(:hover, :focus-visible) { background: #1420d8; color: #ff0; outline: none; }
.pl.ui.pl-ix-teletext.pl-ix-teletext .pl-page :is(.pl-word, .pl-tfoot *)::before { display: none; }
/* (nothing pointed at yet: the first line waits, as on a set with a remote) */
@media (hover: hover) { .pl.pl-ix-teletext .pl-wall:not(:has(:hover, :focus-visible)) li:first-child a.pl-tile { background: #1420d8; color: #ff0; } }
.pl.pl-ix-teletext .pl-cloud { display: none; }
.pl.pl-ix-teletext .pl-name { position: static; text-shadow: inherit; text-align: left; font-family: inherit; }
.pl.pl-ix-teletext .pl-name b { display: block; font: 400 24px/1 var(--tt); letter-spacing: normal; overflow-wrap: anywhere; }
.pl.pl-ix-teletext .pl-name span { display: block; font: 400 18px/1 var(--tt); color: #3ff; }
.pl.pl-ix-teletext .pl-wall:has(.pl-tile:hover) .pl-tile:not(:hover) { opacity: 1; }
.pl.ui.pl-ix-teletext :is(.pl-index, .pl-sub) .pl-quiet { margin: 6px 0 0; }
.pl.ui.pl-ix-teletext.ui.pl-ix-teletext .pl-quiet .pl-word { color: #3ff; font: 400 20px/1.2 var(--tt); padding: 0 6px; background: none; border: 0; box-shadow: none; text-shadow: inherit; }
@container (max-aspect-ratio: 1/1) {
  .pl.pl-ix-teletext .pl-wall { columns: 1; }
  .pl.ui.pl-ix-teletext .pl-about .pl-both { grid-template-columns: 1fr; }
  .pl.ui.pl-ix-teletext .pl-about .pl-pic { width: 44%; justify-self: center; }
}
@container (max-width: 380px) { .pl.pl-ix-teletext .pl-ttop { font-size: 20px; } }
@container (max-aspect-ratio: 8/10) { .pl.ui.pl-ix-teletext.pl-open:has(:is(.pl-index, .pl-sub).pl-on) .pl-sheet { ${TV_BOX_TALL} } .pl.ui.pl-ix-teletext.pl-open:has(:is(.pl-index, .pl-sub).pl-on)::after { right: 33px; bottom: 26px; } }
@container (max-height: 499px) and (min-aspect-ratio: 8/10) { .pl.ui.pl-ix-teletext.pl-open:has(:is(.pl-index, .pl-sub).pl-on) .pl-sheet { ${TV_BOX_LOW} } .pl.ui.pl-ix-teletext.pl-open:has(:is(.pl-index, .pl-sub).pl-on)::after { bottom: 28px; } }
`,
  dream: `.pl.ui.pl-ix-dream .pl-index { padding: 0; margin: 0; max-width: none; background: none; }
.pl.pl-ix-dream .pl-wall { grid-template-columns: repeat(2, minmax(0, 1fr)); grid-auto-rows: 44cqi; grid-auto-flow: dense; padding: 64px 0 40px; }
.pl.pl-ix-dream .pl-wall li { aspect-ratio: auto; }
.pl.pl-ix-dream .pl-wall:not(.pl-own-wide) li:nth-child(7n+1), .pl.pl-ix-dream .pl-wall li.pl-wide { grid-column: span 2; }
.pl.pl-ix-dream .pl-cloud { inset: -17%; transform: none; transition: scale 0.9s cubic-bezier(0.2, 0.9, 0.25, 1); }
.pl.pl-ix-dream .pl-tile:is(:hover, :focus-visible) .pl-cloud { transform: none; }
.pl.pl-ix-dream .pl-cloud img { animation: pl-breathe 16s ease-in-out infinite alternate; }
.pl.pl-ix-dream li:nth-child(3n) img { animation-delay: -5s; }
.pl.pl-ix-dream li:nth-child(3n+1) img { animation-delay: -11s; }
.pl.pl-ix-dream a.pl-tile { transition: opacity 0.7s; animation: pl-condense 1.3s cubic-bezier(0.2, 0.7, 0.2, 1) backwards; }
.pl.pl-ix-dream li:nth-child(2n) a { animation-delay: 0.3s; }
.pl.pl-ix-dream li:nth-child(3n) a { animation-delay: 0.55s; }
.pl.pl-ix-dream .pl-name { left: 12%; right: 6%; bottom: 12%; transform-origin: 0 100%; transition: scale 0.6s cubic-bezier(0.2, 0.9, 0.25, 1); text-shadow: 0 0 3px #150e22, 0 0 10px #150e22cc, 0 1px 22px #150e22; }
.pl.pl-ix-dream .pl-name b { font-size: calc(21px * var(--pl-size)); line-height: 1.28; text-wrap: balance; }
.pl.pl-ix-dream .pl-name span { font-size: 13px; line-height: 1.35; margin-top: 2px; opacity: 0; transition: opacity 0.4s; }
.pl.pl-ix-dream .pl-tile:is(.pl-awake, :hover, :focus-visible) .pl-name span { opacity: 1; }
.pl.pl-ix-dream .pl-tile:active .pl-cloud { scale: 0.97; }
.pl.pl-ix-dream .pl-tile:focus-visible .pl-cloud { scale: 1.25; }
.pl.pl-ix-dream .pl-tile:focus-visible b { text-underline-offset: 5px; text-decoration-thickness: 2px; }
@media (hover: hover) { .pl.pl-ix-dream .pl-tile:hover .pl-cloud { scale: 1.42; } .pl.pl-ix-dream .pl-tile:hover .pl-name { scale: 1.45; } .pl.pl-ix-dream .pl-wall li:has(.pl-tile:hover) { z-index: 5; } }
@media (hover: none) { .pl.pl-ix-dream .pl-wall:has(.pl-tile:hover) .pl-tile:not(:hover) { opacity: 1; } }
@container (min-width: 761px) { .pl.pl-ix-dream .pl-wall { grid-template-columns: repeat(4, minmax(0, 1fr)); grid-auto-rows: 19cqi; padding: 0; } .pl.pl-ix-dream .pl-name b { font-size: clamp(20px, 1.7cqi, 30px); } }
@container (min-width: 1000px) and (min-aspect-ratio: 5/4) { .pl.pl-ix-dream .pl-wall { grid-template-columns: repeat(6, minmax(0, 1fr)); grid-template-rows: repeat(4, minmax(150px, 1fr)); grid-auto-rows: minmax(150px, 1fr); height: 100cqh; min-height: 600px; } }
.pl.ui.pl-ix-dream.pl-open:has(.pl-index.pl-on) .pl-nav { z-index: 7; }
.pl.ui.pl-ix-dream .pl-index .pl-after { padding: 8px 16px 32px; text-align: center; }
.pl.ui.pl-ix-dream .pl-index .pl-quiet { justify-content: center; }
.pl.pl-ix-dream.pl-ix-dream .pl-index .pl-quiet a.pl-word { font: italic 400 16px/1.4 var(--pl-font); letter-spacing: normal; filter: none; text-shadow: none; text-decoration: underline; text-underline-offset: 4px; }
.pl.pl-ix-dream.pl-ix-dream .pl-index .pl-quiet a.pl-word::before { display: none; }
.pl.pl-ix-dream .pl-index::before, .pl.pl-ix-dream .pl-index::after { content: ''; position: fixed; z-index: 4; inset: 0 auto 0 0; width: 200%; pointer-events: none; opacity: 0.55; background: radial-gradient(closest-side, rgb(var(--pl-fog) / 0.65), #0000) 0 20% / 25% 45% repeat-x, radial-gradient(closest-side, rgb(var(--pl-fog) / 0.55), #0000) 12% 80% / 25% 55% repeat-x; animation: pl-mist 90s linear infinite; }
.pl.pl-ix-dream .pl-index::after { opacity: 0.4; animation-duration: 150s; animation-direction: reverse; }
@keyframes pl-mist { to { transform: translateX(-50%); } }
@keyframes pl-breathe { from { scale: 1.02; } to { scale: 1.13; } }
@keyframes pl-condense { from { opacity: 0; scale: 1.35; } }
@media (prefers-reduced-motion: reduce) { .pl.pl-ix-dream :is(.pl-cloud img, a.pl-tile), .pl.pl-ix-dream .pl-index::before, .pl.pl-ix-dream .pl-index::after { animation: none; } }
`,
};

/** The name on one line, the menu upright and bold, a large Open. */
const BOLD_WORDS = `.pl.ui.pl-words-bold.pl-small.pl-words-bold .pl-me { left: max(16px, 2.6cqi); top: calc(env(safe-area-inset-top) + 8px); max-width: none; }
.pl.ui.pl-words-bold.pl-small.pl-words-bold .pl-me h1 { font: 700 17px/44px var(--pl-font); letter-spacing: -0.01em; white-space: nowrap; }
.pl.ui.pl-words-bold.pl-words-bold .pl-nav { top: calc(env(safe-area-inset-top) + 8px); left: auto; right: max(6px, calc(2.6cqi - 10px)); gap: 0; flex-wrap: nowrap; max-width: none; }
.pl.pl-words-bold.pl-words-bold .pl-nav a { justify-content: center; min-height: 48px; padding: 0 11px; font: 700 28px/48px var(--pl-font); letter-spacing: -0.025em; }
.pl.pl-words-bold.pl-words-bold .pl-go { min-height: 64px; margin-top: 6px; font: 700 64px/1.1 var(--pl-font); letter-spacing: -0.035em; }
@container (max-width: 700px) {
  .pl.pl-words-bold.pl-words-bold .pl-nav a { padding: 0 8px; font-size: 22px; }
  .pl.pl-words-bold.pl-words-bold .pl-go { min-height: 52px; font-size: 50px; }
}
.pl.ui.pl-words-bold.pl-words-bold .pl-cap h2 { margin: 0; font-weight: 700; line-height: 1.12; letter-spacing: -0.018em; }
.pl.ui.pl-words-bold.pl-words-bold .pl-cap p { margin: 0; line-height: 1.35; }
@container (min-width: 701px) {
  .pl.ui.pl-words-bold.pl-words-bold:not(.pl-at-front):not(.pl-placed) .pl-cap { left: max(16px, 2.6cqi); bottom: calc(env(safe-area-inset-bottom) + 14px) !important; }
  .pl.ui.pl-words-bold.pl-words-bold .pl-arrows:not(.pl-sides) { right: max(6px, calc(2.6cqi - 10px)); bottom: calc(env(safe-area-inset-bottom) + 14px); }
  .pl.pl-words-bold.pl-words-bold .pl-arrow:not(.pl-side) { width: 80px; height: 60px; }
  .pl.pl-words-bold.pl-words-bold .pl-arrow:not(.pl-side) svg { width: 72px; height: 40px; }
}
`;

/** The live picture over the open pages; the visitor's hand goes through it to the words. */
const OVER = `.pl.ui.pl-over.pl-over.pl-over.pl-open .pl-sheet { bottom: 0; }
.pl.ui.pl-over.pl-over.pl-over.pl-open .pl-sheet .pl-page.pl-on { padding-bottom: 150px; }
html:has(.pl-over.pl-open) #live { z-index: 2; pointer-events: none; }
html:has(.pl-over.pl-light), html:has(.pl-over.pl-light) body { background: #fff; }
`;

/** Open pages as solid sheets that drop in; with the picture kept live, a strip of it shows along the bottom. */
const PAPER_PAGES = `.pl.pl-paper { --paper: rgb(var(--pl-fog)); }
.pl.pl-paper.pl-light { --paper: #fff; }
.pl.ui.pl-paper.pl-paper.pl-open .pl-sheet { background: var(--paper); -webkit-backdrop-filter: none; backdrop-filter: none; opacity: 0.996; }
/* (not quite opaque: a fully opaque scrolling sheet can make the browser leave out the canvas under its strip) */
.pl.ui.pl-paper.pl-paper.pl-keep .pl-sheet { bottom: clamp(44px, 7cqh, 66px); }
.pl.ui.pl-paper.pl-paper.pl-open .pl-sheet::before { display: block; height: 74px; margin-bottom: -74px; background: linear-gradient(var(--paper) 74%, rgb(var(--pl-fog) / 0)); }
.pl.ui.pl-paper.pl-paper.pl-open .pl-sheet .pl-page.pl-on:not(.pl-poster) { box-sizing: border-box; width: 100%; max-width: 1180px; min-height: 0; margin: 0 auto; padding: 84px clamp(16px, 2.6cqi, 36px) 40px; background: none; color: var(--pl-ink); animation: pl-drop 0.75s 0.12s cubic-bezier(0.2, 1.25, 0.35, 1) both; }
.pl.ui.pl-paper .pl-page p, .pl.ui.pl-paper .pl-page h2 { text-shadow: none; }
.pl.ui.pl-paper .pl-page p { font-size: calc(20px * var(--pl-size)); }
.pl.ui.pl-paper.pl-paper .pl-page .pl-by { font-style: normal; font-size: calc(24px * var(--pl-size)); }
.pl.ui.pl-paper.pl-paper .pl-page .pl-about .pl-ask, .pl.ui.pl-paper.pl-paper .pl-page.pl-about .pl-ask { font-size: 30px; line-height: 1.12; }
.pl.ui.pl-paper.pl-paper .pl-about h2 { font-size: clamp(38px, 6cqi, 76px); font-weight: 700; line-height: 1; letter-spacing: -0.035em; margin-bottom: 24px; }
.pl.ui.pl-paper.pl-paper .pl-about .pl-chips { gap: 4px 20px; margin: 26px 0 34px !important; }
.pl.ui.pl-paper.pl-paper .pl-about .pl-chips li { padding: 0; border: 0; font-size: 22px; font-weight: 700; letter-spacing: -0.015em; }
.pl.ui.pl-paper .pl-copy { display: none; }
.pl.ui.pl-paper.pl-paper .pl-page .pl-word { font-style: normal; }
@container (max-width: 759px) { .pl.ui.pl-paper.pl-paper .pl-about .pl-pic img { width: 72%; max-width: none; margin: 0 auto; } }
@container (min-width: 760px) {
  .pl.ui.pl-paper.pl-paper.pl-keep .pl-about .pl-both { flex-direction: row-reverse; align-items: flex-end; gap: 6cqi; }
  .pl.ui.pl-paper.pl-paper.pl-keep .pl-about .pl-pic { flex: 0 0 50%; max-width: none; }
  .pl.ui.pl-paper.pl-paper .pl-about .pl-pic img { max-width: none; }
}
.pl.ui.pl-paper.pl-paper.pl-paper.pl-open .pl-close { left: max(16px, 2.6cqi); right: auto; top: calc(env(safe-area-inset-top) + 10px); }
.pl.ui.pl-paper.pl-paper.pl-paper.pl-open .pl-nav { display: flex; left: auto; right: max(6px, calc(2.6cqi - 10px)); top: calc(env(safe-area-inset-top) + 8px); max-width: calc(100% - 130px); justify-content: flex-end; }
.pl.ui.pl-paper.pl-open .pl-nav::before { display: none; }
@keyframes pl-drop { from { opacity: 0; transform: translateY(-46px); } }
@media (prefers-reduced-motion: reduce) { .pl.ui.pl-paper .pl-page { animation: none !important; } }
`;

/** A project as facts beside the words, then every still. */
const FACTS = `.pl.ui.pl-factual .pl-page.pl-work h2 { font-size: clamp(38px, 6cqi, 76px); font-weight: 700; line-height: 1; letter-spacing: -0.035em; padding-top: 6cqh; }
.pl.pl-factual .pl-cols { display: grid; grid-template-columns: 1fr 2fr; gap: 0 40px; margin-top: 26px; }
.pl.pl-factual .pl-lead { font-weight: 700; }
.pl.pl-factual .pl-cols p { max-width: 56ch; }
.pl.ui.pl-factual .pl-page .pl-play { font-size: 80px; font-weight: 700; min-height: 88px; }
.pl.pl-factual .pl-work .pl-stills { grid-template-columns: repeat(6, 1fr); gap: clamp(10px, 2cqi, 26px); margin-top: 56px; }
.pl.pl-factual .pl-work .pl-stills figure { grid-column: span 3; align-self: center; margin: 0; }
.pl.pl-factual .pl-work .pl-stills img { -webkit-mask: none; mask: none; }
@container (max-width: 700px) {
  .pl.pl-factual .pl-cols { grid-template-columns: 1fr; }
  .pl.ui.pl-factual .pl-page .pl-play { font-size: 58px; min-height: 66px; }
  .pl.pl-factual .pl-work .pl-stills { display: block; margin-top: 34px; }
  .pl.pl-factual .pl-work .pl-stills figure { margin-bottom: 10px; }
}
`;

/** A page about a person. */
const ABOUT = `.pl-about .pl-both { display: flex; flex-direction: column; gap: 18px; }
.pl-about .pl-pic img, .pl-about .pl-pic video { display: block; width: 100%; max-width: 360px; height: auto; margin: 0; }
.pl .pl-about .pl-ask { font-size: calc(26px * var(--pl-size)); font-weight: 800; line-height: 1.2; margin-top: 26px; }
.pl-chips { display: flex; flex-wrap: wrap; gap: 8px; list-style: none; margin-top: 16px !important; }
.pl-chips li { padding: 5px 13px; border: 1px solid currentColor; border-radius: 999px; font-size: calc(15px * var(--pl-size)); line-height: 1.3; }
.pl .pl-about .pl-mail, .pl .pl-about .pl-social { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 22px; margin-top: 18px; max-width: none; }
.pl .pl-about .pl-mailto { font-size: calc(32px * var(--pl-size)); min-height: 56px; overflow-wrap: anywhere; }
.pl .pl-about .pl-copy { font-size: 18px; }
.pl-form { display: grid; gap: 10px; max-width: 460px; margin-top: 22px; }
.pl-form label { display: grid; gap: 3px; font-size: 14px; }
.pl-form input, .pl-form textarea { width: 100%; min-height: 44px; padding: 9px 11px; font: 16px/1.4 system-ui, sans-serif; color: inherit; background: rgb(128 128 128 / 0.14); border: 1px solid currentColor; border-radius: 6px; }
.pl-form button { justify-self: start; }
.pl:not(.ui) .pl-form, .pl:not(.ui) .pl-copy { display: none; }
@container (min-width: 760px) { .pl-about .pl-both { flex-direction: row-reverse; align-items: flex-start; gap: 34px; } .pl-about .pl-pic { flex: 0 0 40%; } .pl-about .pl-said { flex: 1; min-width: 0; } .pl.ui.pl-keep .pl-about .pl-both { flex-direction: column; } .pl.ui.pl-keep .pl-about .pl-pic { flex: none; max-width: 220px; } }
`;

const SIGN = `.pl-post { display: none; }
.pl.ui .pl-post { display: block; z-index: 2; left: 50%; top: max(30px, 6.5cqh); width: min(660px, calc(100% - 24px)); translate: -50% 0; transform-origin: 50% 120%; pointer-events: none; }
.pl.ui .pl-post[hidden], .pl.ui.pl-open .pl-post { display: none; }
.pl-plate { background: #0f4bab; border-radius: 16px; padding: 8px; box-shadow: 0 18px 40px rgb(0 0 0 / 0.4); color: #fff; }
.pl-plate > div { border: 4px solid #fff; border-radius: 11px; padding: 14px 20px 12px; text-align: center; }
.pl-plate b { display: block; font-weight: 900; font-size: clamp(30px, 3.45cqi, 50px); line-height: 1.12; text-wrap: balance; }
.pl-plate span { display: block; font-size: clamp(14px, 1.45cqi, 19px); line-height: 1.35; text-wrap: balance; }
.pl-plate em { font-style: normal; }
.pl-post i { position: absolute; z-index: -1; top: 96%; width: 10px; height: 24cqh; background: linear-gradient(#2c2648, #2c2648 80%, #2c264800); }
.pl-post i:nth-of-type(1) { left: 2%; }
.pl-post i:nth-of-type(2) { right: 2%; }
.pl.ui.pl-signed.pl-signing .pl-me { visibility: hidden; }
@container (max-width: 700px) { .pl.ui .pl-post { top: 126px; } .pl-plate b { font-size: clamp(30px, 9.6cqi, 52px); } .pl-plate em { display: block; } .pl-post i { height: 29cqh; } }
`;

const HINT = `.pl.ui .pl-hint.pl-bob:not(.pl-gone) { animation: pl-bob 1.5s ease-in-out infinite; }
@keyframes pl-bob { 50% { translate: 0 7px; } }
@media (prefers-reduced-motion: reduce) { .pl.ui .pl-hint.pl-bob:not(.pl-gone) { animation: none; } }
`;

const RING = `.pl-ring { position: absolute; z-index: 2; width: 56px; height: 56px; margin: -28px 0 0 -28px; border: 3px solid #fff; border-radius: 50%; box-shadow: 0 0 6px #0008; pointer-events: none; animation: pl-ring 0.45s ease-out forwards; }
@keyframes pl-ring { from { scale: 0.35; opacity: 1; } to { scale: 1.3; opacity: 0; } }
`;

const FLASH = `.pl-flash { position: absolute; z-index: 3; inset: 0; pointer-events: none; background: radial-gradient(circle, #fff 0 8%, #fff0 70%), repeating-conic-gradient(#fff8 0 2deg, #fff0 4deg 11deg); animation: pl-flash 0.7s ease-out forwards; }
@keyframes pl-flash { from { opacity: 1; scale: 1; } to { opacity: 0; scale: 2.2; } }
@media (prefers-reduced-motion: reduce) { .pl-flash { display: none; } }
`;

const NAME = `.pl.ui .pl-me h1.pl-namelink { pointer-events: auto; cursor: pointer; }
`;

const SAVER = `.pl-saver { position: absolute; inset: 0; z-index: 12; overflow: hidden; background: #000; }
.pl-saver b { position: absolute; left: 0; top: 0; font: 700 clamp(56px, 13cqi, 150px)/0.9 var(--pl-font); white-space: nowrap; }
`;

/** Words that stand where the picture has most room (the place is in data-pos, set by page-ui.ts). */
const PLACED = `.pl.ui.pl-placed .pl-cap[data-pos=bl] { left: 4cqi !important; right: auto !important; top: auto !important; bottom: 6cqh !important; text-align: left !important; }
.pl.ui.pl-placed .pl-cap[data-pos=br] { left: auto !important; right: 4cqi !important; top: auto !important; bottom: 6cqh !important; text-align: right !important; }
.pl.ui.pl-placed .pl-cap[data-pos=tl] { left: 4cqi !important; right: auto !important; top: 15cqh !important; bottom: auto !important; text-align: left !important; }
.pl.ui.pl-placed .pl-cap[data-pos=b] { left: 16px !important; right: 16px !important; top: auto !important; bottom: calc(env(safe-area-inset-bottom) + 34px) !important; max-width: none; text-align: left !important; }
.pl.ui.pl-placed .pl-cap[data-pos=t] { left: 16px !important; right: 16px !important; top: calc(env(safe-area-inset-top) + 106px) !important; bottom: auto !important; max-width: none; text-align: left !important; }
`;

/** Words style "Gathering mist": large titles that gather out of fog, a small second line, a quiet drifting hint. */
function mistWords(w: SitePage['words']): string {
  const sans = "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif";
  const body = w.body?.font === 'serif' ? 'var(--pl-font)' : w.body?.font === 'file' ? `PageBody, ${sans}` : sans;
  const title = `var(--pl-size) * ${w.titleSize ?? 1}`;
  const on = '.pl.ui.pl-words-mist.pl-words-mist';
  return `${on}:not(.pl-small) .pl-me { left: max(16px, 4cqi); bottom: calc(env(safe-area-inset-bottom) + 4cqh); }
${on}:not(.pl-small) .pl-me h1 { font-size: calc(clamp(56px, min(8.4cqi, 15.5cqh), 136px) * var(--pl-size)); line-height: 1.02; letter-spacing: -0.01em; }
${on}:not(.pl-small) .pl-me p { font: 400 calc(15px * var(--pl-size)) / 1.45 ${body}; max-width: 34em; margin-top: 14px; }
${on} .pl-me h1 span { animation-name: pl-condense; animation-timing-function: cubic-bezier(0.2, 0.9, 0.25, 1.12); }
${on}.pl-small .pl-me h1 span { animation: none; }
@keyframes pl-condense { from { filter: blur(3px); opacity: 0.82; transform: translateY(10px) scale(1.03); } }
${on} :is(.pl-me, .pl-cap)::before { inset: -34% -18%; background: radial-gradient(closest-side, rgb(var(--pl-halo) / 0.82) 30%, rgb(var(--pl-halo) / 0.6) 58%, rgb(var(--pl-halo) / 0)); }
${on}.pl-small .pl-me::before { inset: -20% -22%; }
${on}.pl-small .pl-me h1 { display: flex; flex-wrap: wrap; align-content: center; column-gap: 0.25em; min-height: 44px; font-size: calc(22px * var(--pl-size)); line-height: 1.15; letter-spacing: 0; }
${on} .pl-cap { max-width: min(46cqi, 720px); }
${on} .pl-cap h2 { font-size: calc(clamp(52px, 6.6cqi, 108px) * ${title}); line-height: 1.3; overflow-wrap: normal; text-wrap: balance; }
${on} .pl-cap.pl-long h2 { font-size: calc(clamp(44px, 5.2cqi, 82px) * ${title}); }
${on} .pl-cap h2 a { padding: 2px 0; }
${on} .pl-cap p { font: 500 calc(16px * var(--pl-size) * ${w.lineSize ?? 1}) / 1.4 ${body}; margin-top: 10px; max-width: none; }
.pl.pl-words-mist .pl-cap .pl-ch { filter: blur(18px); transform: translate(var(--x, 0px), calc(var(--y, 0px) - 30px)) scale(1.5); }
.pl.pl-words-mist .pl-cap.on .pl-ch { filter: blur(0); transform: none; transition-timing-function: ease, ease, cubic-bezier(0.2, 0.9, 0.2, 1.18); }
${on} .pl-hint { isolation: isolate; font: italic 400 18px/1.3 var(--pl-font); text-shadow: none; transition: opacity 0.6s, filter 0.6s; animation: pl-drift 4s ease-in-out infinite; }
${on} .pl-hint::before { content: ''; position: absolute; inset: -34% -18%; z-index: -1; opacity: var(--pl-halo-on); background: radial-gradient(closest-side, rgb(var(--pl-halo) / 0.82) 30%, rgb(var(--pl-halo) / 0.6) 58%, rgb(var(--pl-halo) / 0)); }
${on} .pl-hint.pl-gone { filter: blur(8px); }
@keyframes pl-drift { 50% { translate: 0 6px; } }
@container (max-width: 700px) {
  ${on}:not(.pl-small) .pl-me { left: 16px; right: 16px; }
  ${on}:not(.pl-small) .pl-me h1 { font-size: calc(clamp(54px, 17.5cqi, 84px) * var(--pl-size)); }
  ${on}:not(.pl-small) .pl-me h1.pl-stack span + span { padding-left: 0.2em; }
  ${on}:not(.pl-small) .pl-me h1.pl-stack span + span + span { padding-left: 0.4em; }
  ${on}:not(.pl-small) .pl-me p { max-width: 20em; }
  ${on}.pl-small .pl-me h1 { font-size: calc(17px * var(--pl-size)); }
  ${on}.pl-small .pl-me h1.pl-stack span:first-child { flex-basis: 100%; }
  ${on} .pl-cap { max-width: none; }
  ${on} .pl-cap h2 { font-size: calc(clamp(52px, 17cqi, 78px) * ${title}); }
  ${on} .pl-cap.pl-long h2 { font-size: calc(clamp(40px, 11.4cqi, 54px) * ${title}); }
}
`;
}

/** The About page under a soft panel: a portrait that fades out, quiet type, the mail address as one underlined line. */
const SOFT_ABOUT = (() => {
  const page = '.pl.ui.pl-beside.pl-soft .pl-page.pl-sub.pl-about';
  const plain = 'letter-spacing: normal; filter: none; text-shadow: none; text-decoration: underline; text-underline-offset: 5px; text-decoration-thickness: 1px;';
  return `${page} { max-width: none; margin: 0 auto; padding: 84px 16px 60px; background: none; }
${page} .pl-both { display: block; }
${page} .pl-pic { position: relative; flex: none; aspect-ratio: 4 / 5; width: min(100%, 360px); max-width: none; margin: 0 auto 22px; background: radial-gradient(closest-side, #fff 30%, #fff0); -webkit-mask: linear-gradient(#000 78%, #0000); mask: linear-gradient(#000 78%, #0000); }
${page} .pl-pic img { position: absolute; inset: 0; width: 100%; height: 100%; max-width: none; margin: 0; object-fit: contain; object-position: bottom; }
${page} .pl-pic img.pl-grey { mix-blend-mode: normal; opacity: 1; filter: grayscale(1) brightness(1.5) contrast(0.6) blur(3px); }
${page} h2 { font-size: calc(clamp(46px, 6cqi, 84px) * var(--pl-size)); font-style: normal; line-height: 1.28; margin: 0; }
${page} .pl-said p { font-size: calc(17px * var(--pl-size)); font-style: normal; line-height: 1.6; margin-top: 18px; max-width: 36em; }
${page} .pl-said h2:first-child + p { font-family: var(--pl-font); font-style: italic; font-size: calc(21px * var(--pl-size)); line-height: 1.4; margin-top: 8px; }
${page} .pl-said h2 ~ h2 { font-style: italic; font-size: calc(24px * var(--pl-size)); margin-top: 36px; }
${page} .pl-said h2 ~ h2 + p { font-family: var(--pl-font); font-size: calc(20px * var(--pl-size)); line-height: 1.6; margin-top: 8px; }
${page} .pl-said p.pl-ask { font: italic 400 calc(27px * var(--pl-size))/1.3 var(--pl-font); margin-top: 30px; }
${page} .pl-said p.pl-mail { margin-top: 0; }
${page} .pl-mail a.pl-word.pl-mailto { display: inline-block; min-height: 44px; padding: 4px 0; font: 400 clamp(21px, 5.6cqi, 34px)/1.3 var(--pl-font); overflow-wrap: normal; ${plain} }
${page} .pl-copy { display: none; }
${page} .pl-said p.pl-social { display: flex; flex-wrap: wrap; gap: 0 22px; margin-top: 12px; }
${page} .pl-said p.pl-social a.pl-word { margin: 0; }
${page} .pl-social a.pl-word { min-height: 44px; min-width: 0; padding: 0; font: 600 16px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; ${plain} }
${page} .pl-quiet { margin-top: 44px; }
${page} .pl-quiet a.pl-word { font: italic 400 16px/1.4 var(--pl-font); ${plain} }
${page} :is(.pl-mail, .pl-social, .pl-quiet) a.pl-word::before { display: none; }
@container (min-width: 761px) {
  ${page} { position: relative; max-width: 1180px; padding: 100px 5cqi 80px max(5cqi, 440px); }
  ${page}.pl-on { display: flow-root; }
  ${page} .pl-pic { position: absolute; left: 4cqi; top: 120px; width: 360px; margin: 0; }
}
.pl.ui.pl-beside.pl-soft.pl-open:has(.pl-sub.pl-on) .pl-nav { z-index: 7; }
`;
})();

/** The rules for the settings `page` uses. `about`: some sub page is laid out as one; `several`: some project has more videos. */
export function extraLookCss(w: SitePage['words'], about: boolean, several: boolean): string {
  let css = '';
  if (w.keepLive) css += KEEP;
  if (w.pictureOver) css += OVER;
  css += panelCss(w);
  if (w.keepLive || w.nextPicture || w.stillCounts || several) css += STILLS;
  if (w.captionMove) css += CAPTION[w.captionMove];
  if (w.captionHide) css += `.pl.ui .pl-cap { transition: opacity 0.2s; }\n.pl.ui .pl-cap.pl-fast { opacity: 0; pointer-events: none; }\n.pl.ui .pl-cap.pl-fast * { pointer-events: none; }\n`;
  if (w.buttons) css += BUTTON_CSS[w.buttons];
  if (w.index) css += INDEX_CSS[w.index];
  if (w.saver) css += SAVER;
  if (about) css += ABOUT;
  if (about && w.panelSoft) css += SOFT_ABOUT;
  if (w.signpost) css += SIGN;
  if (w.hintMoves) css += HINT;
  if (w.tapRing) css += RING;
  if (w.farFlash) css += FLASH;
  if (w.nameLink) css += NAME;
  if (w.boldWords) css += BOLD_WORDS;
  if (w.paper) css += PAPER_PAGES;
  if (w.facts) css += FACTS;
  if (w.captionPlace) css += PLACED;
  if (w.mistWords) css += mistWords(w);
  if (w.videoOnPicture) css += CARD_PLAYER_CSS;
  return css;
}
