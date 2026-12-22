import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { main } from '../main';

const dir = mkdtempSync(join(tmpdir(), 'rsmps-model-'));
afterAll(() => rmSync(dir, { recursive: true, force: true }));

it('rsmps model check measures recipe files and writes a preview', async () => {
  writeFileSync(join(dir, 'cup.recipe'), 'tube 1 0.1 2\n');
  writeFileSync(join(dir, 'lid.recipe'), 'cyl 1 0.1 | at 0 1.2 0\n');
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  try {
    const code = await main(['model', 'check', join(dir, 'cup.recipe'), join(dir, 'lid.recipe'), '--gap', 'cup,lid', '--preview', join(dir, 'p.png'), '--view', 'iso', '--size', '96']);
    expect(code).toBe(0);
    const text = log.mock.calls.map((c) => c[0]).join('\n');
    expect(text).toMatch(/^cup \(blue\): 2x2x2 /);
    expect(text).toContain('cup~lid: gap 0.150');
    expect(existsSync(join(dir, 'p.png'))).toBe(true);
    expect(readFileSync(join(dir, 'p.png')).subarray(1, 4).toString()).toBe('PNG');
    writeFileSync(join(dir, 'bad.recipe'), 'box 1');
    expect(await main(['model', 'check', join(dir, 'bad.recipe')])).toBe(1);
  } finally {
    log.mockRestore();
  }
});
