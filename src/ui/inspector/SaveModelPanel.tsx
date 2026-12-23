import { useEffect, useRef, useState } from 'react';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { formatBytes } from '../lib/bake';
import { useApp, useEd } from '../store/context';
import { modelSaveBlocker, saveModelFile, type SavedModel } from '../store/modelSave';

/** Notes shown before "and N more". */
const SHOWN = 4;

/** Inspector section of every node with 3D: "Save as .glb", then the file's size and what it does not hold. */
export function SaveModelPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  useEd((s) => s.graph); // the reason below follows the wires
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<SavedModel | null>(null);
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const blocked = modelSaveBlocker(app, node);
  const save = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setDone(null);
    setBusy(true);
    const saved = await saveModelFile(app, node, ac.signal);
    if (!mounted.current) return;
    setBusy(false);
    setDone(saved);
  };
  return (
    <div className="rs-insp__sec" data-model-save>
      <div className="rs-caps">Save as 3D file</div>
      <div className="rs-insp__actions">
        {busy ? (
          <button className="rs-btn" onClick={() => abort.current?.abort()}>
            Cancel saving
          </button>
        ) : (
          <button className="rs-btn rs-btn--primary" disabled={!!blocked} title={blocked ?? 'Makes the file and downloads it. Nothing leaves this device.'} onClick={() => void save()}>
            <Icon name="save" /> Save as .glb
          </button>
        )}
      </div>
      <p className="rs-insp__hint">{blocked ?? 'Shape, part names and materials in one file. Opens in Blender, on web pages and in game engines.'}</p>
      {done && !blocked && (
        <>
          <p className="rs-insp__hint" role="status">
            Saved {done.fileName}: {formatBytes(done.bytes)}.
          </p>
          {done.notes.length > 0 && (
            <ul className="rs-insp__hint rs-insp__notes">
              {done.notes.slice(0, SHOWN).map((n) => (
                <li key={n}>{n}</li>
              ))}
              {done.notes.length > SHOWN && <li>and {done.notes.length - SHOWN} more</li>}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
