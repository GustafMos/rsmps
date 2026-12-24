/**
 * What an exported live page's program leaves out, for esbuild (used by scripts/live-export and vite-plugins/live-runtime):
 *  - the words the editor shows about a node (description, hint, guide, keywords): a page never shows them;
 *  - the point conversions and particle runs of the engine: points live in storage buffers, which a live page does not have,
 *    so no page can reach them;
 *  - indentation and comment lines inside the shader text (hash.ts skips them when it makes the key, so the key stays);
 *  - in engine modules, whatever is not used (they register nothing by being imported).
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

/**
 * Indentation, empty lines and comment lines of template literals that hold WGSL. Files that search their own shader text by
 * its layout are left as written (`KEEP`).
 */
const KEEP = /[/\\](scene-aa|model-render|custom-shader\.node|picture-formula[/\\][^/\\]+)\.ts$/;
const WGSL = /@(vertex|fragment|compute|group|location|builtin)\b|\bfn \w+\(|\bvar<|textureSample|\blet \w+ = /;
export function slimShaders(code, file = 'x.ts') {
  if (KEEP.test(file) || !WGSL.test(code)) return code;
  const source = ts.createSourceFile(file, code, ts.ScriptTarget.Latest, false);
  const cuts = [];
  const text = (n) => {
    const from = n.getStart(source);
    const raw = code.slice(from, n.end);
    cuts.push([from, n.end, raw.replace(/\n[ \t]*\/\/(?:(?!\$\{|`)[^\n])*(?=\n)/g, '').replace(/\n\s*\n/g, '\n').replace(/\n[ \t]+/g, '\n')]);
  };
  const visit = (n) => {
    if (ts.isNoSubstitutionTemplateLiteral(n)) {
      if (WGSL.test(n.text)) text(n);
    } else if (ts.isTemplateExpression(n) && WGSL.test(code.slice(n.getStart(source), n.end))) {
      text(n.head);
      for (const span of n.templateSpans) {
        visit(span.expression);
        text(span.literal);
      }
    } else ts.forEachChild(n, visit);
  };
  visit(source);
  cuts.sort((a, b) => a[0] - b[0]);
  let out = code;
  for (const [from, to, put] of cuts.reverse()) out = out.slice(0, from) + put + out.slice(to);
  return out;
}

const STUBS = [
  { from: /[/\\]engine[/\\]engine\.ts$/, path: './lib/points-sim/run', code: 'export const clearPointsRuns = () => {}; export const forgetPointsRuns = () => {}; export const pruneRunsExcept = () => {};' },
  { from: /[/\\]engine[/\\]conversions\.ts$/, path: './lib/points-rules', code: 'export const POINTS_CONVERSIONS = [];' },
  { from: /[/\\]engine[/\\]engine\.ts$/, path: './lib/points-rebuild', code: 'export const drawDots = () => { throw new Error("Points do not run on a live page."); };' },
  { from: /[/\\]engine[/\\]convert-run\.ts$/, path: './lib/points-convert', code: 'export const POINTS_RUNNERS = {};' },
];

export const liveSlim = {
  name: 'live-slim',
  setup(b) {
    b.onResolve({ filter: /^\.\/lib\/points-(rebuild|convert|rules|sim\/run)$/ }, (a) => {
      const stub = STUBS.find((s) => s.path === a.path && s.from.test(a.importer));
      return stub && { path: a.path, namespace: 'live-stub' };
    });
    b.onLoad({ filter: /.*/, namespace: 'live-stub' }, (a) => ({ contents: STUBS.find((s) => s.path === a.path).code, loader: 'js' }));
    // an engine module of which nothing is used stays out
    b.onResolve({ filter: /^\./ }, async (a) => {
      if (a.pluginData === 'pure' || !/[/\\]engine([/\\]|$)/.test(a.resolveDir)) return undefined;
      const found = await b.resolve(a.path, { kind: a.kind, resolveDir: a.resolveDir, importer: a.importer, pluginData: 'pure' });
      return found.errors.length ? undefined : { path: found.path, sideEffects: false };
    });
    b.onLoad({ filter: /[/\\](engine|live)[/\\].*\.ts$/ }, (a) => {
      const code = readFileSync(a.path, 'utf8');
      const words = /[/\\]engine[/\\].*\.node\.ts$/.test(a.path) ? dropWords(code, a.path) : code;
      return { contents: slimShaders(words, a.path), loader: 'ts' };
    });
  },
};
