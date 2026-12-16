import { useEffect, useMemo, useState } from 'react';
import { nodeAtPath } from '../../engine/group';
import type { PerfSnapshot } from '../../io/perf';
import { revealNodes } from '../store/media';
import { createStore, useSelector } from '../store/createStore';
import { useApp, usePlayer } from '../store/context';
import { bindSpeedOpen, perfStore, usePerfSnapshot } from './PerfOverlay';
import { rollUp, rowName, speedSentence, speedTone } from './speedText';

type App = ReturnType<typeof useApp>;

/** The Speed panel: off by default, never saved. `gpu` = the "Include graphics card time" switch. */
export const speedStore = createStore<{ open: boolean; gpu: boolean }>({ open: false, gpu: false });
bindSpeedOpen(() => speedStore.get().open);

/** Open or close the panel. The player measures only while the panel (or the Performance readout) is on, and the graphics card wait only while its switch is on. */
export function setSpeedPanel(io: App['io'], open: boolean): void {
  const { gpu } = speedStore.get();
  speedStore.set({ open, gpu });
  io.player.setPerf(open || perfStore.get().on);
  io.player.setMeasureGpu(open && gpu);
}

function setGpu(io: App['io'], gpu: boolean): void {
  speedStore.set({ open: true, gpu });
  io.player.setMeasureGpu(gpu);
}

const fmt = (ms: number) => (ms < 10 ? ms.toFixed(1) : String(Math.round(ms)));

export function SpeedPanel() {
  const app = useApp();
  const { io, ed } = app;
  const { open, gpu } = useSelector(speedStore, (s) => s);
  const snap: PerfSnapshot | null = usePerfSnapshot(io, open || perfStore.get().on);
  const lastTimings = usePlayer((s) => s.timings);
  const nameOf = useMemo(
    () => (id: string) => {
      const n = nodeAtPath(ed.state.graph, id);
      return n ? n.label || io.registry.get(n.type)?.title || n.type : id;
    },
    [ed, io],
  );
  const [, bump] = useState(0);
  useEffect(() => {
    if (open) bump((n) => n + 1);
  }, [open]);
  if (!open) return null;

  // while playing: the average over the last moments; paused: what the last picture cost
  const playingAvg = snap && snap.playing && snap.window.frames > 0;
  const rows = rollUp(playingAvg ? snap!.window.nodeAvg.map((n) => [n.id, n.ms] as const) : lastTimings).filter((r) => r.ms > 0).slice(0, 5);
  const reached = playingAvg ? Math.round(snap!.window.shownPerSecond) : null;
  const headline = reached === null ? 'Not playing' : `${reached} ${reached === 1 ? 'picture' : 'pictures'} per second`;
  const sub = snap ? `Your project asks for ${Math.round(snap.projectFps)} pictures per second.` : '';

  return (
    <div className="rs-speed" data-nodrag data-speed-panel role="region" aria-label="Speed">
      <div className="rs-speed__head">
        <strong>Speed</strong>
        <button className="rs-btn rs-btn--ghost" onClick={() => setSpeedPanel(io, false)} aria-label="Close the speed panel">Close</button>
      </div>
      <div className="rs-speed__big rs-num" data-speed-fps>{headline}</div>
      {sub && <div className="rs-speed__sub">{sub}</div>}
      {snap && <p className="rs-speed__say" data-speed-say>{speedSentence(snap, nameOf, rows[0], { measuring: gpu, nodeSum: playingAvg ? snap!.window.nodeAvg.reduce((a, n) => a + n.ms, 0) : undefined })}</p>}
      <div className="rs-speed__title">{playingAvg ? 'Slowest effects (average per picture)' : 'Slowest effects (last picture)'}</div>
      {rows.length === 0 ? (
        <div className="rs-speed__sub">Nothing has been drawn yet.</div>
      ) : (
        <ul className="rs-speed__list">
          {rows.map((r, i) => (
            <li key={r.id}>
              <button className="rs-speed__row" onClick={() => revealNodes(app, [r.id])} title="Show this node in the graph">
                <span className="rs-speed__name">{rowName(r.id, nameOf)}</span>
                <span className={`rs-speed__ms rs-num rs-speed__ms--${speedTone(r.ms, i === 0)}`}>{fmt(r.ms)} ms</span>
              </button>
            </li>
          ))}
        </ul>
      )}
      <label className="rs-speed__switch">
        <input type="checkbox" checked={gpu} onChange={(e) => setGpu(io, e.target.checked)} />
        <span>Include graphics card time</span>
      </label>
      <div className="rs-speed__sub">{gpu ? 'Each effect now waits for the graphics card, so playback is a little slower while this is on.' : 'Off: the times show the work the page does, and miss work the graphics card does afterwards.'}</div>
    </div>
  );
}
