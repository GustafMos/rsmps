import { useState } from 'react';
import { createPortal } from 'react-dom';
import type { ScanReport } from '../../io/api';
import { NumberField } from '../components/NumberField';
import { CheckField, SelectField, TextField } from '../components/fields';
import { FORMAT_CHOICES, canBeTransparent, isVideoFormat, sizeChoices, type ExportSettings } from './exportOptions';
import type { QuickKind } from './quickExport';

export function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rs-sc__row">
      <span className="rs-sc__rowlabel">{label}</span>
      <div className="rs-sc__rowctl">{children}</div>
    </div>
  );
}

/**
 * The Export section: the raw render by default (frames as scanned, full detail, lossless). The one primary button is here on a
 * wide screen and in the bar docked under the scan on a phone (`dockEl`); CSS shows only one of them.
 */
export function ScanExport({ report, s, set, flatten, onFlatten, lightBusy, exporting, disabled, onExport, dockEl }: {
  report: ScanReport;
  s: ExportSettings;
  set: (patch: Partial<ExportSettings>) => void;
  flatten: boolean;
  onFlatten: (on: boolean) => void;
  lightBusy: boolean;
  exporting: boolean;
  disabled: boolean;
  onExport: () => void;
  dockEl: HTMLElement | null;
}) {
  const [adv, setAdv] = useState(false);
  const sizes = sizeChoices(report);
  const button = (cls: string) => (
    <button className={`rs-btn rs-btn--primary ${cls}`} disabled={disabled || exporting} onClick={onExport} title="Your frames as scanned: straightened, full detail, nothing cleaned up">{exporting ? 'Exporting…' : 'Export'}</button>
  );
  return (
    <section className="rs-sc__sec rs-sc__export" aria-label="Export">
      <h3 className="rs-sc__h">Export</h3>
      <Row label="Format"><SelectField large label="Format" value={s.format} onChange={(v) => set({ format: v as QuickKind })} options={FORMAT_CHOICES} /></Row>
      <Row label="Size"><SelectField large label="Size" value={sizes.some((x) => x.value === s.size) ? s.size : 'full'} onChange={(v) => set({ size: v as ExportSettings['size'] })} options={sizes} /></Row>
      {isVideoFormat(s.format) && <Row label="Video loops"><NumberField large integer min={1} max={50} value={s.loops} defaultValue={1} onChange={(v) => set({ loops: v })} /></Row>}
      <div className="rs-sc__switch">
        <CheckField value={flatten} onChange={onFlatten} disabled={lightBusy} label="Even out lighting" />
        <p className="rs-sc__hint">Removes shadows from the room, not your drawing.</p>
      </div>
      <button className="rs-sc__disc" aria-expanded={adv} onClick={() => setAdv((o) => !o)}>Advanced</button>
      {adv && (
        <div className="rs-sc__adv">
          {canBeTransparent(s.format) ? (
            <>
              <CheckField value={s.drawingOnly} onChange={(v) => set({ drawingOnly: v })} label="Drawing only (transparent background)" />
              {s.drawingOnly && (
                <>
                  <Row label="Paper threshold"><NumberField large min={0} max={1} step={0.01} value={s.threshold} defaultValue={0.12} onChange={(v) => set({ threshold: v })} /></Row>
                  <Row label="Edge softness"><NumberField large min={0} max={1} step={0.01} value={s.softness} defaultValue={0.1} onChange={(v) => set({ softness: v })} /></Row>
                </>
              )}
            </>
          ) : (
            <p className="rs-sc__hint">Drawing only needs PNG frames or a sprite sheet: video cannot be transparent.</p>
          )}
          <Row label="File name"><TextField large value={s.name} onChange={(v) => set({ name: v })} placeholder="Scan" /></Row>
        </div>
      )}
      {button('rs-sc__exportbtn')}
      {dockEl && createPortal(button('rs-sc__dockbtn'), dockEl)}
    </section>
  );
}
