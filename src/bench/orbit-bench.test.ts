/**
 * Orbit view bench: the owner's graph (Shiny ball, Campfire, Floor, one Camera into all parts and the 3D Scene, a Sky, Output), the viewer's
 * work camera applied the way the viewer does, then a drag of small turns. Prints per step which nodes rendered (not served from cache),
 * the graphics-card counters and the page time.
 *
 *   ORBIT_BENCH=1 VK_ICD_FILENAMES=/opt/lavapipe/lvp_icd.json npx vitest run src/bench/orbit-bench.test.ts
 */
import { describe, expect, it } from 'vitest';
import { defaultParams } from '../engine/engine';
import { harness } from '../engine/testing';
import { DEFAULT_PROJECT, type Edge, type GraphDoc, type NodeInstance } from '../engine/types';
import { DEFAULT_WORK_CAMERA, orbitBy, withWorkCamera } from '../ui/viewer/orbitView';

const STEPS = 10;

describe('orbit bench (manual: ORBIT_BENCH=1)', () => {
  for (const frame of [0, 48]) {
    it.skipIf(process.env.ORBIT_BENCH !== '1')(`orbit while paused at frame ${frame}`, async () => {
      const h = await harness();
      const reg = h.registry;
      const nodes: NodeInstance[] = [];
      const add = (id: string, type: string, params: Record<string, unknown> = {}): void => {
        const def = reg.get(type)!;
        nodes.push({ id, type, x: nodes.length * 200, y: 0, params: { ...defaultParams(def), ...params } });
      };
      add('ball', 'object-3d', { shape: 'sphere' });
      add('fire', 'smoke-fire-3d', { look: 'campfire' });
      add('floor', 'object-3d', { shape: 'plane' });
      add('cam', 'camera');
      add('sky', 'sky');
      add('scene', 'scene-3d');
      add('out', 'image-out');
      const e = (id: string, a: string, ap: string, b: string, bp: string): Edge => ({ id, from: { node: a, port: ap }, to: { node: b, port: bp } });
      const graph: GraphDoc = {
        schema: 'rsmps/graph', version: 2, name: 'orbit bench', project: { ...DEFAULT_PROJECT, width: 640, height: 360, fps: 24, duration: 600, loop: false }, nodes, frames: [],
        edges: [e('m1', 'ball', 'model', 'scene', 'models'), e('m2', 'fire', 'model', 'scene', 'models'), e('m3', 'floor', 'model', 'scene', 'models'), e('c1', 'cam', 'camera', 'ball', 'camera'), e('c2', 'cam', 'camera', 'fire', 'camera'), e('c3', 'cam', 'camera', 'floor', 'camera'), e('c4', 'cam', 'camera', 'scene', 'camera'), e('s1', 'sky', 'sky', 'scene', 'sky'), e('o1', 'scene', 'image', 'out', 'image')],
      };
      const counters = (): Record<string, number> => ({ ...(h.gpu as unknown as { counters: Record<string, number> }).counters });
      let cam = DEFAULT_WORK_CAMERA;
      const lines: string[] = [];
      for (let i = 0; i <= STEPS; i++) {
        const g = withWorkCamera(graph, 'out', cam, reg);
        const c0 = counters();
        const t = performance.now();
        const res = await h.engine.evaluate({ graph: g, node: 'out', seconds: frame / 24, proxy: 1 });
        const ms = performance.now() - t;
        await h.gpu.device.queue.onSubmittedWorkDone();
        if (res.errors.size) throw new Error([...res.errors.entries()].join(' | '));
        const c1 = counters();
        const diff: Record<string, number> = {};
        for (const k of Object.keys(c1)) if (typeof c1[k] === 'number' && c1[k] !== c0[k]) diff[k] = c1[k] - (c0[k] ?? 0);
        lines.push(`step ${i}${i === 0 ? ' (first)' : ''}: rendered=[${[...res.timings.keys()].join(',')}] ${ms.toFixed(0)}ms counters=${JSON.stringify(diff)}`);
        cam = orbitBy(cam, 4, 0);
      }
      process.stderr.write(`ORBIT-BENCH frame ${frame}\n${lines.join('\n')}\n`);
      expect(lines.length).toBe(STEPS + 1);
    }, 600000);
  }
});
