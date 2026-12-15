/**
 * "Build your own" templates: four classic glitch looks, each made from small parts and then made into ONE node with "Make it a node"
 * (a name, an icon, a "How to use", and only a few settings on its face). Open the node (double-click) to see how it is built. They
 * are ordinary projects: a picture with words, the made node, and an output. templates.test.ts renders each at frame 0.
 */
import { build, type Spec } from './templates-build';
import type { Template } from './templates';
import type { Category, GraphDoc, ParamDef } from '../engine/types';

interface Made {
  id: string;
  title: string;
  category: Category;
  icon: string;
  does: string;
  steps: string[];
  parts: Spec[];
  /** Wires inside: `@in.in1>part`, `part>@out.out1`. */
  wires: string[];
  /** The settings shown on the node, in order: [part, setting, name, definition, advanced]. */
  settings: [string, string, string, ParamDef, boolean?][];
}

const PICTURE = [{ id: 'in1', name: 'Picture', type: 'image' }];
const RESULT = [{ id: 'out1', name: 'Picture', type: 'image' }];

const num = (label: string, def: number, min: number, max: number, step = 1, unit?: string): ParamDef =>
  ({ type: 'number', default: def, min, max, step, label, ...(unit ? { unit } : {}) }) as ParamDef;

/** The params of a made group node (what "Make it a node" writes): the parts, their wires, the ports and the shown settings. */
function madeParams(m: Made): Record<string, unknown> {
  const inner = build(m.title, m.parts, m.wires);
  const params: Record<string, unknown> = {
    kind: 'group',
    title: m.title,
    color: m.category,
    icon: m.icon,
    description: m.does,
    guide: { does: m.does, steps: m.steps },
    nodes: inner.nodes,
    edges: inner.edges,
    inputs: PICTURE,
    outputs: RESULT,
    exposed: [],
  };
  const exposed: unknown[] = [];
  m.settings.forEach(([node, param, label, def, advanced], i) => {
    const id = `x${i + 1}`;
    const part = m.parts.find((p) => p.id === node)!;
    exposed.push({ id, label, node, param, def: { ...def, label }, ...(advanced ? { advanced: true } : {}) });
    params[id] = part.params?.[param] ?? (def as { default: unknown }).default;
  });
  params.exposed = exposed;
  return params;
}

/** A project: your picture with words, the made node, an output. */
function around(m: Made, bg: Record<string, unknown>, words: string, fxLabel: string): GraphDoc {
  return build(
    m.title,
    [
      { id: 'bg', at: [0, 0], type: 'pattern', label: 'Your picture (swap me)', params: bg },
      { id: 'txt', at: [300, 0], type: 'text', label: 'Your words', params: { text: words, fontSize: 340, weight: 900 } },
      { id: 'pic', at: [600, 0], type: 'merge', label: 'Picture and words', params: { mode: 'normal' } },
      { id: 'fx', at: [900, 0], type: 'group', label: fxLabel, params: madeParams(m) },
      { id: 'out', at: [1200, 0], type: 'image-out' },
    ],
    ['bg>txt.size', 'bg>pic.background', 'txt>pic.foreground', 'pic>fx.in1', 'fx.out1>out'],
    { width: 960, height: 540 },
  );
}

const CHECKER = { kind: 'checker', cellSize: 90, colorA: [0.95, 0.2, 0.5, 1], colorB: [0.1, 0.12, 0.5, 1] };

const RGB_SPLIT: Made = {
  id: 'made-rgb-split',
  title: 'RGB split',
  category: 'transform',
  icon: 'swap',
  does: 'Pulls the red and blue apart so the edges get a color fringe.',
  steps: ['Wire a picture into Picture.', 'Change how far red and blue move, in pixels.', 'Open the node to see it is two Shift nodes, each moving only one color.'],
  parts: [
    { id: 'red', type: 'shift', label: 'Red moves', params: { shiftX: 12, onlyG: false, onlyB: false } },
    { id: 'blue', type: 'shift', label: 'Blue moves', params: { shiftX: -12, onlyR: false, onlyG: false } },
  ],
  wires: ['@in.in1>red', 'red>blue', 'blue>@out.out1'],
  settings: [
    ['red', 'shiftX', 'Red moves right', num('Red moves right', 40, -4000, 4000, 1, 'px')],
    ['blue', 'shiftX', 'Blue moves right', num('Blue moves right', 40, -4000, 4000, 1, 'px')],
    ['red', 'shiftY', 'Red moves down', num('Red moves down', 0, -4000, 4000, 1, 'px'), true],
  ],
};

const VHS_TEAR: Made = {
  id: 'made-vhs-tear',
  title: 'VHS tear',
  category: 'transform',
  icon: 'layout',
  does: 'Tears the picture sideways in rows, in short bursts, like a worn tape.',
  steps: ['Wire a picture into Picture.', 'Change Tear size for how far the rows slide, and Rows for how many.', 'Raise Tears per second for more bursts.', 'Open the node to see Bands feeding a Shift, and Random Bursts switching it on and off.'],
  parts: [
    { id: 'rows', type: 'bands', label: 'Rows', params: { count: 40, variety: 0.7, reroll: 3 } },
    { id: 'bursts', type: 'random-bursts', label: 'Come and go', params: { rate: 6, length: 4, seed: 41 } },
    { id: 'size', type: 'math', label: 'Tear size', params: { op: 'multiply', b: 60 } },
    { id: 'tear', type: 'shift', label: 'Slide the rows' },
  ],
  wires: ['@in.in1>tear', 'rows>tear.map', 'bursts.value>size.a', 'size.value>tear.shiftX', 'tear>@out.out1'],
  settings: [
    ['size', 'b', 'Tear size', num('Tear size', 1, -1000000, 1000000, 0.01)],
    ['rows', 'count', 'Rows', num('Rows', 40, 1, 400, 1)],
    ['bursts', 'rate', 'Tears per second', num('Tears per second', 4, 0, 60, 0.1)],
    ['bursts', 'length', 'Frames each', num('Frames each', 3, 1, 30, 1), true],
  ],
};

const BLOCK_GLITCH: Made = {
  id: 'made-block-glitch',
  title: 'Block glitch',
  category: 'pixel',
  icon: 'grid',
  does: 'Turns random blocks of the picture into big pixels, now and then.',
  steps: ['Wire a picture into Picture.', 'Change Block size and Share of blocks.', 'Raise Bursts per second for more often.', 'Open the node to see Cells picking the blocks and Pixelate working only there.'],
  parts: [
    { id: 'patches', type: 'cells', label: 'Which blocks', params: { block: 48, lit: 0.3, reroll: 3 } },
    { id: 'bursts', type: 'random-bursts', label: 'Come and go', params: { rate: 6, length: 4, seed: 41 } },
    { id: 'blocky', type: 'pixelate', label: 'Pixelate the blocks', params: { mode: 'block-size', blockSize: 44 } },
  ],
  wires: ['@in.in1>blocky', 'patches.mask>blocky.mask', 'bursts.value>blocky.mix', 'blocky>@out.out1'],
  settings: [
    ['patches', 'block', 'Block size', num('Block size', 16, 2, 512, 1, 'px')],
    ['patches', 'lit', 'Share of blocks', num('Share of blocks', 0.1, 0, 1, 0.01)],
    ['bursts', 'rate', 'Bursts per second', num('Bursts per second', 4, 0, 60, 0.1)],
    ['blocky', 'blockSize', 'Pixel size', num('Pixel size', 8, 1, 256, 1, 'px'), true],
  ],
};

const SCAN_JITTER: Made = {
  id: 'made-scan-jitter',
  title: 'Scan jitter',
  category: 'stylize',
  icon: 'brush',
  does: 'Makes thin rows wobble sideways and lays dark scan lines over the picture.',
  steps: ['Wire a picture into Picture.', 'Change Jitter for how far the rows wobble, and Line strength for the dark lines.', 'Open the node to see Bands, a Shift and an Image Expression that draws the lines.'],
  parts: [
    { id: 'rows', type: 'bands', label: 'Thin rows', params: { count: 120, variety: 0.3, reroll: 2 } },
    { id: 'jitter', type: 'shift', label: 'Wobble the rows', params: { shiftX: 8 } },
    { id: 'lines', type: 'picture-formula', label: 'Scan lines', params: { formula: ['// Dark lines across the picture. Value 1 is how dark', 'line = 1 - v1 * step(0.5, fract(py / 4))', 'r = r * line', 'g = g * line', 'b = b * line'].join('\n'), v1: 0.5 } },
  ],
  wires: ['@in.in1>jitter', 'rows>jitter.map', 'jitter>lines', 'lines>@out.out1'],
  settings: [
    ['jitter', 'shiftX', 'Jitter', num('Jitter', 40, -4000, 4000, 1, 'px')],
    ['lines', 'v1', 'Line strength', num('Line strength', 0.5, 0, 1, 0.01)],
    ['rows', 'count', 'Rows', num('Rows', 40, 1, 400, 1), true],
  ],
};

const ITEMS: [Made, Record<string, unknown>, string, string, string][] = [
  [RGB_SPLIT, CHECKER, 'SPLIT', 'RGB split', 'Pulls the red and blue apart. Open the node to see how it is built from two Shift nodes.'],
  [VHS_TEAR, CHECKER, 'TAPE', 'VHS tear', 'Tears the picture in rows, in bursts. Open the node to see how it is built.'],
  [BLOCK_GLITCH, CHECKER, 'BLOCKS', 'Block glitch', 'Random blocks turn into big pixels now and then. Open the node to see how it is built.'],
  [SCAN_JITTER, CHECKER, 'SCAN', 'Scan jitter', 'Thin rows wobble and dark scan lines cross the picture. Open the node to see how it is built.'],
];

export const MADE_PARTS = [RGB_SPLIT, VHS_TEAR, BLOCK_GLITCH, SCAN_JITTER];

/** The four templates (group 'Build your own'). */
export function madeNodeTemplates(): Template[] {
  return ITEMS.map(([m, bg, words, label, description]) => ({
    id: m.id,
    title: m.title,
    group: 'Build your own' as Template['group'],
    description,
    requires: ['pattern', 'text', 'merge', 'image-out', ...new Set(m.parts.map((p) => p.type))],
    graph: around(m, bg, words, label),
  }));
}
