/**
 * Picture to sound plumbing (pure). The mirror of signals.ts: `Host.signal` carries numbers from the sound to the picture, here
 * `Host.publishPath` carries a drawing from the picture to the sound (Outlines to Sound).
 *  - live: the latest drawing goes straight to the audio engine;
 *  - export: one drawing per video frame is remembered, and the sound is rendered from them afterwards (`lookup`), so the same
 *    graph always gives the same file.
 */
import type { Registry } from '../engine/define';
import type { OutlinePathData } from '../engine/audio/types';
import type { GraphDoc } from '../engine/types';

/**
 * Nodes the host must evaluate itself for every frame because only the sound side wants what they make (`NodeDef.pictureTap`):
 * not bypassed, with a wire into one of their inputs and a wire out of one of their outputs. Top-level nodes only.
 */
export function pictureTapIds(graph: GraphDoc, registry: Registry): string[] {
  const ids: string[] = [];
  for (const n of graph.nodes) {
    if (n.bypass || !registry.get(n.type)?.pictureTap) continue;
    if (!graph.edges.some((e) => e.to.node === n.id) || !graph.edges.some((e) => e.from.node === n.id)) continue;
    ids.push(n.id);
  }
  return ids;
}

export class PathRouter {
  /** Project fps: turns the `seconds` of a published drawing into a frame index. */
  fps = 24;
  /** Where live drawings go (the audio engine). */
  live: (nodeId: string, path: OutlinePathData | null) => void = () => undefined;
  private latest = new Map<string, OutlinePathData>();
  /** During an export: the drawings of each node, by frame, in the order they were made. */
  private tracks: Map<string, { frames: number[]; paths: OutlinePathData[] }> | null = null;

  get exporting(): boolean {
    return this.tracks !== null;
  }

  /** Called by `Host.publishPath`. */
  publish(nodeId: string, path: OutlinePathData, seconds: number): void {
    if (this.tracks) {
      let t = this.tracks.get(nodeId);
      if (!t) this.tracks.set(nodeId, (t = { frames: [], paths: [] }));
      const frame = Math.max(0, Math.round(seconds * this.fps));
      const n = t.frames.length;
      if (n && t.frames[n - 1] === frame) t.paths[n - 1] = path; // the same frame again: the newest drawing wins
      else if (!n || frame > t.frames[n - 1]) {
        t.frames.push(frame);
        t.paths.push(path);
      }
      return;
    }
    this.latest.set(nodeId, path);
    this.live(nodeId, path);
  }

  /** The newest live drawing of a node (what a new audio engine has to be given), or null. */
  current(nodeId: string): OutlinePathData | null {
    return this.latest.get(nodeId) ?? null;
  }

  /** A node left the graph, or stopped being a tap: its sound falls silent. */
  forget(nodeId: string): void {
    if (this.latest.delete(nodeId)) this.live(nodeId, null);
  }

  /** Start remembering drawings per frame; live ones are not sent to the audio engine until `endExport`. */
  beginExport(fps: number): void {
    this.fps = fps;
    this.tracks = new Map();
  }

  endExport(): void {
    this.tracks = null;
  }

  /** The drawing in force at `frame`: the newest one made at or before it (the first one for earlier frames), or null. */
  lookup(nodeId: string, frame: number): OutlinePathData | null {
    const t = this.tracks?.get(nodeId);
    if (!t || !t.frames.length) return null;
    let lo = 0;
    let hi = t.frames.length - 1;
    if (frame <= t.frames[0]) return t.paths[0];
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1;
      if (t.frames[mid] <= frame) lo = mid;
      else hi = mid - 1;
    }
    return t.paths[lo];
  }
}
