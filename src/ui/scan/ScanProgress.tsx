import { useState } from 'react';
import type { ScanPageState } from '../../io/api';
import type { ScanProgress as Progress } from './scanTabs';

const STATE_TEXT: Record<ScanPageState, string> = { queued: 'Waiting', scanning: 'Reading…', done: 'Done', failed: 'Failed', cancelled: 'Canceled' };

/** State B: one bar with the count and Cancel; the list of photos folds under "Show photos". */
export function ScanProgressBar({ bar, progress, onCancel }: { bar: { percent: number | null; text: string }; progress: Progress | null; onCancel: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="rs-sc__card rs-sc__progress" role="status" aria-live="polite">
      <div className="rs-sc__progrow">
        <span className="rs-sc__progtext">{bar.text}</span>
        {progress && progress.completed < progress.total && <button className="rs-btn" onClick={onCancel}>Cancel</button>}
      </div>
      <div className="rs-dlg__bar">
        <div style={bar.percent !== null ? { width: `${bar.percent}%` } : { width: '100%', animation: 'rs-sc-pulse 1.2s steps(8) infinite' }} />
      </div>
      {progress && (
        <>
          <button className="rs-sc__disc" aria-expanded={open} onClick={() => setOpen((o) => !o)}>{open ? 'Hide photos' : 'Show photos'}</button>
          {open && (
            <ul className="rs-sc__queue" aria-label="Photos being read">
              {progress.states.map((st, i) => (
                <li key={i} className={`is-${st}`}>
                  <span className="rs-sc__queuename" title={progress.names[i]}>{progress.names[i]}</span>
                  <span className="rs-sc__chip">{STATE_TEXT[st]}</span>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
