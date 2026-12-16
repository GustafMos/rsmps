import { useEffect, useState, useSyncExternalStore } from 'react';
import type { CameraValue, ImageValue, MeshWarp3dHandles } from '../../engine/types';
import { sdfViewFallback } from '../lib/sdf-view';
import { useApp, useEd } from '../store/context';
import { orbitStore } from './orbitStore';
import { orbitScope, withWorkCamera } from './orbitView';

export interface Warp3dRead {
  handles: MeshWarp3dHandles;
  /** The work camera the picture was drawn through (null when Orbit view was off or does not reach this node). */
  orbit: CameraValue | null;
}

/**
 * What a Mesh Warp 3D knows for its editor: the cage in use, the rest cage and the camera the picture is drawn with (the node's hidden
 * Handles output, evaluated on the side). While Orbit view is on, the graph read is the same copy the viewer shows (the work camera in front of
 * the camera input), so the camera is the one on screen. Read again after every change; null while there is no picture or model wired.
 */
export function useMeshWarp3dHandles(nodeId: string): Warp3dRead | null {
  const { io, ed } = useApp();
  const graph = useEd((s) => s.graph);
  const viewed = useEd((s) => s.viewedNodeId);
  const path = useEd((s) => s.path);
  const selection = useEd((s) => s.selection);
  const orbit = useSyncExternalStore(orbitStore.subscribe, orbitStore.get);
  const animated = useEd((s) => s.level.edges.some((e) => e.to.node === nodeId && e.to.port === 'camera'));
  const seconds = useSyncExternalStore(
    (fn) => (animated ? io.player.subscribe(fn) : () => {}),
    () => (animated ? Math.round(io.player.getState().seconds * 10) : 0),
  );
  const [read, setRead] = useState<Warp3dRead | null>(null);
  useEffect(() => {
    let dead = false;
    const t = window.setTimeout(() => {
      const shown = sdfViewFallback(graph, viewed, io.registry) ?? viewed;
      const through = orbit.on ? withWorkCamera(graph, shown, orbit.cam, io.registry, [], orbitScope(graph, path, selection, io.registry)) : graph;
      io.evaluate(through, ed.fullId(nodeId), { port: 'handles', seconds: io.player.getState().seconds, item: ed.state.item, proxy: 1 })
        .then((v) => {
          if (dead) return;
          const h = (v as ImageValue | null)?.warp3d;
          setRead(h ? { handles: h, orbit: orbit.on && through !== graph ? orbit.cam : null } : null);
        })
        .catch(() => { if (!dead) setRead(null); });
    }, 40);
    return () => { dead = true; window.clearTimeout(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [graph, io, ed, nodeId, viewed, path, selection, orbit.on, orbit.cam, seconds]);
  return read;
}
