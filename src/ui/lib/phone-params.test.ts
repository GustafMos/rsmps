import { describe, expect, it } from 'vitest';
import scene from '../../engine/nodes/generate/scene-3d.node';
import { visibleParamsFor } from './phone-params';

const keys = (params: Record<string, unknown>, phone: boolean) => visibleParamsFor(scene as never, params, new Set(), phone).map(([k]) => k);

describe('settings that are only for a computer', () => {
  it('a computer sees Raytraced; ticked, it hides Shadows, Fire shadows, Shininess and Highlight focus and shows the sample counts', () => {
    expect(keys({}, false)).toContain('raytraced');
    expect(keys({}, false)).toContain('shadows');
    const on = keys({ raytraced: true }, false);
    expect(on).toContain('raytraced');
    expect(on).toContain('rtViewSamples');
    expect(on).toContain('rtRenderSamples');
    expect(on).not.toContain('rtQuality');
    for (const k of ['shadows', 'fireShadows', 'specular', 'gloss']) expect(on).not.toContain(k);
    expect(on).toContain('shadowSoftness');
  });

  it('a phone does not see the tick or its quality, and judges the other settings as if the tick were off', () => {
    const ticked = keys({ raytraced: true, rtViewSamples: 64 }, true);
    expect(ticked).not.toContain('raytraced');
    expect(ticked).not.toContain('rtViewSamples');
    expect(ticked).not.toContain('rtRenderSamples');
    // a project made on a computer with the tick on still shows what the tick hides on a computer (the phone draws the normal picture)
    for (const k of ['shadows', 'fireShadows', 'specular', 'gloss']) expect(ticked).toContain(k);
    // and nothing else changes
    expect(keys({ raytraced: true }, true)).toEqual(keys({ raytraced: false }, true));
  });
});
