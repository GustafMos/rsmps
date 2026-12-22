import { defineNode } from '../../define';
import { builtinCells, cellsToLab, destinations, gridFor, hashBytes, particlesAt, playProgress, RearrangeSolver, type CellGrid, type RearrangePath } from '../../lib/rearrange';
import { CrowdSimulator, type CrowdTrajectory } from '../../lib/rearrange-crowd';
import { drawParticles, pictureToCells } from '../../lib/rearrange-gpu';
import { makePoints } from '../../lib/points';
import { PICTURE_WIDTH } from '../../lib/points';
import { presetEaseInOut } from '../../lib/util-curve';
import type { ImageValue, PointsValue } from '../../types';

/**
 * Rearrange Pixels: turns one picture into another by moving its pixels. Both pictures are boiled down to the same grid of cells, every
 * cell of the first picture is given a place in the second (the colours of the first, laid out like the second), and the cells fly there.
 * Every output pixel takes the colour of its nearest flying cell, so there are never gaps. With nothing wired it uses two example
 * pictures so the move plays at once.
 *
 * The slow part (who goes where) is worked out once per pair of pictures and settings, in slices so a page never freezes, and cached;
 * moving the slider or playing the loop only redraws (lib/rearrange.ts, lib/rearrange-gpu.ts).
 */

interface Cells {
  rgba: Uint8ClampedArray;
  lab: Float32Array;
  hash: string;
}

const cellsOfImage = new WeakMap<ImageValue, Map<string, Promise<Cells>>>();
const builtins = new Map<string, Cells>();
const solvers = new Map<string, RearrangeSolver>();
const MAX_SOLVERS = 6;
const crowds = new Map<string, CrowdSimulator>();
const MAX_CROWDS = 2; // about 16 MB each at the finest detail
const PREVIEW_SLICE_MS = 60;

function makeCells(rgba: Uint8ClampedArray, grid: CellGrid): Cells {
  return { rgba, lab: cellsToLab(rgba, grid.cols * grid.rows), hash: hashBytes(rgba) };
}

function builtinFor(which: 'from' | 'into', grid: CellGrid): Cells {
  const key = `${which}|${grid.cols}x${grid.rows}`;
  let hit = builtins.get(key);
  if (!hit) builtins.set(key, (hit = makeCells(builtinCells(which, grid), grid)));
  return hit;
}

const solverKey = (from: Cells, into: Cells, grid: CellGrid, keepNear: number) => `${from.hash}|${into.hash}|${grid.cols}x${grid.rows}|${keepNear.toFixed(3)}`;

function crowdFor(key: string, grid: CellGrid, dest: Int32Array, pushing: number): CrowdSimulator {
  let c = crowds.get(key);
  if (c) {
    crowds.delete(key);
    crowds.set(key, c);
    return c;
  }
  c = new CrowdSimulator({ cols: grid.cols, rows: grid.rows, dest, pushing });
  crowds.set(key, c);
  while (crowds.size > MAX_CROWDS) crowds.delete(crowds.keys().next().value as string);
  return c;
}

function solverFor(from: Cells, into: Cells, grid: CellGrid, keepNear: number): RearrangeSolver {
  const key = solverKey(from, into, grid, keepNear);
  let s = solvers.get(key);
  if (s) {
    solvers.delete(key);
    solvers.set(key, s); // most recently used last
    return s;
  }
  s = new RearrangeSolver({ cols: grid.cols, rows: grid.rows, from: from.lab, into: into.lab, keepNear });
  solvers.set(key, s);
  while (solvers.size > MAX_SOLVERS) solvers.delete(solvers.keys().next().value as string);
  return s;
}

const layoutCells = new Map<string, Promise<Cells>>();
const MAX_LAYOUTS = 4;

/** Key of the frame a moving picture is laid out from: the same for every frame of the video, so the solve and the crowd happen once. */
export function layoutKey(signature: string, matchFrame: number, grid: CellGrid, bg: readonly number[]): string {
  return `${signature}|f${Math.max(0, Math.round(matchFrame))}|${grid.cols}x${grid.rows}|${bg.join(',')}`;
}

const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

export default defineNode({
  id: 'rearrange-pixels',
  title: 'Rearrange Pixels',
  category: 'transform',
  description: 'Turns one picture into another by moving its pixels around: every pixel of the first picture flies to a new spot so that, all together, they make the second picture. The colours stay the first picture\'s own. With nothing wired it plays an example so you can see it at once. Idea from Spu7Nix\'s open-source pixel rearranging app (MIT), see Credits.',
  keywords: ['morph', 'transform', 'pixels', 'rearrange', 'shuffle', 'sort', 'turn into', 'pixel', 'move pixels', 'turn one picture into another', 'transition', 'reassemble', 'swap'],
  guide: {
    does: 'Moves the pixels of one picture so that they form a different picture, and shows them flying there.',
    steps: [
      'Add the node: an example plays at once over the project loop. Press play to watch the pixels fly.',
      'Wire your own picture into "Pixels from" (the colours you want to use) and another into "Make this picture" (what it should turn into). A video works too: the layout is worked out once, then the video plays through it.',
      'Detail sets how fine the pixels are (more is sharper but slower). Stay near home makes it a gentle change (high) or a wild one (low). Speed curve sets how the move speeds up and slows down: pick one, or choose Draw my own and drag the curve.',
      'Under Advanced settings: Bounce 0 makes the pixels glide straight in, 1 brings the swinging back. Path changes how they travel, and With video picks how a moving picture is handled.',
    ],
    seeAlso: ['to-points', 'draw-points', 'simulate-points'],
  },
  inputs: {
    from: { type: 'image', label: 'Pixels from' },
    into: { type: 'image', label: 'Make this picture' },
  },
  outputs: {
    image: { type: 'image', label: 'Picture' },
    points: { type: 'points', label: 'Points', visibleIf: (p) => p.givePoints === true },
  },
  optionalOutputs: ['points'],
  previewOutput: 'image',
  defaultPins: ['play', 'easing', 'detail', 'keepNear'],
  params: {
    play: {
      type: 'enum',
      default: 'once',
      label: 'Play',
      hint: 'Once over the loop: the pixels sit still for a moment, fly across, and sit still again, once per loop. Back and forth: there and back again. By the slider: you set How far along yourself (or wire it).',
      options: [
        { value: 'once', label: 'Once over the loop' },
        { value: 'pingpong', label: 'Back and forth' },
        { value: 'slider', label: 'By the slider' },
      ],
    },
    progress: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'How far along', hint: '0 = the first picture, 1 = the second. Used when Play is set to the slider.', visibleIf: (p) => p.play === 'slider' },
    detail: { type: 'number', default: 96, min: 32, max: 256, step: 1, integer: true, label: 'Detail', hint: 'How many pixels the picture is made of along its side: 96 means about 96 x 96. More is finer and slower to work out (once per pair of pictures).' },
    keepNear: { type: 'number', default: 0.3, min: 0, max: 1, step: 0.01, label: 'Stay near home', hint: '0: pixels go anywhere to match the new picture best. 1: they mostly stay close to where they began, so the change is subtle.' },
    easing: {
      type: 'enum',
      default: 'smooth',
      label: 'Speed curve',
      hint: 'How the speed changes over the move. Smooth starts and ends gently. Even speed never changes. Slow start and Slow end ease in or out on one side only. Draw my own lets you shape it with a curve.',
      options: [
        { value: 'smooth', label: 'Smooth' },
        { value: 'linear', label: 'Even speed' },
        { value: 'slow-start', label: 'Slow start' },
        { value: 'slow-end', label: 'Slow end' },
        { value: 'custom', label: 'Draw my own' },
      ],
    },
    curve: { type: 'curve', axis: 'value', default: presetEaseInOut(), label: 'Curve', hint: 'Left = start, right = end. Up = further along. Going above the top line makes pixels shoot past and come back.', visibleIf: (p) => p.easing === 'custom' },
    motion: {
      type: 'enum',
      default: 'crowd',
      label: 'Path',
      advanced: true,
      hint: 'The way the pixels travel. Crowd: pixels push past each other like people in a crowd and settle into place. Straight: straight lines. Swirl: round the middle. Arc: in curves.',
      options: [
        { value: 'crowd', label: 'Crowd' },
        { value: 'straight', label: 'Straight' },
        { value: 'swirl', label: 'Swirl' },
        { value: 'arc', label: 'Arc' },
      ],
    },
    pushing: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Pushing', advanced: true, hint: 'How hard pixels shove each other out of the way in a crowd. 0 = they slide through each other; more = they jostle and flow round.', visibleIf: (p) => (p.motion ?? 'crowd') === 'crowd' },
    bounce: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Bounce', advanced: true, hint: '0: pixels glide into place without swinging past. 1: they swing past their spot and back a few times before they settle (the old look).', visibleIf: (p) => (p.motion ?? 'crowd') === 'crowd' },
    videoMatch: {
      type: 'enum',
      default: 'once',
      label: 'With video',
      advanced: true,
      hint: 'Only matters when a picture moves (a video, a camera). Match once: works out where each pixel goes from one frame, then the video plays through that layout, so it is fast and the pixels flow smoothly. Match every frame: works it out again on every frame (slow, pixels jump; only for exports).',
      options: [
        { value: 'once', label: 'Match once' },
        { value: 'every', label: 'Match every frame' },
      ],
    },
    matchFrame: { type: 'number', perFrame: 'count', default: 0, min: 0, step: 1, integer: true, label: 'Match at frame', advanced: true, hint: 'Which frame of the video the layout is worked out from.', visibleIf: (p) => (p.videoMatch ?? 'once') === 'once' },
    stagger: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'Staggered start', advanced: true, hint: 'Some pixels leave earlier than others. 0 = all together; more = a longer ripple.' },
    staggerBy: {
      type: 'enum',
      default: 'distance',
      label: 'Who leaves first',
      advanced: true,
      hint: 'With Staggered start: the pixels with the longest trip leave first, or it is random.',
      options: [
        { value: 'distance', label: 'Longest trip first' },
        { value: 'random', label: 'Random' },
      ],
      visibleIf: (p) => num(p.stagger, 0) > 0,
    },
    blendColor: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: 'New picture tint', advanced: true, hint: '0 = a true rearrangement, the colours stay the first picture\'s. Up to 1 = they also turn into the new picture\'s colours as they arrive.' },
    look: {
      type: 'enum',
      default: 'cells',
      label: 'Pixels look like',
      advanced: true,
      hint: 'Cells, no gaps: the whole picture is always covered. Squares: plain squares of one cell over the background colour, so gaps show while they fly.',
      options: [
        { value: 'cells', label: 'Cells, no gaps' },
        { value: 'squares', label: 'Squares' },
      ],
    },
    background: { type: 'color', default: [0, 0, 0, 1], label: 'Background', advanced: true, hint: 'Behind the squares, and under any see-through part of the pictures.' },
    givePoints: { type: 'bool', default: false, label: 'Give points', advanced: true, hint: 'Adds a Points output, one point per pixel, so you can wire it into Simulate Points or Draw Points.' },
  },
  heavy: {
    best: (p) => (num(p.detail, 96) < 160 ? { detail: 160 } : {}),
    liveWarning: (p) => (num(p.detail, 96) > 128 ? 'Fine detail takes a few seconds to work out whenever a picture changes: fine with still pictures, too slow for video. Use 96 or less for live.' : null),
  },
  summary: (p, wired) => {
    const cells = Math.round(num(p.detail, 96) ** 2).toLocaleString('en-US');
    const a = wired?.has('from');
    const b = wired?.has('into');
    if (a && !b) return 'Wire a picture into Make this picture';
    if (!a && b) return 'Wire a picture into Pixels from';
    if (!a && !b) return 'Example: rainbow into heart';
    return `Moving ${cells} pixels, A into B`;
  },
  async render(ctx) {
    const p = ctx.params;
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const grid = gridFor(p.detail, W, H);
    const n = grid.cols * grid.rows;
    const bgc = (Array.isArray(p.background) ? p.background : [0, 0, 0, 1]) as number[];
    const bg: [number, number, number, number] = [num(bgc[0], 0), num(bgc[1], 0), num(bgc[2], 0), num(bgc[3], 1)];
    const opaque: [number, number, number, number] = [bg[0], bg[1], bg[2], 1];

    const matchOnce = (p.videoMatch ?? 'once') === 'once';
    const matchFrame = Math.max(0, Math.round(num(p.matchFrame, 0)));
    /** For a moving input matched once: the cells of one fixed frame, used only to work out the layout (cached, never held as pictures). */
    const layoutOf = async (which: 'from' | 'into'): Promise<Cells | null> => {
      if (!matchOnce || !ctx.in[which] || !ctx.inputVaries(which)) return null;
      const key = `${which}|${layoutKey(ctx.inputSignature(which), matchFrame, grid, opaque)}`;
      let hit = layoutCells.get(key);
      if (!hit) {
        const frame = await ctx.pull(which, { seconds: matchFrame / ctx.time.fps });
        if (!frame) return null;
        hit = pictureToCells(ctx.gpu, frame, grid.cols, grid.rows, opaque).then((rgba) => makeCells(rgba, grid));
        if (layoutCells.size >= MAX_LAYOUTS) layoutCells.delete(layoutCells.keys().next().value as string);
        layoutCells.set(key, hit);
      }
      return hit;
    };
    const cellsOf = async (which: 'from' | 'into'): Promise<Cells> => {
      const img = ctx.in[which];
      if (!img) return builtinFor(which, grid);
      let byKey = cellsOfImage.get(img);
      if (!byKey) cellsOfImage.set(img, (byKey = new Map()));
      const key = `${grid.cols}x${grid.rows}|${opaque.join(',')}`;
      let hit = byKey.get(key);
      if (!hit) {
        if (byKey.size > 4) byKey.clear();
        byKey.set(key, (hit = pictureToCells(ctx.gpu, img, grid.cols, grid.rows, opaque).then((rgba) => makeCells(rgba, grid))));
      }
      return hit;
    };
    const from = await cellsOf('from');
    const into = await cellsOf('into');
    // a moving picture matched once: the layout comes from one fixed frame, the colours from the current frame
    const fromLayout = (await layoutOf('from')) ?? from;
    const intoLayout = (await layoutOf('into')) ?? into;

    // who goes where: worked out once, in slices while the page is live
    const solver = solverFor(fromLayout, intoLayout, grid, p.keepNear);
    solver.step(ctx.quality === 'final' ? 1e9 : PREVIEW_SLICE_MS);
    let dest: Int32Array;
    let t: number;
    let crowd: CrowdTrajectory | undefined;
    const path = (p.motion ?? 'crowd') as RearrangePath;
    if (solver.done) {
      dest = destinations(solver.assign);
      t = playProgress(p.play, p.play === 'slider' ? 0 : ctx.time.phase, p.progress);
      if (path === 'crowd') {
        // the crowd is simulated once, in slices, and cached like the assignment
        const sim = crowdFor(`${solverKey(fromLayout, intoLayout, grid, p.keepNear)}|${num(p.pushing, 0.5).toFixed(3)}`, grid, dest, num(p.pushing, 0.5));
        sim.step(ctx.quality === 'final' ? 1e9 : PREVIEW_SLICE_MS);
        if (sim.done) {
          crowd = sim.trajectory;
        } else {
          dest = new Int32Array(n).map((_, i) => i);
          t = 0;
          void ctx.time.seconds;
          ctx.provisional(`Getting the pixels moving… ${Math.round(sim.progress * 100)}%`);
        }
      }
    } else {
      // still working: show the first picture as it is and say how far along the work is
      dest = new Int32Array(n).map((_, i) => i);
      t = 0;
      void ctx.time.seconds; // reading the clock keeps this result out of the engine's "nothing changes" shortcut, so the player asks again
      ctx.provisional(`Working out where each pixel goes… ${Math.round(solver.progress * 100)}%`);
    }

    const { pos, col } = particlesAt(grid, dest, from.rgba, into.rgba, W, H, {
      t,
      path,
      crowd,
      stagger: p.stagger,
      staggerBy: p.staggerBy === 'random' ? 'random' : 'distance',
      easing: p.easing,
      curve: p.curve,
      bounce: num(p.bounce, 0),
      blend: p.blendColor,
    });
    const image = drawParticles(ctx.gpu, pos, col, { width: W, height: H, unit: ctx.canvas.unit, background: bg, look: p.look === 'squares' ? 'squares' : 'cells', cellW: W / grid.cols, cellH: H / grid.rows });

    let points: PointsValue | null = null;
    if (ctx.wants('points')) {
      const unit = PICTURE_WIDTH / W;
      const P = new Float32Array(n * 3);
      const size = new Float32Array(n).fill((W / grid.cols) * unit);
      for (let i = 0; i < n; i++) {
        P[i * 3] = (pos[i * 2] - W / 2) * unit;
        P[i * 3 + 1] = (H / 2 - pos[i * 2 + 1]) * unit;
      }
      points = makePoints(P, { Cd: { size: 4, data: col }, size: { size: 1, data: size } });
    }
    return { image, points };
  },
});
