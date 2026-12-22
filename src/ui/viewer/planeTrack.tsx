import { useEffect, useState, useSyncExternalStore, type RefObject } from 'react';
import { planeCornersAt, planeFrame, planeQuad } from '../../engine/lib/planar-plane';
import type { Pt } from '../../engine/lib/warp';
import { useApp, useEd } from '../store/context';
import { InDock } from './toolDock';

export interface PlaneView {
  /** The frame the corners were placed on. */
  refFrame: number;
  /** Tracked, and another frame is shown: no handles here. */
  away: boolean;
  /** The tracked quad of the frame shown (null while the stored track is read). */
  corners: Pt[] | null;
  goBack(): void;
}

/** What the handles of a Planar Track need to know about its stored track; null for other nodes. */
export function usePlaneTrack(nodeId: string, active: boolean): PlaneView | null {
  const { io } = useApp();
  const graph = useEd((s) => s.graph);
  const fullId = useEd((s) => (s.path.length ? [...s.path, nodeId].join('/') : nodeId));
  const params = useEd((s) => s.level.nodes.find((n) => n.id === nodeId)?.params);
  const frame = useSyncExternalStore(
    (fn) => (active ? io.player.subscribe(fn) : () => {}),
    () => (active ? io.player.getState().frame : 0),
  );
  const result = active ? (io.processes.status(graph, fullId)?.result ?? null) : null;
  const id = result?.items.h?.id ?? null;
  const [track, setTrack] = useState<{ id: string; h: Float32Array } | null>(null);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void io.library.assetBytes?.(id).then((b) => {
      if (live && b) setTrack({ id, h: new Float32Array(b.slice(0)) });
    });
    return () => {
      live = false;
    };
  }, [io, id]);
  if (!active) return null;
  const refFrame = Math.round(Number(params?.refFrame) || 0);
  const h = track && track.id === id && track.h.length >= 9 ? track.h : null;
  const corners = result && h ? planeCornersAt(h, planeFrame(frame, h.length / 9, graph.project.loop), planeQuad(result.meta.corners)) : null;
  return { refFrame, away: !!result && frame !== refFrame, corners, goBack: () => io.player.seek(refFrame / Math.max(1, graph.project.fps)) };
}

/** The tracked outline on another frame than the one the corners were placed on, with the way back. */
export function PlaneOutline({ root, rect, plane }: { root: RefObject<HTMLDivElement | null>; rect: { l: number; t: number; w: number; h: number; bw: number; bh: number }; plane: PlaneView }) {
  const d = plane.corners ? `${plane.corners.map((p, i) => `${i ? 'L' : 'M'}${(rect.l + p[0] * rect.w).toFixed(1)} ${(rect.t + p[1] * rect.h).toFixed(1)}`).join('')}Z` : '';
  return (
    <div ref={root} className="rs-giz rs-warp" data-kind="planar-track" data-away="1">
      <svg className="rs-giz__svg" width={rect.bw} height={rect.bh} viewBox={`0 0 ${rect.bw} ${rect.bh}`}>
        <path className="rs-giz__line rs-giz__line--under" d={d} pointerEvents="none" />
        <path className="rs-giz__line" d={d} pointerEvents="none" />
      </svg>
      <InDock>
        <div className="rs-b2d__chips" data-nodrag onPointerDown={(e) => e.stopPropagation()}>
          <div className="rs-giz__bar rs-viewer__chip">
            <span className="rs-giz__note" role="status">Corners are on frame {plane.refFrame + 1}</span>
            <button className="rs-btn rs-btn--ghost" data-testid="plane-goto" onClick={plane.goBack}>Go there</button>
          </div>
        </div>
      </InDock>
    </div>
  );
}
