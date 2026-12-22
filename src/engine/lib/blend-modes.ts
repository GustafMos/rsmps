/** The blend modes of Merge and Stack Layers. A mode's place in the list is the number the shader switches on. */
export const BLEND_MODES = [
  { value: 'normal', label: 'Normal' },
  { value: 'add', label: 'Add' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'screen', label: 'Screen' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'darken', label: 'Darken' },
  { value: 'lighten', label: 'Lighten' },
  { value: 'difference', label: 'Difference' },
] as const;

export type BlendMode = (typeof BLEND_MODES)[number]['value'];

/** Stack Layers only (not Merge): 'replace' is the layer instead of what is below, alpha included (what an effect layer uses). */
export const STACK_BLEND_MODES = [...BLEND_MODES, { value: 'replace', label: 'Replace' }] as const;

export type StackBlendMode = (typeof STACK_BLEND_MODES)[number]['value'];

/** `blend(mode, below, above)` on straight (not premultiplied) colour. */
export const BLEND_WGSL = /* wgsl */ `
fn blend(mode: i32, b: vec3f, f: vec3f) -> vec3f {
  switch mode {
    case 1 { return b + f; }
    case 2 { return b * f; }
    case 3 { return 1.0 - (1.0 - b) * (1.0 - f); }
    case 4 { return select(1.0 - 2.0 * (1.0 - b) * (1.0 - f), 2.0 * b * f, b < vec3f(0.5)); }
    case 5 { return min(b, f); }
    case 6 { return max(b, f); }
    case 7 { return abs(b - f); }
    default { return f; }
  }
}
`;
