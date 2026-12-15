/**
 * A fake WebXR AR session, written to the same shapes as the real one (xr-api.ts). No AR device can run in the test environment, so
 * the World AR view is developed against this: the tests set where the phone is, what surface it sees and which features were
 * granted, then step camera frames by hand. It is also what the app's hidden self-check uses in a desktop browser
 * (`io.worldAr.selfCheck`), where the real painter and the real engine run against it.
 *
 * It only imitates what the specifications say; it cannot show how a real phone behaves (timing, tracking quality, the camera
 * picture). Passing against the fake means the logic is right, not that the feature works on hardware.
 */
import { quatFromMat, rotate, type Quat, type Vec3 } from '../../engine/lib/motion-math';
import { projectionMatrix, type Lens, type XrPose } from '../../engine/lib/xr-math';
import type { XrLightEstimateLike } from '../../engine/lib/xr-light';
import type { XrAnchorLike, XrCpuDepthLike, XrFrameCallback, XrFrameLike, XrHitTestResultLike, XrLayerLike, XrLightProbeLike, XrPlaneLike, XrRigidTransform, XrSessionInit, XrSessionLike, XrSystemLike, XrViewLike } from './xr-api';

const transformOf = (pose: XrPose): XrRigidTransform => ({
  position: { x: pose.p[0], y: pose.p[1], z: pose.p[2], w: 1 },
  orientation: { x: pose.q[0], y: pose.q[1], z: pose.q[2], w: pose.q[3] },
});

const DEFAULT_FAKE_FEATURES = ['hit-test', 'anchors', 'dom-overlay', 'camera-access', 'light-estimation'];

/**
 * A room for the fake phone to look at: a floor plan (any simple polygon, metres, x and z), the height of the floor and of the ceiling.
 * With a room set, the fake depth picture is what a depth camera would measure in it (distance along the viewing axis, in millimetres,
 * with a little seeded noise), and `roomPlanes` makes the planes a phone with plane detection would report.
 */
export interface FakeRoom {
  outline: [number, number][];
  floorY: number;
  ceilY: number;
  /** Standard deviation of the depth error, metres (default 0.02). */
  noise?: number;
}

/** A plane as the fake device reports it (see `XrPlaneLike`): where it is, which way it faces, and its corners in its own space. */
export interface FakePlane {
  orientation: 'horizontal' | 'vertical';
  label?: string;
  pose: XrPose;
  polygon: [number, number][];
}

const insidePolygon = (x: number, z: number, o: readonly [number, number][]): boolean => {
  let c = false;
  for (let i = 0, j = o.length - 1; i < o.length; j = i++) {
    const [xi, zi] = o[i];
    const [xj, zj] = o[j];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) c = !c;
  }
  return c;
};

/** The planes a phone with plane detection would see in a room: the floor, the ceiling and one per wall (labels included when asked). */
export function roomPlanes(room: FakeRoom, o: { labels?: boolean } = {}): FakePlane[] {
  const xs = room.outline.map((p) => p[0]);
  const zs = room.outline.map((p) => p[1]);
  const cx = (Math.min(...xs) + Math.max(...xs)) / 2;
  const cz = (Math.min(...zs) + Math.max(...zs)) / 2;
  const flat: FakePlane[] = [
    { orientation: 'horizontal', ...(o.labels ? { label: 'floor' } : {}), pose: { p: [cx, room.floorY, cz], q: [0, 0, 0, 1] }, polygon: room.outline.map(([x, z]) => [x - cx, z - cz]) },
    { orientation: 'horizontal', ...(o.labels ? { label: 'ceiling' } : {}), pose: { p: [cx, room.ceilY, cz], q: [0, 0, 0, 1] }, polygon: room.outline.map(([x, z]) => [x - cx, z - cz]) },
  ];
  const walls: FakePlane[] = room.outline.map(([ax, az], i) => {
    const [bx, bz] = room.outline[(i + 1) % room.outline.length];
    const len = Math.hypot(bx - ax, bz - az);
    const e: Vec3 = [(bx - ax) / len, 0, (bz - az) / len];
    // the inward normal: the side the middle of the floor plan is on
    let n: Vec3 = [-e[2], 0, e[0]];
    const mx = (ax + bx) / 2;
    const mz = (az + bz) / 2;
    if (n[0] * (cx - mx) + n[2] * (cz - mz) < 0) n = [-n[0], 0, -n[2]];
    const z: Vec3 = [e[1] * n[2] - e[2] * n[1], e[2] * n[0] - e[0] * n[2], e[0] * n[1] - e[1] * n[0]]; // e x n: up or down
    const q = quatFromMat([e[0], n[0], z[0], e[1], n[1], z[1], e[2], n[2], z[2]]);
    const h = room.ceilY - room.floorY;
    return { orientation: 'vertical' as const, ...(o.labels ? { label: 'wall' } : {}), pose: { p: [mx, (room.floorY + room.ceilY) / 2, mz] as Vec3, q }, polygon: [[-len / 2, -h / 2], [len / 2, -h / 2], [len / 2, h / 2], [-len / 2, h / 2]] as [number, number][] };
  });
  return [...flat, ...walls];
}

/** The depth picture a depth camera at `pose` (looking down its -Z) would give in `room`. Millimetres along the viewing axis; 0 = nothing hit. */
export function roomDepth(room: FakeRoom, pose: XrPose, lens: Lens, width: number, height: number, rnd: () => number): Uint16Array {
  const out = new Uint16Array(width * height);
  const p = pose.p;
  const o = room.outline;
  const noise = room.noise ?? 0.02;
  for (let row = 0; row < height; row++) {
    for (let col = 0; col < width; col++) {
      const ndcX = (2 * (col + 0.5)) / width - 1;
      const ndcY = 1 - (2 * (row + 0.5)) / height;
      const d = rotate(pose.q, [(ndcX + lens[2]) / lens[0], (ndcY + lens[3]) / lens[1], -1]);
      let t = Infinity;
      for (const y of [room.floorY, room.ceilY]) {
        if (Math.abs(d[1]) < 1e-9) continue;
        const k = (y - p[1]) / d[1];
        if (k > 0 && k < t && insidePolygon(p[0] + d[0] * k, p[2] + d[2] * k, o)) t = k;
      }
      for (let i = 0; i < o.length; i++) {
        const [ax, az] = o[i];
        const [bx, bz] = o[(i + 1) % o.length];
        const ex = bx - ax;
        const ez = bz - az;
        const den = d[0] * ez - d[2] * ex;
        if (Math.abs(den) < 1e-9) continue;
        const k = ((ax - p[0]) * ez - (az - p[2]) * ex) / den;
        const s = ((ax - p[0]) * d[2] - (az - p[2]) * d[0]) / den;
        const y = p[1] + d[1] * k;
        if (k > 0 && k < t && s >= 0 && s <= 1 && y >= room.floorY && y <= room.ceilY) t = k;
      }
      if (t < 20) out[row * width + col] = Math.max(1, Math.round((t + (rnd() + rnd() + rnd() + rnd() - 2) * 1.7 * noise) * 1000));
    }
  }
  return out;
}

export interface FakeAnchor extends XrAnchorLike {
  pose: XrPose;
  deleted: boolean;
  /** False = the device lost it for now: it is left out of `trackedAnchors`. */
  tracked: boolean;
}

export interface FakeSessionOptions {
  /** Features the "browser" grants. Default: the four of the usual AR view plus light estimation. */
  features?: string[];
  /** Report the granted features through `enabledFeatures` (newer Chrome) or not at all (older). */
  reportFeatures?: boolean;
  lens?: Lens;
  width?: number;
  height?: number;
  /** The depth picture the "device" gives when `depth-sensing` is granted (default 8 x 6, a flat 1.2 m, 16-bit values in millimetres). */
  depth?: { width: number; height: number; metres: number };
  /** A room to look at (see `FakeRoom`): depth and planes then follow it. */
  room?: FakeRoom;
  /** What the layer hands out as its framebuffer (default: a marker object; the desktop self-check passes a real WebGL one). */
  framebuffer?: unknown;
}

export class FakeXrSession implements XrSessionLike {
  enabledFeatures?: string[];
  domOverlayState: { type: string } | null = null;
  visibilityState = 'visible';
  depthUsage?: string;
  depthDataFormat?: string;
  /** Where the phone is. null = the room is lost (no viewer pose). */
  viewer: XrPose | null = { p: [0, 1.4, 0], q: [0, 0, 0, 1] };
  /** The device only knows how it is turned. */
  emulatedPosition = false;
  lens: Lens;
  /** The surface in the middle of the screen, or null. */
  hit: XrPose | null = null;
  /** Size of the camera picture offered through camera access, or null. */
  camera: { width: number; height: number } | null = null;
  /** A room the depth picture is measured in (null = the flat default below). */
  room: FakeRoom | null = null;
  /** Size of the depth picture made from `room`. */
  roomDepthSize = { width: 24, height: 42 };
  /** The planes handed out as `detectedPlanes` when `plane-detection` was granted. */
  planes: FakePlane[] = [];
  private planeObjs = new Map<FakePlane, XrPlaneLike>();
  private noise = (() => {
    let a = 12345;
    return () => {
      a = (a * 1664525 + 1013904223) >>> 0;
      return a / 4294967296;
    };
  })();
  /** The depth picture handed out with `depth-sensing`, or null for none this frame. */
  depth: { width: number; height: number; metres: number } | null = { width: 8, height: 6, metres: 1.2 };
  /**
   * The estimate the "device" hands out when `light-estimation` is granted (null = it has none yet). Direction points TOWARD the light, in
   * the AR reference space; `sh` = the 27 spherical harmonics numbers (default: a uniform sky of `ambient`).
   */
  light: { direction: [number, number, number]; intensity: [number, number, number]; ambient?: number; sh?: number[] } | null = { direction: [0, 1, 0], intensity: [1, 1, 1], ambient: 0.3 };
  /** How many times the page read the depth picture. */
  depthReads = 0;
  /** Light probes handed out, and estimates read. */
  probes = 0;
  lightReads = 0;
  readonly anchors: FakeAnchor[] = [];
  /** Make the next anchor requests fail (a device that grants anchors and then cannot make one). */
  failAnchors = false;
  /** Throw from `getViewerPose` (to test the loop's handling of a frame that goes wrong). */
  throwInFrame: Error | null = null;
  ended = false;
  baseLayer: unknown = null;
  readonly granted: string[];
  readonly layer: XrLayerLike;
  time = 0;
  frames = 0;
  private callbacks = new Map<number, XrFrameCallback>();
  private nextHandle = 1;
  private listeners = new Map<string, Set<(ev: unknown) => void>>();

  constructor(o: FakeSessionOptions = {}) {
    this.granted = o.features ?? DEFAULT_FAKE_FEATURES;
    if (o.reportFeatures !== false) this.enabledFeatures = ['viewer', 'local', ...this.granted];
    this.lens = o.lens ?? [1.9, 1.07, 0, 0];
    const width = o.width ?? 1080;
    const height = o.height ?? 1920;
    this.layer = { framebuffer: 'framebuffer' in o ? o.framebuffer : { fake: 'xr-framebuffer' }, framebufferWidth: width, framebufferHeight: height, getViewport: () => ({ x: 0, y: 0, width, height }) };
    if (o.depth) this.depth = o.depth;
    if (o.room) this.room = o.room;
    if (this.granted.includes('depth-sensing')) {
      this.depthUsage = 'cpu-optimized';
      this.depthDataFormat = 'luminance-alpha';
    }
    if (this.granted.includes('dom-overlay')) this.domOverlayState = { type: 'screen' };
    if (!this.granted.includes('hit-test')) this.requestHitTestSource = undefined;
    if (!this.granted.includes('light-estimation')) this.requestLightProbe = undefined as never;
  }

  requestReferenceSpace(type: string): Promise<unknown> {
    return Promise.resolve({ space: type });
  }
  requestAnimationFrame(cb: XrFrameCallback): number {
    const h = this.nextHandle++;
    this.callbacks.set(h, cb);
    return h;
  }
  cancelAnimationFrame(handle: number): void {
    this.callbacks.delete(handle);
  }
  updateRenderState(state: { baseLayer?: unknown }): void {
    this.baseLayer = state.baseLayer ?? null;
  }
  requestHitTestSource?: (options: { space: unknown }) => Promise<{ cancel(): void }> = () => Promise.resolve({ cancel: () => undefined });
  requestLightProbe = (): Promise<XrLightProbeLike> => {
    this.probes++;
    return Promise.resolve({ probeSpace: 'probe' });
  };
  addEventListener(type: string, cb: (ev: unknown) => void): void {
    let set = this.listeners.get(type);
    if (!set) this.listeners.set(type, (set = new Set()));
    set.add(cb);
  }
  removeEventListener(type: string, cb: (ev: unknown) => void): void {
    this.listeners.get(type)?.delete(cb);
  }
  listenerCount(type: string): number {
    return this.listeners.get(type)?.size ?? 0;
  }
  /** Fire a session event (`select`, `visibilitychange`, ...). */
  emit(type: string): void {
    for (const cb of [...(this.listeners.get(type) ?? [])]) cb({ type });
  }
  end(): Promise<void> {
    if (!this.ended) {
      this.ended = true;
      this.callbacks.clear();
      this.emit('end');
    }
    return Promise.resolve();
  }
  /** The system ended the session (the user pressed Back). */
  systemEnd(): void {
    void this.end();
  }

  private makeAnchor(pose: XrPose): Promise<XrAnchorLike> {
    if (this.failAnchors) return Promise.reject(new Error('anchor failed'));
    const a: FakeAnchor = {
      pose,
      deleted: false,
      tracked: true,
      anchorSpace: null,
      delete: () => {
        a.deleted = true;
      },
    };
    a.anchorSpace = { anchor: a };
    this.anchors.push(a);
    return Promise.resolve(a);
  }

  private frameNow(): XrFrameLike {
    const view: XrViewLike | null = this.viewer ? { transform: transformOf(this.viewer), projectionMatrix: projectionMatrix(this.lens), camera: this.granted.includes('camera-access') ? this.camera : undefined } : null;
    const anchorsOn = this.granted.includes('anchors');
    const hitResult: XrHitTestResultLike | null = this.hit
      ? { getPose: () => ({ transform: transformOf(this.hit!) }), ...(anchorsOn ? { createAnchor: () => this.makeAnchor(this.hit!) } : {}) }
      : null;
    return {
      getViewerPose: () => {
        if (this.throwInFrame) throw this.throwInFrame;
        return view ? { transform: view.transform, views: [view], emulatedPosition: this.emulatedPosition } : null;
      },
      getPose: (space) => {
        const pl = (space as { plane?: FakePlane } | null)?.plane;
        if (pl) return { transform: transformOf(pl.pose) };
        const a = (space as { anchor?: FakeAnchor } | null)?.anchor;
        if (!a) return null;
        if (a.deleted) throw new Error('InvalidStateError: the anchor was deleted');
        return { transform: transformOf(a.pose) };
      },
      getHitTestResults: () => (hitResult ? [hitResult] : []),
      ...(this.granted.includes('light-estimation')
        ? {
            getLightEstimate: (): XrLightEstimateLike | null => {
              this.lightReads++;
              const l = this.light;
              if (!l) return null;
              const amb = l.ambient ?? 0.3;
              // a uniform sky of brightness `amb`: its first coefficient is amb / 0.282 / pi so that the reader gets `amb` back
              const sh = l.sh ?? [amb / (Math.PI * 0.282095), amb / (Math.PI * 0.282095), amb / (Math.PI * 0.282095), ...new Array(24).fill(0)];
              return {
                primaryLightDirection: { x: l.direction[0], y: l.direction[1], z: l.direction[2] },
                primaryLightIntensity: { x: l.intensity[0], y: l.intensity[1], z: l.intensity[2] },
                sphericalHarmonicsCoefficients: Float32Array.from(sh),
              };
            },
          }
        : {}),
      ...(this.granted.includes('depth-sensing')
        ? {
            getDepthInformation: (): XrCpuDepthLike | null => {
              this.depthReads++;
              if (this.room && this.viewer) {
                const { width, height } = this.roomDepthSize;
                const data = roomDepth(this.room, this.viewer, this.lens, width, height, this.noise);
                return { width, height, data: data.buffer as ArrayBuffer, rawValueToMeters: 0.001, normDepthBufferFromNormView: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };
              }
              const d = this.depth;
              if (!d) return null;
              const data = new Uint16Array(d.width * d.height).fill(Math.round(d.metres * 1000));
              return { width: d.width, height: d.height, data: data.buffer, rawValueToMeters: 0.001, normDepthBufferFromNormView: { matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] } };
            },
          }
        : {}),
      ...(this.granted.includes('plane-detection')
        ? {
            detectedPlanes: this.planes.map((pl): XrPlaneLike => {
              let o = this.planeObjs.get(pl);
              if (!o) {
                o = { orientation: pl.orientation, planeSpace: { plane: pl }, polygon: pl.polygon.map(([x, z]) => ({ x, y: 0, z })), ...(pl.label ? { semanticLabel: pl.label } : {}) };
                this.planeObjs.set(pl, o);
              }
              return o;
            }),
          }
        : {}),
      ...(anchorsOn
        ? {
            trackedAnchors: { has: (x: XrAnchorLike) => this.anchors.includes(x as FakeAnchor) && (x as FakeAnchor).tracked && !(x as FakeAnchor).deleted },
            createAnchor: (pose: unknown) => this.makeAnchor(pose as XrPose),
          }
        : {}),
    };
  }

  /** Run one camera frame: every callback asked for since the last one. Returns how many ran. */
  step(ms = 33): number {
    if (this.ended) return 0;
    this.time += ms;
    this.frames++;
    const run = [...this.callbacks.values()];
    this.callbacks.clear();
    const frame = this.frameNow();
    for (const cb of run) cb(this.time, frame);
    return run.length;
  }
}

/** `new XRRigidTransform(...)` for the fake: the pose itself. */
export const fakeTransform = (p: Vec3, q: Quat): unknown => ({ p, q });

export class FakeXrSystem implements XrSystemLike {
  supported = true;
  /** Make `requestSession` fail with this (a DOMException-like object with a `name`). */
  failWith: unknown = null;
  /** Make `isSessionSupported` throw. */
  throwOnAsk = false;
  session: FakeXrSession | null = null;
  lastInit: XrSessionInit | null = null;
  asked = 0;
  /** Called with every session made (to set where the phone is before its first frame). */
  onSession: ((s: FakeXrSession) => void) | null = null;
  constructor(private options: FakeSessionOptions = {}) {}
  isSessionSupported(mode: string): Promise<boolean> {
    this.asked++;
    if (this.throwOnAsk) return Promise.reject(new Error('blocked'));
    return Promise.resolve(this.supported && mode === 'immersive-ar');
  }
  requestSession(_mode: string, init?: XrSessionInit): Promise<XrSessionLike> {
    this.lastInit = init ?? null;
    if (this.failWith) return Promise.reject(this.failWith);
    // the browser grants what was asked for AND what it has
    const wanted = init?.optionalFeatures ?? [];
    const has = this.options.features ?? DEFAULT_FAKE_FEATURES;
    this.session = new FakeXrSession({ ...this.options, features: has.filter((f) => wanted.includes(f) && (f !== 'dom-overlay' || !!init?.domOverlay)) });
    this.onSession?.(this.session);
    return Promise.resolve(this.session);
  }
}

/** A stand-in for the painter's WebGL canvas holding the camera picture of one frame (the browser copies it into a texture). */
export interface FakeCameraCanvas {
  width: number;
  height: number;
  /** Which frame it was drawn for. */
  frame: number;
}
export const fakeCameraCanvas = (width: number, height: number, frame = 0): FakeCameraCanvas => ({ width, height, frame });

/** The GPU side of the camera feed, counting what it was asked to do. Textures are plain objects. */
export class FakeFeedGpu {
  textures: { width: number; height: number; released: boolean }[] = [];
  copies: { width: number; height: number; source: unknown }[] = [];
  acquire(width: number, height: number): GPUTexture {
    const t = { width, height, released: false };
    this.textures.push(t);
    return t as unknown as GPUTexture;
  }
  retain(): void {}
  release(tex: GPUTexture): void {
    (tex as unknown as { released: boolean }).released = true;
  }
  device = {
    queue: {
      copyExternalImageToTexture: (src: { source: unknown }, _dst: unknown, size: number[]) => {
        this.copies.push({ width: size[0], height: size[1], source: src.source });
      },
    } as unknown as GPUQueue,
  };
  /** Textures that were made and not given back. */
  get live(): number {
    return this.textures.filter((t) => !t.released).length;
  }
}
