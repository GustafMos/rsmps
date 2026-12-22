import { describe, expect, it } from 'vitest';
import { addNode, connect, createGraph, setParam } from '../../engine/graph';
import { liveViews, reaim } from '../../engine/lib/live-view';
import { hasCameraInput } from '../../engine/lib/ar-setup';
import { harness } from '../../engine/testing';
import type { CameraValue, GraphDoc, ImageValue } from '../../engine/types';
import { isOrbitable, looksAround, overriddenNodes, viewAsSceneCamera, viewControls, withWorkCamera } from './orbitView';

/**
 * Orbit view on the nodes that draw their own 3D: it starts from the very picture the node draws itself, a drag moves the picture the
 * right way, and the view kept as a 3D Camera is the same picture.
 */
const T = { timeout: 300_000 };

type Inputs = Record<string, 'picture'>;

async function scene(type: string, params: Record<string, unknown> = {}, inputs: Inputs = {}, width = 192, height = 128) {
  const t = await harness();
  liveViews.clear();
  // a picture with features everywhere and no repeats nearby, for measuring how it moves
  const picture = t.source(
    t.fromFn(width, height, (x, y) => {
      const v = 128 + 60 * Math.sin(x * 0.19 + y * 0.05) + 40 * Math.sin(y * 0.23) + 25 * Math.sin((x - y) * 0.11);
      return [v, (x * 255) / width, (y * 255) / height, 255];
    }),
  );
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, width, height, referenceSide: Math.min(width, height), fps: 30, duration: 2, loop: true };
  const node = addNode(g, t.registry, type, { x: 300, y: 0 }, params);
  g = node.graph;
  const id = node.node.id;
  for (const port of Object.keys(inputs)) {
    const src = addNode(g, t.registry, picture, { x: 0, y: 0 });
    g = connect(src.graph, t.registry, { node: src.node.id, port: 'out' }, { node: id, port });
  }
  const px = async (graph: GraphDoc, seconds = 0.3) => t.pixels((await t.evalGraph(graph, id, { port: 'image', seconds })) as ImageValue);
  /** What Orbit view starts from (orbitSetup.ts sceneCameraNow). */
  const start = async (): Promise<CameraValue> => {
    await px(g);
    const live = liveViews.get(id)!;
    return reaim(live.camera!, live.centre);
  };
  const through = (cam: CameraValue) => withWorkCamera(g, id, cam, t.registry);
  return { t, g, id, px, start, through };
}

type Pix = Awaited<ReturnType<Awaited<ReturnType<typeof scene>>['px']>>;

/** Share of the channel values that differ clearly. */
const differing = (a: Pix, b: Pix): number => {
  expect([a.width, a.height]).toEqual([b.width, b.height]);
  let n = 0;
  for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > 24) n++;
  return n / a.data.length;
};

/** How far (pixels) the middle of the picture moved from `a` to `b`, to the right and down. */
function moved(a: Pix, b: Pix): [number, number] {
  const { width: w, height: h } = a;
  const rx = Math.round(w * 0.14);
  const ry = Math.round(h * 0.14);
  const reach = Math.round(Math.min(w, h) * 0.12);
  let best = Infinity;
  let at: [number, number] = [0, 0];
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      let s = 0;
      for (let y = (h >> 1) - ry; y < (h >> 1) + ry; y++)
        for (let x = (w >> 1) - rx; x < (w >> 1) + rx; x++) for (let c = 0; c < 3; c++) s += Math.abs(a.at(x, y)[c] - b.at(x + dx, y + dy)[c]);
      if (s < best) [best, at] = [s, [dx, dy]];
    }
  return at;
}

/** Area of the box round everything drawn, as a share of the picture. */
function boxArea(p: Pix): number {
  let x0 = p.width, x1 = -1, y0 = p.height, y1 = -1;
  for (let y = 0; y < p.height; y++)
    for (let x = 0; x < p.width; x++)
      if (p.at(x, y)[3] > 100) {
        x0 = Math.min(x0, x);
        x1 = Math.max(x1, x);
        y0 = Math.min(y0, y);
        y1 = Math.max(y1, y);
      }
  return ((x1 - x0 + 1) * (y1 - y0 + 1)) / (p.width * p.height);
}

const CASES: { name: string; type: string; inputs?: Inputs; settings: Record<string, unknown>[] }[] = [
  {
    name: 'Mandelbulb',
    type: 'mandelbulb',
    settings: [{}, { orbit: 3, yaw: -110, pitch: -50, distance: 3.5, resolution: 'full' }, { orbit: 0, distance: 6, steps: 96 }],
  },
  {
    name: 'Hypercube',
    type: 'hypercube',
    settings: [{}, { dimensions: '3', depth: 0, center: [0.15, -0.1] }, { dimensions: '6', depth: 0.8, center: [-0.2, 0.1], sway: 8, faces: 0.4 }],
  },
  {
    name: 'Hypercube with a picture',
    type: 'hypercube',
    inputs: { image: 'picture' },
    settings: [{ picture: 'outer' }, { picture: 'inner', dimensions: '4' }],
  },
  {
    name: 'Frame Array',
    type: 'frame-array',
    inputs: { image: 'picture' },
    settings: [{}, { layout: 'ring', orbit: 1, swing: 40, sway: 5, yaw: 80, tilt: -30, fov: 70 }, { layout: 'tunnel', distance: 0.3, swing: 0, flow: 'play' }],
  },
  {
    name: 'Fake 360',
    type: 'fake-360',
    inputs: { front: 'picture' },
    settings: [{ output: 'look' }, { output: 'look', lookTurn: 130, lookTilt: -35, lookView: 140, turn: 20 }, { output: 'look', lookTilt: 90, lookTurn: 40, lookView: 60 }],
  },
  {
    name: 'Sweep 360',
    type: 'sweep-360',
    inputs: { image: 'picture' },
    settings: [
      { output: 'look', height: '512' },
      { output: 'look', height: '512', lookTurn: 25, lookTilt: -15, lookView: 140, empty: 'blur', yaw: 20 },
      // straight up, at what the camera painted there
      { output: 'look', height: '512', lookTilt: 90, lookTurn: 40, lookView: 60, pitch: 90 },
    ],
  },
];

describe('Orbit view on nodes that draw their own 3D', () => {
  for (const c of CASES) {
    for (const [width, height] of [[192, 128], [96, 160]]) {
      it(`${c.name}: starts from its own picture and keeps it (${width}x${height})`, async () => {
        for (const settings of c.settings) {
          const s = await scene(c.type, settings, c.inputs, width, height);
          expect(isOrbitable(s.g, s.id, s.t.registry)).toBe(true);
          const cam = await s.start();
          const work = s.through(cam);
          expect(work).not.toBe(s.g);
          const jumps: number[] = [];
          for (const seconds of [0.3, 1.45]) jumps.push(differing(await s.px(work, seconds), await s.px(s.g, seconds)));
          const controls = viewControls(looksAround(s.g, s.id, s.t.registry));
          // (up, for the look-around views: one of them already looks straight up)
          const turned = controls.drag(cam, 90, c.type.endsWith('-360') ? -40 : 30, false, Math.min(width, height));
          const seen = await s.px(s.through(turned), 1.45);
          const changed = differing(seen, await s.px(s.g, 1.45));
          const kept = viewAsSceneCamera(s.g, s.t.registry, [s.id], turned);
          expect(kept.changed).toBe(true);
          const keptDiff = differing(await s.px(kept.graph, 1.45), seen);
          const keptOwn = differing(await s.px(viewAsSceneCamera(s.g, s.t.registry, [s.id], cam).graph, 0.3), await s.px(s.g, 0.3));
          console.log(c.name, `${width}x${height}`, JSON.stringify(settings), 'jump', jumps.map((j) => j.toFixed(5)).join(' '), 'kept', keptDiff.toFixed(5), keptOwn.toFixed(5), 'drag changes', changed.toFixed(3));
          for (const j of jumps) expect(j).toBeLessThan(0.005);
          expect(changed).toBeGreaterThan(0.01);
          expect(keptDiff).toBeLessThan(0.005);
          expect(keptOwn).toBeLessThan(0.005);
        }
      }, T.timeout);
    }
  }

  const DRAG: { name: string; type: string; params: Record<string, unknown>; inputs?: Inputs }[] = [
    // the yardstick: what a drag does to a 3D Object
    { name: '3D Object', type: 'object-3d', params: { shape: 'sphere', scale: 1.6, displace: 0.25 }, inputs: { displaceMap: 'picture' } },
    { name: 'Mandelbulb', type: 'mandelbulb', params: { orbit: 0, morph: 0, resolution: 'full' } },
    { name: 'Hypercube', type: 'hypercube', params: { dimensions: '3', motion: 'custom', turnCycles: 0, picture: 'outer', turn: 8, tilt: 8, faces: 0, glow: 0, dots: 0, thickness: 0.001, pictureOpacity: 1, scale: 1.2 }, inputs: { image: 'picture' } },
    { name: 'Frame Array', type: 'frame-array', params: { layout: 'stack', count: 2, spacing: 2.5, fan: [0, 0], yaw: 0, tilt: 0, swing: 0, distance: 0.7, dim: 0, fade: 0, border: 0, span: 0 }, inputs: { image: 'picture' } },
    { name: 'Fake 360', type: 'fake-360', params: { output: 'look', lookView: 70 }, inputs: { front: 'picture' } },
    { name: 'Sweep 360', type: 'sweep-360', params: { output: 'look', height: '512', view: 110, lookView: 70, soft: 0 }, inputs: { image: 'picture' } },
  ];
  for (const d of DRAG) {
    it(`${d.name}: a drag to the right carries what is in front to the right, a drag down carries it down`, async () => {
      const s = await scene(d.type, d.params, d.inputs);
      let cam: CameraValue;
      if (d.type === 'object-3d') {
        const { DEFAULT_WORK_CAMERA } = await import('./orbitView');
        cam = { ...DEFAULT_WORK_CAMERA, position: [0, 0, -4.5] };
      } else cam = await s.start();
      const inside = looksAround(s.g, s.id, s.t.registry);
      expect(inside).toBe(d.type.endsWith('-360'));
      const controls = viewControls(inside);
      const before = await s.px(s.through(cam));
      const right = moved(before, await s.px(s.through(controls.drag(cam, 14, 0, false, 128))));
      const down = moved(before, await s.px(s.through(controls.drag(cam, 0, 14, false, 128))));
      console.log(d.name, 'drag right moves', right, 'drag down moves', down);
      expect(right[0]).toBeGreaterThan(1);
      expect(down[1]).toBeGreaterThan(1);
      if (inside) {
        // looking around: what is under the pointer moves about as far as it does
        expect(right[0]).toBeGreaterThanOrEqual(11);
        expect(right[0]).toBeLessThanOrEqual(17);
        // Shift-drag / two fingers do the same, the wheel narrows the lens and leaves the camera where it is
        expect(controls.drag(cam, 14, 0, true, 128)).toEqual(controls.drag(cam, 14, 0, false, 128));
        const near = controls.zoom(cam, 1.5);
        expect(near.position).toEqual(cam.position);
        expect(near.fov).toBeLessThan(cam.fov);
      }
    }, T.timeout);
  }

  it('a default 3D Camera frames Mandelbulb, Hypercube and Frame Array about like their own view', async () => {
    const shares: Record<string, number> = {};
    for (const [type, params, inputs] of [
      ['mandelbulb', { background: [0, 0, 0, 0], orbit: 0 }, {}],
      ['hypercube', { background: [0, 0, 0, 0], glow: 0 }, {}],
      ['frame-array', { background: [0, 0, 0, 0] }, { image: 'picture' }],
    ] as const) {
      const s = await scene(type, params, inputs);
      const own = boxArea(await s.px(s.g));
      const cam = addNode(s.g, s.t.registry, 'camera', { x: 0, y: 0 }, {});
      const wired = connect(cam.graph, s.t.registry, { node: cam.node.id, port: 'camera' }, { node: s.id, port: 'camera' });
      shares[type] = boxArea(await s.px(wired)) / own;
    }
    console.log('default 3D Camera covers (share of the own view)', shares);
    for (const [type, share] of Object.entries(shares)) {
      // the Mandelbulb keeps its own units in the camera world, and its own camera stands close (2.2): from 4.5 it is smaller
      expect(share).toBeGreaterThan(type === 'mandelbulb' ? 0.4 : 0.6);
      expect(share).toBeLessThan(1.6);
    }
  }, T.timeout);

  it('the panorama views are not offered, and ignore a wired camera', async () => {
    for (const output of ['panorama', 'planet']) {
      const s = await scene('fake-360', { output }, { front: 'picture' });
      expect(isOrbitable(s.g, s.id, s.t.registry)).toBe(false);
      expect(overriddenNodes(s.g, s.id, s.t.registry)).toEqual([]);
      const cam = addNode(s.g, s.t.registry, 'camera', { x: 0, y: 0 }, { azimuth: 90 });
      const wired = connect(cam.graph, s.t.registry, { node: cam.node.id, port: 'camera' }, { node: s.id, port: 'camera' });
      expect(differing(await s.px(wired), await s.px(s.g))).toBe(0);
    }
    for (const output of ['panorama', 'planet', 'follow']) {
      const s = await scene('sweep-360', { output, height: '512' }, { image: 'picture' });
      expect(isOrbitable(s.g, s.id, s.t.registry)).toBe(false);
      expect(hasCameraInput(s.g.nodes.find((n) => n.id === s.id), s.t.registry)).toBe(false);
      const cam = addNode(s.g, s.t.registry, 'camera', { x: 0, y: 0 }, { azimuth: 90 });
      const wired = connect(cam.graph, s.t.registry, { node: cam.node.id, port: 'camera' }, { node: s.id, port: 'camera' });
      expect(differing(await s.px(wired), await s.px(s.g))).toBe(0);
    }
    const look = await scene('sweep-360', { output: 'look', height: '512' }, { image: 'picture' });
    expect(hasCameraInput(look.g.nodes.find((n) => n.id === look.id), look.t.registry)).toBe(true);
  }, T.timeout);

  it('flat and unusual lenses and a camera inside the shape still draw', async () => {
    for (const [type, inputs] of [['mandelbulb', {}], ['hypercube', {}], ['frame-array', { image: 'picture' }], ['fake-360', { front: 'picture' }]] as const) {
      const s = await scene(type, type === 'fake-360' ? { output: 'look' } : {}, inputs);
      const own = await s.px(s.g);
      for (const params of [{ projection: 'orthographic' }, { projection: 'fisheye', fov: 200 }, { distance: 0.3 }]) {
        const cam = addNode(s.g, s.t.registry, 'camera', { x: 0, y: 0 }, params);
        const wired = connect(cam.graph, s.t.registry, { node: cam.node.id, port: 'camera' }, { node: s.id, port: 'camera' });
        const seen = await s.px(wired);
        expect([seen.width, seen.height]).toEqual([own.width, own.height]);
        expect([type, JSON.stringify(params), seen.data.some((v, i) => i % 4 !== 3 && v > 40)]).toEqual([type, JSON.stringify(params), true]);
      }
    }
  }, T.timeout);

  it('Sweep 360 keeps its canvas when Orbit view goes on, turns and goes off', async () => {
    const s = await scene('sweep-360', { output: 'look', height: '512' }, { image: 'picture' });
    // the phone turns: 40 degrees a frame
    let g = s.g;
    const at = (graph: GraphDoc, frame: number) => setParam(graph, s.id, 'yaw', frame * 40);
    const panorama = async (graph: GraphDoc, frame: number) => s.px(setParam(at(graph, frame), s.id, 'output', 'panorama'), frame / 30);
    await s.px(at(g, 0), 0);
    const cam = reaim(liveViews.get(s.id)!.camera!, liveViews.get(s.id)!.centre);
    const controls = viewControls(looksAround(s.g, s.id, s.t.registry));
    const orbit = (c: CameraValue) => withWorkCamera(g, s.id, c, s.t.registry);
    await s.px(at(orbit(cam), 1), 1 / 30);
    await s.px(at(orbit(controls.drag(cam, 60, 20, false, 128)), 2), 2 / 30);
    await s.px(at(g, 3), 3 / 30);
    const seen = await panorama(g, 4);
    // the patch of frame 0 (straight ahead) and of frame 2 (80 degrees right) are both still there
    const lit = (lon: number) => seen.at(Math.round((lon / 360 + 0.5) * seen.width), seen.height / 2)[1];
    for (const lon of [-30, 0, 80, 160]) expect(lit(lon)).toBeGreaterThan(20);
    expect(lit(-120)).toBeLessThan(6);
  }, T.timeout);

  it('a wired camera looks from another side while the node keeps its own circling', async () => {
    const s = await scene('mandelbulb', { orbit: 1, morph: 0 });
    const cam = await s.start();
    const side = s.through(viewControls(false).drag(cam, -200, 0, false, 128));
    expect(differing(await s.px(side, 0.2), await s.px(side, 1.2))).toBeGreaterThan(0.02);
  }, T.timeout);
});
