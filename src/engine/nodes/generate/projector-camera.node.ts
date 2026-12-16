import { defineNode } from '../../define';
import type { CameraValue, ImageValue, ModelValue, ProjectorPicks } from '../../types';
import type { V3 } from '../../lib/gen-camera';
import { defaultFrontCamera, drawEdges, modelEdges, Sketch, type ModelEdges } from '../../lib/projector-guides';
import { projectPoint, solveProjector, type ProjectorSolution } from '../../lib/projector-solve';

/** One matched point: where it is on the model (world space) and where it must land in the projector's picture (frame 0..1, y down). */
export interface ProjectorPointParam {
  id: string;
  p: V3;
  a: [number, number];
  on?: boolean;
}

const num = (v: unknown, d = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : d);

/** The usable points of the `points` param (bad entries dropped); `all` keeps the on/off ones for numbering. */
export function readProjectorPoints(raw: unknown): ProjectorPointParam[] {
  if (!Array.isArray(raw)) return [];
  const out: ProjectorPointParam[] = [];
  raw.forEach((q, i) => {
    if (!q || typeof q !== 'object') return;
    const o = q as Record<string, unknown>;
    const p = Array.isArray(o.p) ? o.p : [];
    const a = Array.isArray(o.a) ? o.a : [];
    if (p.length < 3 || a.length < 2) return;
    out.push({ id: typeof o.id === 'string' ? o.id : String(i), p: [num(p[0]), num(p[1]), num(p[2])], a: [num(a[0], 0.5), num(a[1], 0.5)], on: o.on !== false });
  });
  return out;
}

const edgeCache = new WeakMap<ModelValue, ModelEdges>();
const edgesOf = (m: ModelValue) => {
  let e = edgeCache.get(m);
  if (!e) edgeCache.set(m, (e = modelEdges(m)));
  return e;
};

/** Solves kept per settings: an animated model re-renders every frame and must not solve again, and the summary line reads the fit from here. */
const solves = new Map<string, ProjectorSolution | null>();
const solveKey = (pts: ProjectorPointParam[], shift: [number, number], fov: number, W: number, H: number) =>
  JSON.stringify([pts.map((q) => [q.p, q.a]), shift, fov, W, H]);

function solveFor(pts: ProjectorPointParam[], shift: [number, number], fov: number, W: number, H: number, start?: CameraValue): ProjectorSolution | null {
  const key = solveKey(pts, shift, fov, W, H);
  const kept = solves.get(key);
  if (kept !== undefined) return kept;
  const sol = solveProjector(pts.map((q) => ({ p: q.p, a: q.a })), { width: W, height: H, shift, start, fovStart: fov });
  solves.set(key, sol);
  if (solves.size > 50) solves.delete(solves.keys().next().value as string);
  return sol;
}

export const projectorSummary = (p: { points: unknown; shiftX: number; shiftY: number; fov: number }, wired?: ReadonlySet<string>): string => {
  if (wired && !wired.has('model')) return 'Wire a 3D model';
  const pts = readProjectorPoints(p.points).filter((q) => q.on);
  if (pts.length === 0) return 'Pick 4 points';
  if (pts.length < 4) return `${4 - pts.length} more point${4 - pts.length === 1 ? '' : 's'}`;
  const shift: [number, number] = [p.shiftX, p.shiftY];
  const key = solveKey(pts, shift, p.fov, 1920, 1080);
  const sol = solves.has(key) ? solves.get(key) : solveFor(pts, shift, p.fov, 1920, 1080);
  const rms = sol ? sol.rms : null;
  return rms === null ? 'Could not solve: move a point' : `Solved · ${rms.toFixed(1)} px off`;
};

const WHITE = [1, 1, 1] as const;
const ACCENT = [0.3, 0.56, 1] as const;
const YELLOW = [1, 0.85, 0.25] as const;
const GREY = [0.82, 0.82, 0.82] as const;
const DARK = [0, 0, 0] as const;

/**
 * Projector Camera: finds where a real projector stands. Pick points on the 3D model, aim each at the real spot it must hit, and the
 * node solves the projector's position, aim, lens and lens shift. Its Camera output goes into the 3D Scene, so the scene is drawn
 * from exactly where the real projector is. Only what is wired through the camera is affected.
 */
export default defineNode({
  id: 'projector-camera',
  title: 'Projector Camera',
  category: 'generate',
  description:
    'Finds where a real projector stands, from the 3D model of what it lights. Pick at least four points on the model, aim each at the real spot it sits on, and the Camera output is the projector: wire it into a 3D Scene and the picture lands on the object.',
  keywords: ['calibrate', 'calibration', 'projector', 'match', 'align', '3d mapping', 'object mapping', 'projection mapping', 'pose', 'solve', 'pnp', 'lens shift'],
  guide: {
    does: 'Finds where a real projector stands from your 3D model, so the picture lands on the real object. Wire its Camera into the 3D Scene.',
    steps: [
      'Quickest start: select your 3D Scene, open Do more and press Calibrate Projector. It adds this node and wires it in. Or wire the 3D model of the object into 3D Model yourself.',
      'Pick: turn the model by dragging and tap a corner you can also see on the real object. Do this for 4 points or more. Each gets a number.',
      'Aim: switch to Aim and drag each numbered cross until the projected cross sits on that real corner. With 6 points or more the lens shift is found too.',
      'The scene snaps onto the object. The point that fits worst is circled; fix it or switch it off in the list. Switch Show Guides off when it fits.',
    ],
    needs: [{ input: 'model', hint: 'Wire a 3D model' }],
    seeAlso: ['scene-3d', 'camera', 'projection-map', 'corner-pin'],
  },
  inputs: { model: { type: 'model', required: true, label: '3D Model' } },
  optionalOutputs: ['picks'],
  outputs: {
    camera: { type: 'camera', label: 'Camera', hint: 'The projector as a camera: wire it into a 3D Scene.' },
    image: { type: 'image', label: 'Guides', hint: 'Model edges seen through the solved camera, numbered crosses where you aimed, rings where the camera puts the points. Transparent when Show Guides is off.' },
    picks: { type: 'image', label: 'Picks', hint: 'For the viewer: model edges and vertices in world space with the solved camera and errors.', visibleIf: () => false },
  },
  params: {
    points: { type: 'json', default: [], label: 'Points', hint: 'The matched points: a spot on the model and where it must land in the projector picture. Made by tapping in the viewer.', visibleIf: () => false },
    selected: { type: 'string', default: '', label: 'Selected point', visibleIf: () => false },
    view: {
      type: 'enum',
      default: 'pick',
      label: 'View',
      hint: 'Pick: turn the model and tap points on it. Aim: see the projector\'s picture and drag the crosses.',
      options: [
        { value: 'pick', label: 'Pick' },
        { value: 'aim', label: 'Aim' },
      ],
    },
    showGuides: { type: 'bool', default: true, label: 'Show Guides', hint: 'Draw the model edges and the numbered crosses. Off: fully transparent.' },
    snap: { type: 'bool', default: true, label: 'Snap to Vertices', hint: 'A tap on the model jumps to the nearest corner.' },
    shiftX: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Lens Shift X', advanced: true, hint: 'Used with fewer than six points or flat points. With six or more it is found for you.' },
    shiftY: { type: 'number', default: 0, min: -1, max: 1, step: 0.01, label: 'Lens Shift Y', advanced: true, hint: 'Used with fewer than six points or flat points. With six or more it is found for you.' },
    fov: { type: 'number', default: 30, min: 5, max: 120, step: 1, unit: 'deg', label: 'Starting FOV', advanced: true, hint: 'A first guess of the lens angle. The solver starts here.' },
  },
  summary: (p, wired) => projectorSummary(p as never, wired),
  render(ctx) {
    const model = ctx.in.model as ModelValue;
    const { width: W, height: H, unit } = ctx.canvas;
    const e = edgesOf(model);
    const all = readProjectorPoints(ctx.params.points);
    const usable = all.filter((q) => q.on);
    const shift: [number, number] = [ctx.params.shiftX, ctx.params.shiftY];
    const front = defaultFrontCamera(e.min, e.max, ctx.params.fov, W, H);
    const sol = usable.length >= 4 ? solveFor(usable, shift, ctx.params.fov, W, H, front) : null;
    const camera: CameraValue = sol ? sol.camera : front;

    const sk = new Sketch(W, H);
    if (ctx.params.showGuides) {
      const k = Math.max(1, Math.min(W, H) / 540);
      drawEdges(sk, camera, e.edges, GREY, 0.55);
      all.forEach((q, i) => {
        const col = q.id === ctx.params.selected ? ACCENT : WHITE;
        if (q.on) {
          const pr = projectPoint(camera, q.p, W, H);
          if (pr) sk.ring(pr[0] * W, pr[1] * H, 5 * k, YELLOW, 0.95);
        }
        const x = q.a[0] * W, y = q.a[1] * H, arm = 9 * k;
        for (const [c, a, t] of [[DARK, 0.7, 1.2 * k], [col, 1, 0]] as const) {
          const o = t / 2;
          for (const d of t ? [-o, 0, o] : [0]) {
            sk.line(x - arm, y + d, x + arm, y + d, c, a);
            sk.line(x + d, y - arm, x + d, y + arm, c, a);
          }
        }
        const s = Math.max(1, Math.round(k * 2));
        sk.text(String(i + 1), x + arm * 0.6 + 2, y - arm * 0.6 - 5 * s - 2, s, DARK, 0.7);
        sk.text(String(i + 1), x + arm * 0.6 + 1, y - arm * 0.6 - 5 * s - 3, s, col, 1);
      });
    }
    const image = ctx.gpu.upload(sk.toBytes(), W, H, unit, false);
    const out: { camera: CameraValue; image: ImageValue; picks?: ImageValue } = { camera, image };
    if (ctx.wants('picks')) {
      const projector: ProjectorPicks = {
        edges: e.edges,
        vertices: e.vertices,
        camera,
        solved: !!sol,
        rms: sol ? sol.rms : 0,
        errors: sol ? sol.errors : [],
        width: W,
        height: H,
      };
      out.picks = { ...image, projector };
    }
    return out;
  },
});
