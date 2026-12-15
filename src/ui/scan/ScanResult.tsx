import { useEffect, useState } from 'react';
import type { AssetInfo } from '../../engine/types';
import type { ScanManualInput, ScanResult as Result } from '../../io/api';
import { NumberField } from '../components/NumberField';
import { SelectField } from '../components/fields';
import { useApp } from '../store/context';
import { Filmstrip, FramePlayer, HoldField } from './FramePlayer';
import { PageCard } from './PageCard';
import { Row, ScanExport } from './ScanExport';
import { rawCommitOptions, statusLines, type ExportSettings } from './exportOptions';
import { runRawExport } from './rawExport';

const num = (o: Record<string, unknown>, k: string, d: number) => (typeof o[k] === 'number' ? (o[k] as number) : d);

/** State C: the picture on the left (player, filmstrip), the settings on the right (a single column on a phone). */
export function ScanResultView({ result, defaultName, initial, onOptions, onTiming, onResult, onManual, flatten, onFlatten, lightBusy, dockEl }: {
  result: Result;
  defaultName: string;
  initial: Record<string, unknown>;
  onOptions: (o: Record<string, unknown>) => void;
  onTiming: (t: { shootOn: number; holds: (number | null)[] }) => void;
  onResult: (r: Result) => void;
  onManual: (pageIndex: number, input: ScanManualInput) => void;
  flatten: boolean;
  onFlatten: (on: boolean) => void;
  lightBusy: boolean;
  dockEl: HTMLElement | null;
}) {
  const { io, ed } = useApp();
  const r = result.report;
  const total = Math.max(r.totalFrames, result.frames.length);
  const [s, setS] = useState<ExportSettings>(() => ({
    format: (['mp4', 'webm', 'sequence', 'spritesheet'] as const).find((f) => f === initial.format) ?? 'mp4',
    size: initial.size === 'printed' ? 'printed' : 'full',
    loops: num(initial, 'loops', 1),
    drawingOnly: initial.drawingOnly === true,
    threshold: num(initial, 'threshold', 0.12),
    softness: num(initial, 'softness', 0.1),
    name: defaultName,
    fps: num(initial, 'fps', r.fps || 12),
    shootOn: num(initial, 'shootOn', 1),
    holds: Array.isArray(initial.holds) ? (initial.holds as (number | null)[]) : [],
    missing: (initial.missing as ExportSettings['missing']) ?? 'repeat',
  }));
  const set = (p: Partial<ExportSettings>) => setS((o) => ({ ...o, ...p }));
  useEffect(() => set({ name: defaultName }), [defaultName]);
  useEffect(() => onTiming({ shootOn: s.shootOn, holds: s.holds }), [s.shootOn, s.holds, onTiming]);
  useEffect(() => {
    const { name: _name, ...keep } = s;
    void _name;
    onOptions(keep);
  }, [s, onOptions]);
  const setHold = (i: number, v: number | null) => setS((o) => { const h = o.holds.slice(); while (h.length <= i) h.push(null); h[i] = v; return { ...o, holds: h }; });

  const [sel, setSel] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<AssetInfo | null>(null);
  const layers = r.layerCount ?? 1;
  const none = r.recoveredFrames === 0;

  const exportNow = async () => {
    setExporting(true);
    try {
      await runRawExport(io, ed, result, s, setDone);
    } finally {
      setExporting(false);
    }
  };
  const addToLibrary = async () => {
    setBusy(true);
    try {
      // the library keeps PNG frames, so "drawing only" can apply whatever format is chosen for files
      const asset = await io.scan.commit(result, rawCommitOptions({ ...s, format: 'sequence' }, r));
      setDone(asset);
      ed.toast(`Added "${asset.name}" to the media library`, 'ok');
    } catch (err) {
      ed.toast(`Could not add to the library: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="rs-sc__result">
      <div className="rs-sc__hero">
        <FramePlayer result={result} total={total} fps={s.fps} sel={sel} onSel={setSel} />
        <Filmstrip result={result} total={total} sel={sel} onSel={setSel} />
        <HoldField index={Math.min(sel, Math.max(0, total - 1))} missing={!result.frameUrls[sel]} shootOn={s.shootOn} value={s.holds[sel] ?? null} onChange={(v) => setHold(sel, v)} />
      </div>
      <aside className="rs-sc__side">
        <StatusSection result={result} layers={layers} onResult={onResult} onManual={onManual} />
        <section className="rs-sc__sec" aria-label="Timing">
          <h3 className="rs-sc__h">Timing</h3>
          <Row label="Frame rate"><NumberField large integer min={1} max={120} value={s.fps} defaultValue={r.fps || 12} onChange={(v) => set({ fps: v })} /></Row>
          <Row label="Shoot on"><SelectField large label="Shoot on" value={String(s.shootOn)} onChange={(v) => set({ shootOn: Number(v) })} options={[{ value: '1', label: 'Ones' }, { value: '2', label: 'Twos' }, { value: '3', label: 'Threes' }, { value: '4', label: 'Fours' }]} /></Row>
          <Row label="Missing frames"><SelectField large label="Missing frames" value={s.missing} onChange={(v) => set({ missing: v as ExportSettings['missing'] })} options={[{ value: 'repeat', label: 'Repeat previous' }, { value: 'blank', label: 'Leave blank' }, { value: 'skip', label: 'Skip' }]} /></Row>
        </section>
        <ScanExport report={r} s={s} set={set} flatten={flatten} onFlatten={onFlatten} lightBusy={lightBusy} exporting={exporting} disabled={none} onExport={() => void exportNow()} dockEl={dockEl} />
        <section className="rs-sc__sec" aria-label="Use it">
          <h3 className="rs-sc__h">Use it</h3>
          {done ? (
            <div className="rs-sc__done">
              <span>Added &quot;{done.name}&quot; ({done.width}×{done.height}).</span>
              <button className="rs-btn rs-btn--primary" onClick={() => void ed.openAssetInNewProject(done.id, s.name.trim() || 'Scan')}>Open in a new project</button>
              <button className="rs-btn" onClick={() => setDone(null)}>Stay here</button>
            </div>
          ) : (
            <button className="rs-btn" onClick={() => void addToLibrary()} disabled={busy || none}>{busy ? 'Adding…' : 'Add to media library'}</button>
          )}
          <button className="rs-btn" onClick={() => ed.setScanStage(2)}>Clean up in nodes →</button>
          <p className="rs-sc__hint">Remove the paper, fix contrast or upscale with nodes.</p>
        </section>
      </aside>
    </div>
  );
}


function StatusSection({ result, layers, onResult, onManual }: { result: Result; layers: number; onResult: (r: Result) => void; onManual: (pageIndex: number, input: ScanManualInput) => void }) {
  const r = result.report;
  const line = statusLines(r);
  const needsFix = r.pages.some((p) => p.status === 'failed' || (p as { layoutSource?: string }).layoutSource === 'lattice');
  const [open, setOpen] = useState(needsFix);
  useEffect(() => { if (needsFix) setOpen(true); }, [needsFix]);
  const missing = r.missingFrames.length;
  return (
    <section className="rs-sc__sec" aria-label="Status">
      <h3 className="rs-sc__h">Status</h3>
      <div className="rs-sc__stat">
        <strong className="rs-num">{line.found}</strong>
        {missing > 0 && <span className="rs-sc__chip is-warning">{missing} missing</span>}
      </div>
      <div className="rs-sc__meta rs-num">{line.detail}</div>
      {r.missingPages.length > 0 && <div className="rs-sc__bad">Missing page{r.missingPages.length > 1 ? 's' : ''}: {r.missingPages.map((n) => n + 1).join(', ')}</div>}
      {r.warnings.map((w, i) => <div key={i} className="rs-sc__bad">{w}</div>)}
      {layers > 1 && <div className="rs-sc__meta">{layers} paper layers found: Clean up in nodes stacks them.</div>}
      <button className="rs-sc__disc" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Pages ({r.pages.length})</button>
      {open && (
        <div className="rs-sc__pages">
          {r.pages.map((p) => <PageCard key={`${p.index}:${p.fileName}`} page={p} result={result} onResult={onResult} onManual={onManual} />)}
        </div>
      )}
    </section>
  );
}
