/**
 * Golden projects: renders each stored project small and compares with the stored look. A change you did not mean to make fails here.
 * `npm run golden:update` (GOLDEN_UPDATE=1) rewrites the stored projects and looks. See docs/GOLDEN.md.
 */
import { describe, expect, it } from 'vitest';
import { harness } from '../engine/testing';
import { validateGraph } from '../engine/graph';
import { GOLDEN, TOLERANCE, goldenHost, compareLook, loadExpected, loadProject, lookOf, renderGolden, writeExpected, writeProject } from './golden-lib';

const UPDATE = process.env.GOLDEN_UPDATE === '1';

describe('golden projects', () => {
  it('the list has unique names', () => {
    expect(new Set(GOLDEN.map((g) => g.name)).size).toBe(GOLDEN.length);
  });

  for (const spec of GOLDEN) {
    it(`${spec.name} (${spec.covers})`, async () => {
      if (UPDATE) writeProject(spec);
      const g = loadProject(spec.name);
      const h = await harness([], goldenHost);
      expect(validateGraph(g, h.registry), 'stored project is a valid graph').toEqual([]);
      const rendered = await renderGolden(h, g);
      if (UPDATE) {
        writeExpected(spec.name, rendered);
        return;
      }
      const expected = loadExpected(spec.name);
      if (!expected) throw new Error(`Golden "${spec.name}" has no stored result. Run \`npm run golden:update\` and commit tests/golden.`);
      const bad = compareLook(lookOf(rendered), expected);
      if (bad.length) {
        const lines = bad.map((b) => `  frame ${b.frame}: biggest change ${b.worst}/255 in one area, average ${b.mean.toFixed(1)}/255, ${b.cells} of ${b.total} areas moved more than ${TOLERANCE}`);
        throw new Error(
          `Golden project "${spec.name}" (${spec.covers}) looks different from the stored picture:\n${lines.join('\n')}\n` +
            `Compare with tests/golden/expected/${spec.name}.png.\n` +
            'If this change is on purpose, run `npm run golden:update` and commit the new pictures so the PR shows the change.',
        );
      }
    }, 120000);
  }
});
