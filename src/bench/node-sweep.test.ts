/** Node sweep: SWEEP_RUN=1 runs every node type alone and writes SWEEP_OUT (default node-sweep.json) plus a .md next to it. SWEEP_ONLY=a,b or SWEEP_CATEGORY=track narrows it. Skipped in the normal test run. */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { describe, expect, it } from 'vitest';
import { runNodeSweep, sweepMarkdown, type SweepReport } from './node-sweep';

describe('node sweep', () => {
  it.skipIf(process.env.SWEEP_RUN !== '1')('writes node-sweep.json and .md', async () => {
    const json = process.env.SWEEP_OUT || 'node-sweep.json';
    const md = json.replace(/\.json$/, '') + '.md';
    mkdirSync(dirname(json), { recursive: true });
    const write = (r: SweepReport) => {
      writeFileSync(json, JSON.stringify(r, null, 1));
      writeFileSync(md, sweepMarkdown(r));
    };
    const r = await runNodeSweep({
      only: process.env.SWEEP_ONLY?.split(',').map((s) => s.trim()).filter(Boolean),
      category: process.env.SWEEP_CATEGORY || undefined,
      onPartial: write,
      log: (l) => console.log(l),
    });
    write(r);
    expect(r.nodes.length).toBeGreaterThan(0);
  }, 7200000);
});
