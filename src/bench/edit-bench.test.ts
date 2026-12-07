import { describe, expect, it } from 'vitest';
import { editReportMarkdown, runEditBench } from './edit-bench';

describe('edit benchmark (manual: BENCH_RUN=1 npx vitest run src/bench/edit-bench.test.ts)', () => {
  it.skipIf(process.env.BENCH_RUN !== '1')('runs', async () => {
    let n = 0;
    const size = process.env.BENCH_W ? { width: Number(process.env.BENCH_W), height: Number(process.env.BENCH_H) } : {};
    for (const structMemo of [false, true])
      for (const still of [false, true]) {
        process.stderr.write(editReportMarkdown(await runEditBench({ still, structMemo, ...size })) + '\n');
        n++;
      }
    expect(n).toBe(4);
  }, 600000);
});
