import { describe, expect, it } from 'vitest';
import { toParsedModel } from './mesh-edit';
import { buildRecipe } from './recipe';

/** Largest angle (degrees) between a corner's normal and the true outward direction of a round wall. */
async function wallError(recipe: string, radius: number): Promise<number> {
  const { mesh } = await buildRecipe(recipe);
  const m = toParsedModel(mesh, { smooth: 0, flat: false, crease: 35 });
  let worst = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const tri = [0, 1, 2].map((k) => m.indices[i + k]);
    // triangles on the outer wall only
    if (!tri.every((v) => Math.abs(Math.hypot(m.positions[v * 3], m.positions[v * 3 + 2]) - radius) < radius * 0.004 && Math.abs(m.positions[v * 3 + 1]) <= 1.0001)) continue;
    const [a, b, c] = tri.map((v) => [0, 1, 2].map((k) => m.positions[v * 3 + k]));
    const e = [0, 1, 2].map((k) => b[k] - a[k]);
    const f = [0, 1, 2].map((k) => c[k] - a[k]);
    const n = [e[1] * f[2] - e[2] * f[1], e[2] * f[0] - e[0] * f[2], e[0] * f[1] - e[1] * f[0]];
    if (Math.abs(n[1]) > 0.1 * Math.hypot(...n)) continue;
    for (const v of tri) {
      const [x, z] = [m.positions[v * 3], m.positions[v * 3 + 2]];
      const r = Math.hypot(x, z);
      const dot = (m.normals[v * 3] * x + m.normals[v * 3 + 2] * z) / r;
      worst = Math.max(worst, (Math.acos(Math.min(1, dot)) * 180) / Math.PI);
    }
  }
  return worst;
}

describe('auto smooth', () => {
  it('a box stays crisp, a round wall is round, also after joining a handle', async () => {
    const box = toParsedModel((await buildRecipe('box 1 1 1')).mesh, { smooth: 0, flat: false, crease: 35 });
    expect(box.vertexCount).toBe(24);
    expect(await wallError('cyl 1 2 48', 1)).toBeLessThan(1);
    expect(await wallError('tube 1 0.15 2 48 | add (pipe 0.14 (path 0.95,0.55,0 1.7,0.4,0 1.7,-0.4,0 0.95,-0.55,0 round=6))', 1)).toBeLessThan(2.5);
  });
});
