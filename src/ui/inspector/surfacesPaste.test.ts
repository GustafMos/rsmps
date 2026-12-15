import { describe, expect, it } from 'vitest';
import { surfacesFromText } from './SurfacesPanel';
import { newSurface } from '../../engine/lib/projection-map';

describe('pasting a mapping', () => {
  it('takes a copied surfaces list', () => {
    const s = newSurface([]);
    const got = surfacesFromText(JSON.stringify([s]))!;
    expect(got).toHaveLength(1);
    expect(got[0].id).toBe(s.id);
  });
  it('rejects text that is not a surfaces list', () => {
    for (const t of ['hello', '{}', '[]', '[1,2]', 'null', '{"a":1}', '[[1]]']) expect(surfacesFromText(t)).toBeNull();
  });
});
