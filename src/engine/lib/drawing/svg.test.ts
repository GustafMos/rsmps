import { describe, expect, it } from 'vitest';
import { MAX_ITEMS, MAX_POINTS, sampleItems, type Item, type Matrix } from './model';
import { buildMesh } from './outline';
import { MAX_SVG_CHARS, parseColor, readSvg, writeSvg } from './svg';

// a 100 x 100 viewBox: user (50, 50) is the middle, 100 user units are 0.9 drawing units
const wrap = (body: string, head = 'viewBox="0 0 100 100"') => `<svg xmlns="http://www.w3.org/2000/svg" ${head}>${body}</svg>`;
const U = (v: number) => (v - 50) * 0.009;
const read = (body: string) => readSvg(wrap(body));
const one = (body: string) => {
  const { items } = read(body);
  expect(items).toHaveLength(1);
  return items[0];
};
function box(item: Item) {
  const xs = item.subs.flatMap((s) => s.p.filter((_, i) => i % 2 === 0));
  const ys = item.subs.flatMap((s) => s.p.filter((_, i) => i % 2 === 1));
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
}
const near = (got: number[], user: number[], tol = 0.001) => got.forEach((v, i) => expect(Math.abs(v - U(user[i]))).toBeLessThan(tol));

describe('readSvg shapes', () => {
  it.each([
    ['rect', '<rect x="10" y="20" width="30" height="40"/>', [10, 20, 40, 60]],
    ['rounded rect', '<rect x="10" y="20" width="30" height="40" rx="8"/>', [10, 20, 40, 60]],
    ['circle', '<circle cx="50" cy="50" r="20"/>', [30, 30, 70, 70]],
    ['ellipse', '<ellipse cx="50" cy="50" rx="20" ry="10"/>', [30, 40, 70, 60]],
    ['polygon', '<polygon points="10,10 90,10 50,80"/>', [10, 10, 90, 80]],
    ['polyline', '<polyline points="10 10 90 10 50 80" />', [10, 10, 90, 80]],
  ])('%s', (_, body, want) => near(box(one(body)), want));

  it('line has only a stroke', () => {
    const item = one('<line x1="10" y1="10" x2="90" y2="20" stroke="red" stroke-width="2"/>');
    expect(item.fill).toBeUndefined();
    expect(item.stroke).toEqual([1, 0, 0, 1]);
    expect(item.width).toBeCloseTo(0.018, 4);
  });

  it('circle stays within the flattening tolerance', () => {
    const { p } = one('<circle cx="50" cy="50" r="50"/>').subs[0];
    for (let i = 0; i < p.length; i += 2) {
      const j = (i + 2) % p.length;
      const mid = Math.hypot((p[i] + p[j]) / 2, (p[i + 1] + p[j + 1]) / 2);
      expect(0.45 - mid).toBeLessThan(0.0005);
    }
  });

  it.each([
    ['M L H V Z', 'M10 10 L90 10 H90 V90 L10 90 Z', [10, 10, 90, 90]],
    ['relative', 'm10 10 l80 0 h0 v80 h-80 z', [10, 10, 90, 90]],
    ['implicit lineto', 'M10 10 90 10 90 90', [10, 10, 90, 90]],
    ['C and S', 'M10 50 C10 10 50 10 50 50 S90 90 90 50', [10, 20, 90, 80]],
    ['c and s', 'M10 50 c0-40 40-40 40 0 s40 40 40 0', [10, 20, 90, 80]],
    ['Q and T', 'M10 50 Q30 10 50 50 T90 50', [10, 30, 90, 70]],
    ['q and t', 'M10 50 q20-40 40 0 t40 0', [10, 30, 90, 70]],
    ['A', 'M10 50 A40 40 0 0 1 90 50', [10, 10, 90, 50]],
    ['a with packed flags', 'M10 50a40 40 0 0180 0', [10, 10, 90, 50]],
    ['large arc', 'M50 10 A40 40 0 1 1 10 50', [10, 10, 90, 90]],
    ['turned arc, radii too small', 'M10 50 A1 2 90 0 1 90 50', [10, 30, 90, 50]],
  ])('path %s', (_, d, want) => near(box(one(`<path d="${d}" fill="none" stroke="black"/>`)), want));

  it('subpaths, closing and continuing after Z, holes with evenodd', () => {
    const item = one('<path fill-rule="evenodd" d="M10 10H90V90H10Z M30 30H70V70H30Z l5 5"/>');
    expect(item.rule).toBe('evenodd');
    expect(item.subs.map((s) => !!s.closed)).toEqual([true, true, false]);
    near(item.subs[2].p, [30, 30, 35, 35]);
  });

  it('a mistake ends the path there', () => near(box(one('<path d="M10 10 L90 90 L oops 5 5"/>'.replace('<path', '<path stroke="red"'))), [10, 10, 90, 90]));
});

describe('readSvg transforms and styles', () => {
  it('nested transforms, stroke width follows', () => {
    const item = one('<g transform="translate(50,50) scale(2)"><g transform="rotate(90)"><rect x="0" y="0" width="10" height="5" stroke="blue" stroke-width="1"/></g></g>');
    near(box(item), [40, 50, 50, 70]);
    expect(item.width).toBeCloseTo(0.018, 4);
  });
  it('matrix, rotate about a point, skews', () => {
    near(box(one('<rect width="10" height="10" transform="matrix(2 0 0 3 10 20)"/>')), [10, 20, 30, 50]);
    near(box(one('<rect x="50" y="50" width="10" height="10" transform="rotate(180 50 50)"/>')), [40, 40, 50, 50]);
    near(box(one('<rect width="10" height="10" transform="skewX(45)"/>')), [0, 0, 20, 10]);
    near(box(one('<rect width="10" height="10" transform="skewY(45)"/>')), [0, 0, 10, 20]);
  });
  it('default is black fill, no stroke', () => {
    const item = one('<rect width="10" height="10"/>');
    expect(item.fill).toEqual([0, 0, 0, 1]);
    expect(item.stroke).toBeUndefined();
  });
  it('inheritance, style attribute and opacities', () => {
    const item = one('<g fill="#0f0" opacity="0.5" stroke="red"><rect width="10" height="10" fill="blue" style="fill: rgb(255, 0, 255); stroke-width: 3; fill-opacity: 50%" stroke-opacity="0.4"/></g>');
    expect(item.fill).toEqual([1, 0, 1, 0.25]);
    expect(item.stroke).toEqual([1, 0, 0, 0.2]);
    expect(item.width).toBeCloseTo(0.027, 4);
  });
  it('class, tag and id rules of a style sheet', () => {
    const { items } = read('<style><![CDATA[ /* c */ rect { fill: red } .a { fill: #00f } #b{fill:lime} g .a { fill: white } @media print { .a { fill: black } } ]]></style><rect width="9" height="9"/><rect class="x a" width="9" height="9"/><rect id="b" class="a" width="9" height="9"/>');
    expect(items.map((i) => i.fill)).toEqual([[1, 0, 0, 1], [0, 0, 1, 1], [0, 1, 0, 1]]);
  });
  it('display none and visibility hidden are left out, a child can be visible again', () => {
    const { items, skipped } = read('<g display="none"><rect width="9" height="9"/><text>x</text></g><g visibility="hidden"><rect width="9" height="9"/><rect visibility="visible" width="9" height="9"/></g>');
    expect(items).toHaveLength(1);
    expect(skipped).toEqual([]);
  });
  it('colours', () => {
    expect(parseColor('#f00')).toEqual([1, 0, 0, 1]);
    expect(parseColor('#f008')![3]).toBeCloseTo(0.533, 2);
    expect(parseColor('#ff000000')![3]).toBe(0);
    expect(parseColor('rgba(100%, 0%, 0%, .5)')).toEqual([1, 0, 0, 0.5]);
    expect(parseColor('hsl(120, 100%, 50%)')).toEqual([0, 1, 0, 1]);
    expect(parseColor('RebeccaPurple')).toEqual([0.4, 0.2, 0.6, 1]);
    expect(parseColor('currentColor')).toEqual([0, 0, 0, 1]);
    expect(parseColor('nonsense')).toBeNull();
    expect(read('<rect width="9" height="9" fill="none"/>').items).toEqual([]);
  });
  it('a gradient becomes its average colour and is named', () => {
    const { items, skipped } = read('<defs><linearGradient id="a"><stop stop-color="red"/><stop style="stop-color:blue" stop-opacity="0.5"/></linearGradient><linearGradient id="b" xlink:href="#a"/></defs><rect width="9" height="9" fill="url(#b)"/>');
    expect(items[0].fill).toEqual([0.5, 0, 0.5, 0.75]);
    expect(skipped).toEqual(['gradients']);
  });
  it('names what is left out, once each', () => {
    const { items, skipped } = read('<text>a</text><text>b</text><image href="http://x/y.png"/><rect width="9" height="9" filter="url(#f)" mask="url(#m)" clip-path="url(#c)"/><rect width="9" height="9" fill="url(#p)"/><pattern id="p"/>');
    expect(items).toHaveLength(1);
    expect(skipped.sort()).toEqual(['clips', 'filters', 'masks', 'patterns', 'pictures', 'text']);
  });
  it('defs and use, symbol, nested svg', () => {
    const { items } = read('<defs><rect id="r" width="10" height="10"/><symbol id="s" viewBox="0 0 1 1"><rect width="1" height="1"/></symbol></defs><use href="#r" x="20" y="30"/><use xlink:href="#s" x="50" y="50" width="20" height="20"/><svg x="10" y="10" width="20" height="20" viewBox="0 0 2 2"><rect width="2" height="2"/></svg>');
    near(box(items[0]), [20, 30, 30, 40]);
    near(box(items[1]), [50, 50, 70, 70]);
    near(box(items[2]), [10, 10, 30, 30]);
  });
  it('fits the longer side, from width and height or from the shapes', () => {
    const wide = readSvg(wrap('<rect width="200" height="100"/>', 'width="200px" height="100px"')).items[0];
    box(wide).forEach((v, i) => expect(v).toBeCloseTo([-0.45, -0.225, 0.45, 0.225][i], 3));
    const bare = readSvg('<svg><rect x="1000" y="10" width="4" height="2"/></svg>').items[0];
    box(bare).forEach((v, i) => expect(v).toBeCloseTo([-0.45, -0.225, 0.45, 0.225][i], 2));
  });
});

describe('hostile input', () => {
  const quick = (fn: () => void) => {
    const t = performance.now();
    fn();
    expect(performance.now() - t).toBeLessThan(5000);
  };
  it('not an SVG, too large', () => {
    expect(() => readSvg('hello')).toThrow('not an SVG');
    expect(() => readSvg(' '.repeat(MAX_SVG_CHARS + 1))).toThrow('10 MB');
  });
  it('deep nesting is refused', () => quick(() => expect(() => read('<g>'.repeat(100_000))).toThrow('nested')));
  it('billion laughs: entities are never declared', () =>
    quick(() => {
      const r = readSvg(`<!DOCTYPE svg [<!ENTITY a "aaaaaaaaaa"><!ENTITY b "&a;&a;&a;&a;"> ]>${wrap('<style>&b;</style><rect width="9" height="9" fill="&b;"/><text>&b;</text>')}`);
      expect(r.items[0].fill).toEqual([0, 0, 0, 1]);
    }));
  it('use loops end', () =>
    quick(() => {
      expect(read('<g id="a"><use href="#a"/><rect width="9" height="9"/></g>').items).toHaveLength(1);
      expect(read('<defs><g id="a"><use href="#b"/></g><g id="b"><use href="#a"/></g></defs><use href="#a"/>').items).toEqual([]);
      expect(read('<use id="u" href="#u"/>').items).toEqual([]);
    }));
  it('use that multiplies is capped', () =>
    quick(() => {
      let defs = '<rect id="l0" width="1" height="1"/>';
      for (let i = 1; i <= 8; i++) defs += `<g id="l${i}">${`<use href="#l${i - 1}"/>`.repeat(10)}</g>`;
      const r = read(`<defs>${defs}</defs><use href="#l8"/>`);
      expect(r.items.length).toBeLessThanOrEqual(MAX_ITEMS);
      expect(r.skipped).toContain('shapes over the limit');
      // copies that draw nothing are capped too
      const empty = read(`<defs>${defs.replace('width="1"', 'width="0"')}</defs><use href="#l8"/>`);
      expect(empty.skipped).toContain('shapes over the limit');
    }));
  it('long attributes and many gradients copied over and over stay quick', () =>
    quick(() => {
      const defs = `<g id="g" transform="${' '.repeat(1_000_000)}"><rect width="1" height="1"/></g>`;
      expect(read(`<defs>${defs}</defs>${'<use href="#g"/>'.repeat(3000)}`).skipped).toContain('shapes over the limit');
      const stops = `<linearGradient id="s">${'<desc/>'.repeat(50_000)}</linearGradient>`;
      read(`${stops}${Array.from({ length: 3000 }, (_, i) => `<linearGradient id="g${i}" href="#s"/><rect width="1" height="1" fill="url(#g${i})"/>`).join('')}`);
    }));
  it('item and point caps', () =>
    quick(() => {
      const many = read('<rect width="1" height="1"/>'.repeat(MAX_ITEMS + 50));
      expect(many.items).toHaveLength(MAX_ITEMS);
      const big = read(`<circle cx="0" cy="0" r="1e6"/>`.repeat(400));
      expect(big.items.reduce((n, i) => n + i.subs.reduce((m, s) => m + s.p.length / 2, 0), 0)).toBeLessThanOrEqual(MAX_POINTS);
      expect(big.skipped).toContain('shapes over the limit');
    }));
  it('huge and broken numbers', () =>
    quick(() => {
      const r = read('<path d="M0 0 L1e999 5 L10 10"/><circle cx="50" cy="50" r="1e308"/><rect width="1e400" height="5" transform="scale(1e300) scale(1e300)"/><path d="M0 0 A1e308 1e308 0 0 1 9 9 C1e308 0 -1e308 0 1 1"/>');
      for (const item of r.items) for (const s of item.subs) for (const v of s.p) expect(Math.abs(v)).toBeLessThanOrEqual(100);
    }));
  it('unclosed and stray tags, long junk', () =>
    quick(() => {
      expect(readSvg('<svg viewBox="0 0 9 9"><g><rect width="9" height="9"></nope></g></g><path d="M0').items).toHaveLength(1);
      expect(readSvg('<svg viewBox="0 0 9 9"><rect width="9" height="9" fill="red').items).toHaveLength(1);
      read(`<g transform="${'a'.repeat(500_000)}" style="${';:'.repeat(100_000)}" class="${'x '.repeat(100_000)}"/>`);
      read(`<style>${'a'.repeat(300_000)}${'{'.repeat(100_000)}</style><!-- ${'<'.repeat(100_000)}`);
      read('</x>'.repeat(200_000) + '< '.repeat(100_000) + '=/'.repeat(100_000));
    }));
  it('scripts and links elsewhere do nothing', () => {
    const r = read('<script>alert(1)</script><rect onload="alert(1)" width="9" height="9"/><use href="http://example.com/a.svg#x"/><a href="javascript:alert(1)"><circle r="9"/></a>');
    expect(r.items).toHaveLength(2);
    expect(r.skipped).toEqual([]);
  });
});

describe('writeSvg', () => {
  const size = { width: 1600, height: 900 };
  const k = 900;
  const matrix: Matrix = [k, 0, 0, k, 800, 450];
  /** The written file's pixels back to drawing units of the original (such a file is read at the size it had). */
  const back = (items: Item[]) =>
    items.map((item) => {
      const s = 1 / Math.min(size.width, size.height);
      const to = (v: number, i: number) => ((v / s + (i % 2 ? size.height : size.width) / 2) - (i % 2 ? 450 : 800)) / k;
      return { ...item, subs: item.subs.map((sub) => ({ ...sub, p: sub.p.map(to) })), ...(item.width !== undefined ? { width: item.width / s / k } : {}) };
    });
  /** Is each point of `a` within `tol` of a segment of `b`? */
  function covers(a: ArrayLike<number>, b: ArrayLike<number>) {
    let worst = 0;
    for (let i = 0; i < a.length; i += 2) {
      let best = Infinity;
      for (let j = 0; j < b.length; j += 2) {
        const n = (j + 2) % b.length;
        const dx = b[n] - b[j];
        const dy = b[n + 1] - b[j + 1];
        const t = Math.max(0, Math.min(1, ((a[i] - b[j]) * dx + (a[i + 1] - b[j + 1]) * dy) / (dx * dx + dy * dy || 1)));
        best = Math.min(best, Math.hypot(a[i] - b[j] - dx * t, a[i + 1] - b[j + 1] - dy * t));
      }
      worst = Math.max(worst, best);
    }
    return worst;
  }

  it('round trip keeps shapes and styles, smooth curves included', () => {
    const items: Item[] = [
      { id: 'a', subs: [{ p: [-0.4, -0.2, -0.1, 0.2, 0.1, -0.1, 0.3, 0.1] }], smooth: true, stroke: [1, 0, 0, 0.5], width: 0.02 },
      { id: 'b', subs: [{ p: [0, 0, 0.2, 0, 0.2, 0.2, 0, 0.2], closed: true }, { p: [0.05, 0.05, 0.15, 0.05, 0.15, 0.15], closed: true }], fill: [0, 0, 1, 1], rule: 'evenodd' },
      { id: 'c', subs: [{ p: [-0.3, 0.3, -0.2, 0.35, -0.1, 0.3, -0.2, 0.25], closed: true }], smooth: true, fill: [0, 1, 0, 0.25], stroke: [0, 0, 0, 1], width: 0.01 },
      { id: 'd', subs: [{ p: [0.3, 0.3] }], stroke: [1, 1, 1, 1], width: 0.05 },
    ];
    const r = readSvg(writeSvg(items, size, matrix));
    expect(r.skipped).toEqual([]);
    const got = back(r.items);
    expect(got).toHaveLength(items.length);
    got.forEach((g, i) => {
      const want = items[i];
      expect(g.rule).toBe(want.rule);
      expect(!!g.fill).toBe(!!want.fill);
      for (const key of ['fill', 'stroke'] as const) want[key]?.forEach((v, c) => expect(g[key]![c]).toBeCloseTo(v, 2));
      if (want.width) expect(g.width).toBeCloseTo(want.width, 3);
      // the same picture: both outlines, as the renderer would cut them
      const lines = (item: Item) => buildMesh([{ ...item, fill: [0, 0, 0, 1], stroke: undefined, width: 0 }], matrix).tri;
      if (want.subs[0].p.length > 4) {
        const corners = (tri: Float32Array) => Array.from(tri, (v, n) => (v - (n % 2 ? 450 : 800)) / k);
        const a = corners(lines(want));
        for (let n = 0; n < a.length; n += 2) {
          let best = Infinity;
          for (const sub of g.subs) best = Math.min(best, covers([a[n], a[n + 1]], sub.p));
          expect(best).toBeLessThan(0.002);
        }
        for (const sub of g.subs) for (let n = 0; n < sub.p.length; n += 2) {
          let best = Infinity;
          for (let t = 0; t < a.length; t += 6) best = Math.min(best, covers([sub.p[n], sub.p[n + 1]], a.slice(t, t + 6)));
          expect(best).toBeLessThan(0.002);
        }
      }
    });
  });

  it('pressure strokes are one filled outline; erasers come back as erasers', () => {
    const items: Item[] = [
      { id: 'a', subs: [{ p: [-0.3, 0, 0, 0, 0.3, 0], w: [0, 1, 0] }], stroke: [1, 0, 0, 0.5], width: 0.04 },
      { id: 'e', subs: [{ p: [0, -0.1, 0, 0.1] }], stroke: [0, 0, 0, 1], width: 0.03, erase: true },
      { id: 'b', subs: [{ p: [-0.3, 0.2, 0.3, 0.2] }], stroke: [0, 0, 1, 1], width: 0.01 },
      { id: 'f', subs: [{ p: [0.1, 0.1] }], width: 0.03, erase: true },
    ];
    const svg = writeSvg(items, size, matrix);
    expect(svg.match(/<mask /g)).toHaveLength(2);
    const r = readSvg(svg);
    expect(r.skipped).toEqual([]);
    expect(r.items.map((i) => !!i.erase)).toEqual([false, true, false, true]);
    const got = back(r.items);
    expect(got[0].fill![3]).toBeCloseTo(0.5, 2);
    // the outline's height: the full width in the middle, a quarter of it at the ends
    const ys = got[0].subs.flatMap((s) => s.p.filter((_, i) => i % 2));
    expect(Math.max(...ys)).toBeCloseTo(0.02, 3);
    expect(Math.min(...ys)).toBeCloseTo(-0.02, 3);
  });

  it('writes the sample and a blank drawing; holds nothing but numbers and colours', () => {
    const sample = readSvg(writeSvg(sampleItems(), size, matrix));
    expect(sample.skipped).toEqual([]);
    expect(sample.items.length).toBeGreaterThanOrEqual(sampleItems().length);
    const odd = writeSvg([{ id: '"><script>', subs: [{ p: [0, 0, 1, 1] }], stroke: [0, 0, 0, 1], width: 0.1 }], size, matrix);
    expect(odd).not.toContain('script');
    expect(writeSvg([], size, matrix)).toContain('viewBox="0 0 1600 900"');
  });
});
