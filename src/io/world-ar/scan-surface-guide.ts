/**
 * The room scan's knowledge of the room's surfaces: gathers points from the phone's depth picture, the places its surface finder hit and
 * (when it has plane detection) its own planes, keeps floor, walls and ceiling steady, and counts which of their cells the photos have seen.
 * No WebXR and no DOM; the scan session feeds it frames. All the work is on a budget (a few times a second, never every frame):
 *   - depth: one picture every `DEPTH_EVERY_MS` (about 3 a second), every third cell of it
 *   - the phone's planes: one read every `PLANES_EVERY_MS`
 *   - the fit (`findSurfaces`): every `FIT_EVERY_MS`, and only when enough new points or planes arrived
 *
 * Which way is used when: the phone's own planes (they are exact where the phone gives them) first, then planes fitted to the depth picture
 * for whatever kind the phone did not find, and with neither only the ring guide remains. A floor GUESSED from how low the phone has been
 * is kept for the saved scan only, never drawn.
 */
import type { Quat, Vec3 } from '../../engine/lib/motion-math';
import type { DepthMap, ScanShot, ScanSurface, SurfaceKind } from '../../engine/lib/scan-data';
import { SurfaceCoverage, buildSurfaceMesh, surfaceAdviceFor, type AdvicePart, type SurfaceMesh } from '../../engine/lib/scan-surface-coverage';
import { SurfacePoints, SurfaceTracker, depthToWorld, findSurfaces, mergeSurfaces, surfaceFromPlane, type DevicePlane } from '../../engine/lib/scan-surfaces';
import type { Lens, XrPose } from '../../engine/lib/xr-math';

export const DEPTH_EVERY_MS = 300;
export const HIT_EVERY_MS = 150;
export const PLANES_EVERY_MS = 700;
export const FIT_EVERY_MS = 700;
/** Only fit again when at least this many new points arrived (or the phone's planes changed). */
export const FIT_MIN_NEW = 25;
/** ... or a few points and this long since the last fit. */
export const FIT_IDLE_MS = 3000;
/** "Looking for the floor and walls..." is shown this long, then the guide goes quiet if nothing was found. */
export const LOOK_MS = 7000;
export const DEPTH_STRIDE = 3;
/** An automatic photo because the view holds mostly unphotographed surface: this many unseen cells and this share of the cells in view. */
export const AUTO_MIN_UNSEEN = 3;
export const AUTO_MIN_SHARE = 0.6;
export const AUTO_GAP_MS = 900;
export const AUTO_CHECK_MS = 200;

export const LOOKING_TEXT = 'Looking for the floor and walls…';

export interface SurfaceView {
  /** 'looking' = nothing found yet (a few seconds), 'found' = something is drawn, 'none' = nothing found, the guide is quiet. */
  status: 'looking' | 'found' | 'none';
  /** The words for the readout: the looking sentence, "Walls 70% · Floor 90% · Ceiling 40% seen", or ''. */
  line: string;
  /** What to do next about the surfaces, in plain words, or null (the scan's one line of guidance uses it when the spots have nothing more specific to say). */
  advice: string | null;
  /** Which part the advice is about: a wall (ahead, left, right, behind), the floor or the ceiling. */
  advicePart: AdvicePart | null;
  /** What was found. */
  floor: boolean;
  ceiling: boolean;
  walls: number;
  /** Where the surfaces come from: the phone's planes, the depth picture, both, or nothing. */
  source: 'device' | 'depth' | 'both' | 'none';
  /** 0..100 per kind, as in the line. */
  pct: Partial<Record<SurfaceKind, number>>;
  /** The work done, for the readout: points held, fits made, what the last and the slowest fit cost (milliseconds). */
  stats: { voxels: number; fits: number; fitMs: number; maxFitMs: number };
}

export interface GuideFrame {
  now: number;
  pose: XrPose;
  lens: Lens;
  /** The depth picture of this frame (called at most about three times a second). */
  depth: () => DepthMap | null;
  /** The phone's planes (called at most about once a second); absent when the phone has no plane detection. */
  planes?: (() => DevicePlane[] | null) | null;
  /** Where the phone's surface finder hit, when it did. */
  hit?: Vec3 | null;
}

export class SurfaceGuide {
  readonly points = new SurfacePoints();
  readonly tracker = new SurfaceTracker();
  readonly coverage = new SurfaceCoverage();
  private t0 = -1;
  private lastDepth = -1e9;
  private lastHit = -1e9;
  private lastPlanes = -1e9;
  private lastFit = -1e9;
  private lastView = -1e9;
  private lastAuto = -1e9;
  private lastAutoCheck = -1e9;
  private autoOk = false;
  private device: ScanSurface[] = [];
  private devicePlanesSeen = 0;
  private newSinceFit = 0;
  private planesChanged = false;
  private lastVersion = -1;
  private meshKey = '';
  private mesh$: SurfaceMesh | null = null;
  private lastReal = -1e9;
  /** What the last fit cost, milliseconds (for the readout and the tests). */
  fits = { count: 0, lastMs: 0, maxMs: 0 };
  private everFound = false;

  constructor(
    private o: {
      depth: boolean;
      planes: boolean;
      /** The photos so far (their stored poses), for replaying them when the surfaces change. */
      shots: () => readonly ScanShot[];
    },
  ) {}

  /** Work done for one camera frame. Cheap on most frames: the heavy parts run on their own clocks. */
  frame(f: GuideFrame): void {
    if (this.t0 < 0) this.t0 = f.now;
    const pts = this.points;
    if (f.now - this.lastView >= 100) {
      this.lastView = f.now;
      pts.noteViewer(f.pose.p);
    }
    if (this.o.depth && f.now - this.lastDepth >= DEPTH_EVERY_MS) {
      this.lastDepth = f.now;
      const d = f.depth();
      if (d) depthToWorld(d, f.pose, f.lens, DEPTH_STRIDE, (x, y, z) => void pts.add(x, y, z));
    }
    if (f.hit && f.now - this.lastHit >= HIT_EVERY_MS) {
      this.lastHit = f.now;
      pts.add(f.hit[0], f.hit[1], f.hit[2]);
    }
    if (this.o.planes && f.planes && f.now - this.lastPlanes >= PLANES_EVERY_MS) {
      this.lastPlanes = f.now;
      this.readPlanes(f.planes());
    }
    if (f.now - this.lastFit >= FIT_EVERY_MS) {
      this.newSinceFit += pts.takeAdded();
      if (this.newSinceFit >= FIT_MIN_NEW || this.planesChanged || (this.newSinceFit > 0 && f.now - this.lastReal >= FIT_IDLE_MS)) {
        this.lastFit = f.now;
        this.lastReal = f.now;
        this.fit();
      } else this.lastFit = f.now - FIT_EVERY_MS + 200; // look again soon
    }
  }

  private readPlanes(list: DevicePlane[] | null): void {
    if (!list) return;
    const v = this.points.viewer;
    const ref = { minY: v.minY, maxY: v.maxY, cx: v.n ? v.sx / v.n : 0, cz: v.n ? v.sz / v.n : 0 };
    const out: ScanSurface[] = [];
    if (v.n) for (const p of list) {
      const s = surfaceFromPlane(p, ref);
      if (s) out.push(s);
    }
    const sig = out.map((s) => `${s.kind}${s.d.toFixed(1)}${s.cells?.length ?? s.ext.map((e) => e.toFixed(1)).join('')}`).join('|');
    if (sig !== this.deviceSig) {
      this.deviceSig = sig;
      this.planesChanged = true;
    }
    this.device = out;
    this.devicePlanesSeen = list.length;
    // a plane the phone reports is shown after two reads in a row, so read again until all of them are held
    if (out.length && this.tracker.confirmed().length < out.length) this.planesChanged = true;
  }
  private deviceSig = '';

  private fit(): void {
    const t = performance.now();
    this.newSinceFit = 0;
    this.planesChanged = false;
    const fitted = findSurfaces(this.points);
    this.tracker.update(mergeSurfaces(this.device, fitted));
    const ms = performance.now() - t;
    this.fits.count++;
    this.fits.lastMs = ms;
    this.fits.maxMs = Math.max(this.fits.maxMs, ms);
    if (this.tracker.version !== this.lastVersion) {
      this.lastVersion = this.tracker.version;
      const list = this.tracker.confirmed();
      if (list.length) this.everFound = true;
      this.coverage.setSurfaces(list, this.o.shots());
    }
  }

  /** A photo was kept: count what it saw. */
  addShot(shot: ScanShot): void {
    this.coverage.addShot(shot);
  }

  /** Does the view in front of the phone hold mostly unphotographed surface (worth a photo even when the ring says this direction is done)? */
  wantsShot(pose: XrPose, lens: Lens, now: number): boolean {
    if (now - this.lastAuto < AUTO_GAP_MS) return false;
    if (now - this.lastAutoCheck >= AUTO_CHECK_MS) {
      this.lastAutoCheck = now;
      const v = this.coverage.inView(pose, lens);
      this.autoOk = this.coverage.cells.length >= 6 && v.unseen >= AUTO_MIN_UNSEEN && v.unseen / Math.max(1, v.total) >= AUTO_MIN_SHARE;
    }
    if (this.autoOk) {
      this.lastAuto = now;
      this.autoOk = false;
      return true;
    }
    return false;
  }

  /** The tint and outline to draw, or null when there is nothing to show. Rebuilt only when the cells or their states change. */
  mesh(): SurfaceMesh | null {
    if (!this.coverage.cells.length) return null;
    const key = String(this.coverage.version);
    if (key !== this.meshKey || !this.mesh$) {
      this.meshKey = key;
      this.mesh$ = buildSurfaceMesh(this.coverage);
    }
    return this.mesh$;
  }

  /** Something is drawn in the room (the ring is then drawn lighter). */
  get drawn(): boolean {
    return this.coverage.cells.length > 0;
  }

  advice(pos: Vec3, quat: Quat): { text: string; part: AdvicePart } | null {
    return surfaceAdviceFor(this.coverage, pos, quat);
  }

  view(now: number, pos: Vec3, quat: Quat): SurfaceView {
    const list = this.tracker.confirmed();
    const walls = list.filter((s) => s.kind === 'wall').length;
    const dev = list.some((s) => s.source === 'device');
    const fit = list.some((s) => s.source !== 'device');
    const sh = this.coverage.shares();
    const pct: Partial<Record<SurfaceKind, number>> = {};
    for (const k of ['wall', 'floor', 'ceiling'] as const) if (sh[k]) pct[k] = sh[k]!.pct;
    const elapsed = this.t0 < 0 ? 0 : now - this.t0;
    const advice = list.length ? this.advice(pos, quat) : null;
    const status: SurfaceView['status'] = list.length ? 'found' : elapsed < LOOK_MS ? 'looking' : 'none';
    return {
      status,
      line: status === 'found' ? this.coverage.line() : status === 'looking' ? LOOKING_TEXT : '',
      advice: advice?.text ?? null,
      advicePart: advice?.part ?? null,
      floor: list.some((s) => s.kind === 'floor'),
      ceiling: list.some((s) => s.kind === 'ceiling'),
      walls,
      source: dev && fit ? 'both' : dev ? 'device' : fit ? 'depth' : 'none',
      pct,
      stats: { voxels: this.points.n, fits: this.fits.count, fitMs: Math.round(this.fits.lastMs * 10) / 10, maxFitMs: Math.round(this.fits.maxMs * 10) / 10 },
    };
  }

  /** The surfaces for the saved scan: what was found and held, else a floor guessed from how low the phone went (labelled as a guess). */
  exportSurfaces(): ScanSurface[] {
    const list = this.tracker.confirmed();
    if (list.length) return list;
    const v = this.points.viewer;
    if (!v.n || !(v.minY < Infinity)) return [];
    const y = v.minY - 1.3;
    const cx = v.sx / v.n;
    const cz = v.sz / v.n;
    return [{ kind: 'floor', n: [0, 1, 0], d: y, c: [cx, y, cz], u: [1, 0, 0], v: [0, 0, 1], ext: [-1, 1, -1, 1], source: 'guess', support: 0 }];
  }

  /** The numbers for the readout. */
  stats(): { voxels: number; planes: number; fitMs: number; maxFitMs: number; fits: number } {
    return { voxels: this.points.n, planes: this.devicePlanesSeen, fitMs: this.fits.lastMs, maxFitMs: this.fits.maxMs, fits: this.fits.count };
  }

  get found(): boolean {
    return this.everFound;
  }
}
