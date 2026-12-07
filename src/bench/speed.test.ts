/** `npm run speed` (scripts/speed.mjs) runs this with SPEED_RUN=1 and writes the Markdown report to SPEED_OUT. Skipped in the normal test run. */
import { writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runSpeed, speedMarkdown } from './speed';

describe('speed report', () => {
  it.skipIf(process.env.SPEED_RUN !== '1')('writes speed-report.md', async () => {
    const r = await runSpeed({ frames: Number(process.env.SPEED_FRAMES) || 8, width: Number(process.env.SPEED_WIDTH) || 320 });
    const note = process.env.SPEED_NOTE ?? '';
    writeFileSync(process.env.SPEED_OUT || 'speed-report.md', speedMarkdown(r, note));
    expect(r.projects.length).toBeGreaterThan(0);
    expect(r.slowest.length).toBeGreaterThan(0);
  }, 900000);
});
