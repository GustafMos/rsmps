import { defineNode } from '../../define';
import { describeError } from '../../lib/point-formula/parse';
import { compileCached, formulaProblem, FORMULA_MAX_POINTS, runFormula } from '../../lib/point-formula';
import { runFormulaOnGpu } from '../../lib/point-formula/wgsl';
import { pointsOnCpu } from '../../lib/points-gpu';
import { limitToPicked, onlySelectedNote, onlySelectedParams } from '../../lib/points-select';
import type { PointsValue } from '../../types';

const WAVE = 'y = y + sin(x * 3 + phase * tau) * 0.2';

/** Ready-made formulas for the editor's Examples menu. They loop: `phase * tau` goes round once per project loop. */
const EXAMPLES = [
  { label: 'Wave', code: WAVE },
  {
    label: 'Twist',
    code: '# turn each height by a different amount\n_turn = (height01 - 0.5) * 3 + phase * tau\n_nx = x * cos(_turn) - z * sin(_turn)\n_nz = x * sin(_turn) + z * cos(_turn)\nx = _nx\nz = _nz',
  },
  { label: 'Grow from the middle', code: '# big near the middle, small far away, and it breathes\n_far = length(x, y, z)\nsize = 0.02 + 0.1 * clamp(1 - _far / 2 + sin(phase * tau) * 0.3, 0, 1)' },
  { label: 'Rainbow by height', code: 'r = 0.5 + 0.5 * sin(height01 * 6 + phase * tau)\ng = 0.5 + 0.5 * sin(height01 * 6 + 2 + phase * tau)\nb = 0.5 + 0.5 * sin(height01 * 6 + 4 + phase * tau)' },
  { label: 'Breathe (size with time)', code: 'size = 0.06 + 0.04 * sin(phase * tau + id * 0.1)' },
  { label: 'Random colours', code: 'r = rand(id)\ng = rand(id + 1000)\nb = rand(id + 2000)' },
  { label: 'Blue to red by height', code: 'r = height01 ; g = 0.2 ; b = 1 - height01' },
] as const;

const plural = (n: number, w: string): string => `${n} ${w}${n === 1 ? '' : 's'}`;

/** Runs a few short lines of your own on every point: move them, colour them, size them. */
export default defineNode({
  id: 'point-formula',
  title: 'Point Expression',
  category: 'points',
  description: 'Type a few short lines that run for every point, like y = y + sin(x * 3) * 0.2, to move, colour or size them. Pick an example to start.',
  keywords: ['formula', 'expression', 'math', 'script', 'code', 'wave', 'twist', 'colour', 'color', 'size', 'points', 'custom', 'equation', 'noise', 'random', 'rainbow', 'Point Formula'],
  guide: {
    does: 'Runs your short lines for every point. Each line sets one value from a sum, for example  y = y + sin(x * 3) * 0.2  lifts each point by a wave.',
    steps: [
      'Wire any points into Points. They start to wave straight away. Open Examples to start from another one.',
      'Each line is  name = sum,  using + - * / ^, brackets and  a < b ? this : that.  Change x y z (place), r g b a (colour), size, nx ny nz (facing), age, or a new name of your own (a name starting with _ is a helper).',
      'Read index, count, time, frame, phase (0 to 1 round the loop), height01 width01 depth01, selected. Words: sin cos abs floor min max clamp mix smoothstep sqrt pow atan2 length dist, rand(id), noise(x, y, z) and more.',
      'Use  phase * tau  in sin() for a perfect loop. A wrong line is named and the points pass through. Tick Only selected to use a Group Points pick. Up to about a million points.',
    ],
    seeAlso: ['set-point-value', 'jitter-points', 'noise-move-points', 'select-points'],
  },
  inputs: { points: { type: 'points', label: 'Points', required: true } },
  outputs: { points: { type: 'points', label: 'Points' } },
  params: {
    formula: {
      type: 'string',
      kind: 'code',
      default: WAVE,
      examples: EXAMPLES,
      chips: ['x', 'y', 'z', 'r', 'g', 'b', 'size', 'time', 'phase', 'height01', ' = ', ' + ', ' - ', ' * ', ' / ', '(', ')', ', ', 'sin(', 'cos(', 'mix(', 'clamp(', 'rand(id)', 'noise(', 'tau'],
      editorTitle: 'Point Expression',
      problem: formulaProblem,
      label: 'Lines to run',
      hint: 'One line per step: name = sum. For example  y = y + sin(x * 3) * 0.2.  Open Examples to start from one. See How to use for every word.',
    },
    ...onlySelectedParams,
  },
  summary: (p, wired) => {
    if (!wired?.has('points')) return 'Wire points into Points';
    const c = compileCached(String(p.formula ?? ''));
    if (!c.ok) return `${describeError(c)} · the points pass through unchanged`;
    const pr = c.program;
    if (!pr.steps.length) return 'Nothing to run yet · type a line like  y = y + 0.1';
    const what = [...pr.changes, ...pr.values.map((v) => `"${v}"`)];
    return `Runs ${plural(pr.lines, 'line')} on every point · sets ${what.length ? what.join(', ') : 'helper values only'}${pr.usesTime ? ' · moves with time' : ''}${onlySelectedNote(p)}`;
  },
  async render(ctx) {
    const raw = ctx.in.points as PointsValue | null;
    if (!raw) return {};
    const c = compileCached(String(ctx.params.formula ?? ''));
    // A formula that cannot be read, or too many points: the points go through as they are (the node face says why).
    if (!c.ok || !c.program.steps.length || raw.count > FORMULA_MAX_POINTS) return { points: raw };
    // Reading the clock makes the node follow time; a formula without time words stays cached across frames.
    const clock = c.program.usesTime ? { time: ctx.time.seconds, frame: ctx.time.frame, phase: ctx.time.phase } : { time: 0, frame: 0, phase: 0 };
    // On the graphics card when it can be (big clouds and clouds already there), else on the processor.
    const pick = ctx.params.onlySelected ? String(ctx.params.selectName).trim() : '';
    const onCard = await runFormulaOnGpu(ctx.gpu, raw, String(ctx.params.formula ?? ''), c.program, clock, pick || null);
    if (onCard) return { points: onCard };
    const pv = await pointsOnCpu(ctx.gpu, raw);
    const out = runFormula(pv, c.program, clock);
    return { points: ctx.params.onlySelected ? limitToPicked(pv, out, String(ctx.params.selectName).trim()) : out };
  },
});
