/**
 * Rain through a wired camera (lib/rain-depth/draw3d.ts), driven the way the viewer's Orbit view drives it. The scene: a far patterned wall,
 * a floor coming toward you and a near block standing in the middle.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { orbitBy, viewAsSceneCamera, viewControls, withWorkCamera } from '../../../ui/viewer/orbitView';
import { addNode, connect, createGraph, setParam } from '../../graph';
import { cameraProjector } from '../../lib/node-camera';
import { liveViews, reaim } from '../../lib/live-view';
import { clearRainRuns, rainRunsOf } from '../../lib/rain-depth/sim';
import { RAIN_HEIGHT } from '../../lib/rain-depth/draw3d';
import { harness, type Harness } from '../../testing';
import type { CameraValue, GraphDoc, ImageValue } from '../../types';

const T = { timeout: 300_000 };

const inBlock = (u: number, v: number) => u > 0.38 && u < 0.62 && v > 0.3 && v < 0.75;
const depthAt = (u: number, v: number) => (inBlock(u, v) ? 0.8 : v > 0.7 ? 0.1 + ((v - 0.7) / 0.3) * 0.75 : 0.1);
const colourAt = (u: number, v: number): [number, number, number, number] => {
  if (inBlock(u, v)) return [220, 90 + 80 * Math.sin(v * 40 + u * 9) * Math.sin(u * 70), 30, 255];
  return [20, 100 + 70 * Math.sin(u * 37 + v * 11) * Math.sin(v * 29), 150 + 60 * Math.sin((u - v) * 23), 255];
};

let t: Harness;
afterAll(() => t && clearRainRuns(t.gpu.device));

async function rig(o: { width?: number; height?: number; picture?: boolean; params?: Record<string, unknown> } = {}) {
  const { width = 320, height = 180, picture = true } = o;
  t ??= await harness();
  clearRainRuns(t.gpu.device);
  liveViews.clear();
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, width, height, referenceSide: Math.min(width, height), fps: 30, duration: 20, loop: false };
  const node = addNode(g, t.registry, 'rain-on-depth', { x: 300, y: 0 }, { amount: 4000, ...o.params });
  g = node.graph;
  const id = node.node.id;
  const wire = (port: string, make: (u: number, v: number) => [number, number, number, number]) => {
    const src = addNode(g, t.registry, t.source(t.fromFn(width, height, (x, y) => make((x + 0.5) / width, (y + 0.5) / height))), { x: 0, y: 0 });
    g = connect(src.graph, t.registry, { node: src.node.id, port: 'out' }, { node: id, port });
  };
  wire('depth', (u, v) => { const d = Math.round(depthAt(u, v) * 255); return [d, d, d, 255]; });
  if (picture) wire('image', colourAt);
  const px = async (graph: GraphDoc, port: 'image' | 'rain' = 'image', seconds = 1) => t.pixels((await t.evalGraph(graph, id, { port, seconds })) as ImageValue);
  await px(g);
  const live = liveViews.get(id)!;
  const start = reaim(live.camera!, live.centre);
  const through = (cam: CameraValue, graph: GraphDoc = g) => withWorkCamera(graph, id, cam, t.registry);
  const drops = async () => rainRunsOf(t.gpu.device)[0].read();
  const stepped = () => rainRunsOf(t.gpu.device)[0].stepped;
  return { t, g, id, px, start, through, drops, stepped, width, height };
}

type Pix = Awaited<ReturnType<Harness['pixels']>>;
const differing = (a: Pix, b: Pix) => {
  let n = 0;
  for (let i = 0; i < a.data.length; i++) if (Math.abs(a.data[i] - b.data[i]) > 24) n++;
  return n / a.data.length;
};

/** How far (pixels, right and down) the box of `a` (shares of the picture) has moved in `b`. */
function moved(a: Pix, b: Pix, box: [number, number, number, number]): [number, number] {
  const { width: w, height: h } = a;
  const [x0, x1, y0, y1] = [box[0] * w, box[1] * w, box[2] * h, box[3] * h].map(Math.round);
  const reach = 24;
  let best = Infinity;
  let at: [number, number] = [0, 0];
  for (let dy = -reach; dy <= reach; dy++)
    for (let dx = -reach; dx <= reach; dx++) {
      let s = 0;
      for (let y = y0; y < y1; y++)
        for (let x = x0; x < x1; x++) for (let c = 0; c < 4; c++) s += Math.abs(a.at(x, y)[c] - b.at(x + dx, y + dy)[c]);
      if (s < best) [best, at] = [s, [dx, dy]];
    }
  return at;
}

describe('Rain through a camera', () => {
  for (const [width, height] of [[320, 180], [180, 320]])
    for (const picture of [true, false])
      it(`starts from the very picture it draws itself (${width}x${height}, ${picture ? 'with' : 'without'} a picture)`, T, async () => {
        const s = await rig({ width, height, picture });
        for (const port of ['image', 'rain'] as const) {
          const flat = await s.px(s.g, port);
          const turned = await s.px(s.through(s.start), port);
          const share = differing(flat, turned);
          console.log(`front ${width}x${height} picture=${picture} ${port}: ${(share * 100).toFixed(3)}% of values differ by more than 24`);
          expect(share).toBeLessThan(0.01);
        }
      });

  it('near things follow the drag, far things go the other way: the picture and the drops', T, async () => {
    const view = viewControls(false);
    const s = await rig({ params: { opacity: 0 } });
    const pic0 = await s.px(s.through(s.start));
    const right = await s.px(s.through(view.drag(s.start, 20, 0, false, 180)));
    const down = await s.px(s.through(view.drag(s.start, 0, 20, false, 180)));
    expect(moved(pic0, right, [0.42, 0.58, 0.4, 0.65])[0]).toBeGreaterThan(1); // the block
    expect(moved(pic0, right, [0.1, 0.3, 0.1, 0.5])[0]).toBeLessThan(-1); // the wall
    expect(moved(pic0, down, [0.42, 0.58, 0.4, 0.65])[1]).toBeGreaterThan(1);
    for (const [z, sign] of [[0.95, 1], [0.12, -1]]) {
      const r = await rig({ params: { zFar: z, zNear: z, amount: 1200, size: 4, streak: 0.5 } });
      const a = await r.px(r.through(r.start), 'rain');
      const b = await r.px(r.through(view.drag(r.start, 20, 0, false, 180)), 'rain');
      // away from the block, which hides the far drops
      expect(moved(a, b, [0.08, 0.32, 0.1, 0.6])[0] * sign).toBeGreaterThan(1);
    }
  });

  it('turned 25 degrees, the near block still hides the drops behind it, and not the drops in front', T, async () => {
    for (const [z, hidden] of [[0.4, true], [0.95, false]] as const) {
      const s = await rig({ params: { zFar: z, zNear: z, size: 4 } });
      const cam = orbitBy(s.start, 25, 0);
      const image = await s.px(s.through(cam, setParam(s.g, s.id, 'opacity', 0)));
      const rain = await s.px(s.through(cam), 'rain');
      const red = (x: number, y: number) => image.at(x, y)[0] > 180 && image.at(x, y)[2] < 60;
      let inside = 0;
      let lit = 0;
      let outside = 0;
      for (let y = 3; y < s.height - 3; y++)
        for (let x = 3; x < s.width - 3; x++) {
          const deep = [-3, 0, 3].every((dx) => [-3, 0, 3].every((dy) => red(x + dx, y + dy)));
          if (deep) {
            inside++;
            if (rain.at(x, y)[3] > 20) lit++;
          } else if (!red(x, y) && rain.at(x, y)[3] > 20) outside++;
        }
      expect(inside).toBeGreaterThan(2000);
      expect(outside).toBeGreaterThan(500);
      if (hidden) expect(lit / inside).toBeLessThan(0.002);
      else expect(lit / inside).toBeGreaterThan(0.03);
    }
  });

  it('drops that have landed stay visible when turned', T, async () => {
    const s = await rig({ params: { zFar: 0.7, zNear: 0.7, splash: 0, size: 3, amount: 3000 } });
    for (const [az, el] of [[0, 0], [25, 0], [0, 20]]) {
      const cam = orbitBy(s.start, az, el);
      const rain = await s.px(s.through(cam), 'rain');
      const d = await s.drops();
      const project = cameraProjector(cam, s.width, s.height);
      let on = 0;
      let seen = 0;
      for (let i = 0; i < d.length; i += 8) {
        const [x, y, z, , , , kind, life] = d.subarray(i, i + 8);
        // water on the top of the block, away from its ends and not about to dry up
        if (kind !== 2 || x < 0.4 || x > 0.6 || y < 0.24 || y > 0.34 || life - d[i + 3] < 0.3) continue;
        const Z = (0.5 - z) * 0.6 * RAIN_HEIGHT;
        const k = (RAIN_HEIGHT * (4.5 + Z)) / 4.5;
        const at = project([(x - 0.5) * (s.width / s.height) * k, (0.5 - y) * k, Z]);
        const sx = Math.round(s.width / 2 + at.x * s.height);
        const sy = Math.round(s.height / 2 + at.y * s.height);
        on++;
        if ([-1, 0, 1].some((dx) => [-1, 0, 1].some((dy) => rain.at(sx + dx, sy + dy)[3] > 25))) seen++;
      }
      console.log(`landed drops seen at turn ${az}, above ${el}: ${seen} of ${on}`);
      expect(on).toBeGreaterThan(20);
      expect(seen / on).toBeGreaterThan(0.95);
    }
  });

  it('the view kept as a 3D Camera is the same picture', T, async () => {
    const s = await rig();
    const cam = orbitBy(s.start, 20, 10);
    const kept = viewAsSceneCamera(s.g, s.t.registry, [s.id], cam);
    expect(kept.changed).toBe(true);
    const share = differing(await s.px(s.through(cam)), await s.px(kept.graph));
    console.log(`kept view: ${(share * 100).toFixed(3)}% differ`);
    expect(share).toBeLessThan(0.01);
  });

  it('turning and Relief change only the drawing: the same drops, never started again', T, async () => {
    const s = await rig({ params: { wind: 0.3 } });
    const drops = Buffer.from((await s.drops()).buffer);
    const stepped = s.stepped();
    const turned = await s.px(s.through(orbitBy(s.start, 30, 5)));
    const deeper = await s.px(s.through(orbitBy(s.start, 30, 5), setParam(s.g, s.id, 'relief', 1.6)));
    expect(differing(turned, deeper)).toBeGreaterThan(0.02);
    expect(s.stepped()).toBe(stepped);
    expect(Buffer.from((await s.drops()).buffer).equals(drops)).toBe(true);
  });

  it('a camera inside or behind the relief, and a flat lens, still draw', T, async () => {
    const s = await rig();
    const cams: CameraValue[] = [
      { ...s.start, position: [0, 0, 0], target: [0, 0, 1] },
      orbitBy(s.start, 180, 0),
      { ...s.start, projection: 'orthographic' },
    ];
    for (const cam of cams) {
      const p = await s.px(s.through(cam));
      let lit = 0;
      for (let i = 0; i < p.data.length; i += 4) {
        expect(p.data[i + 3]).toBe(255);
        if (p.data[i] + p.data[i + 1] + p.data[i + 2] > 40) lit++;
      }
      expect(lit).toBeGreaterThan(1000);
    }
    // with no relief to speak of, a flat lens as wide as the picture shows it as it is
    const flat = setParam(s.g, s.id, 'relief', 0);
    const still = setParam(flat, s.id, 'opacity', 0); // (drops are a pixel wide: the least offset shows, so the picture alone)
    expect(differing(await s.px(still), await s.px(s.through({ ...s.start, projection: 'orthographic' }, still)))).toBeLessThan(0.01);
  });
});
