import { depthMapsState } from '../../engine/lib/depth-maps-setup';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { useApp, useAssets, useEd } from '../store/context';
import { useSelector } from '../store/createStore';
import { cancelDepthMaps, depthMapsStore, startDepthMaps, type DepthMapsJob } from '../store/depthMaps';

export function DepthMapsProgress({ job }: { job: Extract<DepthMapsJob, { state: 'running' }> }) {
  const pct = job.of ? Math.round(((job.n - 1) / job.of) * 100) : 0;
  return (
    <>
      <div className="rs-bake__state" role="status">{job.of ? `Making depth maps: ${job.n} of ${job.of}` : 'Getting ready…'}</div>
      <div className="rs-bake__bar" role="progressbar" aria-label="Making depth maps" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
        <span style={{ width: `${pct}%` }} />
      </div>
      {job.name && <p className="rs-insp__hint">{job.name}</p>}
    </>
  );
}

/** The one-step "Make depth maps" of a Media Switcher with pictures, where something can use them. */
export function DepthMapsPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  const level = useEd((s) => s.level);
  const assets = useAssets();
  const job = useSelector(depthMapsStore, (s) => s.job);
  const known = new Map(assets.map((a) => [a.id, a]));
  const state = depthMapsState(level, app.ed.registry, node.id, (id) => known.has(id));
  if (!state || (!state.consumer && !state.target)) return null;
  const video = state.sources.some((id) => known.get(id)?.kind === 'video');
  return (
    <div className="rs-insp__sec rs-bake" data-depth-maps>
      {job?.state === 'running' && job.node === node.id ? (
        <>
          <DepthMapsProgress job={job} />
          <div className="rs-insp__actions">
            <button className="rs-btn" onClick={() => cancelDepthMaps(app)}><Icon name="close" /> Cancel</button>
          </div>
        </>
      ) : state.upToDate ? (
        <p className="rs-insp__hint">Depth maps are up to date.</p>
      ) : (
        <>
          <div className="rs-insp__actions">
            <button className="rs-btn" title="The AI depth model makes a depth map of each picture and wires them in. One undo step." onClick={() => void startDepthMaps(app, node.id)}>
              {state.have.size ? 'Update depth maps' : 'Make depth maps'}
            </button>
          </div>
          {video && <p className="rs-insp__hint">A video gets one still map, of its first frame.</p>}
        </>
      )}
    </div>
  );
}
