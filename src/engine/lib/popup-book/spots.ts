/**
 * The numbers Pop-up Book gives the things in its picture that can be touched (ImageValue.spots), above the section numbers,
 * so that a tap on them opens nothing by itself. Moves "Turn pages" and Page Input read them.
 */
/** A paper part: a tap is left to the book (it hops), a swipe that starts on it still turns the page. */
export const PART_SPOT = 1000;
/** Something the hand takes hold of (a pull tab, a wheel): a stroke that starts on it does not turn the page. */
export const GRAB_SPOT = 2000;
/** The moving picture of section n is WATCH_SPOT + n: a tap asks to watch it. */
export const WATCH_SPOT = 3000;
/** Where the video of section n stands while it is watched: SCREEN_SPOT + n. */
export const SCREEN_SPOT = 4000;
