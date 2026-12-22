import { readFileSync, writeFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { createGraph } from '../../engine/graph';
import type { CameraValue, GraphDoc, ImageValue } from '../../engine/types';
import { harness } from '../../engine/testing';
import { addNode, connect } from '../../engine/graph';
import { liveViews, reaim } from '../../engine/lib/live-view';
import { clearSmokeRuns } from '../../engine/lib/smoke-depth/sim';
import def from '../../engine/nodes/elements/smoke-from-depth.node';
import { visibleParams } from '../lib/layout';
import { DEFAULT_WORK_CAMERA, cameraPortOf, isOrbitable, orbitBy, viewAsSceneCamera, withWorkCamera } from './orbitView';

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

describe('Orbit view on Depth Smoke', () => {
  const W = 192;
  const H = 128;

  async function scene(params: Record<string, unknown> = {}, lamps: Record<string, unknown>[] = []) {
    const t = await harness();
    clearSmokeRuns(t.gpu.device);
    let g = createGraph('t');
    g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, loop: false, duration: 20 };
    const smoke = addNode(g, t.registry, 'smoke-from-depth', { x: 300, y: 0 }, { detail: 'phone', background: 'none', ...params });
    g = smoke.graph;
    for (const lamp of lamps) {
      const l = addNode(g, t.registry, 'light-3d', { x: 0, y: 0 }, lamp);
      g = connect(l.graph, t.registry, { node: l.node.id, port: 'model' }, { node: smoke.node.id, port: 'lights' });
    }
    const id = smoke.node.id;
    const px = async (graph: GraphDoc) => t.pixels((await t.evalGraph(graph, id, { port: 'image' })) as ImageValue);
    /** What Orbit view starts from (orbitSetup.ts sceneCameraNow). */
    const start = () => {
      const live = liveViews.get(id)!;
      return reaim(live.camera!, live.centre);
    };
    return { t, g, id, px, start };
  }
  type Pix = Awaited<ReturnType<Awaited<ReturnType<typeof scene>>['px']>>;
  const differing = (a: Pix, b: Pix) => {
    let n = 0;
    for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > 24) n++;
    return n / a.data.length;
  };
  /** Mean alpha-weighted red over columns x0..x1 (share of the width), and the share of the picture with smoke. */
  const bright = (p: Pix, x0: number, x1: number) => {
    let s = 0;
    for (let y = 0; y < H; y++) for (let x = Math.round(x0 * W); x < x1 * W; x++) s += p.at(x, y)[0];
    return s;
  };
  const cover = (p: Pix) => {
    let n = 0;
    for (let i = 3; i < p.data.length; i += 4) if (p.data[i] > 60) n++;
    return n / (p.width * p.height);
  };
  const lamp = { color: [1, 1, 1, 1], brightness: 2.5, reach: 20, posX: -2, posY: 0, posZ: -0.4 };

  it('is offered with no setting to flip', async () => {
    const { t, g, id } = await scene();
    expect(cameraPortOf(def)).toBe('camera');
    expect(isOrbitable(g, id, t.registry)).toBe(true);
  }, T.timeout);

  for (const lamps of [[], [lamp]])
    it(`starts from the very picture Turn and Tilt draw (${lamps.length ? 'a Light wired' : 'own light'})`, async () => {
      const { t, g, id, px, start } = await scene({ turn: 35, tilt: 10, zoom: 1.2 }, lamps);
      const plain = await px(g);
      const orbit = withWorkCamera(g, id, start(), t.registry);
      expect(orbit).not.toBe(g);
      expect(differing(await px(orbit), plain)).toBeLessThan(0.003);
      // and dragging does turn it
      expect(differing(await px(withWorkCamera(g, id, orbitBy(start(), 60, 0), t.registry)), plain)).toBeGreaterThan(0.05);
      // kept as the scene camera: the same picture again
      const kept = viewAsSceneCamera(g, t.registry, [id], start());
      expect(kept.changed).toBe(true);
      expect(differing(await px(kept.graph), plain)).toBeLessThan(0.003);
    }, T.timeout);

  it('a Light stays put while the camera walks round the smoke', async () => {
    const { t, g, id, px, start } = await scene({}, [lamp]);
    await px(g);
    const front = start();
    const at = (turn: number) => px(withWorkCamera(g, id, orbitBy(front, turn, 0), t.registry));
    // the lamp is left of the smoke: seen from the front the left is bright
    const a = await px(g);
    expect(bright(a, 0, 0.5)).toBeGreaterThan(bright(a, 0.5, 1) * 1.2);
    // from the lamp's side we look at the lit face, from the other side at the shaded one
    const lit = await at(-90);
    const shaded = await at(90);
    // about 1.5; Detail's deeper relief shades both sides a little
    expect(bright(lit, 0, 1)).toBeGreaterThan(bright(shaded, 0, 1) * 1.4);
    // from behind, the smoke's left is on the right of the picture
    const b = await at(180);
    expect(bright(b, 0.5, 1)).toBeGreaterThan(bright(b, 0, 0.5) * 1.2);
  }, T.timeout);

  it('a default 3D Camera frames the smoke about like Turn 0, and Turn, Tilt and Zoom step aside', async () => {
    const { t, g, id, px } = await scene();
    const plain = cover(await px(g));
    const cam = addNode(g, t.registry, 'camera', { x: 0, y: 0 }, {});
    const wired = connect(cam.graph, t.registry, { node: cam.node.id, port: 'camera' }, { node: id, port: 'camera' });
    const share = cover(await px(wired)) / plain;
    console.log('default 3D Camera covers', share.toFixed(2), 'of what Turn 0 covers');
    expect(share).toBeGreaterThan(0.7);
    expect(share).toBeLessThan(1.3);
    const shown = (ports: string[]) => visibleParams(def, {}, new Set(ports)).map(([k]) => k);
    expect(shown([])).toContain('turn');
    for (const k of ['turn', 'tilt', 'zoom']) expect(shown(['camera'])).not.toContain(k);
    expect(shown([])).not.toContain('useCamera');
  }, T.timeout);
});
