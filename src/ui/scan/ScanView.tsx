import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import { setPanelOpen } from '../store/panels';
import type { ScanPageState, ScanProgressHooks, ScanResult } from '../../io/api';
import { Icon } from '../components/Icon';
import { MenuButton, type MenuItem } from '../components/Menu';
import { useApp, useEd } from '../store/context';
import { emptySession, loadSession, photoFiles, saveSession } from './session';
import { pruneScanTabs, scanBarState, scanTab } from './scanTabs';
import { TextureScan } from './TextureScan';
import { PhoneScanLine, PhoneScanPanel } from './PhoneScanPanel';
import { encodeSpriteJpeg, type PhoneScanController } from '../../io/phone-scan';
import { analyzeOptionsOf } from './exportOptions';
import { ScanEmpty } from './ScanEmpty';
import { loadScanSamples } from './samples';
import { ScanProgressBar } from './ScanProgress';
import { ScanResultView } from './ScanResult';
import { ScanHelp } from './ScanHelp';
import { NextRoundDialog } from './NextRoundDialog';
import './scan.css';

export function ScanView() {
  const { io, ed } = useApp();
  const tabId = useEd((s) => s.activeProject);
  // Everything a scan project shows lives in its ScanTab (scanTabs.ts), not in this component: leaving the Scan screen keeps the
  // analysed pages and lets a running scan finish, and coming back shows them at once.
  const tab = scanTab(tabId ?? '');
  const [, redraw] = useReducer((n: number) => n + 1, 0);
  useEffect(() => tab.subscribe(redraw), [tab]);
  const { progress, result, busy } = tab;
  const { setProgress, setBusy, ref, session, timing, abortRef } = tab;
  // scan projects that were closed: cancel their scans and release their pages
  const openIds = useEd((s) => s.projects.map((p) => p.id).join(' '));
  useEffect(() => void pruneScanTabs(openIds.split(' ').filter(Boolean)), [openIds]);
  /** Hooks for one scan run: progress into state, and a controller that Cancel and leaving the tab abort. */
  const track = useCallback((): ScanProgressHooks => {
    abortRef.current?.abort();
    const ac = new AbortController();
    abortRef.current = ac;
    return {
      signal: ac.signal,
      onProgress: (e) => {
        if (ac.signal.aborted) return;
        setProgress((p) => {
          const same = p && p.total === e.total;
          const states: ScanPageState[] = same ? p.states.slice() : Array.from({ length: e.total }, () => 'queued' as const);
          const names = same ? p.names.slice() : Array.from({ length: e.total }, () => '');
          states[e.index] = e.state;
          names[e.index] = e.fileName;
          return { names, states, completed: e.completed, total: e.total, concurrency: e.concurrency };
        });
      },
    };
  }, [abortRef, setProgress]);
  const finishTracking = () => {
    abortRef.current = null;
    setProgress(null);
  };
  const [over, setOver] = useState(false);
  const [textureMode, setTextureMode] = useState(false);
  const [phoneOpen, setPhoneOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const [nextRound, setNextRound] = useState(false);
  const [dockEl, setDockEl] = useState<HTMLElement | null>(null);
  const [lightBusy, setLightBusy] = useState(false);
  const [phoneToken, setPhoneToken] = useState('');
  const phoneController = useRef<PhoneScanController | null>(null);
  /** Timing chosen in the Frames section: baked into the hidden working sequence, so the "Scanned frames" source plays with the right holds. */
  const timingTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const fileIn = useRef<HTMLInputElement>(null);
  const addIn = useRef<HTMLInputElement>(null);
  const tabName = useEd((s) => s.projects.find((p) => p.id === s.activeProject)?.name ?? 'Scan');
  const saveTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const persist = useCallback(() => {
    clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => { if (tabId) saveSession(io, tabId, session.current); }, 500);
  }, [io, tabId]);
  const onOptions = useCallback((o: Record<string, unknown>) => { session.current.options = { ...session.current.options, ui: o }; persist(); }, [persist]);

  /** Keep the hidden working sequence (what the scan project's graph reads) in step with the analysis. */
  const attach = useCallback(async (r: ScanResult) => {
    if (!tabId) return;
    try {
      // one hidden sequence per paper layer (a single one for ordinary sheets)
      const count = r.layerFrames?.length ?? 1;
      for (let layer = 0; layer < count; layer++) {
        const asset = await io.scan.attach(tabId, r, { name: tabName, fps: r.report.fps || 12, layer, shootOn: timing.current.shootOn, holds: timing.current.holds.map((h) => h ?? 0) });
        if (layer === 0) {
          session.current.committedAssetId = asset.id;
          // The clean-up graph may already exist: keep its length in step with the holds. Only while this scan project is the open
          // one (a scan that finishes in the background must not change the project the owner is looking at): otherwise on return.
          if (ed.state.activeProject !== tabId) tab.pendingDuration = asset.duration;
          else if (ed.state.graph.nodes.length) ed.setProject({ duration: asset.duration });
        }
      }
      persist();
    } catch (err) {
      ed.toast(`Could not prepare the frames for clean-up: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }, [io, ed, tabId, tabName, persist, tab, session, timing]);
  // back on this scan project: apply the length a background scan was waiting to set
  useEffect(() => {
    if (tab.pendingDuration === null || ed.state.activeProject !== tabId) return;
    const d = tab.pendingDuration;
    tab.pendingDuration = null;
    if (ed.state.graph.nodes.length) ed.setProject({ duration: d });
  });
  const onTiming = useCallback((t: { shootOn: number; holds: (number | null)[] }) => {
    const changed = t.shootOn !== timing.current.shootOn || JSON.stringify(t.holds) !== JSON.stringify(timing.current.holds);
    timing.current = t;
    if (changed && ref.current) {
      clearTimeout(timingTimer.current);
      timingTimer.current = setTimeout(() => { if (ref.current) void attach(ref.current); }, 500);
    }
  }, [attach]);
  // what the Frames section starts from: the options stored with the scan (also after leaving the screen and coming back)
  const restoredOptions = (session.current.options?.ui as Record<string, unknown>) ?? {};

  // Open a saved scan: once per scan project (also after a page reload), not on every visit to the screen.
  useEffect(() => {
    if (!tabId || tab.loaded) return;
    tab.loaded = true;
    void loadSession(io, tabId).then(async (s) => {
      session.current = s;
      if (!s.photos.length) return;
      setBusy('Restoring your scan…');
      try {
        tab.setResult(await io.scan.restore({ ...s, options: { ...s.options, analyze: analyzeOptionsOf(s) } }, track()));
      } catch (err) {
        if (!(err instanceof Error && err.name === 'AbortError')) ed.toast(`Could not restore the scan: ${err instanceof Error ? err.message : String(err)}`, 'error');
      } finally {
        setBusy(null);
        finishTracking();
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tabId]);

  const replace = tab.setResult;

  const analyze = async (list: FileList | File[], append = false) => {
    const added = Array.from(list).filter((f) => f.type.startsWith('image/') || /\.(jpe?g|png|webp|heic|tiff?)$/i.test(f.name));
    if (!added.length) return ed.toast('Choose photos or scans (JPEG, PNG, WebP…) of the printed sheets.', 'error');
    // a next round adds its photos to the ones already analysed; frames are placed by their printed numbers, later rounds replace earlier ones
    const files = append ? [...photoFiles(session.current), ...added] : added;
    setBusy(`Looking for the page markers in ${files.length} photo${files.length === 1 ? '' : 's'}…`);
    try {
      const r = await io.scan.analyze(files, analyzeOptionsOf(session.current), track());
      replace(r);
      session.current = { ...session.current, photos: files.map((f) => ({ name: f.name, blob: f })), manual: append ? session.current.manual : {} };
      persist();
      await attach(r);
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') ed.toast('Scan canceled.', 'ok');
      else ed.toast(`Scan failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(null);
      finishTracking();
      // finished while another tab was open: say so, the result is waiting in the scan project
      if (ed.state.activeProject !== tabId && tab.result) ed.toast(`The scan in "${tabName}" is ready.`, 'ok');
    }
  };

  /** "Even out lighting" changed: keep the choice with the scan and read the same photos again (manual corrections are re-applied). */
  const setFlatten = async (on: boolean) => {
    if (!session.current.photos.length || busy) return;
    session.current.options = { ...session.current.options, analyze: { ...session.current.options.analyze, flatten: on } };
    persist();
    setLightBusy(true);
    setBusy('Reading your photos again…');
    try {
      const r = await io.scan.restore({ ...session.current, options: { ...session.current.options, analyze: analyzeOptionsOf(session.current) } }, track());
      replace(r);
      await attach(r);
    } catch (err) {
      if (!(err instanceof Error && err.name === 'AbortError')) ed.toast(`Could not read the photos again: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(null);
      finishTracking();
      setLightBusy(false);
    }
  };

  /** Scan with phone: photos from the linked phone join this scan project through the same parallel pool as "Add photos…". */
  const phoneLive = useRef({ track, attach, replace, persist });
  phoneLive.current = { track, attach, replace, persist };
  useEffect(() => {
    const store = io.phone.scan;
    if (!phoneToken || !store) return;
    const { controller, detach } = store.attach(phoneToken, {
      scan: io.scan,
      current: () => ref.current,
      adopt: async (r, files, mode) => {
        const live = phoneLive.current;
        live.replace(r);
        const photos = files.map((f) => ({ name: f.name, blob: f as Blob }));
        session.current = mode === 'append' ? { ...session.current, photos: [...session.current.photos, ...photos] } : { ...session.current, photos, manual: {} };
        live.persist();
        await live.attach(r);
      },
      previousFiles: () => photoFiles(session.current),
      hooks: () => phoneLive.current.track(),
      busy: (on) => {
        if (on) setBusy('Scanning photos from your phone…');
        else {
          setBusy(null);
          finishTracking();
        }
      },
      analyzeOptions: () => analyzeOptionsOf(session.current),
      encodeSprite: encodeSpriteJpeg,
    });
    phoneController.current = controller;
    return () => {
      phoneController.current = null;
      detach();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [io, phoneToken]);

  const openPrint = () => {
    const out = io.registry.list().find((d) => d.category === 'output' && ((d.params as Record<string, { options?: { value: string }[] }>).kind?.options ?? []).some((o) => o.value === 'print'));
    const existing = ed.state.graph.nodes.find((n) => n.type === out?.id);
    let id = existing?.id ?? null;
    if (!id && out) id = ed.addNodeAt(out.id, { x: 400, y: 0 });
    if (!id) return ed.toast('No output node supports printing.', 'error');
    ed.setParam(id, 'kind', 'print');
    ed.select([id]);
    setPanelOpen('inspector', true);
    ed.setMode('edit');
  };

  const bar = scanBarState(busy, progress);
  const pickPhone = () => setPhoneOpen((o) => !o);
  const startOver = () => { replace(null); session.current = emptySession(); persist(); };
  const choose = () => fileIn.current?.click();
  /** "Try sample sheets": the bundled photos go the same way as chosen ones. */
  const trySample = async () => {
    setBusy('Loading the sample sheets…');
    let files: File[];
    try {
      files = await loadScanSamples();
    } catch {
      setBusy(null);
      return ed.toast('Could not load the sample sheets. Check your connection and try again.', 'error');
    }
    await analyze(files);
  };
  const first: MenuItem[] = [
    ...(result ? [{ label: 'Replace all photos…', onClick: choose, disabled: !!busy }] : []),
    { label: 'Use my phone\'s camera…', onClick: () => setPhoneOpen(true) },
    ...(result ? [{ label: 'Print next round…', onClick: () => setNextRound(true) }] : []),
    { label: 'Print blank sheets…', onClick: () => ed.openDialog('blankSheets') },
    { label: 'Make a paper texture…', onClick: () => setTextureMode(true) },
    { label: 'Print settings…', onClick: openPrint },
    { label: 'How to print and photograph', onClick: () => setHelp(true) },
    ...(result ? [{ sep: true }, { label: 'Start over', onClick: startOver }] : []),
  ];

  return (
    <div
      className={`rs-sc${over ? ' is-drop' : ''}`}
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setOver(true); } }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => { setOver(false); if (e.dataTransfer.files.length) { e.preventDefault(); void analyze(e.dataTransfer.files); } }}
    >
      <div className="rs-sc__main">
        <header className="rs-sc__bar">
          {result && <h2 className="rs-sc__name" title={tabName}>{tabName}</h2>}
          <span className="rs-sc__spacer" />
          {result && <button className="rs-btn" onClick={() => addIn.current?.click()} disabled={!!busy} title="Photos of another sheet or round join this scan"><Icon name="plus" /> Add photos…</button>}
          <MenuButton items={first} className="rs-btn rs-btn--icon rs-sc__more" ariaLabel="More" title="More"><Icon name="more" size={16} /></MenuButton>
        </header>
        <input ref={addIn} type="file" hidden multiple accept="image/*" onChange={(e) => { if (e.target.files) void analyze(e.target.files, true); e.target.value = ''; }} />
        <input ref={fileIn} type="file" hidden multiple accept="image/*" onChange={(e) => { if (e.target.files) void analyze(e.target.files); e.target.value = ''; }} />

        {phoneOpen && <PhoneScanPanel token={phoneToken} onToken={setPhoneToken} onClose={() => setPhoneOpen(false)} />}
        {phoneToken && <PhoneScanLine token={phoneToken} hasResult={!!result} onPreview={() => phoneController.current?.requestPreview()} />}
        {textureMode && <TextureScan onClose={() => setTextureMode(false)} />}
        {bar && <ScanProgressBar bar={bar} progress={progress} onCancel={() => abortRef.current?.abort()} />}

        {!result && !busy && !textureMode && (
          <ScanEmpty over={over} phoneOpen={phoneOpen} onChoose={choose} onSample={() => void trySample()} onPhone={pickPhone} onBlank={() => ed.openDialog('blankSheets')} onTexture={() => setTextureMode(true)} onHelp={() => setHelp(true)} />
        )}

        {result && (
          <ScanResultView
            result={result}
            defaultName={tabName}
            initial={restoredOptions}
            onOptions={onOptions}
            onTiming={onTiming}
            onResult={(r) => { replace(r); void attach(r); }}
            onManual={(pageIndex, input) => { session.current.manual = { ...session.current.manual, [pageIndex]: input }; persist(); }}
            flatten={analyzeOptionsOf(session.current).flatten !== false}
            onFlatten={(on) => void setFlatten(on)}
            lightBusy={lightBusy || !!busy}
            dockEl={dockEl}
          />
        )}
      </div>
      {result && <div className="rs-sc__dock" ref={setDockEl} />}
      {help && <ScanHelp onClose={() => setHelp(false)} />}
      {nextRound && result && <NextRoundDialog result={result} name={tabName} onClose={() => setNextRound(false)} />}
    </div>
  );
}
