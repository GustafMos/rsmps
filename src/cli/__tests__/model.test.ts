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

it('rsmps model save writes the 3D of a project as .glb, the same bytes every time', async () => {
  const spec = join(dir, 'gate.json');
  writeFileSync(spec, JSON.stringify({ parts: { post: { recipe: 'box 0.2 1 0.2', look: 'oak', at: [-0.5, 0, 0] }, crate: { recipe: 'box 0.4 0.4 0.4', look: 'red plastic', at: [0.5, 0, 0] } } }));
  const lines: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((s) => void lines.push(String(s)));
  const error = vi.spyOn(console, 'error').mockImplementation((s) => void lines.push(String(s)));
  try {
    const project = join(dir, 'gate.rsmps.json');
    expect(await main(['model', 'scene', spec, '--out', project])).toBe(0);
    for (const out of ['a.glb', 'b.glb']) expect(await main(['model', 'save', project, '--out', join(dir, out)])).toBe(0);
    expect(readFileSync(join(dir, 'a.glb')).subarray(0, 4).toString()).toBe('glTF');
    expect(readFileSync(join(dir, 'a.glb')).equals(readFileSync(join(dir, 'b.glb')))).toBe(true);
    expect(lines.join('\n')).toMatch(/a\.glb: 2 parts, [\d,]+ triangles, /);
    // one node alone, and a name that is not there
    expect(await main(['model', 'save', project, '--out', join(dir, 'c.glb'), '--node', 'Crate', '--scale', '0.1'])).toBe(0);
    expect(await main(['model', 'save', project, '--out', join(dir, 'd.glb'), '--node', 'nothing'])).toBe(2);
    expect(lines.join('\n')).toContain('No node with 3D is called "nothing"');
  } finally {
    log.mockRestore();
    error.mockRestore();
  }
}, 120_000);
