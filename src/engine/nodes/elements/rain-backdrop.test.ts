/**
 * What lies behind, when Rain is seen through a wired camera (lib/rain-depth/backdrop.ts). The scene: a patterned wall and a near block that
 * can be moved. The camera is turned 25 degrees; places of the wall that the block hid from the front are then looked at.
 */
import { afterAll, describe, expect, it } from 'vitest';
import { orbitBy, withWorkCamera } from '../../../ui/viewer/orbitView';
import { addNode, connect, createGraph, setParam } from '../../graph';
import { cameraProjector } from '../../lib/node-camera';
import { liveViews, reaim } from '../../lib/live-view';
import { RAIN_HEIGHT } from '../../lib/rain-depth/draw3d';
import { clearRainRuns, rainRunsOf } from '../../lib/rain-depth/sim';
import type { BackdropMemory } from '../../lib/rain-depth/backdrop';
import { harness, type Harness, type Pixels } from '../../testing';
import type { CameraValue, GraphDoc, ImageValue } from '../../types';

const T = { timeout: 300_000 };
const W = 320;
const H = 180;
const WALL = 0.1;

type Rgb = [number, number, number];
interface Scene {
  /** Left edge of the block (0..1); it is 0.2 wide and stands from 0.3 to 0.75. */
  left: number;
  /** Another place altogether: other wall colours. */
  other?: boolean;
  /** Depth noise of +-2/255, a new one per seed. */
  noise?: number;
  /** A person at a webcam instead of the block: head in the upper middle, shoulders 58% wide, cut off by the bottom edge. */
  person?: boolean;
  /** Depth edges as soft as an AI depth map's. */
  soft?: boolean;
  /** The wall without its pattern. */
  plain?: boolean;
}

/** The person's outline in the picture. */
function inPerson(u: number, v: number): boolean {
  const x = u - 0.5;
  const t = (v - 0.55) / 0.45;
  if (t > 0 && Math.abs(x) < 0.075 + 0.215 * Math.sin((Math.min(1, t) * Math.PI) / 2) ** 0.6) return true;
  return Math.hypot(x / 0.11, (v - 0.36) / 0.25) < 1;
}

const inBlock = (s: Scene, u: number, v: number) => u > s.left && u < s.left + 0.2 && v > 0.3 && v < 0.75;
const wallAt = (s: Scene, u: number, v: number): Rgb =>
  s.other
    ? [170 + 50 * Math.sin(v * 31), 60 + 30 * Math.sin(u * 23), 40]
    : [20, 100 + 70 * Math.sin(u * 37 + v * 11) * Math.sin(v * 29), 150 + 60 * Math.sin((u - v) * 23)];

let t: Harness;
let kinds = 0;
afterAll(() => t && clearRainRuns(t.gpu.device));

async function rig(live: boolean, first: Scene) {
  t ??= await harness();
  clearRainRuns(t.gpu.device);
  liveViews.clear();
  let scene = first;
  let tick = 0;
  let g: GraphDoc = createGraph('t');
  g.project = { ...g.project, width: W, height: H, referenceSide: H, fps: 30, duration: 20, loop: false };
  const node = addNode(g, t.registry, 'rain-on-depth', { x: 300, y: 0 }, { amount: 4000, opacity: 0 });
  g = node.graph;
  const id = node.node.id;
  const ids: string[] = [];
  const images = new Map<string, ImageValue>();
  const paint = () => {
    for (const [port, img] of images) {
      const data = new Uint8Array(W * H * 4);
      let seed = (scene.noise ?? 0) * 7919 + 1;
      for (let y = 0; y < H; y++)
        for (let x = 0; x < W; x++) {
          const u = (x + 0.5) / W;
          const v = (y + 0.5) / H;
          const isNear = (a: number, b: number) => (scene.person ? inPerson(a, b) : inBlock(scene, a, b));
          const near = isNear(u, v);
          let c: Rgb;
          if (port === 'depth') {
            seed = (Math.imul(seed, 1103515245) + 12345) >>> 0;
            let share = near ? 1 : 0;
            if (scene.soft) {
              share = 0;
              for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) share += isNear(u + i / W, v + j / H) ? 1 / 25 : 0;
            }
            const d = Math.round((WALL + (0.8 - WALL) * share) * 255) + (scene.noise === undefined ? 0 : ((seed >>> 16) % 5) - 2);
            c = [d, d, d];
          } else c = near ? [230, 120, 20] : scene.plain ? [20, 100, 150] : wallAt(scene, u, v);
          data.set([c[0], c[1], c[2], 255], (y * W + x) * 4);
        }
      t.gpu.device.queue.writeTexture({ texture: img.texture }, data, { bytesPerRow: W * 4 }, [W, H]);
    }
  };
  for (const port of ['depth', 'image']) {
    const img = t.gpu.upload(new Uint8Array(W * H * 4), W, H, 1);
    t.gpu.retain(img.texture);
    images.set(port, img);
    const type = `backdrop-src-${++kinds}`;
    // (a source with a liveTick is what the app calls live: camera, screen, phone)
    t.registry.register({ id: type, title: type, category: 'input', description: 'test', inputs: {}, outputs: { out: { type: 'image' } }, params: { [live ? 'liveTick' : 'rev']: { type: 'string', default: '', label: 'Tick' } }, render: () => ({ out: img }) } as never);
    const src = addNode(g, t.registry, type, { x: 0, y: 0 });
    g = connect(src.graph, t.registry, { node: src.node.id, port: 'out' }, { node: id, port });
    ids.push(src.node.id);
  }
  paint();
  await t.evalGraph(g, id, { port: 'image' });
  clearRainRuns(t.gpu.device);
  const view = liveViews.get(id)!;
  const start = reaim(view.camera!, view.centre);
  const turned = orbitBy(start, 25, 0);
  const render = async (cam: CameraValue = turned, graph: GraphDoc = g) => t.pixels((await t.evalGraph(withWorkCamera(graph, id, cam, t.registry), id, { port: 'image', seconds: tick / 30 })) as ImageValue);
  /** The next picture from the source. */
  const show = async (next: Scene) => {
    scene = next;
    paint();
    tick++;
    for (const s of ids) g = setParam(g, s, live ? 'liveTick' : 'rev', String(tick));
    return render();
  };
  const memory = () => rainRunsOf(t.gpu.device)[0].backdrop as BackdropMemory | null;
  return { g: () => g, id, start, turned, render, show, memory };
}

/** The pixel of the turned picture that shows the wall at picture place (u, v). */
function seenAt(cam: CameraValue, u: number, v: number): [number, number] {
  const Z = (0.5 - WALL) * 0.6 * RAIN_HEIGHT;
  const k = (RAIN_HEIGHT * (4.5 + Z)) / 4.5;
  const at = cameraProjector(cam, W, H)([(u - 0.5) * (W / H) * k, (0.5 - v) * k, Z]);
  return [Math.round(W / 2 + at.x * H - 0.5), Math.round(H / 2 + at.y * H - 0.5)];
}

const orange = (p: Pixels, x: number, y: number) => p.at(x, y)[0] > 150 && p.at(x, y)[2] < 80;
/** Wall places the front view hid behind the block and the turned one shows. */
function hole(cam: CameraValue, p: Pixels, s: Scene): { u: number; v: number; x: number; y: number }[] {
  const out: { u: number; v: number; x: number; y: number }[] = [];
  for (let v = 0.34; v < 0.66; v += 0.01)
    for (let u = s.left + 0.01; u < s.left + 0.2; u += 0.005) {
      const [x, y] = seenAt(cam, u, v);
      if (x < 1 || y < 1 || x >= W - 1 || y >= H - 1 || [-1, 0, 1].some((d) => orange(p, x + d, y))) continue;
      out.push({ u, v, x, y });
    }
  return out;
}

const off = (a: ArrayLike<number>, b: ArrayLike<number>) => (Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]) + Math.abs(a[2] - b[2])) / 3;
const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);

/** Where a point of the picture at nearness z is in a turned view. */
function at3d(cam: CameraValue, u: number, v: number, z: number): [number, number] {
  const Z = (0.5 - z) * 0.6 * RAIN_HEIGHT;
  const k = (RAIN_HEIGHT * (4.5 + Z)) / 4.5;
  const at = cameraProjector(cam, W, H)([(u - 0.5) * (W / H) * k, (0.5 - v) * k, Z]);
  return [Math.round(W / 2 + at.x * H - 0.5), Math.round(H / 2 + at.y * H - 0.5)];
}

/** Wall places the person hid from the front and the turned view shows (found from the shapes, not from the colours drawn). */
function behindPerson(cam: CameraValue): [number, number][] {
  const covered = new Uint8Array(W * H);
  for (let v = 0; v < 1; v += 0.4 / H)
    for (let u = 0; u < 1; u += 0.4 / W) {
      if (!inPerson(u, v)) continue;
      const [x, y] = at3d(cam, u, v, 0.8);
      for (let j = -3; j <= 3; j++) for (let i = -3; i <= 3; i++) if (x + i >= 0 && x + i < W && y + j >= 0 && y + j < H) covered[(y + j) * W + x + i] = 1;
    }
  const out: [number, number][] = [];
  for (let v = 0.15; v < 0.97; v += 0.01)
    for (let u = 0.2; u < 0.8; u += 0.005) {
      if (!inPerson(u, v)) continue;
      const [x, y] = seenAt(cam, u, v);
      if (x >= 0 && y >= 0 && x < W && y < H && !covered[y * W + x]) out.push([x, y]);
    }
  return out;
}

describe('Rain through a camera: a person at a webcam', () => {
  it('turned, the wall behind a wide person is wall coloured, also when they sat still from the start of a live picture', T, async () => {
    for (const live of [false, true]) {
      const scene: Scene = { left: 0, person: true };
      const s = await rig(live, scene);
      let p = await s.show(scene);
      if (live) for (let i = 0; i < 20; i++) p = await s.show(scene);
      for (const deg of [25, 45]) {
        const cam = orbitBy(s.start, deg, 0);
        const view = deg === 25 ? p : await s.render(cam);
        const spots = behindPerson(cam);
        const colour = [0, 1, 2].map((c) => mean(spots.map(([x, y]) => view.at(x, y)[c])));
        const smeared = spots.filter(([x, y]) => view.at(x, y)[0] > 110).length / spots.length;
        console.log(`live=${live}, ${deg} degrees: ${spots.length} places behind the person, colour ${colour.map(Math.round)}, person coloured ${(smeared * 100).toFixed(1)}%`);
        expect(spots.length).toBeGreaterThan(200);
        expect(off(colour, [20, 100, 150])).toBeLessThan(25);
        expect(smeared).toBeLessThan(0.03);
      }
    }
  });

  it('a soft, noisy depth map does not leave specks in the air when turned, and the front view does not change', T, async () => {
    const clean: Scene = { left: 0, person: true, plain: true };
    const soft: Scene = { ...clean, soft: true, noise: 1 };
    const sharp = await rig(false, clean);
    await sharp.show(clean);
    const blurred = await rig(false, soft);
    await blurred.show(soft);
    for (const deg of [25, 45]) {
      // (one rig at a time: the second one took over the live view, so the camera is the same for both)
      const cam = orbitBy(blurred.start, deg, 0);
      const b = await blurred.render(cam);
      const a = await (await rig(false, clean)).render(cam);
      const person = (x: number, y: number) => a.at(x, y)[0] > 110;
      let specks = 0;
      for (let y = 4; y < H - 4; y++)
        for (let x = 4; x < W - 4; x++) {
          if (off(b.at(x, y), a.at(x, y)) < 30) continue;
          let edge = false;
          for (let j = -3; j <= 3 && !edge; j++) for (let i = -3; i <= 3 && !edge; i++) edge = person(x + i, y + j);
          if (!edge) specks++;
        }
      console.log(`soft depth, ${deg} degrees: ${specks} stray pixels away from the person`);
      expect(specks).toBeLessThan(30);
    }
  });
});

describe('Rain through a camera: behind near things and past the frame', () => {
  it('turned, the hole is wall coloured and nothing is black', T, async () => {
    for (const live of [false, true]) {
      const s = await rig(live, { left: 0.4 });
      let p = await s.show({ left: 0.4 });
      // a live picture whose block never moved: it must not turn up as remembered background
      if (live) for (let i = 0; i < 20; i++) p = await s.show({ left: 0.4 });
      const spots = hole(s.turned, p, { left: 0.4 });
      expect(spots.length).toBeGreaterThan(60);
      // the wall's own colour, averaged over its pattern
      const wall = [20, 100, 150];
      const colour = [0, 1, 2].map((c) => mean(spots.map((k) => p.at(k.x, k.y)[c])));
      let black = 0;
      for (let i = 0; i < p.data.length; i += 4) if (p.data[i] + p.data[i + 1] + p.data[i + 2] < 45) black++;
      // past the frame, beside the picture at the wall's depth
      const outer: number[] = [];
      for (const u of [-0.06, -0.03, 1.03, 1.06])
        for (let v = 0.2; v < 0.6; v += 0.05) {
          const [x, y] = seenAt(s.turned, u, v);
          if (x >= 0 && x < W && y >= 0 && y < H) outer.push(off(p.at(x, y), wall));
        }
      console.log(`live=${live}: hole ${spots.length} places, colour ${colour.map(Math.round)} (wall ${wall}), past the frame off by ${mean(outer).toFixed(1)}, black pixels ${black}`);
      expect(off(colour, wall)).toBeLessThan(25);
      expect(outer.length).toBeGreaterThan(8);
      expect(mean(outer)).toBeLessThan(60);
      expect(black).toBe(0);
    }
  });

  it('drops behind the wall are hidden by the filled wall too', T, async () => {
    for (const [z, shown] of [[0.02, false], [0.4, true]] as const) {
      const s = await rig(false, { left: 0.4 });
      const graph = setParam(setParam(setParam(setParam(s.g(), s.id, 'opacity', 0.85), s.id, 'zFar', z), s.id, 'zNear', z), s.id, 'size', 4);
      await s.show({ left: 0.4 });
      const dry = await s.render(s.turned);
      const wet = await s.render(s.turned, graph);
      const spots = hole(s.turned, dry, { left: 0.4 });
      const lit = spots.filter((k) => off(wet.at(k.x, k.y), dry.at(k.x, k.y)) > 12).length / spots.length;
      console.log(`drops at depth ${z}: seen on ${(lit * 100).toFixed(1)}% of the hole`);
      if (shown) expect(lit).toBeGreaterThan(0.05);
      else expect(lit).toBeLessThan(0.002);
    }
  });

  it('a picture that is not live has no memory: a frame looks the same whatever was shown before it', T, async () => {
    const s = await rig(false, { left: 0.4 });
    const alone = await s.show({ left: 0.4 });
    await s.show({ left: 0.1 });
    await s.show({ left: 0.6, other: true });
    const again = await s.show({ left: 0.4 });
    expect(s.memory()).toBeNull();
    expect(Buffer.from(again.data.buffer).equals(Buffer.from(alone.data.buffer))).toBe(true);
  });

  it('a live wall seen and then covered shows its real colour; a cut to another place forgets it', T, async () => {
    const results: number[] = [];
    for (const live of [false, true]) {
      const s = await rig(live, { left: 0.05 });
      for (let i = 0; i < 4; i++) await s.show({ left: 0.05 });
      let p = await s.show({ left: 0.4 });
      for (let i = 0; i < 10; i++) p = await s.show({ left: 0.4 });
      const spots = hole(s.turned, p, { left: 0.4 });
      results.push(mean(spots.map((k) => off(p.at(k.x, k.y), wallAt({ left: 0 }, k.u, k.v)))));
      if (!live) continue;
      // another place: after half a second nothing of the old wall is left
      let cut = p;
      for (let i = 0; i < 15; i++) cut = await s.show({ left: 0.4, other: true });
      const fresh = await rig(false, { left: 0.4, other: true });
      const clean = await fresh.show({ left: 0.4, other: true });
      const there = hole(fresh.turned, clean, { left: 0.4 });
      const left = mean(there.map((k) => off(cut.at(k.x, k.y), clean.at(k.x, k.y))));
      console.log(`half a second after a cut, the hole differs from a fresh start by ${left.toFixed(2)} of 255`);
      expect(left).toBeLessThan(6);
    }
    console.log(`covered wall, off its true colour: guessed ${results[0].toFixed(1)}, remembered ${results[1].toFixed(1)} of 255`);
    expect(results[1]).toBeLessThan(12);
    expect(results[1]).toBeLessThan(results[0] * 0.6);
  });

  it('noisy live depth does not make the filled hole shimmer', T, async () => {
    for (const moving of [false, true]) {
      const change: number[] = [];
      for (const live of [false, true]) {
        const at = (i: number): Scene => ({ left: 0.4 + (moving ? 0.03 * Math.sin(i * 0.7) : 0), noise: i });
        const s = await rig(live, at(0));
        let before: Pixels | null = null;
        const steps: number[] = [];
        for (let i = 0; i < 20; i++) {
          const p = await s.show(at(i));
          if (before && i > 8) {
            // the middle of the hole, which the block's shifting never uncovers from the front
            const spots = hole(s.turned, p, at(i)).filter((k) => !orange(before!, k.x, k.y));
            steps.push(mean(spots.map((k) => off(p.at(k.x, k.y), before!.at(k.x, k.y)))));
          }
          before = p;
        }
        change.push(mean(steps));
      }
      console.log(`${moving ? 'moving' : 'still'} block, noisy depth: hole changes per frame by ${change[0].toFixed(3)} without and ${change[1].toFixed(3)} with memory and blending (of 255)`);
      expect(change[1]).toBeLessThan(3);
      expect(change[1]).toBeLessThanOrEqual(change[0] + 0.5);
    }
  });

  it('the same picture drawn again takes nothing in, and nothing piles up', T, async () => {
    const s = await rig(true, { left: 0.05 });
    await s.show({ left: 0.05 });
    await s.show({ left: 0.4 });
    const read = async () => Buffer.from((await t.gpu.read({ texture: s.memory()!.est, width: s.memory()!.width, height: s.memory()!.height }, false)).buffer);
    const kept = await read();
    await s.render(orbitBy(s.start, 10, 0));
    await s.render(orbitBy(s.start, 15, 5));
    expect((await read()).equals(kept)).toBe(true);
    await s.show({ left: 0.4 });
    expect((await read()).equals(kept)).toBe(false);
    for (let i = 0; i < 5; i++) await s.show({ left: 0.1 + 0.02 * i, noise: i });
    const before = t.gpu.stats().objects;
    for (let i = 0; i < 30; i++) await s.show({ left: 0.1 + 0.02 * (i % 20), noise: i });
    const after = t.gpu.stats().objects;
    console.log(`over 30 frames: textures ${before.liveTextures} -> ${after.liveTextures}, buffers ${before.liveBuffers} -> ${after.liveBuffers}`);
    expect(after.liveTextures - before.liveTextures).toBeLessThanOrEqual(0);
    expect(after.liveBuffers - before.liveBuffers).toBeLessThanOrEqual(0);
    clearRainRuns(t.gpu.device);
    // (the backdrop's three and the edges' one)
    expect(t.gpu.stats().objects.liveTextures).toBe(after.liveTextures - 4);
  });
});
