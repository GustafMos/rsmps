/** Tap chips for the formula editors: each inserts its text where the cursor is. Shared by Image Expression (and Point Expression, with its own words). */
export const PICTURE_CHIPS: readonly string[] = [
  'r', 'g', 'b', 'a', 'x', 'y', 'bright', 'time', 'v1', 'v2',
  ' = ', ' + ', ' - ', ' * ', ' / ', '(', ')', ', ',
  'sin(', 'mix(', 'step(', 'floor(', 'fract(', 'rand(', 'noise(', 'clamp(',
  'redA(x, y)', 'greenA(x, y)', 'blueA(x, y)', 'brightA(x, y)',
];
