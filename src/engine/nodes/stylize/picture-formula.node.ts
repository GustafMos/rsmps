import { defineNode } from '../../define';
import { describeError } from '../../lib/point-formula/parse';
import {
  DEFAULT_PICTURE_FORMULA, PICTURE_RECIPES, PORT, compileCachedPicture, knownShaderOutcome, pictureProblem, pictureShader, textureNames, validateShader,
  type Picture, type WiredPictures,
} from '../../lib/picture-formula';
import { PICTURE_CHIPS } from '../../lib/picture-formula/chips';
import type { ImageValue } from '../../types';

const HELP = [
  'Each line sets one value from a sum, for example  r = r * 0.5.',
  '',
  'Change: r g b a (the color of this pixel, 0 to 1). They start as the color of picture A.',
  'Read: x y (0 to 1 across and down), px py (pixels), width height, bright (how light this pixel is), time frame phase (0 to 1 round the loop), v1 v2 v3 v4 (the four Value sliders), pi tau.',
  'Look at the picture somewhere else: redA(x, y) greenA(x, y) blueA(x, y) alphaA(x, y) brightA(x, y). The same with B, C, D once a picture is wired there (redB, greenC...).',
  'Words: sin cos abs floor fract min max clamp mix step smoothstep sqrt pow atan2 length, rand(n), noise(x, y) and more. a < b ? this : that picks one of two.',
  'Make your own names with small letters, like  wobble = sin(y * 20). Lines starting with // are notes.',
].join('\n');

const WIRED = (has: ReadonlySet<string> | undefined): WiredPictures => ({
  A: !!has?.has(PORT.A), B: !!has?.has(PORT.B), C: !!has?.has(PORT.C), D: !!has?.has(PORT.D),
});

/** The pictures after A stay out of sight until wired, opened (Show all inputs) or reached by a dragged wire. */
const extra = (label: string, port: string) => ({
  type: 'image' as const,
  label,
  visibleIf: (p: Record<string, unknown>) => p.__expanded === true || p.__advanced === true || (Array.isArray(p.__pinned) && (p.__pinned as string[]).includes(port)),
});

/** Write a few short lines that say how every pixel's color is made. */
export default defineNode({
  id: 'picture-formula',
  title: 'Image Expression',
  category: 'stylize',
  description: 'Write a few short lines that say how every pixel gets its color, like  r = mix(r, b, 0.5). Build effects no other node has. Pick a recipe to start.',
  keywords: ['expression', 'formula', 'math', 'code', 'pixel', 'custom', 'shader', 'glsl', 'per pixel', 'equation', 'script', 'effect', 'recipe', 'rgb split', 'scanlines', 'threshold', 'posterize', 'Picture Formula'],
  guide: {
    does: 'Runs your short lines for every pixel. Each line sets one value from a sum, for example  r = r * 0.5  halves the red.',
    steps: [
      'Wire a picture into Image. It changes straight away (red and blue swap in the dark parts). Open Recipes to start from another effect.',
      'Each line is  name = sum.  Change r g b a (the color of this pixel). Read x y (where it is), bright (how light it is), time, v1 to v4 (the Value sliders). Make names of your own, like  wobble = sin(y * 20).',
      'Look at the picture somewhere else with redA(x, y), greenA, blueA, alphaA, brightA. Wire more pictures into B, C, D (Show all inputs) and use redB(x, y) and so on.',
      'A wrong line is named and the picture passes through unchanged. Use  phase * tau  inside sin() for a perfect loop.',
    ],
    seeAlso: ['point-formula', 'custom-shader', 'split-channels'],
  },
  inputs: {
    image: { type: 'image', label: 'Image', required: true },
    imageB: extra('B', 'imageB'),
    imageC: extra('C', 'imageC'),
    imageD: extra('D', 'imageD'),
  },
  outputs: { image: { type: 'image', label: 'Image' } },
  params: {
    formula: {
      type: 'string',
      kind: 'code',
      default: DEFAULT_PICTURE_FORMULA,
      examples: PICTURE_RECIPES,
      examplesLabel: 'Recipes',
      chips: PICTURE_CHIPS,
      editorTitle: 'Image Expression',
      problem: pictureProblem,
      label: 'Lines to run',
      hint: HELP,
    },
    v1: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Value 1', hint: 'Use it in the lines as v1.' },
    v2: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Value 2', hint: 'Use it in the lines as v2.' },
    v3: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Value 3', hint: 'Use it in the lines as v3.' },
    v4: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Value 4', hint: 'Use it in the lines as v4.' },
  },
  summary: (p, wired) => {
    if (!wired?.has(PORT.A)) return 'Wire a picture into Image';
    const w = WIRED(wired);
    const c = compileCachedPicture(String(p.formula ?? ''), w);
    if (!c.ok) return `${describeError(c)} · the picture passes through unchanged`;
    const pr = c.program;
    if (!pr.lines) return 'Nothing to run yet · type a line like  r = r * 0.5';
    const bad = knownShaderOutcome(`${textureNames(pr, w).map((n) => (n === 'A' ? 'img' : `img${n}`)).join(',')}|${pictureShader(pr, w)}`);
    if (bad) return `${bad} · the picture passes through unchanged`;
    const reads = pr.readers.filter((x) => x !== 'A');
    return `Runs ${pr.lines} line${pr.lines === 1 ? '' : 's'} on every pixel${pr.changes.length ? ` · sets ${pr.changes.join(', ')}` : ''}${reads.length ? ` · looks at ${reads.join(', ')}` : ''}${pr.usesTime ? ' · moves with time' : ''}`;
  },
  async render(ctx) {
    const a = ctx.in.image as ImageValue | null;
    if (!a) return {};
    const ins = ctx.in as unknown as Record<string, ImageValue | null | undefined>;
    const wired: WiredPictures = { A: true, B: !!ins.imageB, C: !!ins.imageC, D: !!ins.imageD };
    const c = compileCachedPicture(String(ctx.params.formula ?? ''), wired);
    // A formula that cannot be read goes through as it is (the node face says why).
    if (!c.ok || !c.program.lines) return { image: a };
    const pr = c.program;
    const wgsl = pictureShader(pr, wired);
    const names = textureNames(pr, wired);
    const texNames = names.map((n) => (n === 'A' ? 'img' : `img${n}`));
    const problem = await validateShader(ctx.gpu.device, wgsl, texNames);
    if (problem) return { image: a };
    const textures: Record<string, ImageValue> = {};
    for (const n of names) textures[n === 'A' ? 'img' : `img${n}`] = (n === 'A' ? a : ins[PORT[n as Picture]]) as ImageValue;
    const image = ctx.gpu.pass({
      label: 'picture-formula',
      size: a,
      textures,
      uniforms: {
        v1: ctx.params.v1, v2: ctx.params.v2, v3: ctx.params.v3, v4: ctx.params.v4,
        // The clock is read only when the lines use it, so a still formula stays cached across frames.
        time: pr.usesTime ? ctx.time.seconds : 0,
        phase: pr.usesTime ? ctx.time.phase : 0,
        frame: pr.usesTime ? ctx.time.frame : 0,
      },
      wgsl,
    });
    return { image };
  },
});
