import { useState } from 'react';
import { PREVIEW_SCALES, currentPreviewScale, resetPreviewScale, savePreviewScale, type PreviewScale } from '../../responsive/deviceDefaults';
import { useApp, usePlayer } from '../../store/context';
import { previewSentence } from '../../viewer/previewText';
import { useSelector } from '../../store/createStore';
import { perfStore, setPerfPanel } from '../../viewer/PerfOverlay';
import { resetAppSettings, setAppSettings, useAppSettings } from '../prefs';
import { Note, Row, Section, Switch } from './ui';

const MB = 1024 * 1024;
// the governor's own storage keys (src/io/memory.ts): present only after somebody chose a limit
const GPU_KEY = 'rsmpsMemoryBudgetMB';
const RAM_KEY = 'rsmpsRamBudgetMB';
const GPU_CHOICES = [256, 384, 512, 768, 1024, 2048, 4096];
const RAM_CHOICES = [256, 512, 1024, 1536, 2048, 4096, 8192];
const SCALE_LABEL = (s: PreviewScale): string => (s === 'auto' ? 'Automatic' : s === 1 ? 'Full (sharpest, slowest)' : s === 0.75 ? 'High' : s === 0.5 ? 'Medium' : s === 0.25 ? 'Low (fastest)' : `${Math.round(s * 100)}%`);

const chosen = (key: string): boolean => {
  try {
    return localStorage.getItem(key) !== null;
  } catch {
    return false;
  }
};

/** A memory limit: Automatic (with what was detected), a few sizes, or the custom size set with the memory meter. */
function LimitSelect({ id, bytes, isAuto, choices, onPick, onAuto }: { id: string; bytes: number; isAuto: boolean; choices: number[]; onPick: (b: number) => void; onAuto: () => void }) {
  const mb = Math.round(bytes / MB);
  const custom = !isAuto && !choices.includes(mb);
  return (
    <select
      id={id}
      className="rs-select"
      value={isAuto ? 'auto' : String(mb)}
      onChange={(e) => (e.target.value === 'auto' ? onAuto() : onPick(Number(e.target.value) * MB))}
    >
      <option value="auto">{isAuto ? `Automatic (detected: ${mb} MB)` : 'Automatic'}</option>
      {custom && <option value={mb}>{mb} MB (custom)</option>}
      {choices.map((c) => <option key={c} value={c}>{c >= 1024 ? `${c / 1024} GB` : `${c} MB`}</option>)}
    </select>
  );
}

export function PerformanceSection() {
  const { io } = useApp();
  const s = useAppSettings();
  const perfOn = useSelector(perfStore, (st) => st.on);
  const pct = usePlayer((p) => p.proxyPct);
  const why = usePlayer((p) => p.proxyReason);
  const [scale, setScale] = useState<PreviewScale>(() => currentPreviewScale());
  const [, bump] = useState(0);
  const [quality, setQuality] = useState(io.memoryBudget.cacheQuality.get());
  const [startPower] = useState(s.gpuPower);
  const gpuAuto = !chosen(GPU_KEY);
  const ramAuto = !chosen(RAM_KEY);

  const resetAll = () => {
    resetPreviewScale(io);
    setScale('auto');
    io.memoryBudget.auto();
    io.memoryBudget.ramBudget.auto();
    io.memoryBudget.cacheQuality.set('compressed');
    setQuality('compressed');
    resetAppSettings(['gpuPower']);
    setPerfPanel(io, false);
    bump((n) => n + 1);
  };

  return (
    <Section title="Performance" onReset={resetAll}>
      <Row label="Preview quality" hint="Lower is smoother while you work. Exports are always full quality." id="rs-set-scale">
        <select
          id="rs-set-scale"
          className="rs-select"
          value={String(scale)}
          onChange={(e) => {
            const v: PreviewScale = e.target.value === 'auto' ? 'auto' : Number(e.target.value);
            setScale(v);
            savePreviewScale(io, v);
          }}
        >
          {PREVIEW_SCALES.map((p) => <option key={String(p)} value={String(p)}>{SCALE_LABEL(p)}</option>)}
        </select>
      </Row>
      {why && pct < 100 && <Note>{previewSentence(pct, why)}</Note>}
      <Row label="Graphics memory limit" hint="How much of the graphics card the app may fill before it frees things." id="rs-set-gpu">
        <LimitSelect id="rs-set-gpu" bytes={io.memoryBudget.get()} isAuto={gpuAuto} choices={GPU_CHOICES} onPick={(b) => { io.memoryBudget.set(b); bump((n) => n + 1); }} onAuto={() => { io.memoryBudget.auto(); bump((n) => n + 1); }} />
      </Row>
      <Row label="Computer memory limit" hint="How much of the computer's memory may hold finished frames for smooth playback." id="rs-set-ram">
        <LimitSelect id="rs-set-ram" bytes={io.memoryBudget.ramBudget.get()} isAuto={ramAuto} choices={RAM_CHOICES} onPick={(b) => { io.memoryBudget.ramBudget.set(b); bump((n) => n + 1); }} onAuto={() => { io.memoryBudget.ramBudget.auto(); bump((n) => n + 1); }} />
      </Row>
      <Row label="Saved preview frames" hint="Compressed uses less memory. Exact keeps every pixel but needs more." id="rs-set-cache">
        <select id="rs-set-cache" className="rs-select" value={quality} onChange={(e) => { const q = e.target.value as 'compressed' | 'lossless'; setQuality(q); io.memoryBudget.cacheQuality.set(q); }}>
          <option value="compressed">Compressed (default)</option>
          <option value="lossless">Exact (more memory)</option>
        </select>
      </Row>
      <Row label="Graphics card" hint="On a laptop with two graphics chips: the dedicated one is faster, the built-in one saves battery." id="rs-set-power">
        <select id="rs-set-power" className="rs-select" value={s.gpuPower} onChange={(e) => setAppSettings({ gpuPower: e.target.value === 'low' ? 'low' : 'high' })}>
          <option value="high">Fastest (dedicated card)</option>
          <option value="low">Battery saver (built-in graphics)</option>
        </select>
        {s.gpuPower !== startPower && (
          <>
            <Note>Takes effect after restart.</Note>
            <button type="button" className="rs-btn rs-btn--primary" onClick={() => location.reload()}>Restart now</button>
          </>
        )}
      </Row>
      <Row label="Performance readout" hint="Shows speed numbers over the picture while it plays.">
        <Switch label="Performance readout" on={perfOn} onChange={(on) => setPerfPanel(io, on)} />
      </Row>
    </Section>
  );
}
