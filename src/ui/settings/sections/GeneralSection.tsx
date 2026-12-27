import { useEffect, useState } from 'react';
import { isDesktop } from '../../../io/desktop';
import { isBetaEnabled, setBetaEnabled } from '../../../io/updates';
import { resetAll as resetShortcuts } from '../../keymap';
import { saveWireStyle } from '../../graph/controller';
import { PREVIEW_KEY, resetPreviewScale } from '../../responsive/deviceDefaults';
import { readStartScreenPref, saveStartScreenPref } from '../../start/startOpen';
import { useApp } from '../../store/context';
import { getLive } from '../../store/live';
import { DEFAULT_OPTS } from '../../store/output';
import { nodeViewStore } from '../../store/nodeView';
import { AUDIO_OUTPUT_KEY, audioOutputStore } from '../../transport/AudioOutputSelect';
import { BETA_CHANGED, checkNow } from '../../updateNotice';
import { SETTINGS_KEY, resetAppSettings, setAppSettings, useAppSettings } from '../prefs';
import { Row, Section, Switch } from './ui';

/** The one-time hints (zoom tip, Orbit tip, the note about undo across tabs). */
const TIP_KEYS = ['rsmps.ui.zoomHint', 'rsmps.ui.orbitHint', 'rsmps.ui.tabUndoNote', 'rsmps.ui.sdfTapHint'];
const forget = (...keys: string[]) => {
  try {
    keys.forEach((k) => localStorage.removeItem(k));
  } catch {
    /* no storage */
  }
};

export function GeneralSection() {
  const app = useApp();
  const { io, ed } = app;
  const [start, setStart] = useState(readStartScreenPref);
  const { keyAddToExisting } = useAppSettings();
  const [beta, setBeta] = useState(() => isBetaEnabled(localStorage));
  useEffect(() => {
    const read = () => setBeta(isBetaEnabled(localStorage));
    window.addEventListener(BETA_CHANGED, read);
    return () => window.removeEventListener(BETA_CHANGED, read);
  }, []);

  const resetEverything = async () => {
    const ok = await ed.ask({
      title: 'Reset all settings?',
      text: 'Every setting on this page goes back to how RSMPS came. Your projects, media and presets are not touched.',
      items: ['Look, sound and camera choices', 'Output window and going-live choices (saved stream keys are forgotten)', 'Preview quality, memory limits and keyboard shortcuts'],
      ok: 'Reset all settings',
      cancel: 'Keep my settings',
    });
    if (!ok) return;
    forget(SETTINGS_KEY, PREVIEW_KEY, 'rsmps.stream.settings', 'rsmps.output.opts', 'rsmpsMemoryBudgetMB', 'rsmpsRamBudgetMB', AUDIO_OUTPUT_KEY, 'rsmps.ui.plainWires', 'rsmps.ui.startScreen', ...TIP_KEYS);
    resetAppSettings();
    audioOutputStore.set('');
    void io.devices.setAudioOutput('');
    resetPreviewScale(io);
    io.memoryBudget.auto();
    io.memoryBudget.ramBudget.auto();
    io.memoryBudget.cacheQuality.set('compressed');
    getLive(app).output.setOpts(DEFAULT_OPTS);
    resetShortcuts();
    app.graphCtl.setWireStyle('curved');
    nodeViewStore.set((s) => ({ ...s }));
    saveWireStyle('curved');
    (io.crowd as unknown as { forgetRelay?: () => void }).forgetRelay?.();
    setStart(true);
    ed.toast('All settings are back to how they came. The graphics card choice applies after a restart.', 'ok');
  };

  return (
    <Section title="General">
      <Row label="Show the start screen" hint="The picture gallery shown while a project is still empty.">
        <Switch label="Show the start screen" on={start} onChange={(v) => { setStart(v); saveStartScreenPref(v); }} />
      </Row>
      {isDesktop() && (
        <Row label="Updates" hint="RSMPS also checks by itself when it starts.">
          <button type="button" className="rs-btn" onClick={() => void checkNow(ed)}>Check for updates</button>
        </Row>
      )}
      {isDesktop() && (
        <Row label="Get beta updates" hint="Test new features early. Betas can have bugs. Turning this off moves you to the next full release when it comes out.">
          <Switch label="Get beta updates" on={beta} onChange={(v) => { setBeta(v); setBetaEnabled(localStorage, v); }} />
        </Row>
      )}
      <Row label="Key button: add to the existing Keyframes node" hint="On: keying a second setting of the same object adds a curve to the Keyframes node that already animates it. Off: every Key tap on a new setting makes its own node.">
        <Switch label="Key button: add to the existing Keyframes node" on={keyAddToExisting} onChange={(v) => setAppSettings({ keyAddToExisting: v })} />
      </Row>
      <Row label="Tips" hint="Bring back the small one-time hints you have already closed.">
        <button type="button" className="rs-btn" onClick={() => { forget(...TIP_KEYS); ed.toast('The tips will show again.', 'ok'); }}>Show tips again</button>
      </Row>
      <Row label="Start over" hint="Puts every setting back how it came. Your projects and media stay.">
        <button type="button" className="rs-btn rs-btn--danger" onClick={() => void resetEverything()}>Reset all settings</button>
      </Row>
    </Section>
  );
}
