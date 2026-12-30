import { useEffect, useState } from 'react';
import * as graphModule from '../engine/graph';
import { batchCount } from '../engine/graph';
import type { GraphDoc } from '../engine/types';
import { App } from './App';
import { bootIo } from './boot';
import { GraphController } from './graph/controller';
import { AppProvider, type AppCtx } from './store/context';
import { Editor, resolveProgramOutput } from './store/editor';
import { setPluginEditor } from './plugins/runtime';
import { createPlayerStore } from './store/playerStore';
import { PENDING_KEY, type PendingEdit } from './watchdog';
import { beginSafety, installSafety, pushView, safetyStore, watchMediaSaving } from './safety';
import { installProcesses } from './store/processes';
import { installCrowdRooms } from './store/crowdRooms';
import { installWallRooms } from './store/wallRooms';
import { installLiveRecord } from './store/liveRecord';
import { installProjectMedia } from './store/projectMedia';
import { ErrorBoundary } from './components/ErrorBoundary';
import { startSupportPrompt, startUpdateCheck } from './updateNotice';
import { NoWebGpu } from './responsive/NoWebGpu';
import { sdfViewFallback } from './lib/sdf-view';
import { orbitStore, turnOrbit } from './viewer/orbitStore';
import { readGoingOut } from './viewer/goingOut';
import { getLive } from './store/live';
import { orbitScope, withWorkCamera } from './viewer/orbitView';
import { cropEditStore, cropSelection, withCropOpen } from './viewer/cropView';
import { matchPickStore, withReference } from './viewer/matchPick';

/** A param edit whose render never finished last time (page reloaded within seconds): offer to revert it. */
function offerRecovery(ed: Editor): void {
  try {
    if (safetyStore.get().paused) return; // safe mode: the banner offers "Undo last change" instead
    const raw = localStorage.getItem(PENDING_KEY);
    localStorage.removeItem(PENDING_KEY);
    if (!raw) return;
    const p = JSON.parse(raw) as PendingEdit;
    if (Date.now() - p.at > 30000 || !ed.state.graph.nodes.some((n) => n.id === p.nodeId)) return;
    const show = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
    ed.toast(`The last change (${p.label}: ${show(p.oldValue)} → ${show(p.newValue)}) did not finish rendering last time. Revert it?`, 'error', [
      { label: 'Revert', run: () => ed.setParam(p.nodeId, p.key, p.oldValue) },
      { label: 'Keep', run: () => undefined },
    ]);
  } catch {
    /* ignore */
  }
}

type Boot = { status: 'loading' } | { status: 'error'; message: string } | { status: 'ready'; app: AppCtx };

export function Root() {
  const [boot, setBoot] = useState<Boot>({ status: 'loading' });

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    (async () => {
      try {
        const io = await bootIo();
        if (cancelled) return;
        beginSafety(); // safe start? (unclean last run, Shift, ?safe, "Reload in safe mode"): decides before anything renders
        const ed = new Editor(io);
        setPluginEditor(ed);
        const playerStore = createPlayerStore(io);
        const graphCtl = new GraphController();

        // keep the player and autosave in step with the document
        let lastGraph: GraphDoc | null = null;
        let lastView: string | null | undefined;
        let lastItem = -1;
        let lastActive: string | null | undefined;
        let lastPaused: boolean | null = null;
        let lastSel: readonly string[] | null = null;
        let lastOrbit: unknown = null;
        let lastOut: unknown = null;
        let lastCrop: unknown = null;
        let lastPick = matchPickStore.get();
        const live = getLive({ io, ed });
        let lastSaved: GraphDoc | null = null;
        let lastThumb = Date.now();
        const sync = () => {
          const s = ed.state;
          const active = resolveProgramOutput(s, io.registry).id;
          const paused = safetyStore.get().paused;
          let orbit = orbitStore.get();
          const out = readGoingOut(live);
          // the picture is going out (Output window, stream, recording): Orbit view is not allowed, the audience sees the scene camera
          if (out && orbit.on) {
            turnOrbit(false);
            orbit = orbitStore.get();
          }
          const cropOff = cropEditStore.get();
          const pick = matchPickStore.get();
          if (s.graph === lastGraph && pick === lastPick && s.viewedNodeId === lastView && s.item === lastItem && active === lastActive && paused === lastPaused && s.selection === lastSel && orbit === lastOrbit && out === lastOut && cropOff === lastCrop) return;
          lastPick = pick;
          lastCrop = cropOff;
          lastOrbit = orbit;
          lastOut = out;
          lastSel = s.selection;
          lastActive = active;
          lastPaused = paused;
          const graphChanged = s.graph !== lastGraph;
          const edited = s.graph !== lastSaved;
          lastSaved = s.graph;
          lastGraph = s.graph;
          lastView = s.viewedNodeId;
          lastItem = s.item;
          const shown = sdfViewFallback(s.graph, s.viewedNodeId, io.registry) ?? s.viewedNodeId;
          // Orbit view: the PLAYER'S copy of the graph looks through the work camera; the document, export and saved file keep the real one
          const forPlayer = orbit.on && !out ? withWorkCamera(s.graph, shown, orbit.cam, io.registry, [], orbitScope(s.graph, s.path, s.selection, io.registry)) : s.graph;
          // Crop on the picture: while its frame is up the viewer's copy of the graph lets that Crop node pass its input through, so the
          // whole picture shows; the document, exports and everything that goes out keep the real, cropped graph
          const crop = out ? null : cropSelection(s.level, s.path, s.selection, s.viewedNodeId, cropOff.off);
          const cropped = crop?.state === 'edit' ? withCropOpen(forPlayer, crop.fullId) : forPlayer;
          // Match Cut, Draw pattern: the viewer's copy shows the reference picture unmoved, to draw the box on
          const forView = !out && pick.node && pick.node === s.viewedNodeId ? withReference(cropped, pick.node) : cropped;
          pushView(io.player, { graph: forView, node: shown, item: s.item, itemCount: batchCount(s.graph, io.registry), activeOutput: active, selection: s.selection }, paused);
          void graphChanged;
          if (edited && s.activeProject && !s.switching) {
            if (ed.skipSave) ed.skipSave = false;
            else {
              io.projects.saveProject(s.activeProject, s.graph);
              ed.touchActive();
              if (Date.now() - lastThumb > 30000) {
                lastThumb = Date.now();
                const pid = s.activeProject;
                io.player.snapshot().then((b) => b && ed.state.activeProject === pid && io.projects.saveProject(pid, ed.state.graph, b)).catch(() => undefined);
              }
            }
          }
        };
        // Saved state for live nodes (NodeDef.persistState): every few seconds, and when the page is hidden, what they kept goes into their params
        const persistTimer = window.setInterval(() => ed.persistLiveState(), 4000);
        const persistNow = () => {
          if (document.visibilityState === 'hidden') ed.persistLiveState();
        };
        document.addEventListener('visibilitychange', persistNow);
        window.addEventListener('pagehide', persistNow);
        const unsub = ed.store.subscribe(sync);
        const unsubSafety = safetyStore.subscribe(sync);
        const unsubOrbit = orbitStore.subscribe(sync);
        const unsubCrop = cropEditStore.subscribe(sync);
        const unsubPick = matchPickStore.subscribe(sync);
        const unsubOut = [live.output.store, live.stream.store, live.recorder.store].map((st) => st.subscribe(sync));
        const unreg = io.registry.subscribe(() => {
          lastGraph = null; // plugin installed/removed: re-evaluate
          sync();
        });

        await ed.initProjects();
        offerRecovery(ed);
        const offMediaSaving = watchMediaSaving(ed, io.library);
        sync();

        const app: AppCtx = { io, ed, playerStore, graphCtl };
        // Screenshot / QA scripts (scripts/screenshots) drive the editor through this handle; present only in dev and in a build made with VITE_RSMPS_QA=1.
        if (import.meta.env.DEV || import.meta.env.VITE_RSMPS_QA) (window as unknown as { __rsmps?: unknown }).__rsmps = { io, ed, playerStore, graphCtl, graph: graphModule, orbit: orbitStore };
        const uninstall = installSafety(app);
        const uninstallProcesses = installProcesses(app);
        const uninstallCrowdRooms = installCrowdRooms(app);
        const uninstallWallRooms = installWallRooms(app);
        const offAudioProblem = io.player.onAudioProblem((msg) => ed.toast(msg, 'error'));
        const cancelUpdate = startUpdateCheck(ed);
        const cancelThanks = startSupportPrompt(ed);
        const uninstallLiveRecord = installLiveRecord(app);
        const uninstallProjectMedia = installProjectMedia(app);
        stop = () => {
          uninstallLiveRecord();
          uninstallProjectMedia();
          offAudioProblem();
          offMediaSaving();
          cancelUpdate();
          cancelThanks();
          uninstall();
          uninstallProcesses();
          uninstallCrowdRooms();
          uninstallWallRooms();
          unsubSafety();
          unsubOrbit();
          unsubCrop();
          unsubPick();
          unsubOut.forEach((u) => u());
          unsub();
          unreg();
          window.clearInterval(persistTimer);
          document.removeEventListener('visibilitychange', persistNow);
          window.removeEventListener('pagehide', persistNow);
        };
        setBoot({ status: 'ready', app });
      } catch (err) {
        if (!cancelled) setBoot({ status: 'error', message: err instanceof Error ? err.message : String(err) });
      }
    })();
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  if (boot.status === 'loading') {
    return (
      <div className="rs-boot">
        <img src={`${import.meta.env.BASE_URL}ripscorpy-logo.png`} alt="" width={96} height={96} />
        <div className="rs-boot__word">RSMPS</div>
        <div className="rs-boot__msg">Starting the GPU engine…</div>
      </div>
    );
  }
  if (boot.status === 'error' && /webgpu|adapter|gpu/i.test(boot.message)) return <NoWebGpu message={boot.message} />;
  if (boot.status === 'error') {
    return (
      <div className="rs-boot rs-boot--error" role="alert">
        <img src={`${import.meta.env.BASE_URL}ripscorpy-logo.png`} alt="" width={96} height={96} />
        <div className="rs-boot__word">Cannot start</div>
        <p className="rs-boot__big">{/webgpu|adapter|gpu/i.test(boot.message) ? 'RSMPS needs WebGPU, and this browser could not provide it.' : 'RSMPS could not start.'}</p>
        <p className="rs-boot__msg">{boot.message}</p>
        {/webgpu|adapter|gpu/i.test(boot.message) && (
        <ul className="rs-boot__list">
          <li>Use a recent Chrome or Edge (113 or newer), or another browser with WebGPU enabled.</li>
          <li>Make sure hardware acceleration is turned on in the browser settings.</li>
          <li>Serve the page from localhost or https: WebGPU is disabled on plain http.</li>
        </ul>
        )}
        <button className="rs-btn rs-btn--primary" onClick={() => location.reload()}>Try again</button>
      </div>
    );
  }
  return (
    <AppProvider value={boot.app}>
      <ErrorBoundary app={boot.app}>
        <App />
      </ErrorBoundary>
    </AppProvider>
  );
}
