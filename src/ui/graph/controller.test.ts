import { describe, expect, it } from 'vitest';
import { GraphController } from './controller';

/** A controller whose graph panel has this size (0 x 0 = hidden behind another tab). */
function sized(w: number, h: number) {
  const ctl = new GraphController();
  const size = { w, h };
  ctl.root = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: size.w, height: size.h }),
    style: { setProperty: () => {} },
    toggleAttribute: () => {},
  } as unknown as HTMLElement;
  return { ctl, size };
}
const box = { x: 0, y: 0, w: 1000, h: 400 };

describe('a fit asked for while the graph is hidden', () => {
  it('leaves the view alone and is owed once', () => {
    const { ctl } = sized(0, 0);
    ctl.needsFit = false; // the graph was framed before
    const before = { ...ctl.view };
    ctl.fit(box);
    expect(ctl.view).toEqual(before);
    expect(ctl.takeFit()).toEqual({ later: { bounds: box, maxZoom: 1.2 } });
    expect(ctl.takeFit()).toBeNull();
  });

  it('is cancelled by a pan or zoom before the graph is shown', () => {
    const { ctl } = sized(0, 0);
    ctl.fit(box);
    ctl.zoomAt(0, 0, 1.5);
    expect(ctl.takeFit()).toBeNull();
  });

  it('is forgotten when another document is shown', () => {
    const { ctl } = sized(0, 0);
    ctl.fit(box);
    ctl.resetFit();
    expect(ctl.takeFit()).toEqual({ later: null });
  });

  it('a visible graph is fitted at once', () => {
    const { ctl } = sized(390, 600);
    ctl.needsFit = false;
    ctl.fit(box);
    expect(ctl.view.zoom).toBeLessThan(1);
    expect(ctl.takeFit()).toBeNull();
  });
});

describe('the graph root listeners', () => {
  it('fire when the root is set, not for the same element, and for null', () => {
    const ctl = new GraphController();
    let calls = 0;
    ctl.rootListeners.add(() => calls++);
    const el = {} as HTMLElement;
    ctl.root = el;
    expect(calls).toBe(1);
    ctl.root = el;
    expect(calls).toBe(1);
    ctl.root = null;
    expect(calls).toBe(2);
  });
});
