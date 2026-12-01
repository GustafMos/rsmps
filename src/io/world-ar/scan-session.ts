/**
 * The scan view's brain (no WebXR and no DOM in here: the loop hands it poses, the environment grabs and encodes pictures).
 *
 *   aim (find a surface, tap) -> setup (size the dome, lift its middle) -> capture (walk around it)
 *
 * While capturing, every frame: where the phone is, whether it is steady, whether it looks at the target, whether this is a new
 * viewpoint, whether an encode slot is free; if all hold (auto capture) the camera picture of THIS frame is grabbed inside the frame
 * callback (the only moment the browser's camera texture is valid) and encoded afterwards. At most `MAX_PENDING` encodes run at once;
 * when they are busy an automatic shot is skipped, never queued.
 */
import { DEFAULT_GRID, DEFAULT_RADIUS, MAX_RADIUS, MIN_RADIUS, SCAN_MAX_SHOTS, emptyScan, intrinsicsFromProjection, type DepthMap, type ScanData, type ScanMode, type ScanShot, type ScanTarget, encodeDepth, shrinkDepth } from '../../engine/lib/scan-data';
import {
  COVERAGE_MEANING,
  PoseHistory,
  buildDomeMesh,
  cellOfPosition,
  coverageOf,
  distanceOk,
  guidanceFor,
  isAimed,
  isNewViewpoint,
  isTooBlurry,
  qualitySummary,
  sharpnessFromVariance,
  viewFromCentre,
  type Cell,
  type CoverageReport,
  type DomeMesh,
  type QualitySummary,
} from '../../engine/lib/scan-coverage';
import {
  ROOM_MEANING,
  buildRoomMesh,
  roomCoverageOf,
  roomGuidanceFor,
  roomLine,
  roomViewOf,
  roomViewState,
  roomWantsShot,
  type RoomMesh,
  type RoomReport,
  type RoomViewState,
} from '../../engine/lib/scan-room';
import type { Quat, Vec3 } from '../../engine/lib/motion-math';
import { project, projectionMatrix, type Lens, type XrPose } from '../../engine/lib/xr-math';
import { CardSet, type Thumb } from '../../engine/lib/scan-cards';
import type { SurfaceMesh } from '../../engine/lib/scan-surface-coverage';
import type { DevicePlane } from '../../engine/lib/scan-surfaces';
import type { PlaceState } from './placement';
import { hintFor } from './placement';
import { SurfaceGuide, type SurfaceView } from './scan-surface-guide';

/** Encodes running at once. */
export const MAX_PENDING = 2;
/** At least this long between two automatic shots (milliseconds). */
export const MIN_SHOT_GAP_MS = 250;
/** How long "Too blurry" stays on screen (milliseconds). */
export const BLUR_HINT_MS = 2500;
/** "Done" is held back at most this long (milliseconds) while the surfaces still show red. */
export const DONE_HELD_MS = 25000;
/** The radius of a new scan's dome and how far one pixel on the Size strip changes it (exponential). */
export const RADIUS_PER_PIXEL = 0.006;

/** A camera picture taken inside the frame callback, still to be encoded. The painter's own object extends this. */
export interface ScanGrab {
  width: number;
  height: number;
}

export interface ScanEnv {
  /** Turn a grab into a JPEG (quality about 0.92) and a Laplacian variance of a small greyscale copy; frees what the grab held. */
  encode(grab: ScanGrab): Promise<{ blob: Blob; variance: number; /** A small copy for the photo's card in the AR view, or null/absent. */ thumb?: Thumb | null }>;
}

export type ScanPhase = 'aim' | 'setup' | 'capture';

export interface ScanViewState {
  /** 'object' walks round a thing, 'room' stands inside and looks outward (the compass guide). */
  mode: ScanMode;
  /** The room guide's numbers (only in the room mode, only while capturing). */
  room: RoomViewState | null;
  phase: ScanPhase;
  auto: boolean;
  radius: number;
  /** Photos kept, photos being encoded, photos left out for blur. */
  kept: number;
  pending: number;
  rejected: number;
  /** 0..1 of the reachable dome. */
  coverage: number;
  grid: { az: number; el: number };
  /** Per cell, row-major (row 0 = lowest): 0 not reachable, 1 missing, 2 thin (one photo), 3 covered. */
  cells: number[];
  /** The cell the camera is in, or null. */
  here: Cell | null;
  /** The one line of guidance (plain words). */
  guidance: string;
  /** Plain-language line for the overlay: "Coverage 62% · 41 photos". */
  line: string;
  /** Counts up with every kept photo (the overlay flashes on a change). */
  flash: number;
  /** The phone gave depth sensing: shown as "depth: yes". */
  depth: boolean;
  /** Photos that came with a depth map. */
  depthShots: number;
  steady: boolean;
  aimed: boolean;
  distance: number;
  /** Show the small photo cards in the AR view (the "Photos" switch). */
  photos: boolean;
  /** Photos with a card, and how many of those have their picture on it. */
  cards: { count: number; textured: number };
  /** The room's floor, walls and ceiling as the scan sees them (room mode, while capturing); null otherwise. */
  surfaces: SurfaceView | null;
  /** The most recent problem in words ("Too blurry, hold steadier"), cleared after a few seconds. */
  notice: string | null;
  /** The size of the biggest camera picture seen and the shape mismatch with the view, for the readout. */
  picture: { width: number; height: number } | null;
  aspectOff: number;
}

export interface ScanResult {
  scan: ScanData;
  /** The encoded photos, in the order of `scan.shots`. */
  blobs: Blob[];
  summary: QualitySummary;
  rejected: number;
  depth: boolean;
}

export interface ScanFrame {
  /** Milliseconds. */
  now: number;
  pose: XrPose;
  lens: Lens;
  tracking: boolean;
  paused: boolean;
  /** The size of the view in pixels (for the aspect check). */
  viewport: { width: number; height: number };
  /** Where the target stands this frame (the lifted surface point and the surface's up), when it is placed. */
  placed: { center: Vec3; up: Vec3; h: number } | null;
  /** The camera picture of this frame as a grab, or null (no picture). Called at most once, and only when a shot is taken. */
  grab(): ScanGrab | null;
  /** The depth picture of this frame, or null. */
  depth(): DepthMap | null;
  /** The phone's own planes (floor, walls, tables), or null; absent when the phone has no plane detection. */
  planes?(): DevicePlane[] | null;
  /** Where the phone's surface finder hit in the middle of the view this frame. */
  hit?: Vec3 | null;
}

interface Kept {
  shot: ScanShot;
  /** Null when the session was told not to keep the photos (the phone page sends each one on and lets it go). */
  blob: Blob | null;
}

export class ScanSession {
  /** 'aim' until Start is pressed, then 'capture'; `state().phase` also tells 'setup' (the target is placed, Start not yet pressed). */
  phase: 'aim' | 'capture' = 'aim';
  private placed = false;
  auto = true;
  private _radius = DEFAULT_RADIUS;
  private target: ScanTarget | null = null;
  private history = new PoseHistory();
  private kept: Kept[] = [];
  private inflight: ScanShot[] = [];
  private rejected = 0;
  private t0 = -1;
  private lastShotAt = -1e9;
  private flash = 0;
  private wantShutter = false;
  private notice: { text: string; until: number } | null = null;
  private report: CoverageReport | null = null;
  private keptSharp: number[] = [];
  private depthShots = 0;
  private pictureSize: { width: number; height: number } | null = null;
  private aspectOff = 0;
  private last: { steady: boolean; aimed: boolean; distance: number; here: Cell | null; dir: Vec3 } = { steady: false, aimed: false, distance: 0, here: null, dir: [0, 1, 0] };
  private mesh$: DomeMesh | RoomMesh | null = null;
  private roomReport: RoomReport | null = null;
  private lastPose: { pos: Vec3; quat: Quat } = { pos: [0, 0, 0], quat: [0, 0, 0, 1] };
  private meshKey = '';
  private pendingDone = new Set<Promise<void>>();
  private finished = false;
  private nowMs = 0;
  private holding = false;

  constructor(
    private o: {
      env: ScanEnv;
      depth: boolean;
      /** Default 'object'. */
      mode?: ScanMode;
      grid?: { az: number; el: number };
      auto?: boolean;
      /**
       * Phone page (3D scan with a linked phone): called for every photo kept, in order, with its 0-based number. With `keepBlobs: false`
       * the session does not hold on to the photo afterwards, so only a few photos are in memory at any time.
       */
      onKeep?: (shot: ScanShot, blob: Blob, index: number) => void;
      keepBlobs?: boolean;
      /**
       * True = take no new photo now (the photos already kept are still being sent). Receives the number of photos being encoded.
       * Automatic capture waits; the guidance line says "Sending photos...".
       */
      hold?: (encoding: number) => boolean;
      /** The phone granted plane detection (its own floor and wall finder). */
      planes?: boolean;
      /** Look for the floor, walls and ceiling and tint what is not photographed yet. Default: only in the room mode. */
      surfaces?: boolean;
    },
  ) {
    if (o.auto === false) this.auto = false;
  }

  /** The small photo cards (one per kept photo); the painter draws them when `showPhotos`. */
  readonly cards = new CardSet();
  private photos$ = true;
  private doneHeldSince = -1;
  private guide: SurfaceGuide | null = null;
  get showPhotos(): boolean {
    return this.photos$;
  }
  setShowPhotos(on: boolean): void {
    this.photos$ = on;
  }
  /** The floor, walls and ceiling tint for the painter (room mode, while capturing), or null. */
  surfaceMesh(): SurfaceMesh | null {
    return this.guide?.mesh() ?? null;
  }
  /** The numbers behind the surface finder, for the readout and the tests. */
  surfaceStats() {
    return this.guide?.stats() ?? null;
  }

  get mode(): ScanMode {
    return this.o.mode === 'room' ? 'room' : 'object';
  }
  get radius(): number {
    return this._radius;
  }
  set radius(r: number) {
    if (this.phase === 'capture') return; // the dome is fixed once the walk has begun
    this._radius = Math.min(MAX_RADIUS, Math.max(MIN_RADIUS, r));
  }
  get grid(): { az: number; el: number } {
    return this.o.grid ?? { ...DEFAULT_GRID };
  }
  get keptCount(): number {
    return this.kept.length;
  }

  setAuto(on: boolean): void {
    this.auto = on;
  }
  /** The shutter button: one photo at the next frame whatever the viewpoint (it still needs the camera picture and a free slot). */
  shutter(): void {
    if (this.phase === 'capture') this.wantShutter = true;
  }

  /** Lock the target and begin the walk. Needs the target to be placed (the loop passes it). Returns false when there is none. */
  begin(placed: { center: Vec3; up: Vec3; h: number } | null): boolean {
    if (!placed || this.phase === 'capture') return false;
    // a room has no object: the "target" is only where the walk began (the radius is not used for coverage)
    this.target = this.mode === 'room' ? { center: [...placed.center] as Vec3, radius: 1, up: [0, 1, 0], h: 0 } : { center: [...placed.center] as Vec3, radius: this._radius, up: [...placed.up] as Vec3, h: placed.h };
    this.phase = 'capture';
    this.guide = this.mode === 'room' && this.o.surfaces !== false ? new SurfaceGuide({ depth: this.o.depth, planes: !!this.o.planes, shots: () => this.kept.map((k) => k.shot) }) : null;
    this.t0 = -1;
    this.report = null;
    this.roomReport = null;
    this.meshKey = '';
    return true;
  }

  /** The dome as locked at Start (null before). The phone page sends it to the computer as the scan's header. */
  header(): Pick<ScanData, 'v' | 'units' | 'target' | 'grid' | 'mode'> | null {
    return this.target ? { v: 1, units: 'm', ...(this.mode === 'room' ? { mode: 'room' as const } : {}), target: this.target, grid: this.grid } : null;
  }

  /** The words under the buttons for the current step. */
  hint(place: PlaceState, o: { gestures: boolean; paused: boolean }): string {
    if (this.mode === 'room') return this.roomHint(place, o);
    if (o.paused || !place.tracking || place.phase === 'searching') return hintFor(place, { gestures: o.gestures, recording: false, paused: o.paused });
    if (this.phase === 'aim' && place.phase !== 'placed') return 'Step 1: aim at the object and tap the screen' + (o.gestures ? ' (or press Place).' : '.') + ' Tap on the surface right next to it.';
    if (this.phase === 'aim') return 'Make the dome fit the object: pinch, or slide the Size strip. Lift its middle to the middle of the object with two fingers (or the Height strip). Then press Start.';
    if (this.notice && this.notice.until > this.nowMs) return this.notice.text;
    return this.last.here || this.kept.length ? this.guidanceLine() : 'Step 2: walk around the object, keeping it in the middle of the picture.';
  }

  private roomHint(place: PlaceState, o: { gestures: boolean; paused: boolean }): string {
    if (o.paused || !place.tracking) return hintFor(place, { gestures: o.gestures, recording: false, paused: o.paused });
    if (this.phase === 'aim') return 'Ready. Stand near the middle of the room and press Start.';
    if (this.notice && this.notice.until > this.nowMs) return this.notice.text;
    return this.guidanceLine();
  }

  private guidanceLine(): string {
    if (this.mode === 'room') {
      if (!this.target) return '';
      if (this.kept.length + this.inflight.length >= SCAN_MAX_SHOTS) return 'The photo limit is reached. Press Done.';
      if (this.holding) return 'Sending photos…';
      const g = roomGuidanceFor({ steady: this.last.steady, report: this.roomReport ?? roomCoverageOf([]), pos: this.lastPose.pos, quat: this.lastPose.quat });
      // One voice: the spots' own line, except where the room's surfaces can say it better. "Done" is held back while a part of the floor,
      // walls or ceiling is still red; "turn left/right: part of the room is missing" becomes the wall that is missing, said where it is.
      if (g.kind === 'done' || g.kind === 'left' || g.kind === 'right') {
        const a = this.guide?.advice(this.lastPose.pos, this.lastPose.quat);
        if (g.kind === 'done') {
          // never hold "Done" back for ever: a part that cannot be photographed (a very high ceiling, a mirror) must not trap the user
          if (this.doneHeldSince < 0) this.doneHeldSince = this.nowMs;
          if (a && this.nowMs - this.doneHeldSince < DONE_HELD_MS) return a.text;
        } else if (a && a.part !== 'ceiling' && a.part !== 'floor') return a.text;
      } else this.doneHeldSince = -1;
      return g.text;
    }
    if (!this.target || !this.report) return '';
    if (this.kept.length + this.inflight.length >= SCAN_MAX_SHOTS) return 'The photo limit is reached. Press Done.';
    if (this.holding) return 'Sending photos…';
    return guidanceFor({ steady: this.last.steady, aimed: this.last.aimed, distance: this.last.distance, radius: this.target.radius, report: this.report, dir: this.last.dir, up: this.target.up }).text;
  }

  /** Called every camera frame by the loop. Never throws for a bad frame: an encode that fails only loses that photo. */
  frame(f: ScanFrame): void {
    this.nowMs = f.now;
    this.placed = this.mode === 'room' ? f.tracking : !!f.placed;
    const pose = f.pose;
    this.lastPose = { pos: pose.p, quat: pose.q };
    this.history.push({ t: f.now, pos: pose.p, quat: pose.q });
    if (this.notice && this.notice.until <= f.now) this.notice = null;
    if (this.phase !== 'capture' || !this.target) return;
    const target = this.target;
    if (this.t0 < 0) this.t0 = f.now;
    if (!this.report) this.report = this.recompute();
    if (this.mode === 'room') return this.roomFrame(f);
    const v = viewFromCentre(pose.p, target.center);
    const ndc = project(pose, f.lens, target.center);
    const aimed = isAimed(ndc);
    const steady = this.history.steady();
    const here = cellOfPosition(pose.p, target, this.grid);
    this.last = { steady, aimed, distance: v.dist, here, dir: v.dir };
    // the picture should fill the view; remember how far off it is, for the readout
    if (f.paused || !f.tracking || this.finished) return;

    const held = !!this.o.hold?.(this.inflight.length);
    this.holding = held;
    const free = this.inflight.length < MAX_PENDING && this.kept.length + this.inflight.length < SCAN_MAX_SHOTS && !held;
    let take = false;
    if (this.wantShutter) {
      this.wantShutter = false;
      if (free) take = true;
      else this.notice = { text: held ? 'Sending photos to the computer. One moment.' : this.inflight.length >= MAX_PENDING ? 'One moment: the last photos are still being saved.' : 'The photo limit is reached. Press Done.', until: f.now + 1500 };
    } else if (this.auto && free && aimed && steady && distanceOk(v.dist, target.radius) && here && f.now - this.lastShotAt >= MIN_SHOT_GAP_MS) {
      const positions = [...this.kept.map((k) => k.shot), ...this.inflight];
      take = isNewViewpoint(pose.p, positions, target, this.grid, this.report.counts);
    }
    if (take) this.capture(f, v.dist);
  }

  /** The room mode's frame: the view's direction and place decide, not an object's centre. */
  private roomFrame(f: ScanFrame): void {
    const pose = f.pose;
    const steady = this.history.steady();
    this.last = { steady, aimed: true, distance: 0, here: null, dir: [0, 1, 0] };
    if (f.paused || !f.tracking || this.finished) return;
    this.guide?.frame({ now: f.now, pose, lens: f.lens, depth: f.depth, planes: this.o.planes ? f.planes : null, hit: f.hit });
    const held = !!this.o.hold?.(this.inflight.length);
    this.holding = held;
    const free = this.inflight.length < MAX_PENDING && this.kept.length + this.inflight.length < SCAN_MAX_SHOTS && !held;
    let take = false;
    if (this.wantShutter) {
      this.wantShutter = false;
      if (free) take = true;
      else this.notice = { text: held ? 'Sending photos to the computer. One moment.' : this.inflight.length >= MAX_PENDING ? 'One moment: the last photos are still being saved.' : 'The photo limit is reached. Press Done.', until: f.now + 1500 };
    } else if (this.auto && free && steady && f.now - this.lastShotAt >= MIN_SHOT_GAP_MS) {
      take = roomWantsShot(pose.p, pose.q, [...this.kept.map((k) => k.shot), ...this.inflight]) || !!this.guide?.wantsShot(pose, f.lens, f.now);
    }
    if (take) this.capture(f, 0);
  }

  private capture(f: ScanFrame, _dist: number): void {
    const grab = f.grab();
    if (!grab) {
      this.notice = { text: 'The phone gave no camera picture for this frame. Hold still and try again.', until: f.now + 2000 };
      return;
    }
    this.lastShotAt = f.now;
    this.pictureSize = { width: grab.width, height: grab.height };
    const view = f.viewport;
    if (view.width > 0 && view.height > 0) this.aspectOff = Math.abs(grab.width / grab.height / (view.width / view.height) - 1);
    const k = intrinsicsFromProjection(projectionMatrix(f.lens), grab.width, grab.height);
    const depth = this.o.depth ? f.depth() : null;
    const shot: ScanShot = {
      asset: '',
      t: Math.max(0, (f.now - this.t0) / 1000),
      pos: [...f.pose.p] as Vec3,
      quat: [...f.pose.q] as ScanShot['quat'],
      w: grab.width,
      h: grab.height,
      ...k,
      sharp: 0,
      ...(depth ? { depth: encodeDepth(shrinkDepth(depth)) } : {}),
    };
    this.inflight.push(shot);
    const job = this.o.env
      .encode(grab)
      .then(
        ({ blob, variance, thumb }) => {
          shot.sharp = Math.round(sharpnessFromVariance(variance) * 1000) / 1000;
          if (isTooBlurry(shot.sharp, this.keptSharp)) {
            this.rejected++;
            this.notice = { text: 'Too blurry, hold steadier', until: this.nowMs + BLUR_HINT_MS };
            return;
          }
          this.kept.push({ shot, blob: this.o.keepBlobs === false ? null : blob });
          this.keptSharp.push(shot.sharp);
          this.cards.add(shot, thumb ?? null);
          this.guide?.addShot(shot);
          this.o.onKeep?.(shot, blob, this.kept.length - 1);
          if (shot.depth) this.depthShots++;
          this.flash++;
          this.report = this.recompute();
        },
        () => {
          this.notice = { text: 'A photo could not be saved and was skipped.', until: this.nowMs + 2000 };
        },
      )
      .finally(() => {
        const i = this.inflight.indexOf(shot);
        if (i >= 0) this.inflight.splice(i, 1);
        this.pendingDone.delete(job);
      });
    this.pendingDone.add(job);
  }

  private recompute(): CoverageReport {
    if (this.mode === 'room') this.roomReport = roomCoverageOf(this.kept.map((k) => k.shot));
    return coverageOf({ target: this.target!, grid: this.grid, shots: this.kept.map((k) => k.shot) });
  }

  /** The dome as vertices for the painter (cached until something it shows changes). */
  mesh(preview: { center: Vec3; up: Vec3; h: number } | null): DomeMesh | RoomMesh | null {
    if (this.mode === 'room') return this.roomMesh();
    const target: ScanTarget | null = this.target ?? (preview ? { center: preview.center, up: preview.up, h: preview.h, radius: this._radius } : null);
    if (!target) return null;
    const report = this.report ?? coverageOf({ target, grid: this.grid, shots: [] });
    const key = [target.center.join(','), target.radius, target.up.join(','), this.kept.length, this.last.here ? `${this.last.here.col}/${this.last.here.row}` : '-', this.phase].join('|');
    if (key !== this.meshKey || !this.mesh$) {
      this.meshKey = key;
      this.mesh$ = buildDomeMesh(target, report, this.phase === 'capture' ? this.last.here : null, this.kept.map((k) => k.shot.pos));
    }
    return this.mesh$;
  }

  /** The room guide drawn round the spot the phone is at (nothing before Start). */
  private roomMesh(): RoomMesh | null {
    if (this.phase !== 'capture' || !this.target) return null;
    const rep = this.roomReport ?? roomCoverageOf([]);
    const pos = this.lastPose.pos;
    const st = roomViewState(rep, pos, this.lastPose.quat);
    const v = roomViewOf(this.lastPose.quat);
    const spot = st.fresh ? null : rep.spots[st.spot - 1];
    // round the spot's own middle, so the patches stay where they were while the phone sways a little; at a new place, round the phone
    const c: Vec3 = spot ? [spot.pos[0], pos[1], spot.pos[2]] : [Math.round(pos[0] * 10) / 10, Math.round(pos[1] * 10) / 10, Math.round(pos[2] * 10) / 10];
    // the ring is drawn lighter once the room's own surfaces are tinted
    const dim = this.guide?.drawn ? 0.45 : 1;
    const key = ['room', c.map((x) => x.toFixed(2)).join(','), st.level.join(''), st.up.join(''), st.down.join(''), v.band, v.seg, dim].join('|');
    if (key !== this.meshKey || !this.mesh$) {
      this.meshKey = key;
      this.mesh$ = buildRoomMesh(c, st, { band: v.band, seg: v.seg }, dim);
    }
    return this.mesh$ as RoomMesh;
  }

  state(): ScanViewState {
    const room = this.mode === 'room';
    const grid = this.grid;
    const r = this.report;
    const cells = r ? r.counts.map((n, i) => (!r.reachable[i] ? 0 : n === 0 ? 1 : n === 1 ? 2 : 3)) : new Array<number>(grid.az * grid.el).fill(1);
    const rr = this.roomReport ?? (room ? roomCoverageOf([]) : null);
    const coverage = room ? rr!.score : r ? r.fraction : 0;
    const capture = this.phase === 'capture';
    return {
      mode: this.mode,
      room: room && capture ? roomViewState(rr!, this.lastPose.pos, this.lastPose.quat) : null,
      phase: capture ? 'capture' : this.placed ? 'setup' : 'aim',
      auto: this.auto,
      radius: this._radius,
      kept: this.kept.length,
      pending: this.inflight.length,
      rejected: this.rejected,
      coverage,
      grid,
      cells,
      here: this.last.here,
      guidance: capture ? (this.notice && this.notice.until > this.nowMs ? this.notice.text : this.guidanceLine()) : '',
      line: room ? `${roomLine(rr!)} · ${this.kept.length} photo${this.kept.length === 1 ? '' : 's'}` : `Coverage ${Math.round(coverage * 100)}% · ${this.kept.length} photo${this.kept.length === 1 ? '' : 's'}`,
      flash: this.flash,
      depth: this.o.depth,
      depthShots: this.depthShots,
      steady: this.last.steady,
      aimed: this.last.aimed,
      distance: this.last.distance,
      photos: this.photos$,
      cards: { count: this.cards.cards.length, textured: this.cards.stats().textured },
      surfaces: this.guide && capture ? this.guide.view(this.nowMs, this.lastPose.pos, this.lastPose.quat) : null,
      notice: this.notice && this.notice.until > this.nowMs ? this.notice.text : null,
      picture: this.pictureSize,
      aspectOff: this.aspectOff,
    };
  }

  /** What the percentage means, for the overlay's hint. */
  static readonly meaning = COVERAGE_MEANING;
  static readonly roomMeaning = ROOM_MEANING;

  /** Stop taking photos, wait for the encodes under way, and hand the result over. Safe to call twice (the second call gets the same). */
  async finish(): Promise<ScanResult> {
    this.finished = true;
    while (this.pendingDone.size) await Promise.all([...this.pendingDone]);
    const target = this.target;
    const surfaces = this.guide?.exportSurfaces() ?? [];
    const scan: ScanData = target ? { ...emptyScan(), ...(this.mode === 'room' ? { mode: 'room' as const } : {}), target, grid: this.grid, shots: this.kept.map((k) => k.shot), ...(this.rejected ? { rejected: this.rejected } : {}), ...(surfaces.length ? { surfaces } : {}) } : emptyScan();
    return { scan, blobs: this.kept.flatMap((k) => (k.blob ? [k.blob] : [])), summary: qualitySummary(scan, this.rejected), rejected: this.rejected, depth: this.o.depth };
  }
}
