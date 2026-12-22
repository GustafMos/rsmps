import type { NodeInstance } from '../../engine/types';
import type { ProcessStatus } from '../../engine/process';
import type { ProcessJob } from '../../io/api';
import { canPutPictureOn } from '../../engine/lib/planar-setup';
import { planeFacts } from '../../engine/lib/planar-plane';
import { frameGraph } from '../graph/gestures';
import { isActiveJob } from '../lib/process';
import { useApp, useEd } from '../store/context';
import { ProcessPanel } from './ProcessPanel';

/** The sentence above the buttons. Pure (tested): says plainly what the node shows in each state. */
export function planarStateText(state: string, job: Pick<ProcessJob, 'state' | 'error'> | null, hasResult = false): string | null {
  if (job && isActiveJob(job as ProcessJob)) return null; // progress: the generic sentences
  if (job?.state === 'failed') return `Tracking failed: ${(job.error ?? 'unknown error').replace(/[.\s]+$/, '')}. ${hasResult ? 'The last track is still used.' : 'Nothing was stored.'}`;
  if (state === 'none') return 'Not tracked yet. Drag the four corners onto a flat surface, then press Track.';
  if (state === 'missing') return 'The stored track is gone (cleared storage, or another computer). Press Track to make it again.';
  if (state === 'stale') return 'The video or the corners changed since it was tracked. The old track is still used: press Track again to update it.';
  if (state === 'done') return 'Tracked. The outline on the picture follows the surface.';
  return null;
}

/** Planar Track's inspector section: the process panel (Track / Track again / Cancel / Clear) and, once tracked, the next step. */
export function PlanarTrackPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  const { ed, io } = app;
  const fullId = useEd((s) => (s.path.length ? [...s.path, node.id].join('/') : node.id));
  const level = useEd((s) => s.level);
  const graph = useEd((s) => s.graph);
  const tracked = !!io.processes.status(graph, fullId)?.result;
  const next = tracked && canPutPictureOn(ed.registry, level, node);
  return (
    <ProcessPanel
      node={node}
      runLabel="Track"
      rerunLabel="Track again"
      quiet={next}
      stateText={(status: ProcessStatus | null, job) => planarStateText(status?.state ?? 'none', job, !!status?.result)}
      facts={(st) => planeFacts(st.result?.meta ?? {})}
      extra={
        next ? (
          <div className="rs-insp__actions">
            <button className="rs-btn rs-btn--primary" data-put-picture title="Adds a test picture that sticks to the surface, wired for you." onClick={() => { if (ed.putPictureOnSurface(node.id)) frameGraph(app); }}>
              Put a picture on it
            </button>
            <button className="rs-btn" data-paint-person-out title="For a person passing in front of the surface: adds Person Mask and Paint Out, wired for you." onClick={() => { if (ed.paintPersonOut(node.id)) frameGraph(app); }}>
              Paint a person out
            </button>
          </div>
        ) : null
      }
      hint="Reads every frame once at a small size: no model, no network. It needs detail inside the quad (print, edges, texture); frames it is unsure about are counted, and a lost frame keeps the last good shape."
    />
  );
}
