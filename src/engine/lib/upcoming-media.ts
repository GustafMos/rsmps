/**
 * Which video frames a Media Timeline is about to need: every moment a clip starts to show, so the player can have its first frame ready
 * before the cut. Pure. A guess: nodes between Media In and the timeline that change time are ignored (a wrong guess costs one decoded frame).
 */
import { upstream, wiresInto } from '../graph';
import type { GraphDoc } from '../types';
import { MEDIA_TIMELINE_ID, normalizeEdit, outgoingOf } from './media-edit';
import { clipSourceTime, type ClipInfo } from './media-time';

export interface UpcomingMedia {
  /** Project seconds at which the clip starts to show. */
  at: number;
  asset: string;
  /** Seconds into the file it shows then. */
  seconds: number;
  fullRes: boolean;
}

/**
 * The starts of every video clip of the timelines that feed one of `ids`. `clip` gives the length and frame rate of a video asset (null for
 * anything that is not a video); `item` is the batch item, picking the file the way Media In does.
 */
export function upcomingMedia(graph: GraphDoc, ids: readonly string[], item: number, clip: (asset: string) => ClipInfo | null): UpcomingMedia[] {
  const shown = new Set<string>();
  for (const id of ids) for (const n of upstream(graph, id)) shown.add(n);
  const byId = new Map(graph.nodes.map((n) => [n.id, n]));
  const out: UpcomingMedia[] = [];
  for (const node of graph.nodes) {
    if (node.type !== MEDIA_TIMELINE_ID || !shown.has(node.id)) continue;
    const edit = normalizeEdit(node.params.edit);
    const wires = wiresInto(graph, node.id, 'clips');
    const custom = wiresInto(graph, node.id, 'transitions');
    for (const c of edit.clips) {
      const wire = wires[c.source];
      if (c.kind !== 'video' || c.mute || !wire) continue;
      // a custom transition shows the incoming clip half its length before the cut
      const tr = (edit.transitions ?? []).find((t) => t.at === c.id && custom[t.source]);
      const early = tr && outgoingOf(edit, c) ? tr.duration / 2 : 0;
      for (const id of upstream(graph, wire.from.node)) {
        const media = byId.get(id);
        if (media?.type !== 'media-in') continue;
        const p = media.params;
        const assets = Array.isArray(p.assets) ? (p.assets as string[]) : [];
        const asset = assets[item % Math.max(1, assets.length)];
        const info = asset ? clip(asset) : null;
        if (!info) continue;
        const params = {
          trim: Array.isArray(p.trim) ? (p.trim as number[]) : [0, 1],
          fps: typeof p.fps === 'number' ? p.fps : 0,
          offset: typeof p.offset === 'number' ? p.offset : 0,
          loopVideo: p.loopVideo !== false,
        };
        out.push({ at: Math.max(0, c.start - early), asset, seconds: clipSourceTime(info, params, Math.max(0, c.in - early)), fullRes: p.fullRes === true });
      }
    }
  }
  return out;
}
