/**
 * Real-time host: one AudioWorkletNode runs the whole audio graph (see worklet.ts).
 * Main-thread duties only: AudioContext lifecycle, microphone, Web MIDI, shipping the graph, decoded
 * assets and transport to the worklet, and collecting meters. Not exercised by the headless tests.
 */
import type { Registry } from '../define';
import type { GraphDoc } from '../types';
import type { AudioAssetProvider, AudioDevice, AudioEngine, CreateAudioEngine, RecordedTake, RecordingState, TransportState } from './api';
import { isPermissionRefusal, micAttempts, worstMicState, type MicSettings, type MicState } from './mic-constraints';
import { toAudioAsset, transferableChannels } from './pcm';
import type { FromWorklet, ToWorklet } from './protocol';
import { MAX_MICS, WORKLET_NAME } from './protocol';
import { SlotAllocator } from './slots';
import { audioAssetIds, hasAudioOutput, hasSignalTap } from './runner';
import type { MidiEvent, OutlinePathData } from './types';
// Vite bundles the worklet (and everything it imports) as its own module and returns its URL.
// (`new URL('./worklet.ts', import.meta.url)` would copy the file unbundled in production builds.)
import workletUrl from './worklet.ts?worker&url';

function graphUses(graph: GraphDoc, registry: Registry, typeId: string): boolean {
  return graph.nodes.some((n) => n.type === typeId && !!registry.get(n.type)?.audio);
}

/**
 * Nodes that need a microphone opened for them: every Microphone node, and a Camera In once one of its sound outputs is
 * wired (adding a camera for its picture must not ask for the microphone). One list for "should we ask at all" and for
 * "which streams to open", so the two cannot disagree: they did, and a Camera In without a Microphone node stayed silent.
 */
export function micNodesOf(graph: GraphDoc, registry: Registry): GraphDoc['nodes'] {
  // A bypassed (switched off) microphone never opens the browser's microphone, same as the player's Mic button counts them.
  const camHeard = (id: string) => graph.edges.some((e) => e.from.node === id && (e.from.port === 'audio' || e.from.port === 'tap'));
  return graph.nodes.filter((n) => !n.bypass && (n.type === 'microphone' || (n.type === 'camera-in' && camHeard(n.id))) && !!registry.get(n.type)?.audio);
}

/**
 * iOS plays Web Audio in the "ambient" session by default, which the Silent switch mutes. Safari 16.4+ lets a page ask for
 * "playback" instead. Feature-detected: other browsers have no navigator.audioSession.
 */
function useLoudSession(): void {
  try {
    const session = (navigator as Navigator & { audioSession?: { type: string } }).audioSession;
    if (session && session.type !== 'playback') session.type = 'playback';
  } catch {
    /* not supported: sound still plays, only the Silent switch may mute it */
  }
}

class WebAudioEngine implements AudioEngine {
  private ctx: AudioContext | null = null;
  private node: AudioWorkletNode | null = null;
  private master: GainNode | null = null;
  private program: GainNode | null = null;
  /**
   * One live microphone per microphone node (up to MAX_MICS): node i's source feeds worklet INPUT i, and the runner is
   * told which node reads which input ('micSlots'). Each node has its own MediaStream, so nodes can use different
   * devices. A stream is reopened whenever its device or browser-processing options change.
   */
  private mics = new Map<string, { key: string; stream: MediaStream; source: MediaStreamAudioSourceNode }>();
  /** Worklet input slots shared by microphones AND live streams (phone audio): MAX_MICS in total. */
  private slots = new SlotAllocator(MAX_MICS);
  /** Streams handed in through setLiveStream, by node id. `source` exists only while the stream has an audio track and the engine runs. */
  private liveStreams = new Map<string, { stream: MediaStream; source: MediaStreamAudioSourceNode | null; resync: () => void }>();
  private micBusy = false;
  private micAgain = false;
  private deviceListeners = new Set<() => void>();
  private devicePlumbing = false;
  private midiProbe: MIDIAccess | null = null;
  private midi: MIDIAccess | null = null;
  private midiPending = false;
  private starting: Promise<void> | null = null;

  private graph: GraphDoc | null = null;
  private registry: Registry | null = null;
  private provider: AudioAssetProvider | null = null;
  private requested = new Set<string>();
  private transport: TransportState = { playing: false, seconds: 0, duration: 0, loop: false };
  private volume = 1;
  private sinkId = '';
  private tap: MediaStreamAudioDestinationNode | null = null;
  private recTap: MediaStreamAudioDestinationNode | null = null;
  private meters = new Map<string, [number, number]>();
  private signals = new Map<string, number>();
  /** The drawing last sent to the worklet per picture-to-sound node (identity), so an unchanged drawing is not sent again. Re-sent when the worklet restarts. */
  private pathsSent = new Map<string, OutlinePathData>();
  private recState: RecordingState = { armed: false, recording: false, phase: 'idle', seconds: 0, countIn: 0, level: [0, 0], nodeId: null, error: null };
  private pendingTake: ((take: RecordedTake | null) => void) | null = null;
  private disposed = false;
  private stateListeners = new Set<() => void>();

  isRunning(): boolean {
    return this.ctx?.state === 'running';
  }

  onStateChange(listener: () => void): () => void {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  }

  hasAudio(graph: GraphDoc, registry: Registry): boolean {
    return hasAudioOutput(graph, registry);
  }

  setGraph(graph: GraphDoc, registry: Registry): void {
    this.graph = graph;
    this.registry = registry;
    if (!this.node) return;
    this.post({ type: 'graph', doc: graph });
    this.loadAssets();
    void this.ensureLiveInputs();
  }

  setAssets(provider: AudioAssetProvider): void {
    this.provider = provider;
    this.requested.clear();
    if (this.node) this.loadAssets();
  }

  async start(): Promise<void> {
    if (this.disposed) return;
    useLoudSession();
    if (!this.starting) {
      this.starting = this.boot().catch((err) => {
        this.starting = null;
        throw err;
      });
    }
    await this.starting;
    if (this.ctx && this.ctx.state !== 'running') await this.ctx.resume();
    this.micRefused.clear(); // pressing play is a new try
    void this.ensureLiveInputs();
  }

  private async boot(): Promise<void> {
    const ctx = new AudioContext({ latencyHint: 'interactive' });
    this.ctx = ctx;
    ctx.addEventListener('statechange', () => this.stateListeners.forEach((l) => l()));
    await ctx.audioWorklet.addModule(workletUrl);
    const node = new AudioWorkletNode(ctx, WORKLET_NAME, { numberOfInputs: MAX_MICS, numberOfOutputs: 3, outputChannelCount: [2, 2, 2] });
    node.port.onmessage = (e: MessageEvent<FromWorklet>) => {
      const m = e.data;
      if (m.type === 'meters') {
        for (const [id, v] of Object.entries(m.meters)) this.meters.set(id, v);
      } else if (m.type === 'signals') {
        for (const [id, values] of Object.entries(m.signals)) for (const [name, v] of Object.entries(values)) this.signals.set(id + '\u0000' + name, v);
      } else if (m.type === 'recState') {
        this.recState = m.state;
      } else if (m.type === 'take') {
        this.pendingTake?.(m.take);
        this.pendingTake = null;
      } else if (m.type === 'error') {
        console.warn('Audio worklet error:', m.message);
      }
    };
    if (this.sinkId) await this.applySink(ctx).catch(() => false);
    const master = ctx.createGain();
    master.gain.value = this.volume;
    node.connect(master, 0).connect(ctx.destination);
    // The program mix (everything wired to Audio Output, every microphone included) feeds the stream at the same level as
    // the speakers' volume setting, like it always did; it is only connected to something once a stream is asked for.
    const program = ctx.createGain();
    program.gain.value = this.volume;
    node.connect(program, 2);
    this.node = node;
    this.master = master;
    this.program = program;
    for (const [nodeId, path] of this.pathsSent) this.post({ type: 'path', nodeId, path });
    this.post({ type: 'transport', ...this.transport });
    this.attachAllStreams();
    if (this.graph) {
      this.post({ type: 'graph', doc: this.graph });
      this.loadAssets();
    }
  }

  stop(): void {
    void this.ctx?.suspend();
    this.releaseAllMics();
    this.detachAllStreams(); // streams stay registered and re-attach on start
  }

  setTransport(state: TransportState): void {
    const itemChanged = (state.item ?? 0) !== (this.transport.item ?? 0);
    this.transport = { ...state, sync: undefined }; // replayed when the sound starts: then it is a plain seek
    this.post({ type: 'transport', ...state });
    if (itemChanged) this.loadAssets(); // Media In decodes only the current item's sound
  }

  setVolume(volume: number): void {
    this.volume = Math.max(0, volume);
    if (this.master && this.ctx) this.master.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.01);
    if (this.program && this.ctx) this.program.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.01);
  }

  /**
   * The record bus as a live stream: only the sound wired into Recorder nodes, at full level whatever the volume
   * setting is. Null while the engine is not running.
   */
  recordStream(): MediaStream | null {
    if (!this.ctx || !this.node) return null;
    if (!this.recTap) {
      this.recTap = this.ctx.createMediaStreamDestination();
      this.node.connect(this.recTap, 1);
    }
    return this.recTap.stream;
  }

  outputStream(): MediaStream | null {
    if (!this.ctx || !this.program) return null;
    if (!this.tap) {
      this.tap = this.ctx.createMediaStreamDestination();
      this.program.connect(this.tap);
    }
    return this.tap.stream;
  }

  canChooseOutput(): boolean {
    return typeof AudioContext !== 'undefined' && typeof (AudioContext.prototype as { setSinkId?: unknown }).setSinkId === 'function';
  }

  async setOutputDevice(id: string): Promise<boolean> {
    this.sinkId = id;
    if (!this.ctx) return this.canChooseOutput(); // applied when the engine starts
    return this.applySink(this.ctx).catch((err) => {
      console.warn('Could not play to the chosen output device:', err);
      return false;
    });
  }

  private async applySink(ctx: AudioContext): Promise<boolean> {
    const c = ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> };
    if (typeof c.setSinkId !== 'function') return false;
    await c.setSinkId(this.sinkId);
    return true;
  }

  armRecording(nodeId: string, target: { track: string; kind: 'audio' | 'midi' } | null): void {
    this.post({ type: 'arm', nodeId, target });
    this.recState = target
      ? { ...this.recState, armed: true, phase: 'armed', nodeId, error: null }
      : { armed: false, recording: false, phase: 'idle', seconds: 0, countIn: 0, level: [0, 0], nodeId: null, error: null };
  }

  startRecording(): void {
    const latency = this.ctx ? this.ctx.baseLatency + ((this.ctx as AudioContext & { outputLatency?: number }).outputLatency ?? 0) : 0;
    this.post({ type: 'recStart', latency: Number.isFinite(latency) ? latency : 0 });
    this.recState = { ...this.recState, recording: true, phase: 'recording', seconds: 0 };
  }

  stopRecording(): Promise<RecordedTake | null> {
    if (!this.node) return Promise.resolve(null);
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.pendingTake = null;
        resolve(null);
      }, 10000);
      this.pendingTake = (take) => {
        clearTimeout(timer);
        resolve(take);
      };
      this.post({ type: 'recStop' });
      this.recState = { ...this.recState, recording: false, phase: this.recState.armed ? 'armed' : 'idle' };
    });
  }

  recordingState(): RecordingState {
    return this.recState;
  }

  hasSignals(graph: GraphDoc, registry: Registry): boolean {
    return hasSignalTap(graph, registry);
  }

  signal(nodeId: string, name: string): number {
    return this.signals.get(nodeId + '\u0000' + name) ?? 0;
  }

  meter(nodeId: string): [number, number] | null {
    return this.meters.get(nodeId) ?? null;
  }

  setPath(nodeId: string, path: OutlinePathData | null): void {
    if (this.pathsSent.get(nodeId) === path) return; // the same drawing again: nothing to send
    if (path) this.pathsSent.set(nodeId, path);
    else this.pathsSent.delete(nodeId);
    this.post({ type: 'path', nodeId, path });
  }

  sendNote(nodeId: string, note: number, velocity: number, on: boolean): void {
    this.post({ type: 'note', nodeId, note, velocity, on });
  }

  dispose(): void {
    this.disposed = true;
    this.releaseAllMics();
    for (const id of [...this.liveStreams.keys()]) this.setLiveStream(id, null);
    this.deviceListeners.clear();
    if (this.midi) for (const input of this.midi.inputs.values()) input.onmidimessage = null;
    this.node?.disconnect();
    void this.ctx?.close();
    this.node = null;
    this.ctx = null;
    this.stateListeners.clear();
  }

  /* ------------------------------ internals ------------------------------ */

  private post(msg: ToWorklet, transfer: Transferable[] = []): void {
    this.node?.port.postMessage(msg, transfer);
  }

  private loadAssets(): void {
    const { graph, registry, provider, ctx } = this;
    if (!graph || !registry || !provider || !ctx) return;
    for (const id of audioAssetIds(graph, registry, this.transport.item ?? 0)) {
      if (this.requested.has(id)) continue;
      this.requested.add(id);
      provider(id)
        .then((pcm) => {
          if (!pcm || this.disposed) return;
          const a = toAudioAsset(pcm, ctx.sampleRate);
          const channels = transferableChannels(pcm, a); // never the provider's own arrays: a transfer would empty its cache
          this.post({ type: 'asset', id, sampleRate: a.sampleRate, channels, ...(a.video ? { video: a.video } : {}) }, [...new Set(channels.map((c) => c.buffer as ArrayBuffer))]);
        })
        .catch((err) => console.warn('Could not load audio asset', id, err));
    }
  }

  /** Ask for the microphone / MIDI only when the graph actually has a node that needs them. */
  private async ensureLiveInputs(): Promise<void> {
    const { graph, registry, ctx, node } = this;
    if (!graph || !registry || !ctx || !node) return;
    for (const id of [...this.liveStreams.keys()]) if (!graph.nodes.some((n) => n.id === id)) this.setLiveStream(id, null); // node removed
    this.attachAllStreams();
    if (micNodesOf(graph, registry).length > 0 || this.mics.size) await this.acquireMic(); // also closes streams of removed nodes
    if (graphUses(graph, registry, 'midi-device')) await this.acquireMidi();
  }

  /** Open, reopen or close microphone streams so they match the microphone nodes in the graph. Serialised. */
  private async acquireMic(): Promise<void> {
    if (this.micBusy) {
      this.micAgain = true;
      return;
    }
    this.micBusy = true;
    try {
      do {
        this.micAgain = false;
        await this.reconcileMics();
      } while (this.micAgain && !this.disposed);
    } finally {
      this.micBusy = false;
    }
  }

  private async reconcileMics(): Promise<void> {
    const { graph, registry, ctx, node } = this;
    if (!graph || !registry || !ctx || !node || !navigator.mediaDevices?.getUserMedia) return;
    const wanted = micNodesOf(graph, registry);
    // close streams of removed nodes or whose settings changed
    const want = new Map<string, { key: string; device: string; opts: MicSettings }>();
    for (const n of wanted) {
      const p = n.params as Record<string, unknown>;
      // a Camera In's `device` is its camera; its microphone is chosen separately
      const dev = n.type === 'camera-in' ? p.micDevice : p.device;
      const device = typeof dev === 'string' ? dev : '';
      const opts = {
        echoCancellation: p.echoCancellation === true,
        noiseSuppression: p.noiseSuppression === true,
        autoGainControl: p.autoGainControl === true,
      };
      want.set(n.id, { key: JSON.stringify([device, opts]), device, opts });
    }
    for (const [id, m] of [...this.mics]) {
      const w = want.get(id);
      if (!w || w.key !== m.key) {
        m.source.disconnect();
        m.stream.getTracks().forEach((t) => t.stop());
        this.mics.delete(id);
        this.slots.free(id);
      }
    }
    for (const [id, w] of want) {
      // a refused microphone is not asked for again on every edit or device change (start() asks again)
      if (this.mics.has(id) || this.micRefused.get(id) === w.key) continue;
      const slot = this.slots.alloc(id);
      if (slot < 0) {
        console.warn(`No free live-input slot for microphone "${id}" (at most ${MAX_MICS} live sources at once).`);
        continue;
      }
      const { stream, failure } = await this.openMic(w.device, w.opts);
      if (!stream || this.disposed || !this.ctx || !this.node) {
        stream?.getTracks().forEach((t) => t.stop());
        this.slots.free(id);
        if (this.disposed) return;
        this.micStates.set(id, failure === 'ready' ? 'unavailable' : failure);
        if (failure === 'blocked') this.micRefused.set(id, w.key);
        this.stateListeners.forEach((l) => l());
        continue;
      }
      this.micStates.delete(id);
      const source = this.ctx.createMediaStreamSource(stream);
      source.connect(this.node, 0, slot);
      this.mics.set(id, { key: w.key, stream, source });
      this.stateListeners.forEach((l) => l());
      void this.refreshDeviceLabels();
    }
    this.publishSlots();
  }

  private publishSlots(): void {
    this.post({ type: 'micSlots', slots: this.slots.toRecord() });
  }

  /* ------------------------- live streams (phone audio) ------------------------- */

  setLiveStream(nodeId: string, stream: MediaStream | null): void {
    const prev = this.liveStreams.get(nodeId);
    if (prev && prev.stream === stream) return;
    if (prev) {
      this.detachStream(nodeId);
      prev.stream.removeEventListener?.('addtrack', prev.resync);
      prev.stream.removeEventListener?.('removetrack', prev.resync);
      this.liveStreams.delete(nodeId);
    }
    if (stream) {
      const entry = { stream, source: null as MediaStreamAudioSourceNode | null, resync: () => this.resyncStream(nodeId) };
      this.liveStreams.set(nodeId, entry);
      stream.addEventListener?.('addtrack', entry.resync); // the audio track may arrive after the video track
      stream.addEventListener?.('removetrack', entry.resync);
      this.attachStream(nodeId);
    }
    this.publishSlots();
  }

  private attachAllStreams(): void {
    for (const id of this.liveStreams.keys()) this.attachStream(id);
    this.publishSlots();
  }

  private detachAllStreams(): void {
    for (const id of this.liveStreams.keys()) this.detachStream(id);
    this.publishSlots();
  }

  /** Connect the stream's audio to a free worklet input. No audio track (yet) means silence, not an error. */
  private attachStream(nodeId: string): void {
    const e = this.liveStreams.get(nodeId);
    if (!e || e.source || !this.ctx || !this.node || this.disposed) return;
    if (e.stream.getAudioTracks().length === 0) return;
    const slot = this.slots.alloc(nodeId);
    if (slot < 0) {
      console.warn(`No free live-input slot for "${nodeId}" (at most ${MAX_MICS} live sources at once).`);
      return;
    }
    try {
      e.source = this.ctx.createMediaStreamSource(e.stream);
      e.source.connect(this.node, 0, slot);
    } catch (err) {
      e.source = null;
      this.slots.free(nodeId);
      console.warn('Could not use the live audio stream:', err);
    }
  }

  private detachStream(nodeId: string): void {
    const e = this.liveStreams.get(nodeId);
    if (e?.source) {
      e.source.disconnect();
      e.source = null;
    }
    this.slots.free(nodeId);
  }

  /** A track was added or removed: reconnect so the current audio tracks are what the worklet hears. */
  private resyncStream(nodeId: string): void {
    this.detachStream(nodeId);
    this.attachStream(nodeId);
    this.publishSlots();
  }

  private defaultInput = '';
  /** The app-wide microphone for Microphone nodes left on "System default" ('' = the system default). Set by the UI; applies to microphones opened from now on. */
  setDefaultInput(id: string): void {
    this.defaultInput = id;
  }

  /**
   * Open a microphone: the chosen device, then the system default, then a plain request (see micAttempts). A refusal by the
   * user stops the tries. Records why it failed (micFailure) so the node can say so.
   */
  private async openMic(device: string, opts: MicSettings): Promise<{ stream: MediaStream | null; failure: MicState }> {
    device = device || this.defaultInput;
    let failure: MicState = 'unavailable';
    for (const attempt of micAttempts(device, opts)) {
      try {
        return { stream: await navigator.mediaDevices.getUserMedia({ audio: attempt.audio }), failure: 'ready' };
      } catch (err) {
        const name = err instanceof Error ? err.name : '';
        console.warn(`Microphone (${attempt.label}) unavailable:`, err);
        if (isPermissionRefusal(name)) return { stream: null, failure: 'blocked' };
        failure = 'unavailable';
      }
    }
    return { stream: null, failure };
  }

  /** Per microphone node: what happened when it was opened. */
  private micStates = new Map<string, MicState>();
  /** Microphone nodes the user or the system refused, with the settings they were refused for. */
  private micRefused = new Map<string, string>();
  /** 'ready' once every microphone node has its stream; 'blocked' / 'unavailable' when the browser said no; 'opening' while asking; 'off' without microphone nodes or before audio is started. */
  micState(): MicState {
    if (!this.ctx) return 'off';
    const graph = this.graph;
    const registry = this.registry;
    const wanted = graph && registry ? micNodesOf(graph, registry) : [];
    return worstMicState(wanted.map((n) => (this.mics.has(n.id) ? 'ready' : (this.micStates.get(n.id) ?? 'opening'))));
  }

  private releaseAllMics(): void {
    for (const [id, m] of this.mics) {
      m.source.disconnect();
      m.stream.getTracks().forEach((t) => t.stop());
      this.slots.free(id);
    }
    this.mics.clear();
  }

  /* ------------------------------ devices ------------------------------ */

  async listDevices(kind: 'audio-input' | 'midi-input' | 'audio-output'): Promise<AudioDevice[]> {
    try {
      if (kind === 'audio-output') {
        if (!navigator.mediaDevices?.enumerateDevices) return [];
        const all = await navigator.mediaDevices.enumerateDevices();
        const outs = all.filter((d) => d.kind === 'audiooutput' && d.deviceId !== 'default' && d.deviceId !== 'communications' && d.deviceId !== '');
        return outs.map((d, i) => ({ id: d.deviceId, label: d.label || `Output ${i + 1}` }));
      }
      if (kind === 'audio-input') {
        if (!navigator.mediaDevices?.enumerateDevices) return [];
        const all = await navigator.mediaDevices.enumerateDevices();
        const inputs = all.filter((d) => d.kind === 'audioinput' && d.deviceId !== 'default' && d.deviceId !== 'communications');
        return inputs.map((d, i) => ({ id: d.deviceId, label: d.label || `Microphone ${i + 1}` }));
      }
      const access = this.midi ?? this.midiProbe ?? (await this.probeMidi());
      if (!access) return [];
      return [...access.inputs.values()].map((i) => ({ id: i.id, label: i.name || i.id }));
    } catch {
      return [];
    }
  }

  onDevicesChanged(listener: () => void): () => void {
    this.deviceListeners.add(listener);
    this.plumbDeviceEvents();
    return () => this.deviceListeners.delete(listener);
  }

  private fireDevicesChanged = (): void => {
    for (const l of [...this.deviceListeners]) {
      try {
        l();
      } catch (err) {
        console.warn('Device listener failed:', err);
      }
    }
    // a vanished microphone should fall back, a returning one should be picked up again
    if (this.node) void this.acquireMic();
  };

  private plumbDeviceEvents(): void {
    if (this.devicePlumbing) return;
    this.devicePlumbing = true;
    try {
      navigator.mediaDevices?.addEventListener?.('devicechange', this.fireDevicesChanged);
    } catch {
      /* unsupported */
    }
    void this.probeMidi().then((access) => {
      if (access) access.addEventListener('statechange', this.fireDevicesChanged);
    });
  }

  /** Web MIDI access for listing only (does not attach message handlers). null if unsupported or denied. */
  private async probeMidi(): Promise<MIDIAccess | null> {
    if (this.midiProbe) return this.midiProbe;
    if (!navigator.requestMIDIAccess) return null;
    try {
      this.midiProbe = await navigator.requestMIDIAccess();
      return this.midiProbe;
    } catch {
      return null;
    }
  }

  /** Once a microphone is open the browser reveals device names: tell dropdowns to refresh. */
  private async refreshDeviceLabels(): Promise<void> {
    for (const l of [...this.deviceListeners]) l();
  }

  private async acquireMidi(): Promise<void> {
    if (this.midi || this.midiPending || !navigator.requestMIDIAccess) return;
    this.midiPending = true;
    try {
      const access = this.midiProbe ?? (await navigator.requestMIDIAccess());
      if (this.disposed) return;
      this.midi = access;
      const attach = () => {
        for (const input of access.inputs.values()) {
          input.onmidimessage = (e) => this.onMidiMessage(input.id, input.name ?? input.id, e.data);
        }
      };
      attach();
      access.onstatechange = attach;
    } catch (err) {
      console.warn('Web MIDI unavailable:', err);
    } finally {
      this.midiPending = false;
    }
  }

  private onMidiMessage(device: string, deviceName: string, data: Uint8Array | null): void {
    if (!data || data.length < 2) return;
    const status = data[0] & 0xf0;
    const channel = data[0] & 0x0f;
    let ev: MidiEvent | null = null;
    if (status === 0x90 && data[2] > 0) ev = { type: 'on', note: data[1], velocity: data[2] / 127, value: 0, offset: 0, channel, device, deviceName };
    else if (status === 0x80 || status === 0x90) ev = { type: 'off', note: data[1], velocity: 0, value: 0, offset: 0, channel, device, deviceName };
    else if (status === 0xb0) ev = { type: 'cc', note: data[1], velocity: 0, value: (data[2] ?? 0) / 127, offset: 0, channel, device, deviceName };
    else if (status === 0xe0) {
      const v = ((data[2] << 7) | data[1]) - 8192;
      ev = { type: 'bend', note: 0, velocity: 0, value: v / 8192, offset: 0, channel, device, deviceName };
    }
    if (ev) this.post({ type: 'midi', events: [ev] });
  }
}

export const createAudioEngine: CreateAudioEngine = () => new WebAudioEngine();
