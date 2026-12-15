/**
 * Raytraced 3D Scene: fail-safe. Raytracing is the one feature that pushes the graphics card hard, and a card that cannot do it
 * must never take the page with it. Two ideas:
 *
 *  - Every piece of raytrace GPU work that can be refused (pipeline, buffers, a group of tiles, the smoothing) runs inside error scopes
 *    (out-of-memory, validation, internal). A GPU error then becomes an ordinary exception HERE instead of an "uncaptured error",
 *    which the app answers by rebuilding the whole device (and a rebuilt device asked to trace again fails the same way).
 *  - The first such failure, or a lost device, switches raytracing off for the session with a plain note; the 3D Scene then keeps
 *    drawing the normal picture. Unticking Raytraced (the node calls `rtUnblock`) lets the user try again.
 *
 * Scopes are per device, not per async call: they are only ever pushed and popped in one synchronous stretch (the work is done
 * synchronously between them), so other code that awaits in between cannot see a half-open scope.
 */

export const RT_NOTE_LOST = 'Raytraced stopped: the graphics card reset. Untick and tick to try again.';

/** A GPU error caught around raytrace work. `lost`: the device went away; `oom`: out of memory. */
export class RtGpuError extends Error {
  constructor(message: string, readonly lost = false, readonly oom = false) {
    super(message);
    this.name = 'RtGpuError';
  }
}

let blockNote: string | null = null;

/** The note to show instead of a raytraced picture, or null when raytracing may run. */
export function rtBlocked(): string | null {
  return blockNote;
}

/** Switch raytracing off for this session (the first reason stays). */
export function rtBlock(note: string): void {
  blockNote ??= note;
}

/** Raytraced was unticked: the next tick tries again. */
export function rtUnblock(): void {
  blockNote = null;
}

/** One short readable reason out of an error or a GPU message. */
export function shortReason(err: unknown): string {
  const text = String((err as { message?: string } | null)?.message ?? err ?? 'unknown');
  const line = text.split('\n').find((l) => l.trim()) ?? 'unknown';
  return line.trim().replace(/\s+/g, ' ').slice(0, 120);
}

export function failNote(err: unknown): string {
  if (err instanceof RtGpuError) {
    if (err.lost) return RT_NOTE_LOST;
    if (err.oom) return 'Raytraced could not start on this graphics card: it ran out of graphics memory. Showing the normal picture.';
  }
  return `Raytraced could not start on this graphics card: ${shortReason(err)}. Showing the normal picture.`;
}

const lostDevices = new WeakSet<object>();
const watched = new WeakSet<object>();

/** Notices a lost device (once per device): raytracing is switched off for the session, so nothing retraces by itself on the new one. */
export function rtWatchLost(dev: GPUDevice): void {
  if (watched.has(dev)) return;
  watched.add(dev);
  const lost = (dev as { lost?: Promise<unknown> }).lost;
  void lost?.then(() => {
    lostDevices.add(dev);
    rtBlock(RT_NOTE_LOST);
  });
}

export function rtDeviceLost(dev: GPUDevice): boolean {
  return lostDevices.has(dev);
}

async function pop(dev: GPUDevice): Promise<GPUError | null> {
  try {
    return await dev.popErrorScope();
  } catch {
    return null; // the device is gone: its loss is reported on its own
  }
}

/**
 * Run `fn` (its GPU work must happen synchronously, before it returns; a promise it returns is awaited AFTER the scopes are closed)
 * inside out-of-memory / validation / internal scopes. Throws RtGpuError when the card reported anything, or when the device is lost.
 */
export async function rtGuard<T>(dev: GPUDevice, fn: () => T | Promise<T>): Promise<T> {
  rtWatchLost(dev);
  if (rtDeviceLost(dev)) throw new RtGpuError('the graphics card was reset', true);
  let value: T | Promise<T> | undefined;
  let thrown: unknown;
  let threw = false;
  dev.pushErrorScope('out-of-memory');
  dev.pushErrorScope('validation');
  dev.pushErrorScope('internal');
  try {
    value = fn();
  } catch (err) {
    threw = true;
    thrown = err;
  }
  const pops = [pop(dev), pop(dev), pop(dev)]; // internal, validation, out-of-memory
  const [internal, validation, oom] = await Promise.all(pops);
  if (rtDeviceLost(dev)) throw new RtGpuError('the graphics card was reset', true);
  const e = validation ?? internal ?? oom;
  if (e) throw new RtGpuError(shortReason(e), false, !validation && !internal && !!oom);
  if (threw) throw thrown;
  return (await value) as T;
}
