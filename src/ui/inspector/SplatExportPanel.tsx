import { useEffect, useRef, useState } from 'react';
import type { NodeInstance } from '../../engine/types';
import type { SplatFileType } from '../../engine/lib/splat-export';
import { SelectField } from '../components/fields';
import { formatBytes } from '../lib/bake';
import { useApp, useEd } from '../store/context';
import { saveSplatFile, splatExportBlocker, type ExportProgress } from '../store/splatExport';
import { useSelector } from '../store/createStore';
import { processStore } from '../store/processes';

const KEY = 'rsmps.splatExport';

function remembered(): { type: SplatFileType; apply: boolean } {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as { type?: string; apply?: boolean };
    return { type: v.type === 'splat' ? 'splat' : 'ply', apply: v.apply !== false };
  } catch {
    return { type: 'ply', apply: true };
  }
}
function remember(v: { type: SplatFileType; apply: boolean }): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(v));
  } catch {
    // private window or blocked storage: the choice only lasts until the page closes
  }
}

export const SPLAT_TYPE_HELP: Record<SplatFileType, string> = {
  ply: 'Opens in most splat apps (SuperSplat, Postshot, Blender add-ons).',
  splat: 'A smaller file, made for web splat viewers. No view-dependent shine.',
};

const WHAT: Record<string, string> = {
  'splat-3d': 'Save this splat as a file for other splat apps.',
  'splat-train': 'Save the trained splats as a file for other splat apps.',
  'image-to-splats': 'Save the splats this picture and its depth make, as a file for other splat apps.',
};

/** Inspector section of the splat nodes: save the splats as a .ply or .splat file. */
export function SplatExportPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  useEd((s) => s.graph); // the reason below follows the document
  useSelector(processStore, (s) => s.jobs); // Reconstruct finishing makes the button available
  const [opts, setOpts] = useState(remembered);
  const [busy, setBusy] = useState<ExportProgress | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const abort = useRef<AbortController | null>(null);
  // the save goes on if the inspector shows something else meanwhile (a toast reports the result); only the panel's own state stops updating
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  const isPicture = node.type === 'image-to-splats';
  const blocked = splatExportBlocker(app, node);
  const change = (patch: Partial<typeof opts>) => {
    const next = { ...opts, ...patch };
    setOpts(next);
    remember(next);
  };
  const save = async () => {
    const ac = new AbortController();
    abort.current = ac;
    setDone(null);
    setBusy({ fraction: 0, note: 'Starting' });
    const f = await saveSplatFile(app, node, { type: opts.type, apply: isPicture ? true : opts.apply }, (p) => mounted.current && setBusy(p), ac.signal);
    abort.current = null;
    if (!mounted.current) return;
    setBusy(null);
    if (f) setDone(`Saved ${f.count.toLocaleString('en-US')} splats, ${formatBytes(f.bytes)}${f.notes.length ? `. ${f.notes.join(' ')}` : ''}`);
  };
  return (
    <div className="rs-insp__sec" data-splat-export>
      <div className="rs-caps">Save splat file</div>
      <p className="rs-insp__hint">{WHAT[node.type]}</p>
      <div className="rs-insp__row">
        <label className="rs-insp__label"><span className="rs-insp__lt">File type</span></label>
        <div className="rs-insp__ctl">
          <SelectField
            large
            value={opts.type}
            options={[
              { value: 'ply', label: '.ply' },
              { value: 'splat', label: '.splat' },
            ]}
            onChange={(v) => change({ type: v === 'splat' ? 'splat' : 'ply' })}
            label="File type"
          />
        </div>
      </div>
      <p className="rs-insp__hint">{SPLAT_TYPE_HELP[opts.type]}</p>
      {!isPicture && (
        <>
          <div className="rs-insp__row">
            <label className="rs-insp__label"><span className="rs-insp__lt">Apply my changes</span></label>
            <div className="rs-insp__ctl">
              <label>
                <input type="checkbox" role="switch" checked={opts.apply} onChange={(e) => change({ apply: e.target.checked })} aria-label="Apply my changes" /> {opts.apply ? 'On' : 'Off'}
              </label>
            </div>
          </div>
          <p className="rs-insp__hint">
            {opts.apply
              ? 'The file matches what you see here: placement, crop, size, color and the faint splats this node hides. Spin and Max splats are not saved. To load it back where it was, turn Fit to view off on the node that loads it.'
              : 'The splats exactly as they were loaded, without this node\u2019s settings.'}
          </p>
        </>
      )}
      <div className="rs-insp__actions">
        {busy ? (
          <button className="rs-btn" onClick={() => abort.current?.abort()}>
            Cancel {Math.round(busy.fraction * 100)}%
          </button>
        ) : (
          <button className="rs-btn rs-btn--primary" disabled={!!blocked} title={blocked ?? 'Makes the file and downloads it. Nothing leaves this device.'} onClick={() => void save()}>
            Save splat file
          </button>
        )}
      </div>
      {busy && <progress max={1} value={busy.fraction} aria-label="Saving the splat file" style={{ width: '100%' }} />}
      {busy && <p className="rs-insp__hint" role="status">{busy.note} ({Math.round(busy.fraction * 100)}%)</p>}
      {!busy && blocked && <p className="rs-insp__hint" role="status">{blocked}</p>}
      {!busy && !blocked && done && <p className="rs-insp__hint" role="status">{done}</p>}
    </div>
  );
}
