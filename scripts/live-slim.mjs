/**
 * What an exported live page's program leaves out, for esbuild (used by scripts/live-export and vite-plugins/live-runtime):
 *  - the words the editor shows about a node (description, hint, guide, keywords): a page never shows them;
 *  - the point conversions of the engine: points live in storage buffers, which a live page does not have, so no page can reach them.
 */
import { readFileSync } from 'node:fs';
import ts from 'typescript';

/** Property name to what stands in its place. A description must stay non-empty (the registry asks for one). */
const WORDS = { description: "'-'", hint: 'void 0', guide: 'void 0', keywords: 'void 0' };

/** Only text written out in the file is dropped: a name or a call might be anything. */
const isText = (n) =>
  ts.isStringLiteralLike(n) ||
  ts.isTemplateExpression(n) ||
  (ts.isBinaryExpression(n) && isText(n.left) && isText(n.right)) ||
  (ts.isArrayLiteralExpression(n) && n.elements.every(isText)) ||
  (ts.isObjectLiteralExpression(n) && n.properties.every((p) => ts.isPropertyAssignment(p) && isData(p.initializer)));
const isData = (n) => isText(n) || (ts.isArrayLiteralExpression(n) && n.elements.every(isData)) || (ts.isObjectLiteralExpression(n) && n.properties.every((p) => ts.isPropertyAssignment(p) && isData(p.initializer)));

export function dropWords(code, file = 'node.ts') {
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false);
  const cuts = [];
  const visit = (n) => {
    if (ts.isPropertyAssignment(n) && ts.isIdentifier(n.name) && Object.hasOwn(WORDS, n.name.text) && isText(n.initializer)) {
      cuts.push([n.initializer.getStart(source), n.initializer.end, WORDS[n.name.text]]);
    } else ts.forEachChild(n, visit);
  };
  visit(source);
  let out = code;
  for (const [from, to, put] of cuts.reverse()) out = out.slice(0, from) + put + out.slice(to);
  return out;
}

const STUBS = [
  { from: /[/\\]engine[/\\]engine\.ts$/, path: './lib/points-rebuild', code: 'export const drawDots = () => { throw new Error("Points do not run on a live page."); };' },
  { from: /[/\\]engine[/\\]convert-run\.ts$/, path: './lib/points-convert', code: 'export const POINTS_RUNNERS = {};' },
];

export const liveSlim = {
  name: 'live-slim',
  setup(b) {
    b.onResolve({ filter: /^\.\/lib\/points-(rebuild|convert)$/ }, (a) => {
      const stub = STUBS.find((s) => s.path === a.path && s.from.test(a.importer));
      return stub && { path: a.path, namespace: 'live-stub' };
    });
    b.onLoad({ filter: /.*/, namespace: 'live-stub' }, (a) => ({ contents: STUBS.find((s) => s.path === a.path).code, loader: 'js' }));
    b.onLoad({ filter: /[/\\]engine[/\\].*\.node\.ts$/ }, (a) => ({ contents: dropWords(readFileSync(a.path, 'utf8'), a.path), loader: 'ts' }));
  },
};
