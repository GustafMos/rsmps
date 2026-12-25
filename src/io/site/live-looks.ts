/**
 * The optional looks of a live page. Each block is written into a page's stylesheet only when its setting is on
 * (live-page.ts). Nothing here holds user text.
 */
import { TV_BOX, TV_BOX_LOW, TV_BOX_TALL } from './live-tv';

/** Projects open beside the picture: a coloured panel at the side, or at the bottom on a tall window. */
const BESIDE = `.pl:not(.ui) .pl-bar { display: none; }
.pl-bar { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; position: sticky; top: 0; z-index: 2; margin: 0 0 8px; padding: calc(env(safe-area-inset-top) + 10px) 0 12px; background: inherit; }
.pl-bar span { display: flex; gap: 6px; }
.pl .pl-bar .pl-word { font-size: 20px; min-width: 48px; justify-content: center; text-shadow: none; }
.pl.ui.pl-beside .pl-page.pl-work { max-width: none; min-height: 100%; margin: 0; padding: 0 clamp(20px, 3.2cqi, 56px) 40px; background: var(--pl-bg, rgb(var(--pl-fog))); color: var(--pl-fg, var(--pl-ink)); }
.pl.ui.pl-beside .pl-page.pl-work h2 { font-size: calc(clamp(26px, 3.3cqi, 52px) * var(--pl-size)); line-height: 1.18; overflow-wrap: break-word; hyphens: auto; }
.pl.ui.pl-beside .pl-work .pl-word { text-shadow: none; }
.pl.ui.pl-beside .pl-work .pl-by { font-style: normal; font-weight: 700; font-size: calc(17px * var(--pl-size)); }
.pl.ui.pl-beside.pl-panel .pl-sheet { inset: 0 auto 0 0; width: max(340px, 41cqi); max-width: 100%; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; opacity: 1; transform: translateX(-106%); box-shadow: 20px 0 50px rgb(0 0 0 / 0.4); transition: transform 0.55s cubic-bezier(0.28, 1.22, 0.4, 1), visibility 0s 0.55s; }
.pl.ui.pl-beside.pl-panel.pl-open .pl-sheet { transform: none; transition: transform 0.7s cubic-bezier(0.28, 1.22, 0.4, 1); }
.pl.ui.pl-beside.pl-panel .pl-sheet::before { display: none; }
.pl.ui.pl-beside.pl-panel .pl-close, .pl.ui.pl-beside.pl-panel.pl-open .pl-nav { display: none !important; }
.pl.ui.pl-beside.pl-panel main { display: flex; flex-direction: column; min-height: 100%; }
.pl.ui.pl-beside.pl-panel .pl-page.pl-work.pl-on { flex: 1 0 auto; width: 100%; }
.pl-thumbs { grid-template-columns: repeat(auto-fill, minmax(110px, 1fr)); gap: 10px; margin-top: 26px; }
.pl-thumb { display: block; aspect-ratio: 16 / 9; min-height: 44px; padding: 0; overflow: hidden; border: 3px solid transparent; border-radius: 10px; background: rgb(0 0 0 / 0.2); color: inherit; cursor: pointer; }
.pl-thumb[aria-pressed="true"] { border-color: currentColor; }
.pl .pl-thumbs img { width: 100%; height: 100%; object-fit: cover; -webkit-mask: none; mask: none; }
@container (max-aspect-ratio: 9/10) {
  .pl.ui.pl-beside.pl-panel .pl-sheet { inset: auto 0 0 0; width: auto; height: 56cqh; border-radius: 10px 10px 0 0; transform: translateY(106%); box-shadow: 0 -16px 40px rgb(0 0 0 / 0.4); }
  .pl.ui.pl-beside.pl-panel.pl-open .pl-sheet { transform: none; }
  .pl.ui.pl-beside .pl-page.pl-work h2 { font-size: calc(clamp(23px, 7.4cqi, 34px) * var(--pl-size)); }
  .pl.ui.pl-beside .pl-thumbs { grid-template-columns: repeat(3, 1fr); }
}
`;

/** The panel beside the picture as a soft fade: on a tall window the words rise from under the picture, on a wide one they stand in a mist at the side. */
const SOFT = `.pl.ui.pl-beside.pl-soft.pl-panel .pl-sheet { inset: 0; width: auto; max-width: none; height: auto; border-radius: 0; box-shadow: none !important; transform: none !important; background: none; -webkit-backdrop-filter: none; backdrop-filter: none; opacity: 0; transition: opacity 0.45s, visibility 0s 0.45s; }
.pl.ui.pl-beside.pl-soft.pl-panel.pl-open .pl-sheet { opacity: 1; transition: opacity 0.7s; }
.pl.ui.pl-beside.pl-soft .pl-bar { display: none; }
.pl.ui.pl-beside.pl-soft.pl-panel .pl-close:not([hidden]) { display: inline-flex !important; z-index: 7; }
.pl.ui.pl-beside.pl-soft .pl-page.pl-work h2 { font-size: calc(clamp(46px, 6cqi, 84px) * var(--pl-size)); line-height: 1.28; hyphens: manual; overflow-wrap: normal; }
.pl.ui.pl-beside.pl-soft .pl-work p { margin-top: 12px; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-by { font-style: italic; font-weight: 400; font-size: calc(21px * var(--pl-size)); margin-top: 8px; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-by { font-family: var(--pl-font); }
.pl.ui.pl-beside.pl-soft .pl-work .pl-by + p { font-weight: 600; font-size: calc(15px * var(--pl-size)); }
.pl.ui.pl-beside.pl-soft .pl-work p.pl-aside { margin-top: 14px; padding: 10px 0; border-block: 1px solid rgb(27 21 38 / 0.27); color: var(--pl-accent); font-family: var(--pl-font); font-size: calc(20px * var(--pl-size)); line-height: 1.4; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-video { margin-top: 26px; }
@property --pl-r { syntax: '<percentage>'; inherits: true; initial-value: 0%; }
.pl.ui.pl-beside.pl-soft .pl-work p.pl-did { margin-top: 18px; font-size: calc(17px * var(--pl-size)); }
.pl.ui.pl-beside.pl-soft .pl-work p.pl-text { font-size: calc(15px * var(--pl-size)); color: color-mix(in srgb, var(--pl-fg, var(--pl-ink)) 84%, rgb(var(--pl-fog))); }
.pl.ui.pl-beside.pl-soft .pl-work p.pl-which { margin-top: 26px; font-weight: 600; font-size: calc(15px * var(--pl-size)); }
.pl.ui.pl-beside.pl-soft .pl-work .pl-video a.pl-word.pl-play { --pl-halo: 255 253 252; min-height: 88px; padding: 0 14px 6px; font-size: calc(72px * var(--pl-size)); line-height: 1; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-video a.pl-word.pl-play::before { inset: -22px -44px; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-several { display: flex; flex-wrap: wrap; gap: 2px 34px; margin-top: 2px; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-several .pl-video { margin: 0; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-several .pl-video a.pl-word.pl-play { min-height: 52px; padding: 0 6px; font-size: calc(36px * var(--pl-size)); }
.pl.ui.pl-beside.pl-soft .pl-work .pl-several .pl-video a.pl-word.pl-play::before { inset: -10px -26px; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-turns { margin-top: 44px; }
.pl.ui.pl-beside.pl-soft .pl-turn small { font-size: 13px; font-style: normal; font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; }
.pl.ui.pl-beside.pl-soft .pl-turn span { font-size: calc(24px * var(--pl-size)); line-height: 1.2; }
.pl.ui.pl-soft .pl-veiled { position: relative; --pl-r: -30%; transition: --pl-r 2.4s cubic-bezier(0.45, 0, 0.3, 1) 0.35s; }
.pl.ui.pl-soft .pl-veiled.pl-in { --pl-r: 125%; }
.pl.ui.pl-soft .pl-thumb.pl-veiled { background: linear-gradient(#bcb5c8, #6c657e); }
.pl.ui.pl-soft .pl-veiled > img:not(.pl-grey) { position: relative; z-index: 1; -webkit-mask: radial-gradient(circle farthest-corner at 50% 62%, #000 var(--pl-r), #0000 calc(var(--pl-r) + 28%)); mask: radial-gradient(circle farthest-corner at 50% 62%, #000 var(--pl-r), #0000 calc(var(--pl-r) + 28%)); }
.pl.ui.pl-soft .pl-thumb.pl-veiled > img.pl-grey { position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; mix-blend-mode: luminosity; filter: grayscale(1) blur(5px); opacity: 0.7; }
@media (prefers-reduced-motion: reduce) { .pl.ui.pl-soft .pl-veiled { transition: none; } }
@container (max-width: 700px) {
  .pl.ui.pl-beside.pl-soft .pl-work .pl-video a.pl-word.pl-play { min-height: 68px; font-size: calc(52px * var(--pl-size)); }
  .pl.ui.pl-beside.pl-soft .pl-work .pl-several .pl-video a.pl-word.pl-play { min-height: 52px; font-size: calc(30px * var(--pl-size)); }
}
.pl.ui.pl-beside.pl-soft .pl-work .pl-thumbs { grid-template-columns: 1fr; gap: 18px; margin-top: 34px; }
.pl.ui.pl-beside.pl-soft .pl-thumb { aspect-ratio: auto; border: 0; border-radius: 18px; }
.pl.ui.pl-beside.pl-soft .pl-thumb img { height: auto; }
.pl.ui.pl-soft .pl-thumb[aria-pressed="true"] { outline: none; }
.pl.ui.pl-beside.pl-soft.pl-open:not(.pl-open-work) .pl-sheet { background: radial-gradient(70% 45% at 78% 8%, rgb(255 253 252 / 0.96), #0000), linear-gradient(rgb(var(--pl-fog) / 0.96), rgb(var(--pl-fog) / 0.97)); }
.pl.ui.pl-beside.pl-soft.pl-keep .pl-sub:not(.pl-poster) { margin: 0 auto; max-width: 940px; background: none; }
.pl.ui.pl-beside.pl-soft .pl-sub h2 + p { font-family: var(--pl-font); font-style: italic; font-size: calc(21px * var(--pl-size)); }
.pl.ui.pl-beside.pl-soft .pl-sub h2 ~ h2 { font-style: italic; font-size: calc(19px * var(--pl-size)); margin-top: 28px; }
.pl.ui.pl-beside.pl-soft .pl-sub h2 ~ h2 + p { font-style: normal; font-size: calc(18px * var(--pl-size)); margin-top: 6px; }
.pl.ui.pl-beside.pl-soft .pl-sub > .pl-media:first-child, .pl.ui.pl-beside.pl-soft .pl-sub > .pl-media:first-child img { -webkit-mask-image: linear-gradient(#000 78%, #0000); mask-image: linear-gradient(#000 78%, #0000); }
.pl.ui.pl-beside.pl-soft.pl-open:not(.pl-open-work) .pl-nav { left: auto; right: calc(max(14px, 1.6cqi) + 132px); }
@container (max-width: 700px) { .pl.ui.pl-beside.pl-soft.pl-open:not(.pl-open-work) .pl-nav { right: calc(max(14px, 1.6cqi) + 92px); } }
.pl.ui.pl-beside.pl-soft .pl-sub p:has(> a.pl-word[href^="mailto:"]) > a.pl-word { font-style: normal; font-size: calc(clamp(21px, 5.6cqi, 34px) * var(--pl-size)); overflow-wrap: anywhere; }
.pl.ui.pl-beside.pl-soft .pl-sub p:has(> a.pl-word[href^="http"]) { display: inline-block; margin: 6px 22px 0 0; }
.pl.ui.pl-beside.pl-soft .pl-sub p > a.pl-word[href^="http"] { font: 600 16px/1.4 system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; letter-spacing: normal; filter: none; text-shadow: none; }
.pl.ui.pl-beside.pl-soft .pl-sub p > a.pl-word[href^="http"]::before { display: none; }
.pl.ui.pl-soft.pl-open::after { content: ''; position: absolute; z-index: 5; top: 0; left: 0; right: 0; height: calc(env(safe-area-inset-top) + 76px); pointer-events: none; background: linear-gradient(rgb(var(--pl-fog)) 62%, rgb(var(--pl-fog) / 0)); opacity: 0; transition: opacity 0.35s; }
.pl.ui.pl-soft.pl-open.pl-scrolled::after { opacity: 1; }
.pl.ui.pl-beside.pl-soft .pl-work .pl-thumbs.pl-tall { grid-template-columns: 1fr 1fr; gap: 12px; }
@container (max-aspect-ratio: 9/10) {
  .pl.ui.pl-beside.pl-soft .pl-page.pl-work { margin-top: 38cqh; min-height: 62cqh; padding: 66px 16px 60px; background: linear-gradient(rgb(var(--pl-fog) / 0), rgb(var(--pl-fog) / 0.95) 56px, rgb(var(--pl-fog)) 100px); }
  .pl.ui.pl-beside.pl-soft .pl-sub > .pl-media:first-child { margin-top: 70px; }
  .pl.ui.pl-soft .pl-cap h2 { font-size: calc(17cqi * var(--pl-size)); overflow-wrap: anywhere; }
  .pl.ui.pl-soft .pl-cap p { font-family: system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif; font-weight: 600; font-size: calc(16px * var(--pl-size)); }
  .pl.ui.pl-soft.pl-small:not(.pl-open) .pl-nav { top: calc(env(safe-area-inset-top) + 8px); left: auto; right: 14px; max-width: none; justify-content: flex-end; flex-wrap: nowrap; }
}
@container (min-aspect-ratio: 9/10) {
  .pl.ui.pl-beside.pl-soft.pl-panel .pl-sheet { inset: 0 0 0 auto; width: min(54cqi, 860px); background: linear-gradient(90deg, rgb(var(--pl-fog) / 0), rgb(var(--pl-fog) / 0.6) 80px, rgb(var(--pl-fog) / 0.93) 130px, rgb(var(--pl-fog)) 180px); }
  .pl.ui.pl-beside.pl-soft .pl-page.pl-work { padding: 100px 5cqi 80px calc(96px + 5cqi); background: none; }
  .pl.ui.pl-beside.pl-soft .pl-sub:has(> .pl-media:first-child) { display: flow-root; position: relative; max-width: 1180px; padding-left: max(5cqi, 440px); }
  .pl.ui.pl-beside.pl-soft .pl-sub > .pl-media:first-child { position: absolute; left: 4cqi; top: 120px; width: 340px; margin: 0; }
  .pl.ui.pl-beside.pl-soft .pl-work .pl-thumbs.pl-tall { grid-template-columns: 1fr 1fr 1fr; }
  .pl.ui.pl-soft.pl-open-work::after { left: auto; width: calc(min(54cqi, 860px) - 160px); }
}
`;

/** The hint at the top left, under the name once that is there. */
const HINT_TOP = `.pl.ui.pl-hint-top .pl-hint { left: max(16px, 2cqi); right: auto; bottom: auto; top: calc(env(safe-area-inset-top) + 18px); transform: none; font: italic 400 18px/1.3 var(--pl-font); opacity: 1; animation: none; }
@container (max-width: 700px) { .pl.ui.pl-hint-top .pl-hint { font-size: 16px; } }
.pl.ui.pl-hint-top.pl-small .pl-hint { top: calc(env(safe-area-inset-top) + 62px); }
.pl.ui.pl-hint-top .pl-hint.pl-gone, .pl.ui.pl-hint-top.pl-open .pl-hint { opacity: 0; }
`;

/** A dark strip along the bottom, like the front of an old set: a station display and one key. */
const FRONT = `.pl.ui.pl-at-front .pl-cap { left: 0 !important; right: 0 !important; bottom: 0 !important; top: auto !important; max-width: none; display: flex; align-items: center; justify-content: center; gap: 28px; padding: 12px 16px calc(20px + env(safe-area-inset-bottom)); text-align: left !important; text-shadow: none; color: #ffcf7a; pointer-events: auto;
  background: repeating-linear-gradient(90deg, #ffffff0d 0 1px, #0000 1px 3px, #0003 3px 4px, #0000 4px 7px), linear-gradient(#4a4140, #2a2322 30%, #171212); border-top: 3px solid #b9ad9c; box-shadow: 0 -10px 30px #0006; }
.pl.ui.pl-at-front .pl-cap::before { display: none; }
.pl-at-front .pl-station { display: flex; flex-direction: column; justify-content: center; min-width: 0; width: min(420px, 56cqi); min-height: 62px; padding: 7px 16px; border-radius: 2px; background: #0d0705; box-shadow: inset 0 3px 10px #000, 0 1px 0 #ffffff40; text-shadow: 0 0 8px rgb(255 154 31 / 0.6); }
.pl.ui.pl-at-front .pl-cap h2 { font-size: calc(18px * var(--pl-size)); line-height: 1.35; overflow-wrap: anywhere; }
.pl.ui.pl-at-front .pl-cap p { font-size: calc(13px * var(--pl-size)); font-weight: 600; line-height: 1.3; margin: 0; opacity: 1; }
.pl.ui.pl-at-front .pl-go { display: inline-flex; align-items: center; justify-content: center; flex: none; min-width: 150px; height: 62px; margin: 0; padding: 0 16px; border: 1px solid currentColor; border-radius: 4px; font-size: calc(24px * var(--pl-size)); text-decoration: none; pointer-events: auto; }
.pl-at-front .pl-station.pl-pop { animation: pl-pop 0.5s cubic-bezier(0.25, 1.6, 0.4, 1); }
@keyframes pl-pop { from { transform: translateY(10px); opacity: 0.3; } }
.pl.ui.pl-at-front:not(.pl-small) .pl-me { bottom: calc(env(safe-area-inset-bottom) + 130px); }
.pl.ui.pl-at-front .pl-arrows:not(.pl-sides) { bottom: calc(env(safe-area-inset-bottom) + 108px); }
.pl.ui.pl-at-front .pl-hint { left: 50%; right: auto; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 116px); white-space: nowrap; font-size: 16px; font-weight: 700; opacity: 1; text-shadow: 0 0 2px #14080a, 0 0 4px #14080a, 0 0 10px #14080a; color: #fff; }
.pl.ui.pl-at-front .pl-hint.pl-gone, .pl.ui.pl-at-front.pl-open .pl-hint { opacity: 0; }
.pl.ui.pl-at-front .pl-foot { bottom: calc(env(safe-area-inset-bottom) + 100px); }
.pl.ui.pl-at-front .pl-foot a { font: 600 14px/1.2 var(--pl-body, system-ui, sans-serif); }
.pl.ui.pl-at-front .pl-station p { text-wrap: balance; }
.pl.ui.pl-at-front .pl-sub:not(.pl-poster) h2 { font-size: calc(clamp(26px, 3cqi, 44px) * var(--pl-size)); line-height: 1.25; }
.pl.ui.pl-at-front .pl-sub:not(.pl-poster) h2 ~ h2 { margin: 34px 0 8px; font-size: calc(clamp(18px, 1.6cqi, 23px) * var(--pl-size)); line-height: 1.35; }
.pl.ui.pl-beside.pl-at-front .pl-work h2 { margin: clamp(8px, 3cqh, 36px) 0 10px; }
.pl.ui.pl-beside.pl-at-front .pl-work .pl-by { margin: 0; font-size: calc(18px * var(--pl-size)); }
.pl.ui.pl-beside.pl-at-front .pl-work .pl-more { margin: 16px 0; font-weight: 600; }
.pl.ui.pl-beside.pl-at-front .pl-work .pl-more ~ p:not(.pl-video):not(.pl-links) { margin: 0; font-size: calc(clamp(17px, 1.35cqi, 21px) * var(--pl-size)); }
.pl.ui.pl-beside.pl-at-front .pl-work .pl-thumbs { grid-template-columns: repeat(auto-fill, minmax(120px, 1fr)); }
@container (max-aspect-ratio: 9/10) { .pl.ui.pl-beside.pl-at-front .pl-work h2 { margin: 4px 0 6px; } .pl.ui.pl-beside.pl-at-front .pl-work .pl-thumbs { grid-template-columns: repeat(3, 1fr); } }
.pl.pl.pl.ui.pl-at-front .pl-work .pl-play { display: flex; align-items: center; justify-content: center; width: min(100%, 460px); min-height: 92px; margin: 26px 0 8px; font-size: calc(48px * var(--pl-size)); }
@container (max-aspect-ratio: 9/10) { .pl.pl.pl.ui.pl-at-front .pl-work .pl-play { width: 100%; min-height: 76px; margin-top: 20px; font-size: calc(40px * var(--pl-size)); } }
@container (max-width: 700px) {
  .pl.ui.pl-at-front .pl-hint { bottom: calc(env(safe-area-inset-bottom) + 144px); }
  .pl.ui.pl-at-front .pl-cap { gap: 12px; padding-left: 10px; padding-right: 10px; }
  .pl-at-front .pl-station { flex: 1; width: auto; padding: 7px 12px; }
  .pl.ui.pl-at-front .pl-cap h2 { font-size: calc(14px * var(--pl-size)); }
  .pl.ui.pl-at-front .pl-go { min-width: 100px; height: 58px; font-size: calc(19px * var(--pl-size)); }
}
`;

/** The index as a wall of little screens in their projects' colours. */
const SCREENS = `.pl.ui.pl-screens.pl-open .pl-index { padding: 90px clamp(16px, 4cqi, 60px) 60px; min-height: 100%; background: #140b10; color: #fff; }
.pl.ui.pl-screens .pl-index h2.pl-unseen { position: sticky; z-index: 3; top: 0; width: auto; height: auto; overflow: visible; clip-path: none; margin: -90px 0 14px; padding: 0; font-size: clamp(24px, 3cqi, 44px); line-height: 76px; }
.pl.ui.pl-screens .pl-index h2.pl-unseen::before { content: ''; position: absolute; z-index: -1; inset: 0 -60px; background: linear-gradient(#140b10 88%, rgb(20 11 16 / 0)); }
.pl.ui.pl-screens.pl-open:has(.pl-index.pl-on) .pl-sheet::before { display: none; }
.pl-screens .pl-wall { grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); gap: 18px; }
.pl-screens .pl-wall li { aspect-ratio: auto; display: flex; }
.pl-screens a.pl-tile { position: static; display: flex; flex-direction: column; width: 100%; padding: 12px 14px 16px; border-radius: 22px; background: var(--pl-bg, #3a2a33); color: var(--pl-fg, #fff); transition: transform 0.4s cubic-bezier(0.3, 2, 0.4, 1); }
.pl.ui.pl-screens .pl-index.pl-on, .pl.ui.pl-screens .pl-poster.pl-on { animation: pl-grow 0.6s cubic-bezier(0.25, 1.3, 0.4, 1); transform-origin: 50% 45cqh; }
/* (an address like #index must not scroll to where the page stands while it still grows) */
.pl.pl-screens .pl-page { scroll-margin-top: 200vh; }
@keyframes pl-grow { from { scale: 0.2; opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .pl.ui.pl-screens .pl-index.pl-on, .pl.ui.pl-screens .pl-poster.pl-on { animation: none; } }
.pl-screens a.pl-tile:hover, .pl-screens a.pl-tile:focus-visible { transform: scale(1.05) rotate(-1.2deg); }
.pl-screens .pl-wall:has(.pl-tile:hover) .pl-tile:not(:hover) { opacity: 1; }
.pl.pl-screens a.pl-tile:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
.pl-screens .pl-cloud { position: static; display: block; aspect-ratio: 16 / 9; margin-bottom: 12px; border-radius: 9% / 15%; background: rgb(0 0 0 / 0.3); box-shadow: 0 0 0 5px #100a0c; -webkit-mask: none; mask: none; transition: none; }
.pl-screens .pl-tile:hover .pl-cloud, .pl-screens .pl-tile:focus-visible .pl-cloud { transform: none; }
.pl-screens .pl-name { position: static; text-shadow: none; }
.pl-screens .pl-name b { font-size: 14px; line-height: 1.4; overflow-wrap: anywhere; }
.pl-screens .pl-name span { font-size: 12.5px; font-weight: 600; text-wrap: balance; }
.pl.ui.pl-screens.pl-open-index .pl-close { color: #fff; }
@container (max-width: 560px) {
  .pl.ui.pl-screens.pl-open .pl-index { padding-top: 88px; }
  .pl.ui.pl-screens .pl-index h2.pl-unseen { margin: -88px 0 14px; }
  .pl-screens .pl-wall { grid-template-columns: 1fr 1fr; gap: 10px; }
  .pl-screens a.pl-tile { padding: 8px 8px 12px; border-radius: 16px; }
  .pl-screens .pl-name b { font-size: 13px; }
  .pl-screens .pl-cloud { box-shadow: 0 0 0 3px #100a0c; }
}
`;

/** The big name centred at the top with a soft glow, until the first move. */
const TOP = `.pl.ui.pl-top .pl-me:not(:is(.pl-small *)) { left: 0; right: 0; bottom: auto; top: calc(env(safe-area-inset-top) + 88px); width: auto; max-width: none; padding: 0 16px; text-align: center; pointer-events: none; }
.pl.ui.pl-top:not(.pl-small) .pl-me::before { display: none; }
.pl.ui.pl-top:not(.pl-small) .pl-me h1, .pl.ui.pl-top:not(.pl-small) .pl-me p { color: var(--pl-on-accent); text-shadow: 0 0 6px var(--pl-accent), 0 0 14px var(--pl-accent), 0 0 24px var(--pl-accent); }
.pl.ui.pl-top:not(.pl-small) .pl-me h1 { font-size: calc(min(3.5cqi, 8.6cqh) * var(--pl-size)); line-height: 1.15; text-transform: uppercase; }
.pl.ui.pl-top:not(.pl-small) .pl-me h1 span { display: inline; padding: 0; }
.pl.ui.pl-top .pl-me p { margin: 0 auto; font-weight: 600; font-size: clamp(14px, 1.25cqi, 19px); line-height: 1.35; }
.pl-top .pl-me { transform-origin: 0 0; }
.pl.ui.pl-top.pl-small .pl-me h1 { font-size: calc(15px * var(--pl-size)); line-height: 24px; text-transform: uppercase; }
@container (max-aspect-ratio: 9/10) {
  .pl.ui.pl-top:not(.pl-small) .pl-me h1 { font-size: calc(6.5cqi * var(--pl-size)); line-height: 1.35; }
  .pl.ui.pl-top.pl-small .pl-me h1 { width: min-content; min-width: 8em; white-space: normal; font-size: calc(12px * var(--pl-size)); line-height: 17px; }
  .pl.ui.pl-top:not(.pl-small) .pl-me h1 span:first-child { display: block; font-size: 1.75em; line-height: 1.3; }
  .pl.ui.pl-top:not(.pl-small) .pl-me { top: calc(env(safe-area-inset-top) + 76px); }
  .pl.ui.pl-top:not(.pl-small) .pl-me p { padding: 0 28px; }
}
`;

/** A sub page as a poster: its accent colour from edge to edge, the picture beside the words. */
const POSTER = `.pl.ui .pl-sub.pl-poster { max-width: none; min-height: 100cqh; padding: 84px clamp(16px, 4cqi, 60px) 60px; background: var(--pl-bg); color: var(--pl-fg); }
.pl.ui.pl-open:has(.pl-poster.pl-on) .pl-sheet { background: none; }
.pl.ui.pl-open:has(.pl-poster.pl-on) .pl-sheet::before { display: none; }
.pl-poster { --pl-halo: transparent; }
.pl.ui .pl-poster h2 { margin: -84px 0 0; font-size: clamp(24px, 3cqi, 44px); text-shadow: none; }
.pl.ui .pl-poster > h2:first-child { position: sticky; z-index: 2; top: 0; line-height: 76px; background: linear-gradient(var(--pl-bg) 88%, transparent); }
.pl-poster .pl-both { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(20px, 5cqi, 80px); align-items: center; max-width: 1200px; margin: 0 auto; min-height: calc(100cqh - 170px); }
.pl-poster .pl-pic img { filter: drop-shadow(0 16px 24px rgb(0 0 0 / 0.28)); display: block; width: 100%; height: auto; max-height: none; margin: 0; }
.pl.ui .pl-poster .pl-said p { margin: 0 0 14px; font-size: clamp(17px, 1.5cqi, 22px); font-weight: 500; text-shadow: none; }
.pl.ui.pl-open .pl-poster .pl-said p:has(> .pl-word) { display: inline-block; margin: 0 8px 14px 0; }
.pl.ui.pl-open .pl-poster .pl-said p:has(> .pl-word[href^='mailto:']) { display: block; margin-right: 0; }
.pl.ui .pl-poster .pl-said h2 { margin: 26px 0 16px; font-size: clamp(20px, 2cqi, 28px); line-height: 1.3; }
.pl.pl.ui.pl-open .pl-poster .pl-said p:has(> .pl-word) .pl-word { font-size: 14px; text-shadow: none; }
@container (max-aspect-ratio: 9/10) { .pl.ui .pl-sub.pl-poster { padding-top: 84px; } .pl-poster .pl-both { margin-top: 24px; grid-template-columns: 1fr; } .pl-poster .pl-pic { max-width: 340px; } }
`;

const KEY = ':is(.pl-nav a, .pl-go, .pl-shut, .pl-close, .pl-step, .pl-play, .pl-page .pl-links:not(.pl-quiet) .pl-word, .pl-sub :not(.pl-quiet) > .pl-word, .pl-arrow:not(.pl-side))';

/** The front keys of an old set: ivory, with a lip; they travel down when pressed. */
const KEYS = `.pl.pl-keys.pl-keys ${KEY} { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; min-width: 56px; padding: 0 18px 8px; border: 0; border-radius: 2px 2px 4px 4px; color: #1c0b00; text-decoration: none; text-shadow: none; letter-spacing: normal; font-style: normal; font-weight: 400; line-height: 1.1;
  background: linear-gradient(90deg, #3a260033 0, #3a260000 9%, #3a260000 91%, #3a260040), linear-gradient(#e6dbc0 0, #fffaec 22%, #fdf6e4 100%);
  box-shadow: inset 0 -9px 0 #cdbe98, inset 0 -11px 0 #fff, 0 0 0 1px #1c0b00, 0 7px 0 #1c0b00, 0 13px 16px #0006; transition: transform 0.15s cubic-bezier(0.3, 2, 0.5, 1), box-shadow 0.15s; }
.pl.pl-keys.pl-keys ${KEY}:hover { transform: translateY(3px); box-shadow: inset 0 -8px 0 #cdbe98, inset 0 -10px 0 #fff, 0 0 0 1px #1c0b00, 0 4px 0 #1c0b00, 0 8px 12px #0006; }
.pl.pl-keys.pl-keys ${KEY}:active { transform: translateY(7px); box-shadow: inset 0 -3px 0 #cdbe98, inset 0 -4px 0 #fff, 0 0 0 1px #1c0b00, 0 2px 4px #0006; transition-duration: 0.12s; }
.pl.pl.ui.pl-keys.pl-keys.pl-open .pl-page .pl-quiet { display: flex; margin: 26px 0 0; gap: 0 20px; }
.pl.ui.pl-keys.pl-keys .pl-page .pl-quiet .pl-word { display: inline-flex; align-items: center; min-height: 44px; min-width: 44px; padding: 0; font: 600 15px/1.2 var(--pl-body, system-ui, sans-serif); text-decoration: underline; text-underline-offset: 4px; color: inherit; background: none; border: 0; box-shadow: none; }
.pl.pl-keys.pl-keys ${KEY}:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
.pl.ui.pl-keys.pl-keys .pl-nav { top: 0; left: auto; right: 14px; max-width: none; gap: 5px; justify-content: flex-end; align-items: flex-start; }
.pl.ui.pl-keys.pl-keys .pl-nav a, .pl.ui.pl-keys.pl-keys .pl-close { height: calc(68px + env(safe-area-inset-top)); min-width: 120px; padding-top: env(safe-area-inset-top); border-radius: 0 0 4px 4px; font-size: 21px; }
.pl.ui.pl-keys.pl-keys .pl-close { top: 0; }
.pl.ui.pl-keys.pl-keys.pl-open .pl-nav { display: none; }
.pl-keys .pl-nav::before { display: none; }
.pl.pl-keys.pl-keys .pl-play { width: min(100%, 460px); min-height: 88px; font-size: calc(44px * var(--pl-size)); margin: 12px 0; }
.pl.pl-keys.pl-keys .pl-step { font-size: 24px; min-width: 62px; padding-left: 0; padding-right: 0; }
@container (max-width: 700px) {
  .pl.ui.pl-keys.pl-keys .pl-nav { right: 8px; }
  .pl.ui.pl-keys.pl-keys .pl-nav a { min-width: 0; height: calc(60px + env(safe-area-inset-top)); padding-left: 12px; padding-right: 12px; font-size: 18px; }
  .pl.ui.pl-keys.pl-keys .pl-close { min-width: 104px; height: calc(60px + env(safe-area-inset-top)); font-size: 18px; }
  .pl.ui.pl-keys.pl-small .pl-me { max-width: calc(100cqi - 200px); }
  .pl.pl-keys.pl-keys .pl-play { width: 100%; min-height: 72px; font-size: calc(36px * var(--pl-size)); }
}
`;


/** The words stand straight on the live picture: a column at the left, or under the picture on a tall window. */
const ON_PICTURE = `.pl.ui.pl-onpic.pl-open-work .pl-sheet { inset: 68px auto 0 0; width: calc(max(24px, 4cqi) + min(40cqi, 540px)); background: none; -webkit-backdrop-filter: none; backdrop-filter: none; -webkit-mask: linear-gradient(#0000, #000 20px); mask: linear-gradient(#0000, #000 20px); }
.pl.ui.pl-onpic.pl-open-work .pl-sheet::before { display: none; }
.pl.ui.pl-onpic .pl-page.pl-onwork { max-width: none; margin: 0; padding: 14px 8px 48px max(24px, 4cqi); color: var(--pl-fg, var(--pl-ink)); }
.pl.ui.pl-onpic .pl-onwork h2 { font-weight: 700; font-synthesis-weight: none; font-size: calc(clamp(44px, 5.6cqi, 88px) * var(--pl-size)); line-height: 0.95; letter-spacing: -0.02em; overflow-wrap: break-word; }
.pl.ui.pl-onpic .pl-onwork .pl-by { font-size: calc(25px * var(--pl-size)); margin-top: 16px; }
.pl.ui.pl-onpic .pl-onwork .pl-more { font-size: calc(15px * var(--pl-size)); font-weight: 700; opacity: 0.8; margin-top: 4px; }
.pl.ui.pl-onpic .pl-onwork p:not(.pl-by):not(.pl-more):not(.pl-video):not(.pl-links) { font-size: calc(18px * var(--pl-size)); max-width: 34em; }
.pl.ui.pl-onpic .pl-onwork .pl-word { text-shadow: none; }
.pl.ui.pl-onpic .pl-onwork .pl-play { font-size: calc(72px * var(--pl-size)); }
.pl.pl-onpic .pl-onwork .pl-thumbs { grid-template-columns: 1fr; gap: 14px; }
.pl.pl-onpic .pl-onwork .pl-thumb { display: block; width: 74%; min-height: 44px; padding: 0; cursor: pointer; color: inherit; border: 0; background: none; transition: width 0.5s cubic-bezier(0.2, 1.5, 0.4, 1); }
.pl.pl-onpic .pl-onwork .pl-thumb[aria-pressed="true"] { width: 100%; outline: 4px solid currentColor; outline-offset: 0; }
.pl.pl-onpic .pl-onwork .pl-thumbs img { display: block; width: 100%; height: auto; -webkit-mask: none; mask: none; }
.pl.ui.pl-onpic .pl-onwork .pl-turns { justify-content: flex-start; }
.pl.ui.pl-onpic .pl-onwork .pl-turn { max-width: 100%; margin: 0; text-align: left; }
.pl.ui.pl-onpic .pl-onwork .pl-turn small { display: none; }
.pl.ui.pl-onpic .pl-onwork .pl-turn span { font-size: calc(38px * var(--pl-size)); font-style: italic; }
.pl.ui.pl-onpic .pl-onwork .pl-turn span::after { content: ' \\2192'; }
.pl.ui.pl-onpic.pl-open-work .pl-close { left: max(12px, 2.6cqi); right: auto; }
.pl.ui.pl-onpic.pl-open-work .pl-nav { display: flex; right: max(14px, 1.6cqi); max-width: calc(100% - 120px); }
.pl.ui.pl-onpic.pl-open-work .pl-nav a, .pl.ui.pl-onpic.pl-open-work .pl-close { color: var(--pl-fg, var(--pl-ink)); text-shadow: none; }
.pl.ui.pl-onpic.pl-open-work .pl-nav::before { display: none; }
.pl.ui.pl-onpic.pl-open-work .pl-nav a, .pl.ui.pl-onpic.pl-open-work .pl-close { text-decoration: underline; text-decoration-thickness: 1px; text-underline-offset: 7px; }
@container (max-aspect-ratio: 9/10) {
  .pl.ui.pl-onpic.pl-open-work .pl-sheet { inset: 45cqh 0 0 0; width: auto; }
  .pl.ui.pl-onpic .pl-page.pl-onwork { padding: 16px 18px 40px; }
  .pl.ui.pl-onpic .pl-onwork h2 { font-size: calc(13.5cqi * var(--pl-size)); }
  .pl.ui.pl-onpic .pl-onwork .pl-play { font-size: calc(52px * var(--pl-size)); }
  .pl.ui.pl-onpic.pl-open-work .pl-nav { left: auto; top: calc(env(safe-area-inset-top) + 10px); justify-content: flex-end; }
}
`;

/** A project as a disc menu: a big title, a list with little arrows beside the chosen line, and the views it leads to. */
const DISC = `.pl.ui.pl-disc.pl-open-work .pl-sheet { background: none; -webkit-backdrop-filter: none; backdrop-filter: none; overflow: hidden; }
.pl.ui.pl-disc.pl-open-work .pl-sheet::before { display: none; }
/* (visibility must not ease, or the first line cannot take the keyboard) */
.pl.ui.pl-disc main, .pl.ui .pl-discwork * { transition-property: transform, opacity, color; }
.pl.ui.pl-disc.pl-open-work .pl-nav, .pl.ui.pl-disc.pl-open-work .pl-close { display: none !important; }
.pl.ui.pl-disc main { height: 100%; }
.pl.ui.pl-disc .pl-page.pl-discwork { position: absolute; ${TV_BOX} container-type: size; overflow: hidden; max-width: none; margin: 0; padding: 0; text-align: center; color: var(--pl-fg, #f4f1ea); text-shadow: 0 2px 3px #000, 0 0 14px #000c; transition: opacity 0.35s; }
${Array.from({ length: 13 }, (_, n) => `.pl-discwork.pl-n${n + 4} { --pl-n: ${n + 4}; }`).join('\n')}
@container (max-aspect-ratio: 8/10) { .pl.ui.pl-disc .pl-page.pl-discwork { ${TV_BOX_TALL} } }
@container (max-height: 499px) and (min-aspect-ratio: 8/10) { .pl.ui.pl-disc .pl-page.pl-discwork { ${TV_BOX_LOW} } }
.pl.ui.pl-disc:not(.pl-arrived) .pl-page.pl-discwork { opacity: 0; pointer-events: none; }
.pl.ui .pl-discwork .pl-view { display: none; position: absolute; inset: 0; flex-direction: column; align-items: center; padding: 6cqh 6cqi 4cqh; overflow: auto; overscroll-behavior: contain; }
.pl.ui .pl-discwork[data-view="main"] .pl-view-main, .pl.ui .pl-discwork[data-view="scenes"] .pl-view-scenes, .pl.ui .pl-discwork[data-view="shot"] .pl-view-shot, .pl.ui .pl-discwork[data-view="credits"] .pl-view-credits, .pl.ui .pl-discwork[data-view="play"] .pl-view-play { display: flex; }
.pl.ui .pl-discwork h2 { max-width: 88cqi; font-size: min(13cqh, 78cqi / var(--pl-n, 8) * 1.45); line-height: 0.98; overflow-wrap: break-word; text-wrap: balance; }
.pl.ui .pl-discwork h3 { margin: 0; font-size: clamp(28px, 6cqh, 46px); }
.pl.ui .pl-discwork .pl-by { font-style: normal; font-weight: 700; margin: 2.4cqh auto 0; font-size: clamp(17px, 2.6cqh, 24px); }
.pl.ui .pl-discwork .pl-by i { margin-left: 0.7em; font-style: normal; color: var(--pl-bg, var(--pl-accent)); }
.pl.ui .pl-discwork .pl-prize { margin: 2.4cqh 0 0; font-size: 16px; font-weight: 400; color: var(--pl-bg, var(--pl-accent)); }
.pl-discwork .pl-menu { list-style: none; display: flex; flex-direction: column; align-items: center; gap: 2px; margin: 0; padding: 0; }
.pl-discwork .pl-main-menu { margin-top: auto; padding-top: 16px; }
.pl-discwork .pl-foot-menu { flex-direction: row; flex-wrap: wrap; justify-content: center; gap: 0 clamp(8px, 3cqi, 34px); margin-top: auto; padding-top: 10px; }
.pl-discwork .pl-item { position: relative; display: inline-flex; align-items: center; justify-content: center; min-height: max(44px, 7.4cqh); min-width: min(62cqi, 260px); padding: 2px 34px; border: 0; background: none; color: inherit; cursor: pointer; font: 700 clamp(24px, 4.8cqh, 36px)/1.1 var(--pl-font); font-synthesis-weight: none; text-decoration: none; text-shadow: inherit; }
.pl-discwork .pl-main-menu li:first-child .pl-item { font-size: clamp(44px, 9cqh, 68px); min-height: max(60px, 11cqh); }
.pl-discwork .pl-foot-menu .pl-item { min-width: 64px; font-size: clamp(21px, 3.6cqh, 30px); }
.pl-discwork .pl-item.on { color: var(--pl-bg, var(--pl-accent)); }
.pl-discwork .pl-item.on::before, .pl-discwork .pl-item.on::after { content: ''; position: absolute; top: 50%; margin-top: -10px; border: 10px solid transparent; }
.pl-discwork .pl-item.on::before { left: 0; border-left-color: currentColor; border-left-width: 16px; }
.pl-discwork .pl-item.on::after { right: 0; border-right-color: currentColor; border-right-width: 16px; }
.pl-discwork .pl-item:focus-visible { outline: none; }
.pl-discwork .pl-grid { list-style: none; flex: 1; min-height: 0; display: flex; flex-wrap: wrap; align-content: center; justify-content: center; gap: 12px; margin: 0; padding: 2cqh 0; width: min(100%, 1100px); }
.pl-discwork .pl-grid li { width: min(29%, 25cqh); min-width: 104px; }
.pl-discwork .pl-scene { display: block; width: 100%; min-width: 0; min-height: 0; aspect-ratio: 4 / 3; padding: 6px 5px; border-radius: 3px; background: #e9e2d0; box-shadow: 0 6px 16px #000b; transition: transform 0.2s cubic-bezier(0.2, 1.8, 0.4, 1); }
.pl-discwork .pl-scene img { display: block; width: 100%; height: 100%; object-fit: cover; }
.pl-discwork .pl-scene.on { background: var(--pl-bg, var(--pl-accent)); transform: scale(1.07) rotate(-1deg); }
.pl-discwork .pl-scene.on::before, .pl-discwork .pl-scene.on::after { display: none; }
.pl-discwork .pl-text { align-self: flex-start; max-width: 62ch; text-align: left; margin-top: 0; }
.pl-discwork .pl-text .pl-item { min-width: 0; margin-top: 8px; font-size: clamp(36px, 8cqh, 60px); color: var(--pl-bg, inherit); }
.pl-discwork .pl-text .pl-item:not(.on) { padding-left: 0; }
.pl.ui .pl-discwork .pl-text p { margin: 0 0 12px; font-size: clamp(16px, 2.4cqh, 20px); }
.pl.ui .pl-discwork .pl-text h3 { margin-bottom: 12px; }
.pl.ui .pl-discwork .pl-text .pl-by { margin: 0 0 8px; }
.pl-discwork .pl-text .pl-word { color: var(--pl-bg, inherit); text-shadow: inherit; }
.pl.ui .pl-discwork .pl-view-play { padding: 0 0 8px; background: #000; }
.pl.ui .pl-discwork .pl-view-play .pl-video { flex: 1; min-height: 0; width: 100%; margin: 0; display: grid; place-items: center; }
.pl-discwork .pl-view-play .pl-video :is(iframe, video) { height: 100%; aspect-ratio: auto; }
.pl:not(.ui) .pl-discwork .pl-menu { align-items: flex-start; }
@container (max-aspect-ratio: 9/10) {
  .pl.ui .pl-discwork h2 { font-size: min(10cqh, 84cqi / var(--pl-n, 8) * 1.45); }
  .pl-discwork .pl-main-menu li:first-child .pl-item { font-size: clamp(40px, 7cqh, 52px); }
  .pl-discwork .pl-grid li { width: 42%; }
  .pl-discwork .pl-view-play .pl-video :is(iframe, video) { height: auto; aspect-ratio: 16 / 9; }
}
`;

/** Disc menus with a layout of their own for each project, a disc that spins before the menu pops in, and faint scan lines. */
const M = '.pl.ui .pl-discwork';
const MENUS = `${M} .pl-view:not(.pl-view-play)::after { content: ''; position: fixed; inset: 0; pointer-events: none; background: repeating-linear-gradient(#0000 0 2px, #0000002e 2px 3px); }
${M} h2 { overflow-wrap: normal; }
${M} .pl-subhead { align-self: stretch; display: flex; align-items: baseline; flex-wrap: wrap; gap: 0 14px; text-align: left; }
${M} .pl-subhead p { margin: 0; font-weight: 700; }
${M} :is(.pl-subhead, .pl-text) h3 { color: var(--pl-bg, var(--pl-accent)); font-family: var(--pl-font); }
${M} .pl-item:is(.pl-text *, .pl-foot-menu *).on::after { display: none; }
${M} .pl-foot-menu .pl-item { padding: 2px 6px 2px 26px; }
${M} .pl-foot-menu .pl-item.on::before { border-width: 8px 0 8px 13px; margin-top: -8px; left: 6px; }
${M} .pl-text .pl-item.on::before { border-width: 0.36em 0 0.36em 0.5em; margin-top: -0.36em; }
${M} .pl-text .pl-item { padding-left: 0.8em; }
${M} .pl-text .pl-by { color: var(--pl-bg, var(--pl-accent)); font-size: 17px; font-weight: 400; }
${M} .pl-text p { font-size: 17px; }
${M} .pl-text .pl-more { font-weight: 700; }
${M} .pl-text .pl-did { font-size: 20px; font-weight: 700; line-height: 1.35; }
${M} .pl-text .pl-prize { margin: 0 0 12px; font-size: 17px; }
${M} .pl-grid { display: grid; align-content: center; justify-content: center; gap: 10px; width: 100%; max-width: none; }
${M} .pl-grid.pl-g2 { grid-template-columns: repeat(2, min(43cqi, 30cqh)); }
${M} .pl-grid.pl-g3 { grid-template-columns: repeat(3, min(28cqi, 27cqh)); }
${M} .pl-grid.pl-g4 { grid-template-columns: repeat(4, min(21cqi, 27cqh)); }
${M} .pl-grid li { width: auto; min-width: 0; }
${M}:is(.pl-m-stair, .pl-m-pop, .pl-m-strip, .pl-m-studio) .pl-item, ${M} .pl-foot-menu .pl-item { font-family: var(--pl-own, var(--pl-font)); }
${M}:is(.pl-m-stair, .pl-m-strip) .pl-item { font-weight: 400; }
${M}.pl-m-stair .pl-main-menu .pl-item { font-size: clamp(19px, 3.8cqh, 30px); padding-left: 8px; }
${M}.pl-m-pop .pl-main-menu .pl-item { font-size: clamp(24px, 4.4cqh, 34px); }
${M}:is(.pl-m-stair, .pl-m-pop) .pl-main-menu li:first-child .pl-item { font-size: clamp(40px, 7.5cqh, 62px); }
.pl.ui.pl-ix-teletext .pl-discwork :is(p, .pl-word) { font-family: system-ui, sans-serif; }
.pl.ui.pl-disc.pl-arrived .pl-discwork[data-view="main"] .pl-view-main > * { animation: pl-menuin 0.45s 0.62s cubic-bezier(0.2, 1.5, 0.4, 1) backwards; }
.pl.ui.pl-disc.pl-arrived .pl-discwork[data-view="main"] .pl-view-main::before { content: ''; position: absolute; left: 50%; top: 50%; width: 120px; height: 120px; margin: -60px; border-radius: 50%; background: radial-gradient(#000 0 12px, #ddd 13px 22px, #0000 23px), conic-gradient(#7df, #f7d, #fd7, #7fa, #7df); opacity: 0; animation: pl-discspin 0.62s linear; }
@keyframes pl-discspin { 0%, 90% { opacity: 1; } to { opacity: 0; rotate: 720deg; } }
@keyframes pl-menuin { from { opacity: 0; scale: 1.04 0.96; } }
@media (prefers-reduced-motion: reduce) { .pl.ui.pl-disc.pl-arrived .pl-discwork * { animation: none !important; } }
${M}.pl-m-list .pl-view-main, ${M}.pl-m-stair .pl-view-main, ${M}.pl-m-studio .pl-view-main { align-items: flex-start; text-align: left; }
.pl.ui .pl-discwork:is(.pl-m-list, .pl-m-stair, .pl-m-studio) .pl-by { margin-left: 0; }
${M}:is(.pl-m-list, .pl-m-stair) .pl-main-menu { align-items: flex-start; }
${M}:is(.pl-m-list, .pl-m-stair) .pl-main-menu .pl-item { min-width: 0; justify-content: flex-start; padding-left: 32px; text-align: left; }
${M}:is(.pl-m-list, .pl-m-stair) .pl-main-menu .pl-item.on::after { display: none; }
${M}.pl-m-stair .pl-main-menu li:nth-child(2) { margin-left: 5cqi; }
${M}.pl-m-stair .pl-main-menu li:nth-child(3) { margin-left: 10cqi; }
${M}.pl-m-stair .pl-main-menu li:nth-child(4) { margin-left: 15cqi; }
${M}.pl-m-stair .pl-main-menu li:nth-child(5) { margin-left: 20cqi; }
${M}.pl-m-stair .pl-main-menu .pl-item.on { text-decoration: underline; text-decoration-thickness: 4px; text-underline-offset: 7px; }
${M}.pl-m-stair .pl-main-menu .pl-item.on::before { display: none; }
${M}.pl-m-pop .pl-head { rotate: -3deg; }
${M}.pl-m-pop h2 { color: #ffd814; text-shadow: 0.05em 0.06em 0 #b3101c, 0 0.1em 0.25em #000; }
${M}.pl-m-pop .pl-main-menu { gap: 11px; }
${M}.pl-m-pop .pl-main-menu li:nth-child(odd) { rotate: -2deg; }
${M}.pl-m-pop .pl-main-menu li:nth-child(even) { rotate: 1.5deg; margin-left: 22px; }
${M}.pl-m-pop .pl-main-menu .pl-item { min-width: 0; padding: 2px 10px; text-shadow: 0.07em 0.08em 0 #160503, 0 0 16px #000; }
${M}.pl-m-pop .pl-main-menu .pl-item.on { color: #ffd814; transform: rotate(-4deg) scale(1.1); text-shadow: 0.07em 0.08em 0 #b3101c, 0 0 16px #000; }
${M}.pl-m-pop .pl-main-menu .pl-item.on::before, ${M}.pl-m-pop .pl-main-menu .pl-item.on::after { display: none; }
${M}.pl-m-strip h2 { color: var(--pl-bg, var(--pl-accent)); }
.pl-discwork .pl-reel { list-style: none; display: flex; justify-content: center; gap: 10px; align-self: stretch; margin: auto -6cqi 0; padding: 16px 8px; background: radial-gradient(circle, #d8d2c4 2.5px, #0000 3.5px) 0 1px / 16px 12px repeat-x, radial-gradient(circle, #d8d2c4 2.5px, #0000 3.5px) 0 100% / 16px 12px repeat-x, #0a0806; rotate: -2deg; }
.pl-discwork .pl-reel li { flex: 0 1 210px; min-width: 0; }
.pl-discwork .pl-frame { display: block; width: 100%; min-height: 44px; aspect-ratio: 4 / 3; padding: 0; border: 0; background: none; cursor: pointer; transition: transform 0.25s cubic-bezier(0.2, 1.8, 0.4, 1); }
.pl-discwork .pl-frame:is(:hover, :focus-visible) { transform: scale(1.12); }
.pl-discwork .pl-frame img { display: block; width: 100%; height: 100%; object-fit: cover; }
${M}.pl-m-strip .pl-main-menu { flex-direction: row; flex-wrap: wrap; justify-content: center; gap: 0 2cqi; margin-top: 3cqh; }
${M}.pl-m-strip .pl-main-menu .pl-item { min-width: 0; padding: 8px 14px; font-size: clamp(21px, 4cqh, 30px); }
${M}.pl-m-strip .pl-main-menu .pl-item.on::before { left: 50%; top: -4px; margin: 0 0 0 -8px; border: 8px solid transparent; border-top: 12px solid currentColor; }
${M}.pl-m-strip .pl-main-menu .pl-item.on::after { display: none; }
${M}.pl-m-studio .pl-main-menu { display: grid; grid-template-columns: repeat(2, minmax(0, 260px)); gap: 4px 18px; align-items: center; align-self: stretch; }
${M}.pl-m-studio .pl-main-menu li:first-child { grid-column: 1 / -1; }
${M}.pl-m-studio .pl-main-menu .pl-item { min-width: 0; justify-content: flex-start; padding: 4px 4px 4px 28px; font-size: clamp(22px, 4cqh, 30px); }
${M}.pl-m-studio .pl-main-menu .pl-item { white-space: nowrap; }
@container (max-width: 420px) { ${M}.pl-m-studio .pl-main-menu .pl-item { font-size: min(21px, 5.6cqi); padding-left: 24px; } }
${M}.pl-m-studio .pl-main-menu .pl-item::before { content: ''; position: absolute; left: 4px; top: 50%; width: 12px; height: 12px; margin-top: -6px; border: 0; border-radius: 50%; background: #fff5; box-shadow: 0 0 0 2px #000; }
${M}.pl-m-studio .pl-main-menu .pl-item.on::before { background: currentColor; box-shadow: 0 0 0 2px #000, 0 0 10px currentColor; }
${M}.pl-m-studio .pl-main-menu .pl-item.on::after { display: none; }
${M}.pl-m-studio .pl-main-menu li:first-child .pl-item { font-size: clamp(40px, 8cqh, 68px); min-height: max(60px, 11cqh); }
${M} .pl-view-shot .pl-foot-menu { flex-wrap: wrap; }
${M} .pl-view-shot .pl-foot-menu .pl-item { min-width: 0; }
${M}.pl-m-studio h2 { color: var(--pl-bg, var(--pl-accent)); }
${M}.pl-m-pop .pl-view-main { align-items: flex-start; text-align: left; }
.pl.ui .pl-discwork.pl-m-pop .pl-by { margin-left: 0; }
${M}.pl-m-pop .pl-main-menu { align-items: flex-start; }
`;

/** A very large name over the picture; page-ui.ts sizes and places it. */
const BIG = `.pl.ui .pl-big { z-index: 1; margin: 0; left: 0; top: 0; width: max-content; pointer-events: none; text-align: center; font-weight: 700; font-synthesis-weight: none; line-height: 0.92; letter-spacing: -0.025em; text-wrap: balance; overflow-wrap: break-word; text-shadow: 0 0 0.05em rgb(var(--pl-halo) / calc(var(--pl-halo-on) * 0.75)), 0 0 0.16em rgb(var(--pl-halo) / calc(var(--pl-halo-on) * 0.6)), 0 0.03em 0.5em rgb(var(--pl-halo) / calc(var(--pl-halo-on) * 0.5)); transition: opacity 0.35s; }
.pl:not(.ui) .pl-big { display: none; }
.pl.ui .pl-big-name span { display: block; }
.pl.ui.pl-open .pl-big { opacity: 0 !important; }
.pl.ui.pl-bigt.pl-same .pl-me { visibility: hidden; }
.pl.ui.pl-bigt.pl-at-low .pl-cap h2 { font-style: italic; }
.pl.ui.pl-bigt .pl-nav a, .pl.ui.pl-onpic.pl-open-work .pl-close { font-size: 31px; }
@container (max-width: 700px) { .pl.ui.pl-bigt .pl-nav a, .pl.ui.pl-onpic.pl-open-work .pl-close { font-size: 22px; } }
`;

const TAG = `.pl.ui .pl-tag { z-index: 2; left: 0; top: 0; max-width: min(360px, 90cqi); padding: 8px 12px 9px; background: #161412; color: #f4f2ed; pointer-events: none; }
.pl-tag b { display: block; font: italic 400 28px/1.05 var(--pl-font); }
.pl-tag small { display: block; margin-top: 3px; font: 13px/1.3 system-ui, sans-serif; }
.pl:not(.ui) .pl-tag, .pl.ui.pl-open .pl-tag { display: none; }
@media (hover: none) { .pl.ui .pl-tag { display: none; } }
`;

const NO_CAPTION = `.pl.ui .pl-cap { display: none; }
.pl.ui.pl-at-none:not(.pl-open) .pl-hint:not(.pl-gone) { opacity: 1; }
.pl.ui.pl-at-none .pl-hint { left: 16px; right: auto; transform: none; bottom: calc(env(safe-area-inset-bottom) + 18px); font-size: clamp(18px, 2cqi, 30px); color: var(--pl-accent); text-shadow: 0 0 3px #000, 0 0 10px #000; }
.pl.ui.pl-at-none:has(.pl-hint):not(.pl-open) .pl-nav { top: auto; bottom: calc(env(safe-area-inset-bottom) + 6px); }
@container (max-width: 700px) {
  .pl.ui.pl-at-none .pl-hint { left: 50%; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 58px); white-space: nowrap; }
  .pl.ui.pl-at-none.pl-small:has(.pl-hint):not(.pl-open) .pl-nav { top: auto; left: 0; right: 0; max-width: none; justify-content: center; gap: 0 40px; }
}
`;

const NO_NAME = `.pl.ui.pl-noname .pl-me { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
`;

const MIDDLE = `.pl.ui.pl-at-low.pl-mid .pl-cap { left: 23cqi; width: 54cqi; max-width: none; text-align: center; }
.pl-at-low.pl-mid .pl-go { margin-left: auto; margin-right: auto; }
@container (max-width: 700px) {
  .pl.ui.pl-at-low.pl-mid .pl-cap { left: 12px !important; right: 12px !important; width: auto; text-align: center !important; }
  .pl.ui.pl-at-low.pl-mid .pl-cap p { max-width: none; }
  .pl.ui.pl-at-low.pl-mid .pl-go { position: static; }
}
`;

/** A shadow close round the letters instead of a cloud behind the words. */
const TIGHT = `.pl.ui.pl-tight .pl-me::before, .pl.ui.pl-tight .pl-cap::before, .pl.ui.pl-tight .pl-nav::before { display: none; }
.pl.ui.pl-tight:not(.pl-open) :is(.pl-me, .pl-cap, .pl-nav a, .pl-foot a, .pl-hint) { text-shadow: 0 0 2px rgb(var(--pl-halo)), 0 0 3px rgb(var(--pl-halo)), 0 0 5px rgb(var(--pl-halo)), 0 0 9px rgb(var(--pl-halo) / 0.95), 0 0 16px rgb(var(--pl-halo) / 0.8), 0 1px 24px rgb(var(--pl-halo) / 0.7); }
`;

/** The title fonts: `.pl-tn` on a project's article. */
export const titleFontCss = (count: number): string => Array.from({ length: count }, (_, n) => `.pl .pl-t${n} :is(h2, h3) { font-family: PageTitle${n}, var(--pl-font); }\n.pl .pl-t${n} { --pl-own: PageTitle${n}, var(--pl-font); }\n`).join('');

export const LIVE_LOOK_CSS = { beside: BESIDE, soft: SOFT, hintTop: HINT_TOP, front: FRONT, screens: SCREENS, top: TOP, keys: KEYS, poster: POSTER, onPicture: ON_PICTURE, disc: DISC, menus: MENUS, big: BIG, tag: TAG, noCaption: NO_CAPTION, noName: NO_NAME, middle: MIDDLE, tight: TIGHT } as const;
