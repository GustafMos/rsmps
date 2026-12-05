import { useState } from 'react';
import { useViewportClass } from '../../responsive/viewport';
import { showTab } from '../../responsive/shellStore';
import { usePanelToggles } from '../../responsive/TabletDrawer';
import { useApp } from '../../store/context';
import { DEFAULT_NEW_PROJECT, resetAppSettings, setNewProjectDefaults, useAppSettings } from '../prefs';
import { NumBox, Note, Row, Section, Switch } from './ui';

const SIZES: readonly { label: string; w: number; h: number }[] = [
  { label: 'Full HD, 1920 × 1080', w: 1920, h: 1080 },
  { label: 'Vertical, 1080 × 1920', w: 1080, h: 1920 },
  { label: 'Square, 1080 × 1080', w: 1080, h: 1080 },
  { label: '4K, 3840 × 2160', w: 3840, h: 2160 },
  { label: 'HD, 1280 × 720', w: 1280, h: 720 },
];
const RATES = [12, 24, 25, 30, 50, 60];

export function NewProjectsSection() {
  const { ed } = useApp();
  const cls = useViewportClass();
  const { openInspector } = usePanelToggles();
  const n = useAppSettings().newProject;
  const preset = SIZES.find((p) => p.w === n.width && p.h === n.height)?.label ?? 'custom';
  const rateIsPreset = RATES.includes(n.fps);
  const [customRate, setCustomRate] = useState(!rateIsPreset);
  const openProjectSettings = () => {
    ed.openDialog(null);
    ed.select([]);
    if (cls === 'phone') showTab('inspector');
    else openInspector();
  };
  return (
    <Section title="New projects" intro="What a brand-new, empty project starts with." onReset={() => { resetAppSettings(['newProject']); setCustomRate(false); }}>
      <Row label="Picture size" hint="Pick a common size, or type your own below." id="rs-set-size">
        <select
          id="rs-set-size"
          className="rs-select"
          value={preset}
          onChange={(e) => {
            const p = SIZES.find((x) => x.label === e.target.value);
            if (p) setNewProjectDefaults({ width: p.w, height: p.h });
          }}
        >
          {SIZES.map((p) => <option key={p.label} value={p.label}>{p.label}</option>)}
          {preset === 'custom' && <option value="custom">Custom, {n.width} × {n.height}</option>}
        </select>
        <div className="rs-set__pair">
          <NumBox label="Width in pixels" value={n.width} min={16} max={16384} onCommit={(width) => setNewProjectDefaults({ width })} />
          <span aria-hidden="true">×</span>
          <NumBox label="Height in pixels" value={n.height} min={16} max={16384} onCommit={(height) => setNewProjectDefaults({ height })} />
        </div>
      </Row>
      <Row label="Frames per second" hint="24 looks like film, 30 is common online, 60 is very smooth." id="rs-set-fps">
        <select
          id="rs-set-fps"
          className="rs-select"
          value={customRate || !rateIsPreset ? 'custom' : String(n.fps)}
          onChange={(e) => {
            if (e.target.value === 'custom') return setCustomRate(true);
            setCustomRate(false);
            setNewProjectDefaults({ fps: Number(e.target.value) });
          }}
        >
          {RATES.map((r) => <option key={r} value={r}>{r} frames per second</option>)}
          <option value="custom">Custom…</option>
        </select>
        {(customRate || !rateIsPreset) && <NumBox label="Custom frames per second" value={n.fps} min={1} max={240} onCommit={(fps) => setNewProjectDefaults({ fps })} />}
      </Row>
      <Row label="Length in seconds" hint="How long the clip runs before it ends or loops.">
        <NumBox label="Length in seconds" value={n.duration} min={0.1} max={3600} step={0.5} onCommit={(duration) => setNewProjectDefaults({ duration })} />
      </Row>
      <Row label="Loop" hint="Start again from the beginning when the end is reached.">
        <Switch label="Loop" on={n.loop} onChange={(loop) => setNewProjectDefaults({ loop })} />
      </Row>
      <Note>Projects you already have keep their own size. Change one project in Project settings.</Note>
      <div className="rs-set__actions">
        <button type="button" className="rs-btn" onClick={openProjectSettings}>Open Project settings</button>
        {(n.width !== DEFAULT_NEW_PROJECT.width || n.height !== DEFAULT_NEW_PROJECT.height) && <span className="rs-set__hint">New projects will be {n.width} × {n.height}.</span>}
      </div>
    </Section>
  );
}
