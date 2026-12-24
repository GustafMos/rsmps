/**
 * The optional looks of a live page. Each block is written into a page's stylesheet only when its setting is on
 * (live-page.ts). Nothing here holds user text.
 */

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
.pl.ui.pl-at-front .pl-hint { left: 50%; right: auto; transform: translateX(-50%); bottom: calc(env(safe-area-inset-bottom) + 108px); white-space: nowrap; font-weight: 700; opacity: 1; text-shadow: 0 0 2px #14080a, 0 0 4px #14080a, 0 0 10px #14080a; color: #fff; }
.pl.ui.pl-at-front .pl-hint.pl-gone, .pl.ui.pl-at-front.pl-open .pl-hint { opacity: 0; }
.pl.ui.pl-at-front .pl-foot { bottom: calc(env(safe-area-inset-bottom) + 100px); }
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
.pl.ui.pl-screens .pl-index h2.pl-unseen { position: static; width: auto; height: auto; clip-path: none; margin: -54px 0 26px; font-size: clamp(24px, 3cqi, 44px); }
.pl-screens .pl-wall { grid-template-columns: repeat(auto-fill, minmax(min(100%, 230px), 1fr)); gap: 18px; }
.pl-screens .pl-wall li { aspect-ratio: auto; display: flex; }
.pl-screens a.pl-tile { position: static; display: flex; flex-direction: column; width: 100%; padding: 12px 14px 16px; border-radius: 22px; background: var(--pl-bg, #3a2a33); color: var(--pl-fg, #fff); transition: transform 0.4s cubic-bezier(0.3, 2, 0.4, 1); }
.pl-screens a.pl-tile:hover, .pl-screens a.pl-tile:focus-visible { transform: scale(1.05) rotate(-1.2deg); }
.pl-screens .pl-wall:has(.pl-tile:hover) .pl-tile:not(:hover) { opacity: 1; }
.pl.pl-screens a.pl-tile:focus-visible { outline: 3px solid #fff; outline-offset: 3px; }
.pl-screens .pl-cloud { position: static; display: block; aspect-ratio: 16 / 9; margin-bottom: 12px; border-radius: 9% / 15%; background: rgb(0 0 0 / 0.3); box-shadow: 0 0 0 5px #100a0c; -webkit-mask: none; mask: none; transition: none; }
.pl-screens .pl-tile:hover .pl-cloud, .pl-screens .pl-tile:focus-visible .pl-cloud { transform: none; }
.pl-screens .pl-name { position: static; text-shadow: none; }
.pl-screens .pl-name b { font-size: 15px; line-height: 1.4; overflow-wrap: anywhere; }
.pl-screens .pl-name span { font-size: 13px; font-weight: 600; }
.pl.ui.pl-screens.pl-open-index .pl-sheet::before { background: linear-gradient(#140b10 55%, rgb(20 11 16 / 0)); }
.pl.ui.pl-screens.pl-open-index .pl-close { color: #fff; }
@container (max-width: 560px) {
  .pl.ui.pl-screens.pl-open .pl-index { padding-top: 120px; }
  .pl.ui.pl-screens .pl-index h2.pl-unseen { margin-top: -16px; }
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
@container (max-aspect-ratio: 9/10) {
  .pl.ui.pl-top:not(.pl-small) .pl-me h1 { font-size: calc(6.5cqi * var(--pl-size)); line-height: 1.35; }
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
.pl.ui .pl-poster h2 { margin: -58px 0 0; font-size: clamp(24px, 3cqi, 44px); text-shadow: none; }
.pl-poster .pl-both { display: grid; grid-template-columns: 1fr 1fr; gap: clamp(20px, 5cqi, 80px); align-items: center; max-width: 1200px; margin: 0 auto; min-height: calc(100cqh - 170px); }
.pl-poster .pl-pic img { display: block; width: 100%; height: auto; max-height: none; margin: 0; }
.pl.ui .pl-poster .pl-said p { margin: 0 0 14px; font-size: clamp(17px, 1.5cqi, 22px); font-weight: 500; text-shadow: none; }
.pl.ui.pl-open .pl-poster .pl-said p:has(> .pl-word) { display: inline-block; margin: 0 8px 14px 0; }
.pl.pl.ui.pl-open .pl-poster .pl-said p:has(> .pl-word) .pl-word { font-size: 14px; text-shadow: none; }
@container (max-aspect-ratio: 9/10) { .pl.ui .pl-sub.pl-poster { padding-top: 88px; } .pl-poster .pl-both { margin-top: 24px; grid-template-columns: 1fr; } .pl-poster .pl-pic { max-width: 340px; } }
`;

const KEY = ':is(.pl-nav a, .pl-go, .pl-shut, .pl-close, .pl-step, .pl-play, .pl-page .pl-links .pl-word, .pl-sub .pl-word, .pl-arrow:not(.pl-side))';

/** The front keys of an old set: ivory, with a lip; they travel down when pressed. */
const KEYS = `.pl.pl-keys.pl-keys ${KEY} { display: inline-flex; align-items: center; justify-content: center; min-height: 52px; min-width: 56px; padding: 0 18px 8px; border: 0; border-radius: 2px 2px 4px 4px; color: #1c0b00; text-decoration: none; text-shadow: none; letter-spacing: normal; font-style: normal; font-weight: 400; line-height: 1.1;
  background: linear-gradient(90deg, #3a260033 0, #3a260000 9%, #3a260000 91%, #3a260040), linear-gradient(#e6dbc0 0, #fffaec 22%, #fdf6e4 100%);
  box-shadow: inset 0 -9px 0 #cdbe98, inset 0 -11px 0 #fff, 0 0 0 1px #1c0b00, 0 7px 0 #1c0b00, 0 13px 16px #0006; transition: transform 0.15s cubic-bezier(0.3, 2, 0.5, 1), box-shadow 0.15s; }
.pl.pl-keys.pl-keys ${KEY}:hover { transform: translateY(3px); box-shadow: inset 0 -8px 0 #cdbe98, inset 0 -10px 0 #fff, 0 0 0 1px #1c0b00, 0 4px 0 #1c0b00, 0 8px 12px #0006; }
.pl.pl-keys.pl-keys ${KEY}:active { transform: translateY(7px); box-shadow: inset 0 -3px 0 #cdbe98, inset 0 -4px 0 #fff, 0 0 0 1px #1c0b00, 0 2px 4px #0006; transition-duration: 0.12s; }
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

export const LIVE_LOOK_CSS = { beside: BESIDE, front: FRONT, screens: SCREENS, top: TOP, keys: KEYS, poster: POSTER } as const;
