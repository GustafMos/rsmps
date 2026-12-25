/**
 * Pop-up Book, the spreads as data: one block per spread, one line per paper part. Also the automatic spread made from
 * pictures alone, and the made-up book shown while nothing is written. Pure.
 */

export const KINDS = ['v-fold', 'card', 'rider', 'floating', 'arch', 'movie', 'tab'] as const;
export type Kind = (typeof KINDS)[number];
export const SHAPES = ['sunburst', 'mountains', 'hills', 'wave', 'pagoda', 'cloud', 'star', 'flame', 'tree', 'moon', 'disc', 'sun', 'heart', 'band', 'picture', 'photo', 'arrow', 'gate', 'wheel', 'spiral'] as const;
export type Shape = (typeof SHAPES)[number];
export const MASKS = ['rect', 'arch', 'circle', 'star', 'scallop', 'carriage'] as const;
export type Mask = (typeof MASKS)[number];
export const GROUNDS = ['plain', 'dots', 'stars', 'waves', 'rays', 'road', 'checker'] as const;
export type Ground = (typeof GROUNDS)[number];

export interface PartSpec {
  kind: Kind;
  shape: Shape;
  /** Picture number within the spread, 1 first (0 = none). */
  picture: number;
  mask: Mask;
  colors: string[];
  /**
   * Named numbers of the line: x y z w h d len wide lean yaw alpha spin swing bob on off back. Moving by itself: wave (an arm
   * that waves), rise (comes up again and again, with drift and step), twinkle, orbit. With the pull tab, at 1: gox goy goz
   * (moves), grow, turn (radians), tip (leans), jump (hops).
   */
  n: Record<string, number>;
  back: string;
}

export interface SpreadSpec {
  title: string;
  by: string;
  paper: string;
  label: string;
  ink: string;
  ground: Ground;
  parts: PartSpec[];
}

const isColor = (s: string) => /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(s);

function partOf(words: string[]): PartSpec | null {
  const kind = words.shift()?.toLowerCase() as Kind;
  if (!KINDS.includes(kind)) return null;
  const p: PartSpec = { kind, shape: kind === 'tab' ? 'arrow' : kind === 'arch' ? 'band' : kind === 'movie' ? 'photo' : 'disc', picture: 0, mask: 'rect', colors: [], n: {}, back: '' };
  for (let i = 0; i < words.length; i++) {
    const w = words[i];
    const eq = w.indexOf('=');
    if (eq > 0) {
      const key = w.slice(0, eq).toLowerCase();
      const value = w.slice(eq + 1);
      if (key === 'back') p.back = value;
      else if (Number.isFinite(Number(value))) p.n[key] = Number(value);
    } else if (isColor(w)) p.colors.push(w);
    else if (SHAPES.includes(w.toLowerCase() as Shape)) p.shape = w.toLowerCase() as Shape;
    else if (MASKS.includes(w.toLowerCase() as Mask)) p.mask = w.toLowerCase() as Mask;
    else if (/^\d+$/.test(w)) p.picture = Number(w);
  }
  return p;
}

/** "spread Title | By line | #paper #label #ink ground", then one line per part. */
export function parseSpreads(text: string): SpreadSpec[] {
  const out: SpreadSpec[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('//')) continue;
    if (/^spread(\s|$)/i.test(line)) {
      const [title = '', by = '', look = ''] = line.slice(6).split('|').map((s) => s.trim());
      const words = look.split(/\s+/).filter(Boolean);
      const [paper, label, ink] = words.filter(isColor);
      const base = PALETTES[out.length % PALETTES.length];
      const ground = words.map((w) => w.toLowerCase()).find((w) => GROUNDS.includes(w as Ground)) as Ground | undefined;
      out.push({ title, by, paper: paper ?? base[0], label: label ?? base[1], ink: ink ?? base[2], ground: ground ?? GROUNDS[1 + (out.length % 6)], parts: [] });
      continue;
    }
    const part = partOf(line.split(/\s+/));
    if (part && out.length && out[out.length - 1].parts.length < 24) out[out.length - 1].parts.push(part);
  }
  return out.slice(0, 40);
}

/** paper, label card, ink, then the three colours of the scene. */
export const PALETTES: [string, string, string, string, string, string][] = [
  ['#ff4f9a', '#ffe14d', '#8a0f4f', '#ffa400', '#ffe04a', '#147d8f'],
  ['#2f6bff', '#ffef5e', '#12307a', '#59c3ff', '#8ad8ff', '#5d9b36'],
  ['#e4231b', '#ffd400', '#b3120c', '#ffd400', '#e4231b', '#ff8a1c'],
  ['#4cbe45', '#fff8ef', '#175c14', '#9be15d', '#d8f27a', '#1f8f4d'],
  ['#2a1270', '#ff6fd6', '#1d0a55', '#ff4fc8', '#a06bff', '#2a1a5e'],
  ['#0d7a7f', '#ffb347', '#083d42', '#b4231f', '#ff7b25', '#ffe14d'],
  ['#1a1430', '#ffe68a', '#1a1430', '#4b3d8f', '#2d2560', '#7fe7ff'],
];

/** A good spread when only pictures are given: a sunburst, a land, the pictures on cards and the moving one behind. */
export function autoSpread(i: number, title: string, by: string): SpreadSpec {
  const [paper, label, ink, c1, c2, c3] = PALETTES[i % PALETTES.length];
  const land = ['hills', 'mountains', 'wave'][i % 3];
  const deco = [
    [`floating cloud #ffffff x=-1.1 y=2.3 z=-.9 w=.9`, `floating cloud #ffffff x=1.2 y=2.45 z=-1 w=.7`],
    [`floating star ${c2} x=-1.5 y=2.2 z=-.9 w=.36 spin=1`, `floating star #ffffff x=1.6 y=2.1 z=-.9 w=.34 spin=-1`],
    [`card flame ${c1} ${c2} x=-1.8 z=-.35 h=1.3`, `card flame ${c1} ${c2} x=1.85 z=-.15 h=1`],
    [`card tree ${c3} x=-1.8 z=-.35 h=1.35`, `card tree ${c1} x=1.85 z=-.15 h=1.05`],
  ][i % 4];
  const lines = [
    `spread ${title} | ${by} | ${paper} ${label} ${ink} ${GROUNDS[1 + (i % 6)]}`,
    `v-fold sunburst ${c1} ${c2} w=4.2 h=2.25 z=-1.12`,
    `v-fold ${land} ${c3} ${land === 'mountains' ? '#ffffff' : `${c2} ${c1}`} w=4.4 h=1.05 z=-.85`,
    `movie x=0 y=.55 z=-.55 w=2.15`,
    `card photo 2 arch ${c2} x=-1.45 z=-.05 h=1.15`,
    `card photo 3 circle ${c1} x=1.55 z=.1 h=1`,
    `card photo 4 scallop ${label} x=${i % 2 ? '-.7' : '.6'} z=.35 h=.55`,
    ...deco,
    `tab ${label}`,
  ];
  return parseSpreads(lines.join('\n'))[0];
}

export const DEMO_TEXT = `spread Paper Lanterns | Short film, 2025 | #ff4f9a #ffe14d #8a0f4f dots
v-fold sunburst #ffa400 #ffe04a w=4.2 h=2.3 z=-1.1
v-fold mountains #147d8f #ffffff w=4.4 h=1.35 z=-.8
card pagoda #e0313a #fff1d0 x=-1.72 z=-.55 h=1.45
card pagoda #7a2bbf #fff1d0 x=1.62 z=-.5 h=1.75
floating cloud #ffffff x=-.85 y=2.25 z=-.9 w=.9
floating cloud #ffffff x=1.15 y=2.4 z=-1 w=.7
movie x=-.55 y=1.35 z=-.65 w=1.45
card picture 2 x=.1 z=-.05 h=1
card photo 3 circle #ffe14d x=-1.15 z=.35 h=.95
card photo 1 arch #39e6ff x=1.2 z=.35 h=1

spread Slow Tide | Music video, 2024 | #2f6bff #ffef5e #12307a waves
v-fold sunburst #59c3ff #8ad8ff w=4.2 h=2.2 z=-1.1
v-fold hills #d98a1f #5d9b36 #2f6b35 w=4.4 h=1.15 z=-.75
floating sun #ffd92e x=-.2 y=1.65 z=-.6 w=1.6 spin=1
card photo 2 scallop #ffffff x=-1.5 z=-.05 h=1.1
card photo 3 arch #ffd92e x=1.05 z=.2 h=1.35
movie x=1.35 y=1.6 z=-.6 w=1.3
card tree #1f8f4d x=-.55 z=.55 h=.75

spread Night Market | Installation, 2023 | #2a1270 #ff6fd6 #1d0a55 checker
v-fold sunburst #ff4fc8 #a06bff w=4.3 h=2.35 z=-1.15
v-fold wave #2a1a5e w=4.4 h=.75 z=-.8
floating moon #ffe68a #f2c14e x=-1.15 y=2.05 z=-.95 w=1.1
floating star #7fe7ff x=1.1 y=1.9 z=-.9 w=.3 spin=1
floating star #fff6c9 x=1.8 y=2.4 z=-.8 w=.26 spin=-1
movie x=0 y=.55 z=-.55 w=2.15
card photo 2 arch #39e6ff x=-1.45 z=.1 h=1.15
card photo 3 star #ffe14d x=1.45 z=.25 h=.95
rider heart #ff2f6d on=8 x=.2 y=.9 w=.3

spread Salt and Wire | Short film, 2023 | #4cbe45 #fff8ef #175c14 road
v-fold sunburst #9be15d #d8f27a w=4.2 h=2.2 z=-1.1
arch #c01c28 #f5a900 #1746b8 d=1.95 len=4.9 z=-1.2 wide=.5
movie y=.5 z=-.7 w=2.1
card photo 2 circle #39e6ff x=-1.6 z=-.2 h=.95
card photo 3 arch #ffe14d x=1.55 z=-.1 h=1.2
card tree #ff6f3c x=1.0 z=.35 h=.7
`;
