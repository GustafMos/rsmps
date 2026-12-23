/**
 * Public surface of the audio engine. src/io (player, exporter) uses only this file.
 * Implemented by the other files in src/engine/audio; see README.md there.
 */
import type { Registry } from '../define';
import type { GraphDoc } from '../types';
import type { TimelineNote } from './timeline';
import type { OutlinePathData } from './types';

export interface PcmAudio {
  sampleRate: number;
  /** One Float32Array per channel (1 or 2), equal lengths. */
  channels: Float32Array[];
  /** Set when this is the sound track of a video: the clip's duration (seconds) and frame rate. Media In needs it to map picture time to sound (trim, speed). */
  video?: { duration: number; fps: number };
}

/** Decoded audio for an asset id (audio file, or the sound track of a video), or null. */
export type AudioAssetProvider = (assetId: string) => Promise<PcmAudio | null>;

export interface TransportState {
  playing: boolean;
  seconds: number;
  duration: number;
  /** Master loop length in seconds (project.loopLength). Absent = `duration`. What "loops with the project" sound follows. */
  loopSeconds?: number;
  loop: boolean;
  /**
   * Batch item being previewed or rendered (0 when there is no batch). Media In plays the sound of `assets[item % assets.length]`.
   * The IO layer must pass the item it is showing / exporting, and pass it again whenever it changes.
   */
  item?: number;
  /** `seconds` is where the host's clock is now: correct only a real drift (sent at a loop wrap, which the audio already made itself). */
  sync?: boolean;
}

export interface AudioDevice {
  /** Value stored in a 'device' param. */
  id: string;
  /** Name to show in the dropdown. */
  label: string;
}

/** One loop pass (or the single pass) of a recording. `pcm` here is a VIEW into the take's buffer: copy before keeping. */
export interface RecordedPass {
  /** Project seconds where this pass starts on the timeline. */
  start: number;
  length: number;
  pcm?: PcmAudio;
  /** Seconds relative to `start`. */
  notes?: TimelineNote[];
}

/** What `stopRecording()` hands back. Turn it into clips with `applyTake` (timeline.ts) after storing the PCM as assets. */
export interface RecordedTake {
  nodeId: string;
  /** Timeline track id the take was armed for. */
  track: string;
  kind: 'audio' | 'midi';
  /** Project seconds where the take starts on the timeline (input latency already compensated). */
  start: number;
  /** Seconds. */
  length: number;
  /** Audio takes: the whole recording as lossless float32 stereo at the context rate. */
  pcm?: PcmAudio;
  /** MIDI takes: notes in seconds from `start` (every loop pass merged, times modulo the loop, only when loopPasses <= 1). */
  notes?: TimelineNote[];
  /** Number of loop passes recorded (1 = no loop wrap happened). */
  loopPasses?: number;
  /** One entry per pass (only when the transport looped while recording). Pass 0 starts at `start`; later passes at the loop start. */
  passes?: RecordedPass[];
  /** Input latency that was compensated, seconds (device latency + the node's latency offset). */
  latency: number;
  /** Set when recording ended early (for example the maximum length was reached). */
  error?: string;
}

export interface RecordingState {
  /** A node is armed for recording. */
  armed: boolean;
  /** Capturing right now. */
  recording: boolean;
  /** idle: nothing armed; armed: waiting for startRecording; count-in: clicks before capture; recording: capturing. */
  phase: 'idle' | 'armed' | 'count-in' | 'recording';
  /** Seconds captured so far. */
  seconds: number;
  /** Seconds of count-in left (0 when not counting in). Start the transport when this reaches 0. */
  countIn: number;
  /** Peak level 0..1 per channel of the audio being recorded (0 for MIDI-only). */
  level: [number, number];
  nodeId: string | null;
  /** Message to show the user (maximum length reached ...), or null. */
  error: string | null;
}

export interface AudioEngine {
  /** True if the graph contains an audio output that something is wired to. */
  hasAudio(graph: GraphDoc, registry: Registry): boolean;
  /**
   * Give the engine the current graph. Param-only changes are applied smoothly without rebuilding;
   * topology changes rebuild with a short cross-fade. Cheap to call on every edit.
   */
  setGraph(graph: GraphDoc, registry: Registry): void;
  setAssets(provider: AudioAssetProvider): void;
  /** Create/resume the AudioContext. Must be called from a user gesture. Requests the microphone only if a mic node is in the graph. */
  start(): Promise<void>;
  stop(): void;
  /** What the microphone nodes are doing: 'off' (audio not started, or no microphone node), 'opening', 'ready' (every node has sound coming in), 'blocked' (the browser or the user said no) or 'unavailable' (no microphone could be opened). Optional: older implementations lack it. */
  micState?(): 'off' | 'opening' | 'ready' | 'blocked' | 'unavailable';
  /**
   * True only while the AudioContext is really running (state 'running'). After start() it can turn false when the system pauses the
   * sound (iOS: tab in the background, a call, other app audio, screen lock; the context is then 'suspended' or 'interrupted').
   */
  isRunning(): boolean;
  /** Call `listener` whenever the AudioContext changes state (running, suspended, interrupted, closed). Returns an unsubscribe function. */
  onStateChange(listener: () => void): () => void;
  /** Keep file players and tempo-synced effects in step with the picture. Call on play, pause, seek and loop wrap. */
  setTransport(state: TransportState): void;
  setVolume(volume: number): void;
  /**
   * True if the graph has analysis taps (sound-to-picture bridge nodes such as Envelope Follower) with something wired in.
   * They produce `signal()` values and need the engine started even when there is no audio output.
   */
  hasSignals(graph: GraphDoc, registry: Registry): boolean;
  /** Latest value of a signal published by a stream node (loudness, pitch, note...), or 0 when unknown. Feeds `Host.signal` while playing. */
  signal(nodeId: string, name: string): number;
  /**
   * Available hardware inputs for a 'device' param dropdown. Microphone names are only known after the user has
   * granted microphone permission: before that you get generic labels ("Microphone 1"). Never throws: [] when
   * unsupported or denied. Does not include the "System default" / "All devices" entry (that is the empty id).
   */
  listDevices(kind: 'audio-input' | 'midi-input' | 'audio-output'): Promise<AudioDevice[]>;
  /**
   * Play through this output device ('' = the system default). Lets the sound go to a virtual audio cable, which other
   * programs (a call, a streaming program) then use as their microphone. Resolves false where the browser cannot choose an
   * output (Android, Safari, Firefox without the setting) or refuses the device; the default device keeps playing then.
   */
  setOutputDevice(id: string): Promise<boolean>;
  /** The microphone that Microphone nodes left on "System default" use ('' = the system default). Optional: older implementations lack it. */
  setDefaultInput?(id: string): void;
  /** True when this browser can play to a chosen output device. */
  canChooseOutput(): boolean;
  /**
   * The sound mix as a live MediaStream (what the speakers get, after the volume), for recording or streaming it together
   * with the picture. Null until the engine has started. The same stream is returned every time.
   */
  outputStream(): MediaStream | null;
  /** The record bus as a live MediaStream: only the sound wired into Recorder nodes, unaffected by the volume. Null until the engine has started. */
  recordStream(): MediaStream | null;
  /** Call `listener` when devices are plugged or unplugged (or labels become available). Returns an unsubscribe function. */
  onDevicesChanged(listener: () => void): () => void;
  /**
   * Choose what the Timeline node `nodeId` records, or pass null to disarm. One node can be armed at a time (arming
   * another disarms the first). What is wired into the node's `recordAudio` / `recordMidi` input is what gets captured.
   */
  armRecording(nodeId: string, target: { track: string; kind: 'audio' | 'midi' } | null): void;
  /**
   * Begin capturing on the armed node. If the node has a count-in, `recordingState().phase` is 'count-in' (with clicks)
   * first: start the transport when it reaches 'recording'. Capture only advances while the transport is playing.
   */
  startRecording(): void;
  /**
   * Stop and resolve with the take (null if nothing was armed or nothing was captured). The capture runs inside the
   * worklet, sample accurate and lossless; the whole take arrives here when you stop. Input latency
   * (`audioContext.baseLatency + outputLatency`, plus the node's latencyOffsetMs) is already compensated.
   */
  stopRecording(): Promise<RecordedTake | null>;
  /** Poll (or after each message) for record meters and the count-in. Updated ~30 Hz while armed. */
  recordingState(): RecordingState;
  /**
   * Use a MediaStream's audio (for example the remote WebRTC stream of a linked phone) as the live input of the node with
   * this id (a Phone Camera node). Pass null to release it. Safe to call before start(), with a stream that has no audio
   * track yet (silence until one is added) and again whenever the stream object changes; it is detached automatically when the
   * node disappears from the graph and on stop(), and re-attached on start(). Microphone nodes and live streams share
   * 8 worklet input slots (`MAX_MICS`); sources beyond that are silent with a console warning.
   */
  setLiveStream(nodeId: string, stream: MediaStream | null): void;
  /** Peak level 0..1 per channel at a node's first audio output, or null when unknown. */
  meter(nodeId: string): [number, number] | null;
  /** Picture to sound: the latest drawing of an Outlines to Audio node (null = none). Cheap; call it whenever the picture side makes a new one. */
  setPath(nodeId: string, path: OutlinePathData | null): void;
  /** Send a note from the UI (on-screen keyboard) into a MIDI-producing node. */
  sendNote(nodeId: string, note: number, velocity: number, on: boolean): void;
  dispose(): void;
}

export type CreateAudioEngine = () => AudioEngine;

/**
 * Render the graph's audio output for export, faster than real time, with the same DSP code
 * as live playback. Live-only sources (microphone, MIDI devices) render as silence.
 * Returns null when the graph has no audio output.
 */
export type RenderAudioOffline = (
  graph: GraphDoc,
  registry: Registry,
  assets: AudioAssetProvider,
  options: {
    duration: number;
    sampleRate?: number;
    loop: boolean;
    /** Batch item to render (default 0). */
    item?: number;
    /**
     * Picture to sound (Outlines to Audio): the drawing the picture side made for `nodeId` at video frame `frameIndex` (null = none).
     * Needs `fps` to turn sample positions into frame indexes. The node swaps to a new drawing at the end of a draw cycle, as it does live.
     */
    paths?: (nodeId: string, frameIndex: number) => OutlinePathData | null;
    fps?: number;
  },
) => Promise<PcmAudio | null>;

/** Signals sampled once per video frame (export). */
export interface SignalTracks {
  /** Number of video frames covered. */
  readonly frames: number;
  readonly fps: number;
  /** Value of a published signal for a frame index (clamped to the range); 0 when the node or signal is unknown. */
  value(nodeId: string, name: string, frameIndex: number): number;
  /** Every (node, signal) pair that was published. */
  keys(): { nodeId: string; name: string }[];
}

/**
 * Run the audio graph faster than real time (same runner as renderAudioOffline, taps included) and sample each
 * published signal once per video frame f: the value held at the END of that frame's sample span, i.e. at
 * sample round((f + 1) * sampleRate / fps). Kernels smooth their own measurements (attack/release), so the last value
 * is the smoothed loudness at that moment. Live-only sources (microphone, MIDI devices) are silent offline, so signals
 * driven by them come out as their "silent" values; use an audio-file (a recording) for exports.
 */
export type AnalyzeSignalsOffline = (
  graph: GraphDoc,
  registry: Registry,
  assets: AudioAssetProvider,
  options: { duration: number; fps: number; sampleRate?: number; loop: boolean; /** Batch item (default 0). */ item?: number },
) => Promise<SignalTracks>;

/**
 * True if exporting would produce audio: some audio-out that is included in export (its "Include in export" switch is on and
 * it is not bypassed) has something wired in. Use this, not `AudioEngine.hasAudio` (which means "there is something to hear
 * live"), to decide whether an export gets an audio track. `renderAudioOffline` returns null in exactly the other case.
 */
export type HasExportAudio = (graph: GraphDoc, registry: Registry) => boolean;
