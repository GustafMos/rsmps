/**
 * The ONLY file in src/io that imports the audio engine. Everything else talks to the `AudioBridge`,
 * which never throws: if the audio engine is missing or fails, picture playback and export keep working.
 */
import type { Registry } from '../engine/define';
import type { GraphDoc } from '../engine/types';
import type { AnalyzeSignalsOffline, AudioAssetProvider, AudioDevice, AudioEngine, HasExportAudio, PcmAudio, RecordedTake, RecordingState, RenderAudioOffline, SignalTracks, TransportState } from '../engine/audio/api';
import type { OutlinePathData } from '../engine/audio/types';
import * as audioModule from '../engine/audio';

export interface AudioBridge {
  /** False when the audio engine could not be created. */
  readonly available: boolean;
  /** True after start() succeeded (until stop()) AND the audio context is really running (the system may pause it). */
  readonly running: boolean;
  /** True after start() succeeded (until stop()), even if the system has since paused the sound. `wasStarted && !running` = paused by the system. */
  readonly wasStarted: boolean;
  /** Call `listener` when the audio context starts or stops running. Returns an unsubscribe function. */
  onStateChange(listener: () => void): () => void;
  hasSignals(graph: GraphDoc, registry: Registry): boolean;
  signal(nodeId: string, name: string): number;
  listDevices(kind: 'audio-input' | 'midi-input' | 'audio-output'): Promise<AudioDevice[]>;
  /** Play through this output device ('' = system default). False when the browser cannot or the device refuses. Never throws. */
  setOutputDevice(id: string): Promise<boolean>;
  canChooseOutput(): boolean;
  /** The microphone that Microphone nodes left on "System default" use ('' = the system default). */
  setDefaultInput(id: string): void;
  /** The sound mix as a live stream (null until audio runs), for streaming it with the picture. */
  outputStream(): MediaStream | null;
  /** Only the sound wired into Recorder nodes, as a live stream (null until audio runs). */
  recordStream(): MediaStream | null;
  onDevicesChanged(listener: () => void): () => void;
  sendNote(nodeId: string, note: number, velocity: number, on: boolean): void;
  /** Picture to sound: the latest drawing for an Outlines to Sound node (null = none). */
  setPath(nodeId: string, path: OutlinePathData | null): void;
  /** Feed a MediaStream (e.g. the phone's microphone) to a node's live input; null detaches. */
  setLiveStream(nodeId: string, stream: MediaStream | null): void;
  analyzeSignals(graph: GraphDoc, registry: Registry, assets: AudioAssetProvider, options: { duration: number; fps: number; sampleRate?: number; loop: boolean; item?: number }): Promise<SignalTracks | null>;
  hasAudio(graph: GraphDoc, registry: Registry): boolean;
  /** True when an export should render and mux graph audio (an enabled, wired Audio Out exists). */
  hasExportAudio(graph: GraphDoc, registry: Registry): boolean;
  armRecording(nodeId: string, target: { track: string; kind: 'audio' | 'midi' } | null): void;
  startRecording(): void;
  stopRecording(): Promise<RecordedTake | null>;
  recordingState(): RecordingState;
  setGraph(graph: GraphDoc, registry: Registry): void;
  setAssets(provider: AudioAssetProvider): void;
  start(): Promise<void>;
  stop(): void;
  /** What the microphone nodes are doing, see AudioEngine.micState. */
  micState(): 'off' | 'opening' | 'ready' | 'blocked' | 'unavailable';
  setTransport(state: TransportState): void;
  setVolume(volume: number): void;
  meter(nodeId: string): [number, number] | null;
  renderOffline(
    graph: GraphDoc,
    registry: Registry,
    assets: AudioAssetProvider,
    options: { duration: number; sampleRate?: number; loop: boolean; item?: number; paths?: (nodeId: string, frameIndex: number) => OutlinePathData | null; fps?: number },
  ): Promise<PcmAudio | null>;
  dispose(): void;
}

type AudioModule = {
  createAudioEngine?: () => AudioEngine;
  renderAudioOffline?: RenderAudioOffline;
  hasExportAudio?: HasExportAudio;
  analyzeSignalsOffline?: AnalyzeSignalsOffline;
};

const IDLE_RECORDING: RecordingState = { armed: false, recording: false, phase: 'idle', seconds: 0, countIn: 0, level: [0, 0], nodeId: null, error: null };

export function createAudioBridge(): AudioBridge {
  const mod = audioModule as unknown as AudioModule;
  let engine: AudioEngine | null = null;
  try {
    engine = mod.createAudioEngine ? mod.createAudioEngine() : null;
  } catch (err) {
    console.warn('Audio engine could not be created:', err);
  }
  let started = false;
  const guard = <T>(fallback: T, fn: (e: AudioEngine) => T): T => {
    if (!engine) return fallback;
    try {
      return fn(engine);
    } catch (err) {
      console.warn('Audio engine error:', err);
      return fallback;
    }
  };
  return {
    available: engine !== null,
    get running() {
      return started && guard(false, (e) => e.isRunning());
    },
    get wasStarted() {
      return started;
    },
    micState: () => guard('off' as const, (e) => e.micState?.() ?? 'off'),
    onStateChange: (l) => guard(() => undefined, (e) => e.onStateChange(l)),
    hasExportAudio: (g, r) => (mod.hasExportAudio ? mod.hasExportAudio(g, r) : guard(false, (e) => e.hasAudio(g, r))),
    armRecording: (id, t) => guard(undefined, (e) => e.armRecording(id, t)),
    startRecording: () => guard(undefined, (e) => e.startRecording()),
    stopRecording: async () => {
      if (!engine) return null;
      return engine.stopRecording();
    },
    recordingState: () =>
      guard(IDLE_RECORDING, (e) => e.recordingState()),
    hasSignals: (g, r) => guard(false, (e) => e.hasSignals(g, r)),
    signal: (id, name) => guard(0, (e) => e.signal(id, name)),
    async listDevices(kind) {
      if (!engine) return [];
      try {
        return await engine.listDevices(kind);
      } catch {
        return [];
      }
    },
    async setOutputDevice(id) {
      if (!engine) return false;
      try {
        return await engine.setOutputDevice(id);
      } catch {
        return false;
      }
    },
    canChooseOutput: () => guard(false, (e) => e.canChooseOutput()),
    setDefaultInput: (id) => guard(undefined, (e) => e.setDefaultInput?.(id)),
    outputStream: () => guard(null, (e) => e.outputStream()),
    recordStream: () => guard(null, (e) => e.recordStream()),
    onDevicesChanged: (l) => guard(() => undefined, (e) => e.onDevicesChanged(l)),
    sendNote: (id, n, v, on) => guard(undefined, (e) => e.sendNote(id, n, v, on)),
    setPath: (id, path) => guard(undefined, (e) => e.setPath(id, path)),
    setLiveStream: (id, stream) => guard(undefined, (e) => e.setLiveStream(id, stream)),
    async analyzeSignals(graph, registry, assets, options) {
      if (!mod.analyzeSignalsOffline) return null;
      return mod.analyzeSignalsOffline(graph, registry, assets, options);
    },
    hasAudio: (g, r) => guard(false, (e) => e.hasAudio(g, r)),
    setGraph: (g, r) => guard(undefined, (e) => e.setGraph(g, r)),
    setAssets: (p) => guard(undefined, (e) => e.setAssets(p)),
    async start() {
      if (!engine) return;
      try {
        await engine.start();
        started = true;
      } catch (err) {
        console.warn('Audio could not start:', err);
        throw err;
      }
    },
    stop: () => {
      started = false;
      guard(undefined, (e) => e.stop());
    },
    setTransport: (s) => guard(undefined, (e) => e.setTransport(s)),
    setVolume: (v) => guard(undefined, (e) => e.setVolume(v)),
    meter: (id) => guard(null, (e) => e.meter(id)),
    async renderOffline(graph, registry, assets, options) {
      if (!mod.renderAudioOffline) return null;
      return mod.renderAudioOffline(graph, registry, assets, options);
    },
    dispose: () => guard(undefined, (e) => e.dispose()),
  };
}
