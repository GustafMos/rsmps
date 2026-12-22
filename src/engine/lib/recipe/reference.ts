/** The whole language as short text, made from the tables the runner uses, so it cannot drift from it. */
import { SHAPES, SOLID_OPS, argRange, recipeMeshOps, type Param } from './run';
import { SELECTOR_WORDS } from './select';

export const EXAMPLES: { title: string; text: string }[] = [
  { title: 'deck: thin layers bent into nose and tail', text: 'o = rrect 96 29 14\na = sheet o 0.6 detail=48 | array 3 0 1.2 0\nb = sheet (o | scale 0.99 0.97) 0.6 detail=48 | array 2 0 1.2 0 | at 0 0.6 0\na | add (b) | curl 1.2 | bend 20 from=30 to=40 | bend 20 from=-30 to=-40' },
  { title: 'mug', text: 'body = tube 0.5 0.07 1\nbase = cyl 0.48 0.1 | at 0 -0.45 0\nbody | join (base) | join (pipe 0.07 (path 0.45,0.28,0 0.85,0.28,0 0.85,-0.28,0 0.45,-0.28,0 round=0.2))' },
  { title: 'lens ring', text: 'r = ellipse 48 40\nslab (rrect 56 48 10) 6 | cut (slab r 8) | bevel sharp 0.8 2 | at 34 0 0 | mirror x' },
];

const param = (p: Param): string => (p.type === 'outline' ? 'outline' : p.type === 'path' ? 'path' : p.type === 'text' || p.type === 'rest' ? p.name : p.default === undefined ? p.name : `[${p.name}=${p.default}]`);
const shapes = (group: string): string[] =>
  SHAPES.filter((s) => s.group === group).map((s) => `${s.word} ${s.params.map(param).join(' ')}${(s.named ?? []).map((p) => ` [${p.name}=${p.default ?? ''}]`).join('')}${s.note ? ` (${s.note})` : ''}`);

export function recipeReference(): string {
  const tools = recipeMeshOps().map((o) => {
    const args = o.args.map((a) => {
      if (a.kind === 'choice') return `[${a.choices!.map((c) => c.value).join('|')}]`;
      if (a.kind === 'bool') return `[${a.id}=${String(a.default)}]`;
      const r = argRange(a);
      return `[${a.id}=${String(a.default)}${r.min !== undefined && r.max !== undefined ? ` ${r.min}..${r.max}` : ''}]`;
    });
    return `${o.id}${o.needs === 'none' ? ' [sel]' : ' sel'}${args.length ? ` ${args.join(' ')}` : ''}`;
  });
  return [
    'MODEL RECIPE: one part = one pipeline "solid args | step args | ...". "name = ..." lines define numbers, outlines, paths or solids. # comment.',
    'Numbers allow + - * / ( ); "5 -3" is two numbers, "5 - 3" is 2. Put (sub shapes) in brackets. Optional args are [x=default].',
    'Axes: x right, y up, z away from the camera (front = -z). Use absolute positions so parts fit. Units are free (a Modeler cube is 1).',
    'Solids (optional args also by name, cliff=1):',
    ...shapes('solid').map((s) => `  ${s}`),
    // one line each; names without their defaults, to stay short
    `Building kit (front -z, window and door centred, the rest on y=0 except awning; name=number, 1=yes): ${SHAPES.filter((s) => s.group === 'kit').map((s) => `${s.word} ${s.params[0].name}${s.named ? ` [${s.named.map((p) => `${p.name}=`).join(' ')}]` : ''}${s.note ? ` (${s.note})` : ''}`).join('; ')}`,
    `Outlines (2D): ${shapes('outline').join('; ')}. Steps: at x y, rot deg, scale s|sx sy`,
    `Paths: ${shapes('path').join('; ')}`,
    'Steps (cut, join, common merge flat faces, so bend before them):',
    ...SOLID_OPS.map((o) => `  ${`${o.word} ${o.params}`.trim()} (${o.note})`),
    `Mesh tools: ${tools.join('; ')}`,
    `sel: ${SELECTOR_WORDS.filter((w) => w !== 'near' && w !== 'edges').join(' ')} | near x y z r | edges:<face sel> | a+b. sharp = edges over 30 deg, rim = open border, last = faces the step before made.`,
    ...EXAMPLES.map((e) => `Example (${e.title}):\n${e.text}`),
  ].join('\n');
}
