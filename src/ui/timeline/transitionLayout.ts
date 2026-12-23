/** The sizes of a transition block on the Media Timeline, in px. Pure, so the rules can be tested without a browser. */
export interface TransitionBlockLayout {
  /** Width of the hit area (never under a tap target), centred on the cut. */
  box: number;
  /** Width of the block as drawn: the transition's own length. */
  drawn: number;
  /** Width of one grip's hit area. */
  grip: number;
  /** Whether the grips fit inside the drawn block and still leave a tap area between them. */
  inside: boolean;
  /** The length written in the block, or '' when it does not fit. */
  label: string;
}

export function transitionBlockLayout(seconds: number, pps: number, touch: boolean): TransitionBlockLayout {
  const tap = touch ? 40 : 24;
  const grip = touch ? 40 : 12;
  const drawn = Math.max(6, seconds * pps);
  const inside = drawn >= 2 * grip + tap;
  const text = `${Number(seconds.toFixed(2))} s`;
  // about 7 px a character, plus the drawn grips when they sit inside (kept clear whether selected or not, so selecting moves nothing)
  const need = text.length * 7 + 6 + (inside ? 2 * (touch ? 14 : 8) : 0);
  return { box: Math.max(tap, drawn), drawn, grip, inside, label: drawn >= need ? text : '' };
}

/**
 * A press on the "+" of a cut that starts to move becomes a trim. Null while it still counts as a click; else the edge to trim:
 * 'r' = the end of the clip before the cut, 'l' = the start of the clip after it. `downDx` is where the press was, from the cut;
 * `moveDx` how far the pointer went since. A press right on the cut takes the side it moves away from.
 */
export function cutTrimSide(downDx: number, moveDx: number, touch: boolean): 'l' | 'r' | null {
  if (Math.abs(moveDx) <= (touch ? 6 : 3)) return null;
  if (Math.abs(downDx) > 1) return downDx < 0 ? 'r' : 'l';
  return moveDx < 0 ? 'r' : 'l';
}
