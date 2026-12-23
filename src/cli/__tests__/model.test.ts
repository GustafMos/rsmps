import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, expect, it, vi } from 'vitest';
import { parseGltf } from '../../engine/lib/gen-gltf';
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

it('rsmps model save saves what moves; --still and a still project give one pose', async () => {
  const lines: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((s) => void lines.push(String(s)));
  const spec = join(dir, 'spin.json');
  const project = join(dir, 'spin.rsmps.json');
  try {
    writeFileSync(spec, JSON.stringify({ parts: { crate: { recipe: 'box 0.4 0.4 0.4', look: 'oak' } } }));
    expect(await main(['model', 'scene', spec, '--out', project])).toBe(0);
    // nothing moves: the same file with and without --still
    for (const [out, ...more] of [['s1.glb'], ['s2.glb', '--still']]) expect(await main(['model', 'save', project, '--out', join(dir, out), ...more])).toBe(0);
    expect(readFileSync(join(dir, 's1.glb')).equals(readFileSync(join(dir, 's2.glb')))).toBe(true);
    expect(lines.join('\n')).not.toContain('Movement:');
    // now the crate spins
    const doc = JSON.parse(readFileSync(project, 'utf8'));
    const graph = doc.graph ?? doc;
    graph.project = { ...graph.project, fps: 24, duration: 4, loop: true };
    const crate = graph.nodes.find((n: { type: string }) => n.type === 'modeler-3d' || n.type === 'object-3d');
    crate.params.spinY = 1;
    writeFileSync(project, JSON.stringify(doc));
    lines.length = 0;
    expect(await main(['model', 'save', project, '--out', join(dir, 'm.glb')])).toBe(0);
    expect(lines.join('\n')).toContain('Movement: 4 s, 97 keys.');
    expect(await main(['model', 'save', project, '--out', join(dir, 't.glb'), '--still'])).toBe(0);
    const json = (name: string) => {
      const b = readFileSync(join(dir, name));
      return JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString());
    };
    expect(json('m.glb').animations).toHaveLength(1);
    expect(json('t.glb').animations).toBeUndefined();
  } finally {
    log.mockRestore();
  }
}, 120_000);

it('rsmps model save gives a make_scene project its real size in metres', async () => {
  const lines: string[] = [];
  const log = vi.spyOn(console, 'log').mockImplementation((s) => void lines.push(String(s)));
  /** The box of everything in a .glb, in the file's own units. */
  const extent = (path: string) => {
    const bytes = readFileSync(path);
    const m = parseGltf(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer);
    return [0, 1, 2].map((k) => {
      const v = Array.from(m.positions).filter((_, i) => i % 3 === k);
      return [Math.min(...v), Math.max(...v)];
    });
  };
  try {
    for (const unit of ['cm', undefined]) {
      const spec = join(dir, `car-${unit}.json`);
      const project = join(dir, `car-${unit}.rsmps.json`);
      writeFileSync(spec, JSON.stringify({ ...(unit ? { unit } : {}), parts: { car: { recipe: 'box 400 100 200 | at 500 50 0', look: 'red plastic' } } }));
      expect(await main(['model', 'scene', spec, '--out', project])).toBe(0);
      lines.length = 0;
      expect(await main(['model', 'save', project, '--out', join(dir, 'car.glb')])).toBe(0);
      const box = extent(join(dir, 'car.glb'));
      if (unit) {
        // 4 x 1 x 2 m, standing 5 m to the right, as the request says
        [[3, 7], [0, 1], [-1, 1]].forEach((want, k) => want.forEach((v, i) => expect(box[k][i]).toBeCloseTo(v, 2)));
        expect(lines.join('\n')).not.toContain('scene units');
        expect(await main(['model', 'save', project, '--out', join(dir, 'half.glb'), '--scale', '1'])).toBe(0);
        expect(box[0][1] - box[0][0]).not.toBeCloseTo(extent(join(dir, 'half.glb'))[0][1] - extent(join(dir, 'half.glb'))[0][0], 1);
      } else {
        expect(lines.filter((l) => l.includes('scene units'))).toHaveLength(1);
      }
    }
  } finally {
    log.mockRestore();
  }
}, 120_000);
