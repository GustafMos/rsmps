import { useState } from 'react';
import type { ScanResult } from '../../io/api';
import { NumberField } from '../components/NumberField';
import { SelectField } from '../components/fields';
import { useApp } from '../store/context';
import { ScanOverlay } from './ScanOverlay';

/** "Print next round…": blank boxes that continue (or redo) the animation, downloaded as sheets. */
export function NextRoundDialog({ result, name, onClose }: { result: ScanResult; name: string; onClose: () => void }) {
  const { io, ed } = useApp();
  const r = result.report;
  const [round, setRound] = useState<{ frames: number; onion: 'faint' | 'blue'; strength: number; mode: 'append' | 'replace' }>({ frames: 12, onion: 'faint', strength: 30, mode: 'append' });
  const [busy, setBusy] = useState(false);
  const print = async () => {
    const layout = r.pages.find((p) => p.used && p.layout)?.layout;
    if (!layout) return ed.toast('The sheets could not be read, so the next round cannot be laid out the same way.', 'error');
    setBusy(true);
    try {
      const files = await io.scan.printNextRound(result, {
        frames: round.mode === 'replace' ? undefined : round.frames,
        columns: layout.columns,
        rows: layout.rows,
        paper: layout.paper,
        orientation: layout.landscape ? 'landscape' : 'portrait',
        gutterMm: layout.gutterMm,
        fps: r.fps || 12,
        onion: round.onion,
        onionStrength: round.strength,
        mode: round.mode,
        name,
        aspect: { width: r.printedFrameWidthPx || r.frameWidthPx || 4, height: r.printedFrameHeightPx || r.frameHeightPx || 3 },
      });
      io.exporter.download(files);
      ed.toast('Next round ready. Draw, photograph, then add the photos here: they join this scan.', 'ok');
      onClose();
    } catch (err) {
      ed.toast(`Could not print the next round: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  return (
    <ScanOverlay
      title="Print next round"
      onClose={onClose}
      footer={
        <>
          <button className="rs-btn" onClick={onClose}>Cancel</button>
          <button className="rs-btn rs-btn--primary" disabled={busy} onClick={() => void print()}>{busy ? 'Making sheets…' : 'Download sheets'}</button>
        </>
      }
    >
      <div className="rs-sc__form">
        <SelectField large label="What to print" value={round.mode} onChange={(v) => setRound((o) => ({ ...o, mode: v as 'append' | 'replace' }))} options={[{ value: 'append', label: 'Continue: new frames after the last' }, { value: 'replace', label: 'Redo: same frames again (ink over pencil)' }]} />
        {round.mode === 'append' && <NumberField large label="New frames" integer min={1} max={500} value={round.frames} defaultValue={12} onChange={(v) => setRound((o) => ({ ...o, frames: v }))} />}
        <SelectField large label="Previous drawing shows as" value={round.onion} onChange={(v) => setRound((o) => ({ ...o, onion: v as 'faint' | 'blue' }))} options={[{ value: 'faint', label: 'Faint gray' }, { value: 'blue', label: 'Light blue (non-photo blue)' }]} />
        <NumberField large label="Strength %" integer min={5} max={100} value={round.strength} defaultValue={30} onChange={(v) => setRound((o) => ({ ...o, strength: v }))} />
      </div>
    </ScanOverlay>
  );
}
