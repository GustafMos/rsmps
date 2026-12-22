/** Starter formulas for the editor's Recipes menu. Each is a few short lines, works on a single picture, and reads well as a lesson. */

export const DEFAULT_PICTURE_FORMULA = [
  '// Swap red and blue in the dark parts',
  'dark = 1 - step(0.5, bright)',
  'old = r',
  'r = mix(r, b, dark)',
  'b = mix(b, old, dark)',
].join('\n');

export const PICTURE_RECIPES = [
  { label: 'Swap red and blue in the darks', code: DEFAULT_PICTURE_FORMULA },
  {
    label: 'RGB split',
    code: ['// Pull red and blue apart. Value 1 sets how far', 'gap = v1 * 0.04', 'r = redA(x + gap, y)', 'b = blueA(x - gap, y)'].join('\n'),
  },
  {
    label: 'Scan lines',
    code: ['// Dark lines across the picture', 'line = 1 - 0.5 * step(0.5, fract(py / 4))', 'r = r * line', 'g = g * line', 'b = b * line'].join('\n'),
  },
  {
    label: 'Wave',
    code: [
      '// Ripple the picture sideways. Loops once per project loop',
      'dx = sin(y * 20 + phase * tau) * v1 * 0.04',
      'r = redA(x + dx, y)',
      'g = greenA(x + dx, y)',
      'b = blueA(x + dx, y)',
      'a = alphaA(x + dx, y)',
    ].join('\n'),
  },
  {
    label: 'Threshold',
    code: ['// Black and white. Value 1 sets the cut-off', 'white = step(v1, bright)', 'r = white', 'g = white', 'b = white'].join('\n'),
  },
  {
    label: 'Posterize',
    code: ['// Few flat colors. Value 1 sets how many', 'n = 2 + floor(v1 * 6)', 'r = floor(r * n) / n', 'g = floor(g * n) / n', 'b = floor(b * n) / n'].join('\n'),
  },
  {
    label: 'Tearing rows',
    code: [
      '// Rows of the picture slip sideways, a few at a time',
      'row = floor(y * 40) + frame',
      'slip = (rand(row) - 0.5) * 0.15 * step(0.8, rand(row + 99))',
      'r = redA(x + slip, y)',
      'g = greenA(x + slip, y)',
      'b = blueA(x + slip, y)',
    ].join('\n'),
  },
  {
    label: 'Mirror left half',
    code: ['// The right half shows the left half, flipped', 'mx = x > 0.5 ? 1 - x : x', 'r = redA(mx, y)', 'g = greenA(mx, y)', 'b = blueA(mx, y)', 'a = alphaA(mx, y)'].join('\n'),
  },
] as const;
