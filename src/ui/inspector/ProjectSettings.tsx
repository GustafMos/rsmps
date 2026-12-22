import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { CheckField, SelectField, TextField } from '../components/fields';
import { useApp, useEd } from '../store/context';
import { isGameProject } from '../store/editor';
import { abilitiesLine, abilitiesOf } from '../../engine/lib/project-abilities';
import { HighPrecisionRow } from './HighPrecision';
import { LoopFitLine } from './LoopFitLine';
import './inspector.css';

export const SIZES = [
  { value: '1920x1080', label: '1920 × 1080 (HD)' },
  { value: '1080x1920', label: '1080 × 1920 (vertical)' },
  { value: '1080x1080', label: '1080 × 1080 (square)' },
  { value: '3840x2160', label: '3840 × 2160 (4K)' },
  { value: '1280x720', label: '1280 × 720' },
  { value: '640x360', label: '640 × 360' },
  { value: '320x180', label: '320 × 180' },
  { value: 'custom', label: 'Custom' },
];

export const WORK_MODES: { value: '' | 'live' | 'render'; label: string }[] = [
  { value: '', label: 'Decided by my outputs' },
  { value: 'render', label: 'Making a file' },
  { value: 'live', label: 'Live (stream, show, VJ)' },
];

/** The three ways to use a project (also on the start page's Project basics). */
export function WorkModePicker() {
  const { ed } = useApp();
  const workMode = useEd((s) => s.graph.project.workMode);
  return (
    <div className="rs-dlg__seg rs-insp__stack" role="group" aria-label="How you'll use this project">
      {WORK_MODES.map((m) => (
        <button key={m.label} className={`rs-btn${(workMode ?? '') === m.value ? ' is-on' : ''}`} aria-pressed={(workMode ?? '') === m.value} onClick={() => ed.setProject({ workMode: m.value || undefined })}>{m.label}</button>
      ))}
    </div>
  );
}

/**
 * What the project makes comes from its outputs ("Decided by your outputs"): a read-only line, with the old choice kept behind
 * "Set it by hand" (it overrides the outputs and is still written to the file, so older betas open it as before).
 */
export function WorkModeSection() {
  const { io } = useApp();
  const graph = useEd((s) => s.graph);
  const workMode = graph.project.workMode;
  const line = abilitiesLine(abilitiesOf(graph, io.registry));
  return (
    <div className="rs-insp__stack">
      <p className="rs-insp__hint rs-insp__decided" data-testid="decided-line"><strong>Decided by your outputs.</strong> {line}</p>
      <details className="rs-insp__hand" open={!!workMode}>
        <summary className="rs-insp__handsum">Manual</summary>
        <WorkModePicker />
        <p className="rs-insp__hint">Live: nodes that will not keep up live show a warning. Making a file: nodes show what the final High quality render will raise them to. What you pick here wins over your outputs.</p>
      </details>
    </div>
  );
}

/** Size preset with the Swap button (also on the start page). */
export function SizePresetRow() {
  const { ed } = useApp();
  const p = useEd((s) => s.graph.project);
  const sizeKey = `${p.width}x${p.height}`;
  return (
    <div className="rs-insp__row"><label className="rs-insp__label">Size preset</label>
      <div className="rs-insp__ctl rs-insp__nowrap"><SelectField large value={SIZES.some((s) => s.value === sizeKey) ? sizeKey : 'custom'} options={SIZES} onChange={(v) => { const m = /^(\d+)x(\d+)$/.exec(v); if (m) ed.setProject({ width: +m[1], height: +m[2] }); }} />
        <button className="rs-btn" onClick={() => ed.setProject({ width: p.height, height: p.width })} title="Swap width and height (landscape ⇄ portrait)"><Icon name="swap" size={14} /> Swap</button></div></div>
  );
}

export function ProjectSettingsPanel() {
  const { ed } = useApp();
  const p = useEd((s) => s.graph.project);
  const name = useEd((s) => s.graph.name);
  const { io } = useApp();
  const onGame = useEd((s) => isGameProject(s, io.registry));
  return (
    <div className="rs-insp__scroll">
      <div className="rs-insp__sec">
        <div className="rs-caps">Project</div>
        <TextField large value={name} onChange={(v) => ed.setName(v)} placeholder="Untitled" />
      </div>
      <div className="rs-insp__sec">
        <div className="rs-caps">What this project makes</div>
        <WorkModeSection />
      </div>
      <div className="rs-insp__sec">
        <div className="rs-caps">Canvas</div>
        <SizePresetRow />
        <div className="rs-insp__row"><label className="rs-insp__label">Width</label>
          <div className="rs-insp__ctl"><NumberField large value={p.width} min={1} max={16384} integer unit="px" defaultValue={1920} onChange={(v) => ed.setProject({ width: v })} /></div></div>
        <div className="rs-insp__row"><label className="rs-insp__label">Height</label>
          <div className="rs-insp__ctl"><NumberField large value={p.height} min={1} max={16384} integer unit="px" defaultValue={1080} onChange={(v) => ed.setProject({ height: v })} /></div></div>
        <HighPrecisionRow />
        <p className="rs-insp__hint">The project canvas is the default frame for every output; each Output node can override it in its own Frame settings.</p>
      </div>
      <div className="rs-insp__sec">
        <div className="rs-caps">Time</div>
        <div className="rs-insp__row"><label className="rs-insp__label">Frame rate</label>
          <div className="rs-insp__ctl"><NumberField large value={p.fps} min={1} max={120} integer unit="hz" defaultValue={24} onChange={(v) => ed.setProject({ fps: v })} /></div></div>
        <div className="rs-insp__row"><label className="rs-insp__label">Duration</label>
          <div className="rs-insp__ctl"><NumberField large value={p.duration} min={0.1} max={600} step={0.1} unit="s" defaultValue={4} onChange={(v) => ed.setProject({ duration: v })} /></div></div>
        <div className="rs-insp__row"><label className="rs-insp__label">Loop</label>
          <div className="rs-insp__ctl"><CheckField value={p.loop} onChange={(v) => ed.setProject({ loop: v })} label={p.loop ? 'Seamless loop' : 'Off'} /></div></div>
        <LoopFitLine id={null} />
        <div className="rs-insp__row"><label className="rs-insp__label">Keep going</label>
          <div className="rs-insp__ctl"><CheckField value={!!p.keepGoing} onChange={(v) => ed.setProject({ keepGoing: v })} label={p.keepGoing ? 'Time never starts over' : 'Off'} /></div></div>
        <p className="rs-insp__hint">Loop: every animated node repeats exactly over the duration, so the last frame flows into the first. Keep going: time never starts over (Repeat nodes still loop on their own); exports still use Duration × Loops.</p>
      </div>
      <div className="rs-insp__sec">
        <div className="rs-caps">Length units</div>
        <div className="rs-insp__row"><label className="rs-insp__label">Mode</label>
          <div className="rs-insp__ctl"><SelectField large value={p.lengthMode} options={[{ value: 'relative', label: 'Relative to image' }, { value: 'absolute', label: 'Absolute pixels' }]} onChange={(v) => ed.setProject({ lengthMode: v as 'relative' | 'absolute' })} /></div></div>
        {p.lengthMode === 'relative' && (
          <div className="rs-insp__row"><label className="rs-insp__label">Reference</label>
            <div className="rs-insp__ctl"><NumberField large value={p.referenceSide} min={16} max={16384} integer unit="px" defaultValue={1080} onChange={(v) => ed.setProject({ referenceSide: v })} /></div></div>
        )}
        <p className="rs-insp__hint">
          {p.lengthMode === 'relative'
            ? `Relative: a blur of 10px means 10px on an image ${p.referenceSide}px tall and scales with other sizes, so mixed-resolution batches look the same.`
            : 'Absolute: 1px is always exactly one texel of the image, which suits native pixel-art work.'}
        </p>
      </div>
      <div className="rs-insp__sec">
        <div className="rs-caps">Game nodes</div>
        <CheckField value={onGame || !!p.showGameNodes} disabled={onGame} onChange={(v) => ed.setProject({ showGameNodes: v || undefined })} label="Show game nodes in the Add menu" />
        <p className="rs-insp__hint">{onGame ? 'This is a game page, so game nodes (Pickups, Drive, Lap Counter...) are always in its Add menu.' : 'Turn on to find Pickups, Drive, Lap Counter and the other game-only nodes in the Add menu. Game pages always have them.'}</p>
        {onGame && (
          <>
            <CheckField value={!!p.fillScreen} onChange={(v) => ed.setProject({ fillScreen: v || undefined })} label="Fill the screen while playing" />
            <p className="rs-insp__hint">Off: the whole picture is shown, with bars if the screen is a different shape. On: the picture is cropped at its edges to cover the whole screen.</p>
          </>
        )}
      </div>
    </div>
  );
}
