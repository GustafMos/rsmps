import { useEffect, useSyncExternalStore } from 'react';
import { neuralClothEnabled } from '../../engine/lib/cloth/neural/flag';
import { NEDO_MODEL } from '../../engine/lib/cloth/neural/weights-bridge';
import { modelEntry } from '../../io/model-catalogue';
import { modelStore } from '../../io/models';
import type { NodeInstance } from '../../engine/types';

/** The cloth nodes that have a Solver setting. */
export const CLOTH_SOLVER_NODES: readonly string[] = ['flag', 'cloth', 'cape'];

/** Is the Download section offered? Solver is Neural (the model's presence is judged by the panel). Pure. */
export const showsClothSolverDownload = (node: Pick<NodeInstance, 'type' | 'params'>): boolean => neuralClothEnabled() && CLOTH_SOLVER_NODES.includes(node.type) && node.params.solver === 'neural';

/**
 * Inspector section of Flag, Cape and Cloth under the Solver setting: when Neural is chosen and its model is not on this device, ONE button
 * downloads it (0.5 MB, once). Until then the node shows XPBD cloth and says so. Nothing is downloaded before the button is pressed; after
 * the download the node starts over with Neural by itself (it asks again after a short rest). Once the model is here the section is gone.
 */
export function ClothSolverPanel({ node }: { node: NodeInstance }) {
  const store = modelStore();
  useSyncExternalStore((fn) => store.subscribe(fn), () => store.version);
  useEffect(() => {
    void store.refresh(NEDO_MODEL.id);
  }, [store]);
  if (!showsClothSolverDownload(node)) return null;
  const s = store.status(NEDO_MODEL.id);
  if (s.state === 'ready') return null;
  const m = modelEntry(NEDO_MODEL.id)!;
  const busy = s.state === 'downloading';
  return (
    <div className="rs-insp__sec" data-cloth-solver-download>
      <div className="rs-caps">Neural solver</div>
      {busy && (
        <div className="rs-dlg__progress" role="status">
          <div className="rs-dlg__bar"><div style={{ width: `${Math.min(100, (s.received / Math.max(1, s.total)) * 100)}%` }} /></div>
        </div>
      )}
      {s.state === 'failed' && <p className="rs-addon__err" role="alert">{s.error}</p>}
      <div className="rs-insp__actions">
        {busy ? (
          <button className="rs-btn" data-cloth-solver-cancel onClick={() => store.cancel(NEDO_MODEL.id)}>Cancel</button>
        ) : (
          <button className="rs-btn rs-btn--primary" data-cloth-solver-download-button onClick={() => void store.download(NEDO_MODEL.id)}>
            {s.state === 'failed' ? 'Try again' : `Download Neural solver (${m.sizeLabel})`}
          </button>
        )}
      </div>
      <p className="rs-insp__hint">
        {busy ? 'Downloading… the cloth keeps moving with XPBD meanwhile.' : `${m.sizeLabel}, ${m.license.name}, from ${m.host}. Kept on this device. Until then this cloth moves with XPBD. Neural cloth can still pass through itself for now.`}
      </p>
    </div>
  );
}
