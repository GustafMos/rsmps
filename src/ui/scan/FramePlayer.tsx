import { useEffect, useRef, useState } from 'react';
import type { ScanResult } from '../../io/api';
import { Icon } from '../components/Icon';

/** The flip-book: the selected frame large, play / pause, a scrubber and "12 / 24". */
export function FramePlayer({ result, total, fps, sel, onSel }: { result: ScanResult; total: number; fps: number; sel: number; onSel: (i: number) => void }) {
  const [playing, setPlaying] = useState(false);
  const live = useRef({ total, onSel });
  live.current = { total, onSel };
  const at = useRef(sel);
  at.current = sel;
  useEffect(() => {
    if (!playing || total === 0) return;
    const id = setInterval(() => live.current.onSel((at.current + 1) % Math.max(1, live.current.total)), 1000 / Math.max(1, fps));
    return () => clearInterval(id);
  }, [playing, total, fps]);
  const i = Math.min(sel, Math.max(0, total - 1));
  const url = result.frameUrls[i];
  return (
    <div className="rs-sc__player">
      <div className="rs-sc__screen">{url ? <img src={url} alt={`Frame ${i + 1}`} draggable={false} /> : <span className="rs-sc__bad">Frame {i + 1} is missing</span>}</div>
      <div className="rs-sc__playbar">
        <button className={`rs-btn rs-btn--icon${playing ? ' is-on' : ''}`} onClick={() => setPlaying((p) => !p)} aria-label={playing ? 'Pause' : 'Play'} title={playing ? 'Pause' : 'Play as a flip-book'}><Icon name={playing ? 'pause' : 'play'} /></button>
        <input type="range" min={0} max={Math.max(0, total - 1)} value={i} onChange={(e) => { setPlaying(false); onSel(Number(e.target.value)); }} aria-label="Frame" />
        <span className="rs-num rs-sc__count">{i + 1} / {total}</span>
      </div>
    </div>
  );
}

/** One row of frames. Tap one to see it in the player. A missing frame is a dashed tile with its number. */
export function Filmstrip({ result, total, sel, onSel }: { result: ScanResult; total: number; sel: number; onSel: (i: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  // keep the selected frame in view while it plays (scroll the strip only, never the page)
  useEffect(() => {
    const el = ref.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const box = ref.current;
    if (!el || !box) return;
    const l = el.offsetLeft - box.offsetLeft;
    if (l < box.scrollLeft || l + el.offsetWidth > box.scrollLeft + box.clientWidth) box.scrollTo({ left: l - box.clientWidth / 2 + el.offsetWidth / 2 });
  }, [sel]);
  return (
    <div className="rs-sc__strip" ref={ref} role="list" aria-label="Frames">
      {Array.from({ length: total }, (_, i) => {
        const url = result.frameUrls[i];
        return (
          <button key={i} role="listitem" className={`rs-sc__tile${url ? '' : ' is-gap'}${i === sel ? ' is-sel' : ''}`} aria-current={i === sel} aria-label={url ? `Frame ${i + 1}` : `Frame ${i + 1} is missing`} onClick={() => onSel(i)}>
            {url ? <img src={url} alt="" draggable={false} /> : <span>{i + 1}</span>}
          </button>
        );
      })}
    </div>
  );
}

/** The one small field under the strip: how long the selected drawing is held. */
export function HoldField({ index, missing, shootOn, value, onChange }: { index: number; missing: boolean; shootOn: number; value: number | null; onChange: (v: number | null) => void }) {
  if (missing) return <p className="rs-sc__hint">Frame {index + 1} was not found. What happens to it is set under Timing.</p>;
  return (
    <label className="rs-sc__hold">
      <span>Hold drawing {index + 1} for</span>
      <input className="rs-input" type="number" min={1} max={48} inputMode="numeric" placeholder={String(shootOn)} value={value ?? ''} aria-label={`Hold drawing ${index + 1} for this many frames`} onKeyDown={(e) => e.stopPropagation()} onChange={(e) => onChange(e.target.value === '' ? null : Math.max(1, Math.min(48, Math.round(Number(e.target.value)))))} />
      <span>frames</span>
    </label>
  );
}
