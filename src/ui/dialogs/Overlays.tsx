import { useEffect, useRef } from 'react';
import { Icon } from '../components/Icon';
import { SUPPORT } from '../supportCopy';
import { surfaceStore } from '../components/openSurfaces';
import { useViewport } from '../responsive/viewport';
import { useApp, useEd } from '../store/context';
import { formatRemaining, remainingSeconds } from '../store/recorder';
import { useSelector } from '../store/createStore';
import { cancelCacheShot, shotStore } from '../store/cacheShot';
import { jobOf, processStore } from '../store/processes';
import { shotProgressLine } from '../lib/cache-shot-run';
import { ExportDialog } from './ExportDialog';
import { PluginsDialog } from './PluginsDialog';
import { PresetsDialog, SavePresetDialog } from './PresetsDialog';
import { NodePresetsDialog } from './NodePresetsDialog';
import { PaletteStudio } from '../palette/PaletteStudio';
import { KeymapDialog } from './KeymapDialog';
import { ShortcutsDialog } from './ShortcutsDialog';
import { BackupsDialog } from './BackupsDialog';
import { ThanksDialog } from './ThanksDialog';
import { AboutDialog } from './AboutDialog';
import { BlankSheetsDialog } from '../scan/BlankSheetsDialog';
import { SettingsDialog } from '../settings/SettingsDialog';
import { ConfirmHost, SaveNodeDialog } from './GroupDialogs';
import { MakeNodeDialog } from './MakeNodeDialog';
import { UpgradeDialog } from '../upgrade/UpgradeDialog';
import { EditListDialog } from './EditListDialog';
import { DepthMapsDialog } from './DepthMapsDialog';

export function DialogHost() {
  return (
    <>
      <DialogSwitch />
      <ConfirmHost />
    </>
  );
}

function DialogSwitch() {
  const dialog = useEd((s) => s.dialog);
  switch (dialog) {
    case 'saveNode':
      return <SaveNodeDialog />;
    case 'depthMaps':
      return <DepthMapsDialog />;
    case 'makeNode':
      return <MakeNodeDialog />;
    case 'export':
      return <ExportDialog />;
    case 'plugins':
      return <PluginsDialog />;
    case 'nodePresets':
      return <NodePresetsDialog />;
    case 'presets':
      return <PresetsDialog />;
    case 'savePreset':
      return <SavePresetDialog />;
    case 'palette':
      return <PaletteStudio />;
    case 'keymap':
      return <KeymapDialog />;
    case 'shortcuts':
      return <ShortcutsDialog />;
    case 'backups':
      return <BackupsDialog />;
    case 'about':
      return <AboutDialog />;
    case 'thanks':
      return <ThanksDialog />;
    case 'settings':
      return <SettingsDialog />;
    case 'upgrade':
      return <UpgradeDialog />;
    case 'editList':
      return <EditListDialog />;
    case 'blankSheets':
      return <BlankSheetsDialog />;
    default:
      return null;
  }
}

export function SupportCard() {
  const { ed } = useApp();
  const kind = useEd((s) => s.supportPrompt);
  const phone = useViewport().cls === 'phone';
  // phone: it sits where the messages do, so it waits for them, for dialogs and for full-screen editors
  const busy = useEd((s) => s.toasts.length > 0 || !!s.dialog || !!s.confirm || !!s.addMenu);
  const covered = useSelector(surfaceStore, (s) => s.open > 0);
  const shown = !!kind && !(phone && (busy || covered));
  useEffect(() => {
    if (!shown) return;
    const t = setTimeout(() => ed.dismissSupport(), phone ? 10000 : 20000);
    return () => clearTimeout(t);
  }, [kind, shown, phone, ed]);
  if (!kind || !shown) return null;
  if (phone) {
    return (
      <aside className="rs-support" role="complementary" aria-label="Support RSMPS">
        <p onClick={() => ed.dismissSupport()}>{kind === 'export' ? SUPPORT.exportShort : SUPPORT.closeShort}</p>
        <a className="rs-btn rs-btn--primary" href={SUPPORT.url} target="_blank" rel="noopener noreferrer" onClick={() => ed.dismissSupport()}>{SUPPORT.button}</a>
        <button className="rs-btn rs-btn--icon rs-btn--ghost rs-support__x" onClick={() => ed.dismissSupport()} aria-label="Dismiss"><Icon name="close" size={12} /></button>
      </aside>
    );
  }
  return (
    <aside className="rs-support" role="complementary" aria-label="Support RSMPS">
      <img src={`${import.meta.env.BASE_URL}ripscorpy-logo.png`} alt="" width={36} height={36} />
      <div className="rs-support__body">
        <p>{SUPPORT[kind]}</p>
        <div className="rs-support__btns">
          <a className="rs-btn rs-btn--primary" href={SUPPORT.url} target="_blank" rel="noopener noreferrer" onClick={() => ed.dismissSupport()}>{SUPPORT.button}</a>
          <button className="rs-btn rs-btn--ghost" onClick={() => ed.dismissSupport()}>{SUPPORT.dismiss}</button>
        </div>
      </div>
      <button className="rs-btn rs-btn--icon rs-btn--ghost rs-support__x" onClick={() => ed.dismissSupport()} aria-label="Dismiss"><Icon name="close" size={12} /></button>
    </aside>
  );
}

export function ExportBar() {
  const { ed } = useApp();
  const job = useEd((s) => s.exportJob);
  // When this export began, to say how long it still needs. An export renders every frame, however long each one takes: the file
  // is smooth on any device, only the waiting differs, so the bar says how much waiting is left.
  const began = useRef(0);
  if (!job) {
    began.current = 0;
    return null;
  }
  if (!began.current) began.current = performance.now();
  const left = formatRemaining(remainingSeconds((performance.now() - began.current) / 1000, job.fraction));
  return (
    <div className="rs-expbar" role="status" title="Every frame is rendered in full, one after the other: the file plays smoothly however long this takes.">
      <div className="rs-dlg__bar"><div style={{ width: `${Math.round(job.fraction * 100)}%` }} /></div>
      <div className="rs-dlg__row">
        <span className="rs-mono" style={{ flex: 1, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{job.label}</span>
        {left && <span className="rs-num">{left}</span>}
        <span className="rs-num">{Math.round(job.fraction * 100)}%</span>
        <button className="rs-btn rs-btn--danger" onClick={() => ed.cancelExport()}>Cancel</button>
      </div>
    </div>
  );
}

/** Progress of "Cache this shot": one bar for all its steps, with Cancel. */
export function CacheShotBar() {
  const app = useApp();
  const cur = useSelector(shotStore, (s) => s);
  const pct = useSelector(processStore, (s) => (cur ? jobOf(s.jobs, cur.project, cur.step.id)?.progress ?? 0 : 0));
  if (!cur) return null;
  return (
    <div className="rs-expbar" role="status" data-cache-shot-bar>
      <div className="rs-dlg__bar"><div style={{ width: `${Math.round(pct * 100)}%` }} /></div>
      <div className="rs-dlg__row">
        <span className="rs-mono" style={{ flex: 1, minWidth: 0 }}>{shotProgressLine(cur.index, cur.total, pct)}</span>
        <button className="rs-btn rs-btn--danger" onClick={() => cancelCacheShot(app)}>Cancel</button>
      </div>
      <span className="rs-insp__hint">{cur.step.what}: {cur.step.label}</span>
    </div>
  );
}

export function Toasts() {
  const { ed } = useApp();
  const toasts = useEd((s) => s.toasts);
  const phone = useViewport().cls === 'phone';
  return (
    <div className="rs-toasts" aria-live="polite">
      {toasts.map((t) => (
        <div key={t.id} className={`rs-toast rs-toast--${t.kind}`} role={t.kind === 'error' ? 'alert' : 'status'}
          // phone: a tap on the message itself (not on its buttons) closes it
          onClick={phone ? (e) => { if (!(e.target as Element).closest('button')) ed.dismissToast(t.id); } : undefined}>
          <Icon name={t.kind === 'error' ? 'warn' : t.kind === 'ok' ? 'check' : 'help'} size={14} />
          <span>{t.text}{t.count && t.count > 1 ? <b className="rs-toast__n"> ×{t.count}</b> : null}</span>
          {t.actions?.map((a) => (
            <button key={a.label} className="rs-btn" onClick={() => { a.run(); ed.dismissToast(t.id); }}>{a.label}</button>
          ))}
          <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.dismissToast(t.id)} title="Dismiss"><Icon name="close" size={12} /></button>
        </div>
      ))}
    </div>
  );
}
