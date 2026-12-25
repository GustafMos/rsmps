/**
 * Where the glass of an open television stands in the window, as CSS. The TV Wall draws the same box (`tubeBox` in
 * engine/lib/tvwall/layout.ts); a disc menu and the teletext pages lay their words out inside it.
 */
const W = 'min(100cqi - 60px, (100cqh - 82px) * 1.55)';
export const TV_BOX = `inset: 24px auto auto calc(50cqi - ${W} / 2); width: calc(${W}); height: calc(100cqh - 82px); border-radius: 26px;`;
export const TV_BOX_TALL = 'inset: 12px auto auto 10px; width: calc(100cqi - 20px); height: calc(100cqh - 58px); border-radius: 26px;';
const LOW = 'min(100cqi - 60px, (100cqh - 56px) * 1.55)';
export const TV_BOX_LOW = `inset: 8px auto auto calc(50cqi - ${LOW} / 2); width: calc(${LOW}); height: calc(100cqh - 56px); border-radius: 26px;`;
/** The power light, on the case under the glass. */
export const TV_LED_X = `calc(50cqi - ${W} / 2 + 23px)`;
export const TV_LED_Y = '38px';
