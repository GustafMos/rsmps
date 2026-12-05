import { useEffect, useRef, useState } from 'react';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { formatBytes } from '../lib/bake';
import { useApp, useEd } from '../store/context';
import { exportPlanOf, saveTerrainFiles, terrainExportBlocker, type ExportProgress } from '../store/terrainExport';

/** Export Terrain's inspector section: what will be saved, the Save files button, progress with Cancel, and the plain warnings. */
export function ExportTerrainPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  useEd((s) => s.graph); // the text below follows the document
  const [busy, setBusy] = useState<ExportProgress | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const blocked = terrainExportBlocker(app, node);
  const plan = exportPlanOf(app, node);
  const save = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setDone(null);
    setBusy({ fraction: 0, note: 'Starting' });
    const f = await saveTerrainFiles(app, node, (p) => mounted.current && setBusy(p), ac.signal);
    abort.current = null;
    if (!mounted.current) return;
    setBusy(null);
    if (f) setDone(`Saved ${f.fileName}: ${f.files} files, ${formatBytes(f.bytes)}.`);
  };
  return (
    <div className="rs-insp__sec" data-terrain-export>
      <div className="rs-caps">Save the land as files</div>
      <p className="rs-insp__hint" role="status">
        {plan.summary}.{plan.tileCount > 1 ? ` One file per tile, ${plan.tileCount} tiles.` : ''} Press Save files: you get one .zip with the files and a readme.txt that lists the numbers to type into the other program.
      </p>
      <div className="rs-insp__actions">
        {busy ? (
          <button className="rs-btn" onClick={() => abort.current?.abort()}>
            Cancel {Math.round(busy.fraction * 100)}%
          </button>
        ) : (
          <button className="rs-btn rs-btn--primary" disabled={!!blocked} title={blocked ?? 'Makes the files and downloads them as one .zip. Nothing leaves this device.'} onClick={() => void save()}>
            <Icon name="save" /> Save files
          </button>
        )}
      </div>
      {busy && <progress max={1} value={busy.fraction} aria-label="Saving the files" style={{ width: '100%' }} />}
      {busy && <p className="rs-insp__hint" role="status">{busy.note} ({Math.round(busy.fraction * 100)}%)</p>}
      {!busy && blocked && <p className="rs-insp__hint" role="status">{blocked}</p>}
      {!busy && !blocked && done && <p className="rs-insp__hint" role="status">{done}</p>}
      {plan.warnings.map((w) => (
        <p key={w} className="rs-insp__hint" role="note">{w}</p>
      ))}
      <p className="rs-insp__hint">Tip: a few tiles at 2K is quick. Big sizes and many tiles take minutes, and you can cancel.</p>
    </div>
  );
}
