/**
 * Entry point of the IO layer. `createIo()` wires the GPU device, registry, library, engine, player,
 * exporter, plugin manager and project store together.
 */
import { Registry } from '../engine/define';
import { Engine } from '../engine/engine';
import { Gpu, createBrowserDevice } from '../engine/gpu/gpu';
import { batchCount } from '../engine/graph';
import { audioRow } from './export-codecs';
import { encodeAudioOwn } from './own-export';
import { totalFramesOf } from './util';
import { registerBuiltins } from '../engine/nodes';
import type { Io, CreateIo } from './api';
import { assetIdsOf } from './asset-ids';
import { createAudioBridge } from './audio-bridge';
import { ExporterImpl } from './exporter';
import { AddonsImpl } from './addons';
import { createSplatTrainHost } from './splat-train';
import { createCameraTrackHost } from './camera-track';
import { DesktopClient, isDesktop } from './desktop';
import { MemoryGovernor, defaultBudget, defaultRamBudget } from './memory';
import { RamColdStore } from './ram-store';
import { BakeImpl } from './bake';
import { BAKE_OWNER, ProcessRuntime } from './processes';
import type { CacheQuality } from './pixel-codec';
import { GpuRecovery, GpuWatch } from './gpu-watch';
import { EvalGate } from './gate';
import type { EvalRequest } from '../engine/engine';
import { Library } from './library';
import { cameraPermission, listVideoInputs, onVideoDevicesChanged } from './live';
import { renameCamera } from './camera-catalogue';
import { LiveRecordController } from './live-record';
import { WorldArController } from './world-ar/controller';
import { PlayerImpl } from './player';
import { PluginManagerImpl } from './plugins';
import { NodePresetStore } from './node-presets';
import { processParamsPatch } from '../engine/process';
import { ProjectStoreImpl } from './projects';
import { PhoneLink } from './phone';
import { CrowdService } from './crowd';
import { DesktopBuiltInRelay } from './builtin-relay';
import { WallService } from './wall';
import { DeviceSensors, THIS_DEVICE } from './device-sensors';
import { PhoneAudioRouter } from './phone-audio';
import { ScreenCaptures } from './screen-capture';
import { ScreenAudioRouter, screenCaptureIds } from './screen-audio';
import { WebPageAudioRouter, WebPages } from './webpage';
import { RecordingController } from './recording';
import { PathRouter } from './picture-tap';
import { FreezeCatches } from './freeze-catches';
import type { GraphDoc } from '../engine/types';
import { SignalRouter } from './signals';
import { readGameControl } from './game-input';
import { ScanImpl } from './scan';
import { installDepthAi } from './depth-ai';
import { installNedoWeights } from './nedo-weights';
import { installFaceDetect } from './face-detect';
import { installBodyPose } from './body-pose';
import { installHands } from './hands';
import { installAnimalPose } from './animal-pose';
import { installFindObjects } from './find-objects';
import { installPersonMask } from './person-mask';
import { installFaceCapture } from './face-capture';
import { installAiMaskAi } from './ai-mask-ai';
import { installRegionAi } from './match-region-ai';
import { installDatamosh } from './datamosh-codec';
import { installStyleAi } from './style-ai';

export { assetIdsOf };

export const createIo: CreateIo = async () => {
  const device = await createBrowserDevice();
  const watch = new GpuWatch();
  watch.attach(device);
  const gpu = new Gpu(device);
  const registry = new Registry();
  registerBuiltins(registry);

  const library = new Library(gpu);
  const engine = new Engine(gpu, registry, library);
  // System-RAM tier: expensive results the GPU cache would evict are kept here (compressed, exact) instead of being recomputed.
  const cold = new RamColdStore(0);
  engine.setColdStore(cold);
  library.onInvalidate = () => engine.clear();
  const gate = new EvalGate(engine);
  const audio = createAudioBridge();
  const router = new SignalRouter();
  router.live = (id, name) => audio.signal(id, name);
  router.game = readGameControl;
  library.signals = router;
  // Picture to sound: drawings published by Outlines to Audio go to the audio engine (and are kept per frame during an export)
  const paths = new PathRouter();
  paths.live = (id, path) => audio.setPath(id, path);
  library.paths = paths;

  // Late-bound: the governor needs the player, the player reports the governor's numbers.
  let governor!: MemoryGovernor;
  const phoneAudio = new PhoneAudioRouter((id, stream) => audio.setLiveStream(id, stream));
  // Screen Capture: the kept captures, and their sound into the audio engine; a capture whose node is gone is stopped
  const screens = new ScreenCaptures();
  const screenAudio = new ScreenAudioRouter((id, stream) => audio.setLiveStream(id, stream), (captureId) => screens.source(captureId)?.stream ?? null);
  screens.subscribe(() => screenAudio.refresh());
  library.live.screen = screens;
  // Browser Source nodes (desktop app only): the pages the app draws off screen, and their sound into the audio engine
  const webPages = isDesktop() ? new WebPages() : null;
  const webPageAudio = webPages ? new WebPageAudioRouter((id, stream) => audio.setLiveStream(id, stream), webPages) : null;
  if (webPages) {
    library.live.webpage = webPages;
    webPages.subscribe(() => webPageAudio?.refresh());
    window.addEventListener('pagehide', () => webPages.closeAll());
  }
  const graphAudio = {
    setGraph(g: import('../engine/types').GraphDoc) {
      governor?.clearFloor();
      phoneAudio.setGraph(g);
      screens.keepOnly(screenCaptureIds(g));
      screenAudio.setGraph(g);
      webPageAudio?.setGraph(g);
    },
  };
  const player = new PlayerImpl({ gpu, gate, registry, audio, library, router, paths, phoneAudio: graphAudio, memory: { snapshot: () => governor.snapshot(), relieve: () => governor.relieve() } });
  library.liveNow = () => player.nowSeconds();
  router.onExportEnd = () => player.invalidate();
  library.subscribe(() => player.invalidate());

  const adapterInfo = (device as unknown as { adapterInfo?: { vendor?: string; architecture?: string; description?: string } }).adapterInfo;
  const deviceMemoryGB = (navigator as unknown as { deviceMemory?: number }).deviceMemory;
  // for when privacy protection hides the adapter info: is this a phone or tablet (a touch-screen laptop's main pointer stays fine)
  const mobile =
    (navigator as unknown as { userAgentData?: { mobile?: boolean } }).userAgentData?.mobile === true || window.matchMedia?.('(pointer: coarse)').matches === true;
  governor = new MemoryGovernor(
    {
      gpu,
      exclusive: (fn) => gate.exclusive(fn),
      setEngineBudget: (b) => void gate.setCacheBudget(b),
      clearEngine: () => gate.clearEngine(true), // memory pressure, not an edit: expensive results move to the RAM tier
      setPlayerBudget: () => undefined, // finished frames no longer live on the GPU (see setRamBudgets)
      setRamBudgets: (frames, coldBytes) => {
        player.setCacheBudget(frames);
        cold.setMaxBytes(coldBytes);
      },
      ramUsed: () => player.cacheBytes + cold.bytes,
      dropRam: () => {
        player.dropFrameCache();
        cold.clear();
      },
      dropPlayerFrames: () => player.dropFrameCache(),
      setMediaBudget: (b) => void library.setFrameBudget(b),
      dropMediaFrames: () => library.dropFrames(),
      isPlaying: () => player.isPlaying,
      engineBytes: () => engine.cachedBytes,
      workingDrops: () => engine.workingDrops,
    },
    defaultBudget({ vendor: adapterInfo?.vendor, architecture: adapterInfo?.architecture, description: adapterInfo?.description, deviceMemoryGB, mobile, maxBufferSize: device.limits?.maxBufferSize }),
    undefined,
    defaultRamBudget(deviceMemoryGB),
  );
  const QUALITY_KEY = 'rsmpsCacheQuality';
  const readQuality = (): CacheQuality => {
    try {
      return localStorage.getItem(QUALITY_KEY) === 'lossless' ? 'lossless' : 'compressed';
    } catch {
      return 'compressed';
    }
  };
  player.setCacheQuality(readQuality());
  governor.start();
  const desktop = isDesktop() ? new DesktopClient() : null; // the packaged app's add-ons and FFmpeg export; never touched on the web
  const exporter = new ExporterImpl({ gpu, gate, registry, library, audio, router, paths, player, watch, governor, ffmpeg: desktop });

  // A lost GPU device is replaced in place: the Gpu object (and so engine, library, player) keeps working, all caches and texture
  // handles are dropped, the canvas is reconnected and the current view renders again. Editor state is untouched.
  const adopt = async () => {
    const next = await createBrowserDevice();
    // Let a drawing that is still running on the lost card finish (it fails fast there) so nothing of it meets the new device.
    await engine.idle();
    gpu.replaceDevice(next);
    watch.attach(next);
    engine.forgetAll();
    library.onDeviceReset();
    exporter.onDeviceReset();
    player.onDeviceReset();
    watchLoss(next);
  };
  const watchLoss = (dev: GPUDevice) => {
    void dev.lost.then(async (info) => {
      try {
        await adopt();
      } catch {
        await new Promise((r) => setTimeout(r, 1000)); // one more try; the 'device' error is shown only when recovery fails twice in a row
        try {
          await adopt();
        } catch (err) {
          player.deviceLost(info.message || info.reason || String(err));
        }
      }
    });
  };
  watchLoss(device);
  const recovery = new GpuRecovery();
  watch.onError((m) => {
    player.reportGpuError(m);
    // A failed pooled texture stays in the pool and fails every frame after: rebuild the device (the loss handler adopts the new one).
    if (!player.isHeld && recovery.shouldReset(m, performance.now())) {
      try {
        gpu.device.destroy();
      } catch {
        /* already gone */
      }
    }
  });
  const phone = new PhoneLink(desktop);
  await phone.init();
  library.live.phone = phone;
  const crowd = new CrowdService(desktop ? new DesktopBuiltInRelay(desktop) : undefined);
  const wall = new WallService(crowd);
  library.live.crowd = crowd as never;
  // The motion sensors of this very device answer under a reserved session name. Reading one of its channels is what switches the
  // sensors on (and they switch off again a few seconds after the last read), so they only run while a node uses them.
  const sensors = new DeviceSensors(phone.motion.session(THIS_DEVICE));
  router.phone = (token, name) => {
    if (token === THIS_DEVICE) sensors.demand();
    return phone.motion.signal(token, name);
  };
  router.wall = (room, name) => wall.touchSignal(room, name);
  phone.onStream((token, stream) => phoneAudio.setStream(token, stream));
  const recording = new RecordingController(audio, player, library);
  const liveRecorder = new LiveRecordController({ live: library.live, add: (files) => library.add(files) });
  const plugins = new PluginManagerImpl(registry);
  const nodePresets = new NodePresetStore(registry, undefined, (n) => {
    const def = registry.get(n.type);
    return def?.process && n.type !== 'group' ? processParamsPatch(def, null) : null;
  });
  void nodePresets.restore();
  const purgeOwned = (id: string, kind: 'graph' | 'scan' | 'game') => {
    processes.cancelAll(id); // jobs of a project that is gone
    if (kind === 'scan') void library.removeOwned(id);
    // Baked regions of a closed project go with it.
    for (const a of library.list({ includeHidden: true }) as { owner?: string }[]) {
      if (a.owner?.startsWith(`${BAKE_OWNER}${id}:`)) void library.removeOwned(a.owner);
    }
  };
  const projects = new ProjectStoreImpl(registry);
  projects.onPurge = purgeOwned;
  projects.media = library;

  // Process mode: one scheduler for every long job (bake, clip analysis...). Bake is a thin layer over it.
  const processes = new ProcessRuntime({ engine, gpu, registry, gate, library, player, governor, activeProject: () => projects.activeId() });
  library.liveProcess = (id) => processes.live(id);
  library.refineAllowed = () => !player.isPlaying; // a raytraced picture waits for playback to stop, so playback keeps its frame rate
  library.splatTrain = createSplatTrainHost() ?? undefined; // desktop app only: Splat from Video's COLMAP + Brush pipeline
  library.cameraTrack = createCameraTrackHost() ?? undefined; // desktop app only: Camera Tracker's COLMAP pipeline
  exporter.setProcesses(processes); // the export gate
  installDepthAi(() => gpu.device, () => player.redraw()); // AI Depth jobs find their model runtime here (nothing is loaded or downloaded until a job asks)
  installNedoWeights(); // Detailed cloth finds its weights here (nothing is loaded or downloaded until a cloth asks)
  installFaceCapture(); // Face Capture likewise (same package and WebAssembly as Body Pose, its own small model file)
  installHands(); // Hand Tracking likewise (its own model file)
  installBodyPose(); // Body Pose finds its model runtime here (the model file ships with the app; nothing loads until a node asks)
  installFindObjects(); // Object Detection: boxes and outlines, both models ship with the app and load on first use (nothing loads here)
  installAnimalPose(); // Animal Pose finds its two small models here (they ship with the app; nothing loads until a node asks)
  installPersonMask(); // Person Mask finds its model runtime here (model file ships with the app; nothing loads until a node asks)
  installFaceDetect(); // Face Tracker finds its model runtime here (the small model ships with the app; nothing loads until a node asks)
  installAiMaskAi(() => engine.clear()); // the AI Mask node finds its model runtime here (nothing is loaded or downloaded until it is used)
  installRegionAi(() => engine.clear()); // Match Cut's Custom region finds its model runtime here (nothing is loaded or downloaded until Find asks)
  installStyleAi(); // AI Style Transfer jobs find their model runtime here (nothing is loaded or downloaded until a job asks)
  installDatamosh(); // Codec Datamosh jobs find the browser's video encoder and decoder here (nothing is created until a job asks)
  player.subscribe(() => processes.poke()); // playback started / stopped: held jobs continue
  void projects.activeId().then((id) => processes.setActiveProject(id)).catch(() => undefined);
  const freezeCatches = new FreezeCatches(library, () => projects.activeId(), async (except) => {
    // every other project, open or recently closed: the graphs only (a scan project has none)
    const all = [...(await projects.listOpen()), ...(await projects.listClosed())].filter((p) => p.id !== except);
    const graphs: GraphDoc[] = [];
    for (const p of all) {
      const g = await projects.loadProject(p.id).catch(() => null);
      if (g && Array.isArray(g.nodes)) graphs.push(g);
    }
    return graphs;
  });
  library.catches = freezeCatches;
  const bake = new BakeImpl({ engine, gpu, registry, gate, library, player, governor, activeProject: () => projects.activeId() }, processes);

  const io: Io = {
    engine,
    bake,
    processes,
    registry,
    library,
    player,
    exporter,
    plugins,
    nodePresets,
    projects,
    scan: new ScanImpl(library, { memoryBudget: () => governor.getRam() }),
    memoryBudget: {
      get: () => governor.get(),
      set: (b) => governor.set(b),
      auto: () => governor.auto(),
      ramBudget: { get: () => governor.getRam(), set: (b) => governor.setRam(b), auto: () => governor.autoRam() },
      cacheQuality: {
        get: () => player.getCacheQuality(),
        set: (q) => {
          player.setCacheQuality(q);
          try {
            localStorage.setItem(QUALITY_KEY, q);
          } catch {
            /* lasts for this session */
          }
        },
      },
    },
    freeMemory: () => governor.freeMemory(),
    async switchProject(id) {
      await liveRecorder.finish('switch'); // a running live recording is stopped and saved: its stream is closed below
      await projects.flush(); // (a) the old project's pending save
      player.releaseCaches(); // (b) pause + audio off, (c) player frame cache
      audio.stop();
      const graph = await projects.loadProject(id);
      await gate.clearEngine(); // (c) engine cache (waits for an in-flight evaluation)
      library.releaseDecodedExcept(graph ? assetIdsOf(graph, registry) : new Set()); // (d)
      gpu.trim(); // (c) idle pooled textures of the old project
      await projects.setActive(id); // (e) works for graph and scan projects (a scan project without a graph yet returns null)
      processes.setActiveProject(id); // (f) jobs of the project that was left pause; this project's resume
      if (graph) void processes.prune(id, graph, { unreferenced: true }).catch(() => undefined); // (g) stored results nothing references any more (copies, undone bakes)
      return graph;
    },
    memory() {
      const st = gpu.stats();
      const cpu = library.cpuBytes();
      return {
        engineCacheBytes: (engine as unknown as { cacheBytes?: number }).cacheBytes ?? 0,
        gpuPoolBytes: st.categories['pooled-texture']?.bytes ?? 0,
        frameCacheBytes: player.cacheBytes,
        decodedMediaBytes: library.decodedBytes(),
        gpuTotalBytes: st.totalBytes,
        gpuPeakBytes: st.peakBytes,
        gpuByCategory: Object.fromEntries(Object.entries(st.categories).map(([k, v]) => [k, { count: v.count, bytes: v.bytes, peakBytes: v.peakBytes }])),
        gpuObjects: st.objects,
        gpuCaches: st.caches,
        gpuWorstScope: st.worstScope,
        gpuIdleBytes: st.idleBytes + st.scratchIdleBytes,
        ramBudgetBytes: governor.getRam(),
        ramFrameCacheBytes: player.cacheBytes,
        ramColdBytes: cold.bytes,
        ramColdRatio: cold.ratio,
        coldTier: engine.coldStats(),
        frameCache: { ...player.cacheStats, quality: player.getCacheQuality() },
        audioPcmBytes: cpu.audioPcmBytes,
        modelBytes: cpu.fileBytes,
      };
    },
    phone,
    crowd,
    wall,
    sensors,
    liveRecorder,
    screen: screens,
    ...(webPages ? { webpage: webPages } : {}),
    // nothing is asked of the browser until its `open()` is called from a button press
    freezeCatches,
    worldAr: new WorldArController({ gpu, gate, registry, add: (files) => library.add(files), holdPlayer: () => player.hold(), suspendCameras: (on) => library.setCamerasSuspended(on), cameraFeed: library.arCamera, depthFeed: library.arDepth }),
    take: {
      drawable: (source) => library.live.drawable(source),
      captureSignals(fps) {
        const t0 = performance.now();
        const got = router.startCapture(() => Math.floor(((performance.now() - t0) * fps) / 1000));
        return () => {
          router.stopCapture();
          return got.size ? got : null;
        };
      },
    },
    addons: new AddonsImpl(desktop),
    capabilities: () => new Set([...(phone.available ? (['local-server'] as const) : []), ...(desktop ? (['desktop'] as const) : [])]),
    stream: {
      supported: !!desktop,
      info: () => (desktop ? desktop.liveInfo() : Promise.resolve({ available: false, services: [], current: null, last: null })),
      start: (req) => (desktop ? desktop.liveStart(req) : Promise.reject(new Error('Going live needs the desktop app.'))),
      chunk: (id, bytes) => (desktop ? desktop.liveChunk(id, bytes) : Promise.reject(new Error('Going live needs the desktop app.'))),
      stop: (id) => (desktop ? desktop.liveStop(id) : Promise.resolve({ available: false, services: [], current: null, last: null })),
      audioStream: () => (audio.running ? audio.outputStream() : null),
      recordStream: () => (audio.running ? audio.recordStream() : null),
    },
    virtualOut: {
      supported: !!desktop,
      status: () => (desktop ? desktop.vcamStatus() : Promise.reject(new Error('This needs the desktop app.'))),
      setup: () => (desktop ? desktop.vcamPost('setup', 'The RSMPS Camera could not be set up.') : Promise.reject(new Error('This needs the desktop app.'))),
      remove: () => (desktop ? desktop.vcamPost('remove', 'The RSMPS Camera could not be removed.') : Promise.reject(new Error('This needs the desktop app.'))),
      cameraStart: (size) => (desktop ? desktop.vcamCameraStart(size) : Promise.reject(new Error('This needs the desktop app.'))),
      cameraStop: () => (desktop ? desktop.vcamPost('camera-stop', 'The camera could not be stopped.') : Promise.reject(new Error('This needs the desktop app.'))),
      frame: (bytes) => (desktop ? desktop.vcamFrame(bytes) : Promise.reject(new Error('This needs the desktop app.'))),
      micStart: () => (desktop ? desktop.vcamMic(true) : Promise.resolve()),
      micStop: () => (desktop ? desktop.vcamMic(false) : Promise.resolve()),
      audioStream: () => (audio.running ? audio.outputStream() : null),
    },
    devices: {
      list: (kind) => (kind === 'video-input' ? listVideoInputs() : audio.listDevices(kind)),
      setAudioOutput: (id) => audio.setOutputDevice(id),
      setDefaultMicrophone: (id) => audio.setDefaultInput?.(id),
      setDefaultCamera: (id) => library.live.setDefaultCamera(id),
      canChooseAudioOutput: () => audio.canChooseOutput(),
      cameraPermission: () => cameraPermission(),
      askCamera: () => library.live.askCamera(),
      cameraInfo: (source) => library.live.cameraInfo(source),
      applyCamera: (source, controls) => library.live.applyCamera(source, controls),
      testCamerasTogether: () => library.live.testCamerasTogether(),
      refreshCamera: (source) => library.live.refreshNow(source as never),
      cameraReport: () => library.live.cameraReport(),
      viewCamera: (source) => library.live.viewCamera(source as never),
      measureCameras: () => library.live.measureCameras(),
      renameCamera: (id, name) => renameCamera(id, name),
      onChanged: (l) => {
        const offs = [audio.onDevicesChanged(l), onVideoDevicesChanged(l)];
        return () => offs.forEach((off) => off());
      },
    },
    audio: {
      arm: (id, t) => recording.arm(id, t),
      record: () => recording.record(),
      stop: () => recording.stop(),
      recordingState: () => recording.recordingState(),
      onRecordingState: (l) => recording.onRecordingState(l),
      listDevices: (kind) => audio.listDevices(kind),
      onDevicesChanged: (l) => audio.onDevicesChanged(l),
      sendNote: (id, n, v, on) => audio.sendNote(id, n, v, on),
      renderLoop: async (graph) => {
        const duration = totalFramesOf(graph.project) / graph.project.fps;
        const pcm = await audio.renderOffline(graph, registry, (id) => library.assetAudio(id), { duration, loop: graph.project.loop });
        if (!pcm?.channels[0]?.length) return null;
        return new Blob(encodeAudioOwn(audioRow('wav')!, pcm) as BlobPart[], { type: 'audio/wav' });
      },
    },
    exclusive: (fn) => gate.exclusive(fn),
    async evaluate(graph, node, opts = {}) {
      const req: EvalRequest = {
        graph,
        node,
        port: opts.port,
        seconds: opts.seconds ?? 0,
        item: opts.item ?? 0,
        itemCount: batchCount(graph, registry),
        proxy: opts.proxy ?? 1,
        quality: opts.quality ?? 'preview',
        canvas: opts.canvas,
      };
      if (!opts.use) {
        const r = await gate.evaluate(req);
        opts.onVaries?.(!!r.varies);
        opts.onErrors?.(r.errors);
        return r.value;
      }
      const res = await gate.evaluateHeld(req);
      try {
        opts.onVaries?.(!!res.varies);
        opts.onErrors?.(res.errors);
        await opts.use(res.value);
      } finally {
        gate.drop(res);
      }
      return res.value;
    },
  };
  if (import.meta.env.DEV || import.meta.env.VITE_RSMPS_QA) (window as unknown as { __rsmpsIo?: Io }).__rsmpsIo = io; // dev-only handle for browser tests (also in a build made with VITE_RSMPS_QA=1: scripts/screenshots)
  return io;
};
