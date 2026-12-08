/**
 * Golden projects: the list, how to render one at a small size, and how to compare with the stored look.
 * See docs/GOLDEN.md. Tests only.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Harness } from '../engine/testing';
import type { GraphDoc, Host, ImageValue, TextSpec } from '../engine/types';
import { fingerprint, pngBytes, type Img } from '../engine/lib/gen-3d-testutil';
import { TEMPLATES, templateGraph } from '../io/templates';
import { HANDMADE } from './handmade';

export const GOLDEN_DIR = join(process.cwd(), 'tests', 'golden');
export const WIDTH = 160;
/** Cells per side of the stored look (16 x 16 cells, four channels each). */
export const GRID = 16;
/** Largest allowed change of one cell's channel average (0 to 255) before a picture counts as changed. */
export const TOLERANCE = 4;
const THUMB_W = 128;

/**
 * A stand-in for the browser's text drawing: every letter is a block with a hole whose shape depends on the letter, so text shows
 * up in the same place and size on every machine (real fonts differ between machines, and a headless run has none).
 */
export const goldenHost: Host = {
  assetInfo: () => null,
  assetFrame: async () => null,
  rasterizeText(spec: TextSpec) {
    const lines = spec.text.split('\n');
    const cw = Math.max(2, Math.round(spec.sizePx * 0.55));
    const lh = Math.max(2, Math.round(spec.sizePx * spec.lineHeight));
    const width = Math.max(1, Math.min(Math.round(spec.maxWidthPx) || 4096, Math.max(...lines.map((l) => l.length)) * cw));
    const height = Math.max(1, lines.length * lh);
    const data = new Uint8ClampedArray(width * height * 4);
    lines.forEach((line, row) => {
      const x0 = spec.align === 'left' ? 0 : Math.round((width - line.length * cw) / (spec.align === 'center' ? 2 : 1));
      [...line].forEach((ch, i) => {
        if (ch === ' ') return;
        const code = ch.charCodeAt(0);
        for (let y = 0; y < Math.round(spec.sizePx * 0.8); y++)
          for (let x = 0; x < cw - 1; x++) {
            const hole = (x * 3 + y * 5 + code) % 7 === 0 || (code % 2 === 0 && y > spec.sizePx * 0.3 && y < spec.sizePx * 0.5 && x > cw * 0.3 && x < cw * 0.7);
            const px = x0 + i * cw + x, py = row * lh + y;
            if (hole || px < 0 || px >= width || py >= height) continue;
            data.set([255, 255, 255, 255], (py * width + px) * 4);
          }
      });
    });
    return { data, width, height };
  },
};

export interface GoldenSpec {
  name: string;
  /** What the project covers. */
  covers: string;
  /** Where the project comes from when `npm run golden:update` writes it: a template id or a hand-made graph. */
  from: { template: string } | { handmade: string };
}

export const GOLDEN: GoldenSpec[] = [
  { name: 'pixel-dither', covers: 'Pixel art: pixelate + dither (graphic)', from: { template: 'pixel-dither' } },
  { name: 'gameboy-palette', covers: 'Pixel art: noise, pixelate, palette quantize, scanlines', from: { template: 'gameboy-plasma' } },
  { name: 'logo-zoom', covers: 'Motion: infinite zoom, text, bloom', from: { template: 'logo-zoom' } },
  { name: 'feedback-tunnel', covers: 'Motion: feedback loop over time, shapes, bloom', from: { template: 'feedback-tunnel' } },
  { name: 'vhs-card', covers: 'Video look: analog video, text, grain, scanlines', from: { template: 'vhs-card' } },
  { name: 'kaleido-glow', covers: 'Motion graphics: kaleidoscope + bloom', from: { template: 'kaleido-glow' } },
  { name: 'teal-orange', covers: 'Color grading: color wheels, levels, vignette', from: { template: 'teal-orange' } },
  { name: 'film-35-cinema', covers: 'Film: grain, halation, gate weave, camera shake', from: { template: 'film-35-cinema' } },
  { name: 'typing-title', covers: 'Text: write-on and letter colors (drawn with a stand-in font)', from: { template: 'typing-title' } },
  { name: 'halftone-poster', covers: 'Graphic: halftone dots over a gradient', from: { template: 'halftone-poster' } },
  { name: 'donut-3d', covers: '3D: objects, materials, coating, sky, depth blur', from: { template: 'donut-sprinkles' } },
  { name: 'mountain-coast', covers: 'Terrain: mountains, glacier, snow, coastline', from: { template: 'mountain-coast' } },
  { name: 'falling-shapes', covers: 'Physics: falling shapes', from: { template: 'falling-shapes' } },
  { name: 'flag-wind', covers: 'Cloth: flag in the wind', from: { template: 'flag-in-the-wind' } },
  { name: 'liquid-scene', covers: 'Fluids: liquid inside a 3D scene', from: { template: 'liquid-in-a-scene' } },
  { name: 'cube-on-path', covers: 'Paths and curves: follow a 3D path', from: { template: 'cube-riding-a-loop' } },
  { name: 'neon-tube', covers: 'Paths + animate: a tube drawing on, glow', from: { template: 'neon-tube-drawing-on' } },
  { name: 'fly-through', covers: 'Environment: camera flying along a path through a scene', from: { template: 'fly-through-camera' } },
  { name: 'scope-waterfall', covers: 'Sound-reactive: oscillator, oscilloscope, zoom', from: { template: 'scope-waterfall' } },
  { name: 'neon-noise-loop', covers: 'Generators/time loop: noise with color cycling', from: { template: 'wrapped-neon-background' } },
  { name: 'game-swarm-night', covers: 'Games: arena, horde, health, score text', from: { template: 'swarm-night' } },
  { name: 'masks-soft-circle', covers: 'Masks: shape mask, feather, merge through a mask', from: { handmade: 'masks-soft-circle' } },
  { name: 'stack-blend-modes', covers: 'Stack layers: merge blend modes', from: { handmade: 'stack-blend-modes' } },
  { name: 'stack-portrait-color', covers: 'Stack layers: a color on top of a portrait picture fills the portrait frame', from: { handmade: 'stack-portrait-color' } },
  { name: 'keyframes-moving-shape', covers: 'Keyframes and Animate driving a shape', from: { handmade: 'keyframes-moving-shape' } },
];

export interface FrameLook {
  frame: number;
  seconds: number;
  /** 16 x 16 cell averages, RGBA, as hex bytes. */
  look: string;
}
export interface Expected {
  name: string;
  width: number;
  height: number;
  grid: number;
  frames: FrameLook[];
}

export const projectPath = (name: string) => join(GOLDEN_DIR, 'projects', `${name}.json`);
export const expectedPath = (name: string) => join(GOLDEN_DIR, 'expected', `${name}.json`);
export const thumbPath = (name: string) => join(GOLDEN_DIR, 'expected', `${name}.png`);

export function sourceGraph(spec: GoldenSpec): GraphDoc {
  if ('template' in spec.from) {
    const id = spec.from.template;
    const t = TEMPLATES.find((x) => x.id === id);
    if (!t) throw new Error(`Golden "${spec.name}": no template "${id}"`);
    return templateGraph(t);
  }
  return HANDMADE[spec.from.handmade]();
}

export function writeProject(spec: GoldenSpec): void {
  mkdirSync(join(GOLDEN_DIR, 'projects'), { recursive: true });
  writeFileSync(projectPath(spec.name), JSON.stringify(sourceGraph(spec), null, 1) + '\n');
}

export const loadProject = (name: string): GraphDoc => JSON.parse(readFileSync(projectPath(name), 'utf8')) as GraphDoc;
export const loadExpected = (name: string): Expected | null => (existsSync(expectedPath(name)) ? (JSON.parse(readFileSync(expectedPath(name), 'utf8')) as Expected) : null);

/** The frames checked: the first and the middle of the project. */
export function frameNumbers(g: GraphDoc): number[] {
  const total = Math.max(1, Math.round(g.project.duration * g.project.fps));
  return [0, Math.floor(total / 2)];
}

export interface Rendered {
  width: number;
  height: number;
  frames: { frame: number; seconds: number; px: Img }[];
}

/** Render a project's picture output at 160 px wide at each checked frame. */
export async function renderGolden(h: Harness, g: GraphDoc): Promise<Rendered> {
  const height = Math.max(2, Math.round((WIDTH * g.project.height) / g.project.width));
  const run: GraphDoc = { ...g, project: { ...g.project, width: WIDTH, height } };
  const reg = h.registry;
  const out = (run.nodes.find((n) => reg.get(n.type)?.category === 'output' && reg.get(n.type)?.inputs.image) ?? run.nodes.find((n) => reg.get(n.type)?.category === 'output'))!;
  const frames: Rendered['frames'] = [];
  for (const frame of frameNumbers(run)) {
    const seconds = frame / run.project.fps;
    const img = (await h.evalGraph(run, out.id, { seconds })) as ImageValue | null;
    if (!img) throw new Error('the output made no picture');
    frames.push({ frame, seconds, px: await h.pixels(img) });
  }
  return { width: WIDTH, height, frames };
}

export const lookOf = (r: Rendered): FrameLook[] => r.frames.map((f) => ({ frame: f.frame, seconds: f.seconds, look: fingerprint(f.px, GRID) }));

/** Smallest picture that shows the frames side by side, 128 px wide each, over a checkerboard where transparent. */
function thumbnail(r: Rendered): Buffer {
  const tw = THUMB_W;
  const th = Math.max(1, Math.round((tw * r.height) / r.width));
  const out = new Uint8ClampedArray(tw * r.frames.length * th * 4);
  r.frames.forEach((f, k) => {
    for (let y = 0; y < th; y++)
      for (let x = 0; x < tw; x++) {
        const x0 = Math.floor((x * r.width) / tw), x1 = Math.max(x0 + 1, Math.floor(((x + 1) * r.width) / tw));
        const y0 = Math.floor((y * r.height) / th), y1 = Math.max(y0 + 1, Math.floor(((y + 1) * r.height) / th));
        const sum = [0, 0, 0, 0];
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) for (let c = 0; c < 4; c++) sum[c] += f.px.data[(yy * r.width + xx) * 4 + c];
        const n = (x1 - x0) * (y1 - y0);
        for (let c = 0; c < 4; c++) out[(y * tw * r.frames.length + k * tw + x) * 4 + c] = Math.round(sum[c] / n);
      }
  });
  return pngBytes({ data: out, width: tw * r.frames.length, height: th });
}

export function writeExpected(name: string, r: Rendered): void {
  mkdirSync(join(GOLDEN_DIR, 'expected'), { recursive: true });
  const e: Expected = { name, width: r.width, height: r.height, grid: GRID, frames: lookOf(r) };
  writeFileSync(expectedPath(name), JSON.stringify(e, null, 1) + '\n');
  writeFileSync(thumbPath(name), thumbnail(r));
}

export interface Change {
  frame: number;
  /** Largest change of any cell channel (0 to 255). */
  worst: number;
  /** Average change over all cells and channels. */
  mean: number;
  /** Cells that moved by more than the tolerance (of all cells). */
  cells: number;
  total: number;
}

/** Compare a render's look with the stored one; returns only the frames that changed more than the tolerance. */
export function compareLook(now: FrameLook[], expected: Expected): Change[] {
  const bad: Change[] = [];
  if (now.length !== expected.frames.length) throw new Error(`stored ${expected.frames.length} frames, rendered ${now.length}`);
  now.forEach((f, k) => {
    const e = expected.frames[k];
    let worst = 0, sum = 0, cells = 0;
    const per = 4;
    const total = f.look.length / 2 / per;
    for (let cell = 0; cell < total; cell++) {
      let cellWorst = 0;
      for (let c = 0; c < per; c++) {
        const i = (cell * per + c) * 2;
        const d = Math.abs(parseInt(f.look.slice(i, i + 2), 16) - parseInt(e.look.slice(i, i + 2), 16));
        sum += d;
        cellWorst = Math.max(cellWorst, d);
      }
      worst = Math.max(worst, cellWorst);
      if (cellWorst > TOLERANCE) cells++;
    }
    if (worst > TOLERANCE) bad.push({ frame: f.frame, worst, mean: sum / (total * per), cells, total });
  });
  return bad;
}
