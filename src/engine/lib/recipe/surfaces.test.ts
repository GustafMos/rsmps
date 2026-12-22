import { beforeAll, describe, expect, it } from 'vitest';
import { checkMesh, isClosed, volume } from '../mesh-tools.testing';
import type { EditMesh } from '../mesh-edit';
import { EXAMPLES, buildRecipe, loadBooleans, recipeState, runRecipe } from './index';
import { TEXT_CHARS } from './text';

const mesh = (text: string) => runRecipe(text).mesh;
const range = (m: EditMesh, a: number) => {
  const c = m.v.filter((_, i) => i % 3 === a);
  return [Math.min(...c), Math.max(...c)];
};
const size = (m: EditMesh) => [0, 1, 2].map((a) => range(m, a)[1] - range(m, a)[0]);
const solid = (m: EditMesh) => {
  checkMesh(m);
  expect(isClosed(m)).toBe(true);
  expect(volume(m)).toBeGreaterThan(0);
};

beforeAll(() => loadBooleans());

describe('shapes', () => {
  it.each([
    'sheet (rect 4 2) 0.2',
    'sheet (rrect 96 29 14) 3 detail=48',
    'sheet (poly 0,0 6,0 6,5 4,5 4,2 2,2 2,5 0,5) 1',
    'loft (ellipse 4 2) 0 (rect 3 3) 2 (ellipse 1 1) 5',
    'blob 1 0,0,0 0.7 1,0.6,0 0.4 2,1,0.2',
    'blob 0,0,0,1 3,0,0,1 blend=0 detail=16',
    'ground 40 30',
    'ground 40 30 cliff=1 edge=0.8 detail=48 seed=7',
    'sweep (rect 1 0.5) (path 0,0,0 0,0,4 3,0,6) twist=90 end=0.3',
    'sweep (rect 0.4 0.2) (path 0,0,0 3,0,0 3,0,3 0,0,3 0,0,0)',
    'box 1 1 1 | ring 1',
    'box 1 1 1 | subdivide all | subdivide all | bump 0.1 0.5 ridge=1',
  ])('%s is closed and looks outward', (text) => solid(mesh(text)));

  it('has the sizes asked for', () => {
    const deck = mesh('sheet (rect 96 29) 3 detail=48');
    expect(size(deck).map((s) => +s.toFixed(3))).toEqual([96, 3, 29]);
    expect(volume(deck)).toBeCloseTo(96 * 29 * 3, 0);
    expect(range(mesh('loft (rect 1 1) 2 (rect 1 1) 5'), 1)).toEqual([2, 5]);
    expect(volume(mesh('loft (rect 2 2) 0 (rect 2 2) 3'))).toBeCloseTo(12, 3);
    const ball = mesh('blob 0,0,0,5');
    expect(volume(ball)).toBeGreaterThan((4 / 3) * Math.PI * 125 * 0.97);
    expect(volume(ball)).toBeLessThan((4 / 3) * Math.PI * 125 * 1.02);
  });

  it('ground: an edge sinks the rim under sea level and leaves land; hills without one stay above', () => {
    const coast = mesh('ground 100 100 cliff=0.8 edge=0.7');
    expect(range(coast, 1)[0]).toBeLessThan(-1);
    expect(range(coast, 1)[1]).toBeGreaterThan(8);
    for (let i = 0; i < coast.v.length; i += 3) if (Math.abs(coast.v[i]) > 49.9) expect(coast.v[i + 1]).toBeLessThan(0);
    expect(JSON.stringify(mesh('ground 100 100 cliff=0.8 edge=0.7'))).toBe(JSON.stringify(coast));
    expect(JSON.stringify(mesh('ground 100 100 cliff=0.8 edge=0.7 seed=2'))).not.toBe(JSON.stringify(coast));
  });

  it('rings and adds', () => {
    const r = mesh('box 1 1 1 | at 5 0 0 | ring 4');
    expect(r.f.length).toBe(24);
    expect(range(r, 2)).toEqual([-5.5, 5.5]);
    expect(range(mesh('box 1 1 1 | at 5 0 0 | ring 4 axis=z'), 1)).toEqual([-5.5, 5.5]);
    expect(mesh('box 1 1 1 | add (box 1 1 1 | at 0 1 0)').f.length).toBe(12);
  });
});

describe('deformers', () => {
  const bar = 'sheet (rect 20 4) 1 detail=80';
  const heightAt = (m: EditMesh, lo: number, hi: number) => Math.max(...m.v.flatMap((y, i) => (i % 3 === 1 && m.v[i - 1] >= lo && m.v[i - 1] <= hi ? [y] : [])));
  it('bends only past from, both ways, then goes straight', () => {
    const up = mesh(`${bar} | bend 30 from=5 to=7`);
    expect(heightAt(up, -10, 4)).toBeCloseTo(0.5, 4);
    expect(range(up, 1)[1]).toBeGreaterThan(1.8);
    const both = mesh(`${bar} | bend 30 from=5 to=7 | bend 30 from=-5 to=-7`);
    expect(range(both, 0)[0]).toBeCloseTo(-range(both, 0)[1], 3);
    expect(heightAt(both, -20, -8)).toBeGreaterThan(1.5);
    expect(heightAt(both, -3, 3)).toBeCloseTo(0.5, 4);
    solid(both);
    // without from the whole bar makes one even arc
    expect(range(mesh(`${bar} | bend 90`), 1)[1]).toBeGreaterThan(2);
  });
  it('curls, tapers and twists', () => {
    expect(range(mesh(`${bar} | curl 1`), 1)[1]).toBeCloseTo(1.5, 3);
    expect(size(mesh('box 2 2 2 | taper 0.5'))).toEqual([2, 2, 2]);
    expect(volume(mesh('box 2 2 2 | taper 0.5'))).toBeLessThan(6);
    expect(size(mesh('box 2 2 2 | twist 45'))[0]).toBeGreaterThan(2.4);
  });
  it('the deck example is five thin layers with both ends kicked up', () => {
    const deck = EXAMPLES[0].text;
    expect(deck.split('\n').length).toBeLessThan(6);
    const m = mesh(deck);
    solid(m);
    expect(size(m)[0]).toBeGreaterThan(92);
    expect(size(m)[2]).toBeCloseTo(29, 1);
    expect(range(m, 1)[1]).toBeGreaterThan(6);
  });
});

describe('text', () => {
  it('writes solid centred letters, and needs the boolean engine only then', async () => {
    const m = mesh('text "CAFE" 10 2');
    solid(m);
    expect(size(m)[1]).toBeGreaterThan(10);
    expect(size(m)[2]).toBeCloseTo(2, 4);
    expect(range(m, 0)[0]).toBeCloseTo(-range(m, 0)[1], 0);
    await expect(buildRecipe('text "A" 1 1 bold=0.2')).resolves.toBeTruthy();
    expect(recipeState('text "Ab 1#" 3 1').error).toBeUndefined();
  });
  it('knows every letter it lists', () => {
    for (const ch of TEXT_CHARS.replace(' ', '')) solid(mesh(`text "${ch}" 6 1`));
  });
});

describe('the kept shapes', () => {
  it('a project with many recipe shapes builds each one once, not on every ask', () => {
    // node faces, the render and the panels ask for every shape in turn
    const texts = Array.from({ length: 60 }, (_, i) => `box ${1 + i * 0.01} 1 1`);
    const first = texts.map((t) => recipeState(t));
    texts.forEach((t, i) => expect(recipeState(t)).toBe(first[i]));
  });
});

describe('errors and old names', () => {
  const error = (text: string) => recipeState(text).error ?? '';
  it.each<[string, RegExp]>([
    ['text CAFE 1 1', /line 1, column \d+: unknown name|in quotes/],
    ['text "CAFE 1 1', /line 1, column 6: this text has no closing quote/],
    ['text "é" 1 1', /no letter "é"/],
    ['box "a" 1 1', /only used by text/],
    ['blob 1 2 3', /line 1, column 6: blob takes balls/],
    ['loft (rect 1 1) 0 (rect 1 1) 0', /heights must rise/],
    ['box 1 1 1 | bend 30 axis=q', /axis must be/],
    ['box 1 1 1 | ring', /ring takes: ring n/],
    ['ground 10 10 detail=900', /detail must be from 8 to 256/],
    ['ground 10 10 hills=2', /no "hills="/],
    ['sweep (rect 1 1) (path 0,0,0 1,0,0 0,0,0)', /doubles back/],
  ])('%s', (text, message) => expect(error(text)).toMatch(message));

  it('a recipe that used a new word as its own name still works', () => {
    expect(mesh('ground = box 1 1 1\nsheet = rect 1 1\ntext = 2\nground | join (slab sheet text)').f.length).toBeGreaterThan(5);
  });
});
