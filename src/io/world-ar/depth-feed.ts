/**
 * The phone's depth picture as a GPU texture the node graph can use: what the World AR Camera's Depth output hands out.
 *
 * Same shape as the camera feed (camera-feed.ts): the AR loop reads the depth of each camera frame only while the node asked for it
 * recently, resamples it (lib/ar-depth.ts) and calls `push`. The texture holds METRES along the viewing ray in r, g and b and 1 in
 * alpha where something was measured; the node scales it into scene units. A session that was not granted depth sensing says so
 * (`access` false) and the node gives an empty Depth.
 *
 * UNTESTED ON A REAL AR DEVICE.
 */
import type { Gpu } from '../../engine/gpu/gpu';
import type { ArDepthGrid } from '../../engine/lib/ar-depth';

/** The depth counts as wanted for this long after the node last asked for it (milliseconds). */
export const DEPTH_WANT_MS = 1500;

/** What `Host.arDepthFrame` answers. */
export interface ArDepthState {
  /** An AR session is open. */
  session: boolean;
  /** The session was granted depth sensing. */
  access: boolean;
  /** The newest depth picture, or null (not yet, or none this session). */
  frame: { texture: GPUTexture; width: number; height: number } | null;
}

type DepthGpu = Pick<Gpu, 'acquire' | 'retain' | 'release'> & { device: { queue: Pick<GPUQueue, 'writeTexture'> } };

const f32 = new Float32Array(1);
const u32 = new Uint32Array(f32.buffer);
/** A number as the 16 bits of a half float (what rgba16float stores). */
export function toHalf(value: number): number {
  f32[0] = value;
  const x = u32[0];
  const sign = (x >> 16) & 0x8000;
  const exp = ((x >> 23) & 0xff) - 112;
  let mant = (x >> 12) & 0x7ff;
  if (exp <= 0) {
    if (exp < -10) return sign;
    mant = ((x & 0x7fffff) | 0x800000) >> (1 - exp);
    return sign | ((mant + 0x1000) >> 13);
  }
  if (exp >= 31) return sign | 0x7c00;
  return (sign | (exp << 10) | (mant >> 1)) + (mant & 1);
}

export class ArDepthFeed {
  private on = false;
  private access = false;
  private tex: GPUTexture | null = null;
  private lastAsk = -1e9;
  private frame: ArDepthState['frame'] = null;

  constructor(
    private gpu: DepthGpu,
    private now: () => number = () => performance.now(),
  ) {}

  /** The AR session opened. `access`: the browser granted depth sensing. */
  begin(access: boolean): void {
    this.on = true;
    this.access = access;
    this.lastAsk = -1e9;
    this.free();
  }

  end(): void {
    this.on = false;
    this.access = false;
    this.free();
  }

  /** The node asks for the depth: marks it wanted and answers. */
  ask(): ArDepthState {
    this.lastAsk = this.now();
    return { session: this.on, access: this.access, frame: this.on && this.access ? this.frame : null };
  }

  /** Should the loop read this frame's depth? */
  get wanted(): boolean {
    return this.on && this.access && this.now() - this.lastAsk <= DEPTH_WANT_MS;
  }

  push(grid: ArDepthGrid): boolean {
    if (!this.on || !this.access || !grid.width || !grid.height) return false;
    const { width, height } = grid;
    if (!this.tex || this.tex.width !== width || this.tex.height !== height) {
      this.free();
      this.tex = this.gpu.acquire(width, height, 'rgba16float');
      this.gpu.retain(this.tex);
    }
    const half = new Uint16Array(width * height * 4);
    const one = toHalf(1);
    for (let i = 0; i < width * height; i++) {
      const v = grid.metres[i];
      if (v > 0) {
        const h = toHalf(v);
        half[i * 4] = h;
        half[i * 4 + 1] = h;
        half[i * 4 + 2] = h;
        half[i * 4 + 3] = one;
      }
    }
    this.gpu.device.queue.writeTexture({ texture: this.tex }, half, { bytesPerRow: width * 8, rowsPerImage: height }, [width, height]);
    this.frame = { texture: this.tex, width, height };
    return true;
  }

  private free(): void {
    if (this.tex) this.gpu.release(this.tex);
    this.tex = null;
    this.frame = null;
  }
}
