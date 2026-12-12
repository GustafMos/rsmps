import { defineNode } from '../../define';
import { describeError } from '../../lib/point-formula/parse';
import { compileCached, formulaProblem, FORMULA_MAX_POINTS, runFormula } from '../../lib/point-formula';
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
  title: 'Point Formula',
  category: 'points',
  description: 'Type a few short lines that run for every point, like y = y + sin(x * 3) * 0.2, to move, colour or size them. Pick an example to start.',
  keywords: ['formula', 'expression', 'math', 'script', 'code', 'wave', 'twist', 'colour', 'color', 'size', 'points', 'custom', 'equation', 'noise', 'random', 'rainbow'],
  guide: {
    does: 'Runs your short lines for every point. Each line sets one value from a sum, for example  y = y + sin(x * 3) * 0.2  lifts each point by a wave.',
    steps: [
      'Wire any points (or a 3D model, path or terrain) into Points. The points start to wave straight away.',
      'Open Examples and pick one: Wave, Twist, Grow from the middle, Rainbow by height, Breathe, Random colours. The text fills in and you can change it.',
      'Each line is  name = sum.  Use + - * / % (left over) ^ (power), brackets, and  a < b ? this : that  to choose. Put # before a note, and ; or a new line between lines.',
      'Values you can change: x y z (place), r g b a (colour 0 to 1), size, nx ny nz (the way it faces), age. Any other small-letter name, like  wobble,  adds a new value of your own that other nodes can pick by name. A name that starts with _ is just a helper for the lines below it.',
      'Values you can only read: index and id (the point number), count (how many points), time (seconds), frame, phase (0 to 1 round the loop), height01 width01 depth01 (0 at the bottom or left or back, 1 at the other end), selected, pi, tau.',
      'Words with brackets: sin cos tan abs floor ceil round sqrt exp log fract sign, min(a, b) max(a, b) pow(a, b) atan2(up, across) step(edge, value), clamp(value, low, high) mix(from, to, amount) smoothstep(start, end, value), length(x, y, z) dist(x1, y1, x2, y2), rand(n) (a steady random 0 to 1 for each n, try rand(id)), noise(x, y, z) (smooth -1 to 1).',
      'Use  phase * tau  inside sin() to make a movement that loops exactly. If something is wrong the node says which line, and the points pass through unchanged.',
      'Tick Only selected to change just the points picked with Select Points. It runs on the processor, so it is meant for up to about a million points; with more, the points pass through unchanged.',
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
    const pv = await pointsOnCpu(ctx.gpu, raw);
    // Reading the clock makes the node follow time; a formula without time words stays cached across frames.
    const clock = c.program.usesTime ? { time: ctx.time.seconds, frame: ctx.time.frame, phase: ctx.time.phase } : { time: 0, frame: 0, phase: 0 };
    const out = runFormula(pv, c.program, clock);
    return { points: ctx.params.onlySelected ? limitToPicked(pv, out, String(ctx.params.selectName).trim()) : out };
  },
});
