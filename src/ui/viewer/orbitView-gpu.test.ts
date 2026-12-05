import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGraph } from '../../engine/graph';
import type { CameraValue, GraphDoc, ImageValue } from '../../engine/types';
import { harness } from '../../engine/testing';
import { DEFAULT_WORK_CAMERA, orbitBy, viewAsSceneCamera, withWorkCamera } from './orbitView';

/**
 * The picture really follows the work camera, and a view kept as a 3D Camera gives the very same picture (nothing jumps).
 * With RSMPS_ORBIT_DUMP=<dir> the pictures are written there as raw RGBA (for the screenshots of the viewer).
 */
const T = { timeout: 180_000 };
const big = !!process.env.RSMPS_ORBIT_DUMP;
const proj = { width: big ? 640 : 160, height: big ? 360 : 90, fps: 30, loop: false, duration: 2 };
const base = (): GraphDoc => {
  const g = createGraph('t');
  return {
    ...g,
    project: { ...g.project, ...proj },
    nodes: [{ id: 'cube', type: 'object-3d', x: 300, y: 0, params: { shape: 'cube', rotY: 30 } }],
    edges: [],
  };
};

describe('Orbit view picture', () => {
  it('follows the work camera, leaves the real graph alone, and Use as scene camera gives the same picture', async () => {
    const t = await harness();
    const registry = t.registry;
    const g = base();
    const frozen = JSON.stringify(g);
    const px = async (graph: GraphDoc) => (await t.pixels((await t.evalGraph(graph, 'cube', { port: 'image' })) as ImageValue)).data;
    // share of the channel values that differ clearly (an edge pixel moved by a rounding error counts a little, a different picture a lot)
    const same = (a: Uint8ClampedArray, b: Uint8ClampedArray) => {
      let n = 0;
      for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 24) n++;
      return n / a.length;
    };
    const plain = await px(g);

    const turned = orbitBy(DEFAULT_WORK_CAMERA, -50, 20);
    const viaWork = await px(withWorkCamera(g, 'cube', turned, registry));
    expect(same(viaWork, plain)).toBeGreaterThan(0.02); // a different picture
    expect(JSON.stringify(g)).toBe(frozen); // the real graph is untouched

    const kept = viewAsSceneCamera(g, registry, ['cube'], turned);
    expect(kept.graph.nodes.some((n) => n.type === 'camera')).toBe(true);
    const viaCamera = await px(kept.graph);
    expect(same(viaCamera, viaWork)).toBeLessThan(0.003); // the kept camera draws the same picture (rounding of the numbers only)

    const dir = process.env.RSMPS_ORBIT_DUMP;
    const camsFile = process.env.RSMPS_ORBIT_CAMS; // { name: CameraValue | null }: one picture per name (the screenshot script asks for the views it used)
    if (dir && camsFile) {
      const cams = JSON.parse(readFileSync(camsFile, 'utf8')) as Record<string, CameraValue | null>;
      for (const [name, cam] of Object.entries(cams)) {
        const d = await px(cam ? withWorkCamera(g, 'cube', cam, registry) : g);
        writeFileSync(`${dir}/${name}.json`, JSON.stringify({ w: proj.width, h: proj.height, rgba: Buffer.from(d).toString('base64') }));
      }
    } else if (dir) {
      const dump = (name: string, d: Uint8ClampedArray) => writeFileSync(`${dir}/${name}.json`, JSON.stringify({ w: proj.width, h: proj.height, rgba: Buffer.from(d).toString('base64') }));
      dump('front', plain);
      dump('turned', viaWork);
    }
  }, T.timeout);
});
