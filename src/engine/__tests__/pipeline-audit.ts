import { expect } from 'vitest';
import { harness } from '../testing';
import { ONLY_KEYS } from '../lib/only-affect';
import type { ParamDef } from '../types';

/**
 * The audit of pipeline-audit-<n>.test.ts: renders every image node once, then again with each number parameter moved. A new shader for
 * a mere number change is a bug (move the number into `uniforms`), see pipeline-bounds.test.ts.
 *
 * It runs in parts, each its own test file and so its own process: a software GPU keeps the machine code of every shader it ever compiled,
 * and all nodes in one process needed more than 7 GB, which killed the worker on CI. A part takes every `PARTS`-th node, so together the
 * parts cover them all; pipeline-bounds.test.ts checks that there is a file for each.
 */
export const PARTS = 4;

const NUMERIC_BAKED_ALLOWED: Record<string, string> = {
  // node id -> why a number legitimately selects a different shader (empty: none)
};

/** Generators draw at the project size; a shader does not depend on it, and 1080p work for every node is hours on a software GPU. */
const SMALL_PROJECT = { width: 48, height: 48 };

/**
 * Settings a node keeps during the whole audit. A 3D gas replays about 60 steps of millions of cells for each picture, 40 s per slider on
 * a software GPU, which alone outgrew this audit's time. Quality (`detail`) only sets the number of cells: the shaders are the same.
 */
const AUDIT_PARAMS: Record<string, Record<string, unknown>> = {
  'depth-fire-smoke': { detail: 'phone' },
};

export async function auditPipelines(part: number): Promise<void> {
  const t = await harness();
  const offenders: string[] = [];
  const measured = new Set<string>();
  // The blur helper many nodes share has a few fixed shaders, picked by how wide the blur is. Compiled first, so that the node that happens
  // to use it first in this part is not blamed for them.
  for (const radius of [2, 12, 20, 40]) await t.run('blur', { radius }, { image: t.scene(48, 48) }, { project: SMALL_PROJECT });
  for (const [index, def] of t.registry.list().entries()) {
    if (index % PARTS !== part) continue;
    if (!def.render || !Object.values(def.outputs as Record<string, { type: string }>).some((o) => o.type === 'image' || o.type === 'mask')) continue;
    const inputs: Record<string, never> = {};
    for (const [name, idef] of Object.entries(def.inputs as Record<string, { type: string; multi?: boolean }>)) {
      if (idef.type === 'image') (inputs as Record<string, unknown>)[name] = idef.multi ? [t.scene(48, 48)] : t.scene(48, 48);
      else if (idef.type === 'mask') (inputs as Record<string, unknown>)[name] = t.maskFn(48, 48, (x) => x / 48);
    }
    // Several moments of the loop: a code path that only runs inside a time window compiles when it is first reached.
    // The untouched node is rendered at all of them; each moved number at one (every node has dozens of numbers, and a simulation replays
    // from the start for each; five moments for each, at project size, made this audit outgrow its time on a software GPU).
    const run = async (params: Record<string, unknown>, moments = [0.7]) => {
      for (const seconds of moments) {
        try {
          const out = await t.run(def.id, { ...AUDIT_PARAMS[def.id], ...params }, inputs, { seconds, project: SMALL_PROJECT });
          for (const v of Object.values(out)) if (v && typeof v === 'object' && 'texture' in v && v.texture) t.gpu.release(v.texture as GPUTexture); // the harness keeps what it hands back
          measured.add(def.id);
        } catch {
          /* nodes that need assets, cameras or devices fail here: nothing to measure */
        }
      }
    };
    await run({}, [0, 0.7, 1.3, 2.1, 3.3]);
    for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
      if (p.type !== 'number') continue;
      if ((ONLY_KEYS as readonly string[]).includes(key)) continue; // the kernel's Only affect settings are uniforms of one shared shader: only-affect.test.ts checks that on its own
      const hi = 'softMax' in p && p.softMax !== undefined ? p.softMax : p.max;
      const lo = p.min;
      if (hi === undefined || lo === undefined || hi <= lo) continue;
      const pick = (frac: number) => {
        let v = lo + (hi - lo) * frac;
        if (p.integer) v = Math.round(v);
        return v;
      };
      const a1 = pick(0.37);
      const a2 = pick(0.41);
      const a3 = pick(0.73);
      if (a1 === a2 || a2 === a3 || a1 === p.default || a2 === p.default || a3 === p.default) continue;
      // The first move may switch a feature on (a different shader once); further moves of the same feature must not compile again.
      await run({ [key]: a1 });
      const before = t.gpu.stats().objects.pipelinesCreated;
      await run({ [key]: a2 });
      await run({ [key]: a3 });
      const made = t.gpu.stats().objects.pipelinesCreated - before;
      if (made > 0 && !NUMERIC_BAKED_ALLOWED[def.id]) offenders.push(`${def.id}.${key} (${a1}, ${a2}, ${a3}): ${made} new shader(s)`);
    }
    t.engine.clear();
    t.gpu.trim();
  }
  expect(offenders).toEqual([]);
  expect(measured.size).toBeGreaterThan(60 / PARTS); // the audit really ran on a large share of the nodes
}
