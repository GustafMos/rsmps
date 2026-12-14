import { defineNode } from '../../define';
import { framedCamera } from '../../lib/path-model-draw';
import { renderModelParts } from '../../lib/model-render';
import { pointsOnCpu } from '../../lib/points-gpu';
import { simFrame } from '../../lib/points-sim/spec';
import { tearModel, tearPoints } from '../../lib/tear/mesh';
import { getTearRun, setTearRun, TearRun } from '../../lib/tear/run';
import { builtInSheet, DETAIL_MAX, DETAIL_MIN, sheetFromPoints } from '../../lib/tear/sheet';
import type { TearSim } from '../../lib/tear/common';
import type { GooSolver } from '../../lib/tear/goo';
import { gooViewBox } from '../../lib/tear/goo-surface';
import type { PaperSolver } from '../../lib/tear/paper';
import { pullAxisFor, trimmedBox } from '../../lib/tear/common';
import { DEFAULT_SETTINGS, type TearHow, type TearMask, type TearMaterial, type TearSettings } from '../../lib/tear/types';
import type { PartsDrawParams } from '../../lib/model-render';
import type { PointsValue, Vec3 } from '../../types';

/**
 * Tear Apart: a sheet is pulled apart and tears. Paper rips with a ragged, light, fibrous edge (the crack runs and wobbles); Goo stretches
 * into strands that thin, sag and snap. With nothing wired it shows a printed card being torn, so something happens at once.
 * Everything is calculated on the processor in small fixed steps (lib/tear): frame k is the same however it was reached. Paper is a sheet of triangles whose links break and whose points split, Goo a lump of linked particles that flow and snap, drawn as one smooth surface (lib/tear/goo-surface.ts).
 */

type P = Record<string, unknown>;
const num = (v: unknown, d: number) => (typeof v === 'number' && Number.isFinite(v) ? v : d);
const isPaper = (p: P) => p.material !== 'goo';
const isGoo = (p: P) => p.material === 'goo';

/** How much faster Goo plays than its solver's natural pace. */
export const GOO_TIME_SCALE = 1.25;
/** Hanging slime has only its weight to go on, so it plays at its natural pace: the drop lands at about three seconds. */
export const GOO_HANG_TIME_SCALE = 1.0;

const HOW_SHORT: Record<string, string> = { pulled: 'pulled', rip: 'ripped', hang: 'hanging' };

export function settingsOf(p: P, fps: number): TearSettings {
  const goo = p.material === 'goo';
  const how = (['pulled', 'rip', 'hang'] as const).includes(p.how as TearHow) ? (p.how as TearHow) : 'pulled';
  return {
    ...DEFAULT_SETTINGS,
    material: (p.material === 'goo' ? 'goo' : 'paper') as TearMaterial,
    how,
    pullSpeed: Math.max(0.05, num(p.pullSpeed, 0.7)),
    toughness: Math.max(0.2, num(p.toughness, 1)),
    raggedness: Math.max(0, Math.min(1, num(p.raggedness, 0.5))),
    stretchiness: Math.max(1.5, num(p.stretchiness, 7)),
    sag: Math.max(0, num(p.sag, 1)),
    seed: Math.max(0, Math.round(num(p.seed, 1))),
    // Paper holds together best with many small steps of one pass; Goo (soft, slow) is tuned for half the steps and twice the passes
    substeps: Math.max(1, Math.min(20, goo ? Math.round(num(p.substeps, 10) / 2) : Math.round(num(p.substeps, 10)))),
    iterations: Math.max(1, Math.min(6, goo ? Math.round(num(p.stiffness, 1) * 2) : Math.round(num(p.stiffness, 1)))),
    // Goo plays twice as fast (twice the steps per frame at the same step length) so a new 4 second project sees it snap
    timeScale: goo ? (how === 'hang' ? GOO_HANG_TIME_SCALE : GOO_TIME_SCALE) : 1,
    delay: Math.max(0, num(p.delay, 0.3)),
    fps: Math.max(1, fps),
  };
}

/** Detail 0 is Auto: 80 pieces across for Paper, 60 for Goo (a slime surface is built every frame, so it is kept lighter). */
export const AUTO_DETAIL = { paper: 80, goo: 60 };
export const detailOf = (p: P) => {
  const d = Math.round(num(p.detail, 0));
  return d < DETAIL_MIN ? (p.material === 'goo' ? AUTO_DETAIL.goo : AUTO_DETAIL.paper) : Math.min(DETAIL_MAX, d);
};
const colorOf = (p: P): [number, number, number] => {
  const c = Array.isArray(p.color) ? (p.color as number[]) : [0.4, 0.85, 0.22];
  return [c[0] ?? 0.4, c[1] ?? 0.85, c[2] ?? 0.22];
};

/** About how many particles a built-in slime lump has at this Detail (measured: 60 is about 940, 80 about 1,320, 100 about 1,930). */
const gooPieces = (detail: number) => 1320 * (detail / 80) ** 1.3;
const short = (n: number) => (n >= 1e4 ? `${Math.round(n / 1e3)}k` : Math.round(n).toLocaleString('en-US'));

/** A mask resampled to at most 192 wide (row 0 at the top), 0..1 from its red channel. */
async function readMask(gpu: { read(img: never, straight?: boolean): Promise<Uint8ClampedArray> }, mask: { width: number; height: number }): Promise<TearMask> {
  const raw = await gpu.read(mask as never, false);
  const k = Math.max(1, Math.ceil(mask.width / 192));
  const w = Math.max(1, Math.floor(mask.width / k)), h = Math.max(1, Math.floor(mask.height / k));
  const data = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) data[y * w + x] = raw[((y * k) * mask.width + x * k) * 4] / 255;
  return { width: w, height: h, data };
}

/**
 * The camera follows what is being torn (it grows from a card or a lump to long pieces), so the picture is always well filled, and always holds the starting shape. A pure
 * function of the state, so a frame is the same however it is reached. Never tighter than a share of the starting size.
 */
function followCorners(box: number[], live: [number, number, number, number], pad: number, least: number, aspect: number): Vec3[] {
  const W = box[3] - box[0], H = box[4] - box[1];
  // always holds the starting shape too, so what stays put (a hanging lump's top) is not lost when loose bits fall away
  // ...but never reaches after pieces that have fallen or flown away (they are not drawn either, see gooViewBox)
  const vb = gooViewBox(box);
  const cl = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
  const x0 = Math.min(cl(live[0], vb[0], box[0]), box[0]), x1 = Math.max(cl(live[2], box[3], vb[3]), box[3]);
  const y0 = Math.min(cl(live[1], vb[1], box[1]), box[1]), y1 = Math.max(cl(live[3], box[4], vb[4]), box[4]);
  const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
  const hw = Math.max((x1 - x0) / 2, least * W), hh = Math.max((y1 - y0) / 2, least * H);
  // the camera fits a ball around two points: two points straight above and below the middle, far enough apart to hold the width as well
  const r = Math.max(hh, hw / aspect) * (1 + pad);
  return [[cx, cy - r, 0], [cx, cy + r, 0]];
}

/** What the last picture of each setup showed: how many links were torn (the summary line quotes it). */
const lastTorn = new Map<string, number>();
const tornKey = (p: P) => JSON.stringify([p.material, p.how, p.detail, p.seed, p.toughness, p.raggedness, p.stretchiness, p.pullSpeed, p.sag, p.delay]);

export default defineNode({
  id: 'tear-apart',
  title: 'Tear Apart',
  category: 'points',
  description:
    'Pulls a sheet apart until it tears. Paper rips with a ragged, light, fibrous edge; Goo stretches into sticky strands that thin, sag and snap. Add it and a printed card is torn at once. Wire a picture into What to tear to tear that instead.',
  keywords: ['tear', 'rip', 'paper', 'goo', 'slime', 'stretch', 'break', 'crack', 'pull apart', 'fracture', 'strands', 'drip', 'cloth', 'simulation', 'points'],
  guide: {
    does: 'Tears a sheet apart. With nothing wired a printed card rips; switch Material to Goo and it stretches into slime strands that snap.',
    steps: [
      'Add it. A card is pulled apart and rips over about three seconds. Press play to watch.',
      'Material: Paper rips with a ragged light edge, Goo stretches into strands. How it tears: pulled apart, ripped from the top, or hanging.',
      'To tear your own picture or model, wire it into What to tear. Paper tears along its own wandering line (Raggedness is how much it wanders, a different Seed is a different line); to choose the line yourself, wire a drawing (white = weak) into Tear here.',
      'Use the Picture output as it is, or wire Points into From Points or a 3D Scene to place the torn pieces in 3D.',
    ],
    seeAlso: ['simulate-points', 'surface-from-points', 'draw-points'],
  },
  inputs: {
    what: { type: 'points', label: 'What to tear', lazy: true, freezeLive: true },
    weak: { type: 'mask', label: 'Tear here', lazy: true, freezeLive: true },
  },
  outputs: { image: { type: 'image', label: 'Picture' }, points: { type: 'points', label: 'Points' } },
  optionalOutputs: ['points'],
  previewOutput: 'image',
  defaultPins: ['material', 'how', 'pullSpeed', 'toughness'],
  params: {
    material: {
      type: 'enum',
      default: 'paper',
      label: 'Material',
      hint: 'Paper: a stiff sheet that rips with a ragged, light edge. Goo: slime that stretches into sticky strands, thins, sags and snaps.',
      options: [
        { value: 'paper', label: 'Paper' },
        { value: 'goo', label: 'Goo' },
      ],
    },
    how: {
      type: 'enum',
      default: 'pulled',
      label: 'How it tears',
      hint: 'What pulls it apart.',
      options: [
        { value: 'pulled', label: 'Pulled apart' },
        { value: 'rip', label: 'Ripped from the top' },
        { value: 'hang', label: 'Hanging' },
      ],
      optionHints: {
        pulled: 'The left and right edges are held and pulled apart. Paper: a crack starts at the top and runs down a wandering line in the middle. Goo: it thins in the middle and snaps.',
        rip: 'The two top corners are pulled apart and down, like ripping a page. Paper: the rip starts at the top middle and runs down a wandering line. Goo: it thins in the middle and snaps.',
        hang: 'Held by the top edge. Paper: the bottom right corner is pulled down and away, and a corner tears off along one crack. Goo: hangs from a patch at the top and a lump drops off under its own weight.',
      },
    },
    pullSpeed: { type: 'number', default: 0.7, min: 0.05, max: 4, softMax: 2, step: 0.05, label: 'Pull speed', hint: 'How fast it is pulled apart. Higher is faster: the tear runs quicker.' },
    toughness: { type: 'number', default: 1, min: 0.2, max: 3, softMax: 2, step: 0.05, label: 'Toughness', hint: 'How hard it is to tear. Low: it gives way at once. High: it stretches and bulges first, and the tear runs slower.' },
    raggedness: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: 'Raggedness', hint: 'Paper: how uneven the rip is. 0 = a fairly straight edge, 1 = a wandering, fibrous one.', visibleIf: isPaper },
    stretchiness: { type: 'number', default: 7, min: 1.5, max: 12, softMax: 10, step: 0.1, label: 'Stretchiness', hint: 'Goo: how many times its length a strand stretches before it snaps. High: long thin strands.', visibleIf: isGoo },
    sag: { type: 'number', default: 1, min: 0, max: 3, softMax: 2, step: 0.05, label: 'Sag', hint: 'How hard gravity pulls. 0 = it floats, 1 = normal, more = loose pieces and strands fall faster.' },
    color: { type: 'color', default: [0.4, 0.85, 0.22, 1], label: 'Slime color', hint: 'The color of the slime. Not used when a picture is wired in: the slime then takes the picture\'s colors.', visibleIf: isGoo },
    detail: { advanced: true, type: 'number', default: 0, min: 0, max: DETAIL_MAX, softMax: 120, step: 1, integer: true, autoUnder: DETAIL_MIN, label: 'Detail', group: 'Quality', hint: 'How many points across the sheet is made of. 0 = Auto (80 for paper, 60 for slime). More is finer tearing but slower, especially on a phone.' },
    substeps: { advanced: true, type: 'number', default: 10, min: 2, max: 20, step: 1, integer: true, label: 'Substeps', group: 'Quality', hint: 'Calculation steps per frame. More is steadier but slower.' },
    stiffness: { advanced: true, type: 'number', default: 1, min: 1, max: 3, step: 1, integer: true, label: 'Stiffness', group: 'Quality', hint: 'How firmly the points hold together between steps. More is stiffer and slower.' },
    delay: { advanced: true, type: 'number', default: 0.3, min: 0, max: 10, softMax: 3, step: 0.05, unit: 's', label: 'Start delay', group: 'Quality', hint: 'Seconds the sheet stays whole before the pulling starts.' },
    seed: { advanced: true, type: 'number', default: 1, min: 0, max: 9999, step: 1, integer: true, label: 'Seed', group: 'Quality', hint: 'A different number tears a different way.' },
  },
  heavy: {
    liveWarning: (p) =>
      (p as P).material === 'goo'
        ? 'Goo builds a smooth slime surface every frame, so it may stutter live, especially on a phone. Lower Detail to speed it up.'
        : detailOf(p as P) > 110
          ? 'A very fine sheet may stutter live, especially on a phone. Lower Detail.'
          : null,
  },
  // Short on purpose: the node face cuts a long line off (about 26 characters on a phone).
  summary: (p, wired) => {
    const goo = p.material === 'goo';
    const how = HOW_SHORT[(p as P).how as string] ?? HOW_SHORT.pulled;
    const done = lastTorn.get(tornKey(p as P));
    const n = detailOf(p as P);
    const state = done !== undefined ? (done > 0 ? (goo ? 'snapped' : 'torn') : 'not torn yet') : wired?.has('what') ? 'your picture' : `${short(goo ? gooPieces(n) : n * n * 0.75)} points`;
    return `${goo ? 'Goo' : 'Paper'}, ${how}: ${state}`;
  },
  async render(ctx) {
    const p = ctx.params as unknown as P;
    const settings = settingsOf(p, ctx.time.fps);
    const detail = detailOf(p);
    const gooColor = colorOf(p);
    const whatSig = ctx.inputSignature('what');
    const weakSig = ctx.inputSignature('weak');
    const sig = JSON.stringify({ s: { ...settings, fps: ctx.time.fps }, detail, gooColor: settings.material === 'goo' ? gooColor : 0, whatSig, weakSig });
    const frame = simFrame(ctx.time);
    let r = getTearRun(ctx.path, sig);
    if (!r) {
      const raw = whatSig ? ((await ctx.pull('what', { seconds: 0 })) as PointsValue | null) : null;
      const pv = raw && raw.count > 0 ? await pointsOnCpu(ctx.gpu, raw) : null;
      const sheet = pv ? sheetFromPoints(pv, detail, settings.material === 'goo' ? [...gooColor, 1] : [1, 1, 1, 1], settings.material, settings.seed) : builtInSheet(settings.material, detail, gooColor, settings.seed);
      const maskIn = weakSig ? ((await ctx.pull('weak', { seconds: 0 })) as { width: number; height: number } | null) : null;
      const mask = maskIn ? await readMask(ctx.gpu as never, maskIn) : null;
      r = new TearRun(sheet, mask ? { ...settings, pullAxis: pullAxisFor(mask) } : settings, mask);
      setTearRun(ctx.path, sig, r);
    }
    const solver: TearSim = r.ensure(frame);
    const model = tearModel(solver, { gooColor });
    const goo = settings.material === 'goo';
    const draw: PartsDrawParams = {
      lightAzimuth: -30, lightElevation: 35, ambient: goo ? 0.4 : 0.5, specular: goo ? 0.35 : 0.08, gloss: goo ? 30 : 10, cel: false, celSteps: 3,
      cameraType: 'perspective', fov: 24, x: 0.5, y: 0.5, scale: 1.0, viewAzimuth: 0, viewElevation: 0,
    } as PartsDrawParams;
    const size = ctx.canvas;
    lastTorn.set(tornKey(p), solver.brokenCount);
    if (lastTorn.size > 40) lastTorn.delete(lastTorn.keys().next().value as string);
    const corners = goo
      ? followCorners(solver.sheet.box, (solver as GooSolver).liveBox(), 0.3, 0.35, size.width / size.height)
      : followCorners(solver.sheet.box, trimmedBox((solver as PaperSolver).x, solver.n, null, 0.02), 0.22, 0.5, size.width / size.height);
    const camera = framedCamera({ ...draw, viewAzimuth: 8, viewElevation: 6 } as never, corners, solver.sheet.spacing, size.width, size.height);
    const image = await renderModelParts(ctx, draw, size, camera, model.parts);
    return { image, points: ctx.wants('points') ? tearPoints(solver) : null };
  },
});

