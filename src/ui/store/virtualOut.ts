/**
 * Use RSMPS in other apps (desktop app): the Output as a camera and a microphone that video-call and streaming programs can pick.
 *
 * PICTURE: the player's program feed (the Output, whatever the viewer shows) is drawn at the chosen size onto a hidden canvas,
 * 30 times a second, and each picture is posted as raw RGBA to the main process (desktop/addons/virtual-out.mjs), which gives it to
 * the camera helper. Only ONE picture is ever on its way: while it is, the next ticks are skipped.
 *
 * SOUND: the engine's sound (joining whenever it starts) plays into a sound OUTPUT device of the user's choosing, normally a virtual
 * audio cable, through a hidden <audio> element with setSinkId. The normal speakers are never touched.
 */
import type { AudioDevice } from '../../engine/audio/api';
import type { Io, VirtualOutApi } from '../../io/api';
import type { Editor } from './editor';
import type { VirtualOutStatus } from '../../io/desktop';
import { createStore, type Store } from './createStore';
import { browserStreamEnv, type StreamMix, type StreamStage } from './stream';

/** What the controller needs from the player: the program feed, shared with Go live (it stays on while either wants it). */
export interface VirtualOutHost {
  setProgramFeed(on: boolean, who?: string): void;
  programCanvas(): HTMLCanvasElement | null;
}

/* ----------------------------------------------- pure helpers ----------------------------------------------- */

export interface CameraSize {
  id: string;
  label: string;
  width: number;
  height: number;
  fps: number;
}

/** The same fixed list as the main process accepts. */
export const CAMERA_SIZES: readonly CameraSize[] = [
  { id: '720p30', label: '720p · 30 fps', width: 1280, height: 720, fps: 30 },
  { id: '1080p30', label: '1080p · 30 fps', width: 1920, height: 1080, fps: 30 },
  { id: '480p30', label: '480p · 30 fps', width: 640, height: 480, fps: 30 },
];
export const cameraSizeOf = (id: string): CameraSize => CAMERA_SIZES.find((s) => s.id === id) ?? CAMERA_SIZES[0];

/** Our own virtual microphone first (Linux), then the usual virtual cables. */
const OWN_MIC = /RSMPS[- ]Microphone/i;
const CABLE = /CABLE Input|VB-Audio|BlackHole|Virtual/i;

/** Which output device looks like a virtual cable: the id to pre-select, or null when there is none. */
export function pickVirtualCable(devices: readonly AudioDevice[]): string | null {
  const real = devices.filter((d) => d.id && d.id !== 'default' && d.id !== 'communications');
  return (real.find((d) => OWN_MIC.test(d.label)) ?? real.find((d) => CABLE.test(d.label)))?.id ?? null;
}

export type CameraNotice = 'pick' | 'setup' | 'loopback' | 'ffmpeg' | 'mac' | 'dev';

/** What the camera section should say for a status from the main process. */
export function cameraNotice(status: Pick<VirtualOutStatus, 'camera' | 'platform'> | null): CameraNotice | null {
  if (!status) return null;
  if (status.camera === 'ready') return 'pick';
  if (status.camera === 'needs-setup') return 'setup';
  if (status.camera === 'needs-loopback') return 'loopback';
  if (status.camera === 'needs-ffmpeg') return 'ffmpeg';
  return status.platform === 'darwin' ? 'mac' : 'dev';
}

export const CAMERA_TEXT: Record<CameraNotice, string> = {
  pick: 'In your other app, pick the camera called RSMPS Camera.',
  setup: 'Windows asks for permission once.',
  loopback: 'Linux needs a small free add-on (a virtual camera) for this. Run these two commands in a terminal, then press Check again.',
  ffmpeg: 'The camera uses the FFmpeg add-on, which is not installed yet.',
  mac: 'On a Mac the free OBS app carries the picture. A camera of RSMPS\'s own would need a paid Apple developer account.',
  dev: 'The camera is part of the installed app. It is not in this build.',
};

export const OBS_URL = 'https://obsproject.com/download';

/** The Mac way to a camera: OBS films our Output window and offers it as its own, Apple-approved virtual camera. */
export const MAC_CAMERA_STEPS: readonly string[] = [
  'Install OBS (macOS 13 or newer) and open it.',
  'Here, press Open Output window.',
  'In OBS, add the source "macOS Screen Capture", choose Window Capture, then the window RSMPS Output. Let OBS record the screen if macOS asks.',
  'To cut off the title bar, hold Option and drag the top edge of the picture down.',
  'In OBS, press Start Virtual Camera. The first time, allow it in System Settings.',
  'In your other app, pick OBS Virtual Camera.',
];

export const V4L2_COMMANDS = 'sudo apt install v4l2loopback-dkms\nsudo modprobe v4l2loopback card_label="RSMPS Camera" exclusive_caps=1';

export interface CableAdvice {
  text: string;
  /** The main button: goes to the official download page. We never bundle the cable. */
  linkLabel: string;
  url: string;
}

/** What to do when no virtual cable is found. Null on Linux, where the app makes the microphone itself. */
export function cableAdvice(platform: string): CableAdvice | null {
  if (platform === 'win32') return { text: 'Windows needs a free virtual audio cable for this. Download VB-CABLE, run its installer (it may ask you to restart the computer), and RSMPS finds it by itself. In your other app, pick CABLE Output as the microphone.', linkLabel: 'Download VB-CABLE (free)', url: 'https://vb-audio.com/Cable/' };
  if (platform === 'darwin') return { text: 'Your Mac needs a free virtual audio cable for this. Download BlackHole, run its installer, and RSMPS finds it by itself. In your other app, pick BlackHole 2ch as the microphone.', linkLabel: 'Download BlackHole (free)', url: 'https://existential.audio/blackhole/' };
  return null;
}

/** "In your other app, pick ... as the microphone", for the device that is playing. */
export function micPickHint(platform: string, label: string): string {
  if (OWN_MIC.test(label) || platform === 'linux') return 'In your other app, pick RSMPS-Microphone.';
  if (/CABLE Input/i.test(label)) return 'In your other app, pick CABLE Output as the microphone.';
  if (/BlackHole/i.test(label)) return 'In your other app, pick BlackHole 2ch as the microphone.';
  return `In your other app, pick the other end of "${label}" as the microphone.`;
}

/** The button on the transport: what is on, in plain words. Null = nothing is on. */
export function onLabel(camera: boolean, mic: boolean): string | null {
  if (camera && mic) return 'Camera & mic on';
  if (camera) return 'Camera on';
  if (mic) return 'Mic on';
  return null;
}

export interface VirtualOutSettings {
  size: string;
  /** Output device for the microphone: '' = pick a virtual cable automatically. */
  micDevice: string;
  /** Unused: the extra microphone option was removed (all sound comes from the node graph). Kept so old saved settings still load. */
  extraMic: string;
}
export const DEFAULT_VIRTUAL_OUT_SETTINGS: VirtualOutSettings = { size: '720p30', micDevice: '', extraMic: '' };
const KEY = 'rsmps.virtualout.settings';
type Store2 = Pick<Storage, 'getItem' | 'setItem'>;

/** Only the size and the device choices are remembered. The switches always start off. */
export function loadVirtualOutSettings(store: Store2 | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): VirtualOutSettings {
  try {
    const o = JSON.parse(store?.getItem(KEY) ?? 'null') as Partial<VirtualOutSettings> | null;
    if (o && typeof o === 'object') {
      return {
        size: CAMERA_SIZES.some((s) => s.id === o.size) ? (o.size as string) : DEFAULT_VIRTUAL_OUT_SETTINGS.size,
        micDevice: typeof o.micDevice === 'string' && o.micDevice.length <= 500 ? o.micDevice : '',
        extraMic: typeof o.extraMic === 'string' && o.extraMic.length <= 500 ? o.extraMic : '',
      };
    }
  } catch {
    /* storage unavailable or damaged */
  }
  return { ...DEFAULT_VIRTUAL_OUT_SETTINGS };
}
export function saveVirtualOutSettings(s: VirtualOutSettings, store: Store2 | undefined = typeof localStorage !== 'undefined' ? localStorage : undefined): void {
  try {
    store?.setItem(KEY, JSON.stringify(s));
  } catch {
    /* private window */
  }
}

/** Where a picture of sw x sh sits inside dw x dh: whole, centred, black bars around it. */
export function letterbox(sw: number, sh: number, dw: number, dh: number): { x: number; y: number; w: number; h: number } {
  if (!(sw > 0) || !(sh > 0)) return { x: 0, y: 0, w: dw, h: dh };
  const k = Math.min(dw / sw, dh / sh);
  const w = Math.round(sw * k);
  const h = Math.round(sh * k);
  return { x: Math.round((dw - w) / 2), y: Math.round((dh - h) / 2), w, h };
}

/* ----------------------------------------------- controller ----------------------------------------------- */

export type SwitchState = 'off' | 'waiting' | 'starting' | 'on';

export interface VirtualOutUi {
  /** 'waiting' = switched on, but something has to be set up first. */
  camera: SwitchState;
  mic: SwitchState;
  status: VirtualOutStatus | null;
  /** 'setup' / 'remove' while Windows is being asked. */
  busy: 'setup' | 'remove' | null;
  cameraError: string | null;
  micError: string | null;
  /** Output devices (sound goes to one of these). */
  outputs: AudioDevice[];
  /** The output device the sound plays into now. */
  micTarget: string | null;
  /** Pictures sent / dropped since the camera started (for a quick health look). */
  frames: number;
  dropped: number;
}

const IDLE: VirtualOutUi = { camera: 'off', mic: 'off', status: null, busy: null, cameraError: null, micError: null, outputs: [], micTarget: null, frames: 0, dropped: 0 };

/** A sound sink: plays a stream into a chosen output device. */
export interface SoundSink {
  setDevice(id: string): Promise<boolean>;
  close(): void;
}

/** The parts of the browser the controller uses, injectable for tests. */
export interface VirtualOutEnv {
  createStage(width: number, height: number): StreamStage | null;
  readPixels(stage: StreamStage): Uint8ClampedArray | null;
  findCanvas(): HTMLCanvasElement | null;
  every(ms: number, fn: () => void): () => void;
  createMix(): StreamMix | null;
  openMic(deviceId: string): Promise<MediaStream>;
  sink(stream: MediaStream): SoundSink | null;
  /** Call `fn` when sound devices come or go, or the window comes back into focus. Returns the way to stop listening. */
  onDevicesChange(fn: () => void): () => void;
}

/** The camera's own picture: a canvas made for reading pixels every frame (so the graphics card is not stalled), removed when done. */
function createCameraStage(width: number, height: number): StreamStage | null {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d', { alpha: false, willReadFrequently: true });
  if (!ctx) return null;
  let src: HTMLCanvasElement | null = null;
  let video: HTMLVideoElement | null = null;
  const drop = () => {
    for (const t of (video?.srcObject as MediaStream | null)?.getTracks() ?? []) t.stop();
    if (video) {
      video.pause();
      video.srcObject = null;
      video.remove();
    }
    video = null;
  };
  return {
    canvas,
    attach(next) {
      if (next === src) return;
      drop();
      src = next;
      try {
        const stream = (next as HTMLCanvasElement & { captureStream?: () => MediaStream }).captureStream?.();
        if (stream) {
          video = document.createElement('video');
          video.muted = true;
          video.playsInline = true;
          video.srcObject = stream;
          void video.play().catch(() => undefined);
        }
      } catch {
        video = null;
      }
    },
    draw() {
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, width, height);
      const fromVideo = !!video && video.videoWidth > 0 && video.videoHeight > 0;
      const pic: HTMLVideoElement | HTMLCanvasElement | null = fromVideo ? video : src;
      const pw = fromVideo ? video!.videoWidth : (src?.width ?? 0);
      const ph = fromVideo ? video!.videoHeight : (src?.height ?? 0);
      if (!pic || !(pw > 0) || !(ph > 0)) return;
      const r = letterbox(pw, ph, width, height);
      try {
        ctx.drawImage(pic, r.x, r.y, r.w, r.h);
      } catch {
        /* the player's canvas is being replaced: keep the black frame */
      }
    },
    dispose() {
      drop();
      src = null;
      canvas.remove();
      canvas.width = 0;
      canvas.height = 0;
    },
  };
}

export const browserVirtualOutEnv: VirtualOutEnv = {
  createStage: createCameraStage,
  readPixels(stage) {
    const ctx = stage.canvas.getContext('2d');
    return ctx ? ctx.getImageData(0, 0, stage.canvas.width, stage.canvas.height).data : null;
  },
  onDevicesChange(fn) {
    const md = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
    md?.addEventListener?.('devicechange', fn);
    window.addEventListener('focus', fn);
    return () => {
      md?.removeEventListener?.('devicechange', fn);
      window.removeEventListener('focus', fn);
    };
  },
  findCanvas: () => browserStreamEnv.findCanvas(),
  every: (ms, fn) => browserStreamEnv.every(ms, fn),
  createMix: () => browserStreamEnv.createMix(),
  openMic: (id) =>
    navigator.mediaDevices.getUserMedia({
      audio: { deviceId: id === 'default' ? undefined : { exact: id }, echoCancellation: false, noiseSuppression: true, autoGainControl: true },
    }),
  sink(stream) {
    const el = document.createElement('audio');
    el.srcObject = stream;
    el.style.display = 'none';
    document.body.appendChild(el);
    const sinkable = el as HTMLAudioElement & { setSinkId?: (id: string) => Promise<void> };
    if (!sinkable.setSinkId) {
      el.remove();
      return null;
    }
    return {
      async setDevice(id) {
        try {
          await sinkable.setSinkId!(id);
          await el.play();
          return true;
        } catch {
          return false;
        }
      },
      close() {
        el.pause();
        el.srcObject = null;
        el.remove();
      },
    };
  },
};

export class VirtualOutController {
  readonly store: Store<VirtualOutUi> = createStore<VirtualOutUi>({ ...IDLE });
  private stops: (() => void)[] = [];
  private micStops: (() => void)[] = [];
  private micBusy = false;
  private watching: (() => void) | null = null;
  private inFlight = false;
  private stage: StreamStage | null = null;
  private mix: StreamMix | null = null;
  private micStream: MediaStream | null = null;
  private sink: SoundSink | null = null;
  private settings: VirtualOutSettings = { ...DEFAULT_VIRTUAL_OUT_SETTINGS };

  constructor(
    private api: VirtualOutApi,
    private toast: (message: string, kind: 'info' | 'error' | 'ok') => void,
    private host: VirtualOutHost | null = null,
    private env: VirtualOutEnv = browserVirtualOutEnv,
    private listOutputs: () => Promise<AudioDevice[]> = () => Promise.resolve([]),
  ) {}

  get supported(): boolean {
    return this.api.supported;
  }

  /** Look again at what is installed and which sound outputs exist. Safe to call often. */
  async refresh(): Promise<void> {
    await Promise.all([this.refreshStatus(), this.refreshOutputs()]);
  }

  private async refreshStatus(): Promise<VirtualOutStatus | null> {
    try {
      const status = await this.api.status();
      this.store.set((s) => ({ ...s, status }));
      return status;
    } catch {
      return null;
    }
  }

  private async refreshOutputs(): Promise<AudioDevice[]> {
    let outputs: AudioDevice[] = [];
    try {
      outputs = await this.listOutputs();
    } catch {
      /* no list: the dropdown stays empty */
    }
    this.store.set((s) => ({ ...s, outputs }));
    return outputs;
  }

  /* ---------------------------------------------- camera ---------------------------------------------- */

  /** Switch the camera on or off. When something has to be set up first the switch stays on and the section says what. */
  async setCamera(on: boolean, settings: VirtualOutSettings): Promise<void> {
    this.settings = settings;
    if (!on) return this.stopCamera(null);
    if (this.store.get().camera !== 'off') return;
    this.store.set((s) => ({ ...s, camera: 'waiting', cameraError: null }));
    const status = await this.refreshStatus();
    if (this.store.get().camera !== 'waiting') return; // switched off meanwhile
    if (status?.camera === 'ready') await this.startCamera();
  }

  /** Windows: register the camera (Windows asks), then start. */
  async setup(): Promise<void> {
    if (this.store.get().busy) return;
    this.store.set((s) => ({ ...s, busy: 'setup', cameraError: null }));
    try {
      const status = await this.api.setup();
      this.store.set((s) => ({ ...s, status, busy: null }));
      if (this.store.get().camera === 'waiting' && status.camera === 'ready') await this.startCamera();
    } catch (err) {
      this.store.set((s) => ({ ...s, busy: null, cameraError: plain(err) }));
    }
  }

  /** Windows: take the camera off this computer again. */
  async remove(): Promise<void> {
    if (this.store.get().busy) return;
    await this.stopCamera(null);
    this.store.set((s) => ({ ...s, busy: 'remove', cameraError: null }));
    try {
      const status = await this.api.remove();
      this.store.set((s) => ({ ...s, status, busy: null }));
      this.toast('The RSMPS Camera was removed from this computer.', 'ok');
    } catch (err) {
      this.store.set((s) => ({ ...s, busy: null, cameraError: plain(err) }));
    }
  }

  /** While the microphone waits for a cable: look again whenever devices change or the window is focused, so it starts by itself. */
  private watchDevices(on: boolean): void {
    if (!on) {
      this.watching?.();
      this.watching = null;
      return;
    }
    if (this.watching) return;
    let busy = false;
    this.watching = this.env.onDevicesChange(() => {
      if (busy || this.store.get().mic !== 'waiting') return;
      busy = true;
      void this.checkAgain().finally(() => {
        busy = false;
      });
    });
  }

  /** "Check again" after installing something (Linux camera, or a cable): look again, and carry on if the camera was waiting. */
  async checkAgain(): Promise<void> {
    await this.refresh();
    const s = this.store.get();
    if (s.camera === 'waiting' && s.status?.camera === 'ready') await this.startCamera();
    if (s.mic === 'waiting') await this.startMic();
  }

  /** A different size while the camera is on: restart it at that size. */
  async changeSize(settings: VirtualOutSettings): Promise<void> {
    this.settings = settings;
    if (this.store.get().camera === 'on') {
      await this.stopCamera(null, true);
      await this.startCamera();
    }
  }

  private async startCamera(): Promise<void> {
    const size = cameraSizeOf(this.settings.size);
    this.store.set((s) => ({ ...s, camera: 'starting', cameraError: null, frames: 0, dropped: 0 }));
    const fail = async (message: string) => {
      await this.stopCamera(null, true);
      this.store.set((s) => ({ ...s, camera: 'off', cameraError: message }));
      this.toast(message, 'error');
    };
    this.host?.setProgramFeed(true, 'camera');
    const stage = this.env.createStage(size.width, size.height);
    if (!stage) return fail('The picture could not be prepared for the camera.');
    this.stage = stage;
    try {
      await this.api.cameraStart({ width: size.width, height: size.height, fps: size.fps });
    } catch (err) {
      return fail(plain(err));
    }
    if (this.store.get().camera !== 'starting') return void this.api.cameraStop().catch(() => undefined);
    const source = (): HTMLCanvasElement | null => this.host?.programCanvas() ?? this.env.findCanvas();
    const first = source();
    if (first) stage.attach(first);
    this.stops.push(this.env.every(1000 / size.fps, () => this.tick(stage, source)));
    this.store.set((s) => ({ ...s, camera: 'on' }));
    void this.refreshStatus();
  }

  /** One picture. Skipped while the last one is still on its way: the camera never gets a queue of old pictures. */
  private tick(stage: StreamStage, source: () => HTMLCanvasElement | null): void {
    if (this.inFlight || this.store.get().camera !== 'on') return;
    const src = source();
    if (src) stage.attach(src);
    stage.draw();
    const pixels = this.env.readPixels(stage);
    if (!pixels) return;
    this.inFlight = true;
    this.api
      .frame(pixels)
      .then((accepted) => this.store.set((s) => (accepted ? { ...s, frames: s.frames + 1 } : { ...s, dropped: s.dropped + 1 })))
      .catch((err) => {
        if (this.store.get().camera === 'on') void this.stopCamera(plain(err));
      })
      .finally(() => {
        this.inFlight = false;
      });
  }

  /** `error` null = stopped on purpose. `quiet` keeps the switch as it is (a restart). */
  private async stopCamera(error: string | null, quiet = false): Promise<void> {
    for (const off of this.stops.splice(0)) off();
    this.stage?.dispose();
    this.stage = null;
    this.host?.setProgramFeed(false, 'camera');
    const was = this.store.get().camera;
    if (!quiet) this.store.set((s) => ({ ...s, camera: 'off', cameraError: error }));
    if (error) this.toast(`The camera stopped: ${error}`, 'error');
    if (was === 'off' && !quiet) return;
    try {
      await this.api.cameraStop();
    } catch {
      /* already stopped */
    }
    this.inFlight = false;
    void this.refreshStatus();
  }

  /* ---------------------------------------------- microphone ---------------------------------------------- */

  async setMic(on: boolean, settings: VirtualOutSettings): Promise<void> {
    this.settings = settings;
    if (!on) return this.stopMic();
    if (this.store.get().mic !== 'off') return;
    this.store.set((s) => ({ ...s, mic: 'waiting', micError: null }));
    this.watchDevices(true);
    try {
      await this.api.micStart(); // Linux: makes the virtual microphone; nothing elsewhere
    } catch (err) {
      this.watchDevices(false);
      this.store.set((s) => ({ ...s, mic: 'off', micError: plain(err) }));
      return;
    }
    await this.startMic();
  }

  /** The user picked another output (or "choose for me"). */
  async setMicDevice(settings: VirtualOutSettings): Promise<void> {
    this.settings = settings;
    if (this.store.get().mic === 'on') await this.applyDevice();
    else if (this.store.get().mic === 'waiting') await this.startMic();
  }

  /** Find the output (waiting a moment for a new virtual microphone to show up), then play into it. */
  private async startMic(): Promise<void> {
    if (this.store.get().mic === 'off' || this.micBusy) return;
    this.micBusy = true;
    try {
      await this.startMicNow();
    } finally {
      this.micBusy = false;
    }
  }

  private async startMicNow(): Promise<void> {
    if (this.store.get().mic === 'off') return;
    let target = await this.chooseTarget();
    for (let i = 0; i < 6 && !target && this.api.supported && this.store.get().status?.platform === 'linux' && this.store.get().mic !== 'off'; i++) {
      await new Promise((r) => setTimeout(r, 500));
      target = await this.chooseTarget();
    }
    if (this.store.get().mic === 'off') return;
    if (!target) {
      this.store.set((s) => ({ ...s, mic: 'waiting', micTarget: null }));
      return;
    }
    if (!this.mix) {
      const mix = this.env.createMix();
      if (!mix) {
        this.store.set((s) => ({ ...s, mic: 'off', micError: 'This computer cannot play sound to another output from the app.' }));
        return;
      }
      this.mix = mix;
      let engineIn: MediaStream | null = null;
      const connectEngine = (): void => {
        if (engineIn) return;
        const src = this.api.audioStream();
        if (src && mix.add(src)) engineIn = src;
      };
      connectEngine();
      // Sound that starts later still reaches the microphone: look every second until it has joined, then stop looking.
      // (If the engine restarts later with a new stream, switch the microphone off and on again.)
      if (!engineIn) {
        let off: (() => void) | null = null;
        off = this.env.every(1000, () => {
          connectEngine();
          if (engineIn) off?.();
        });
        this.micStops.push(() => off?.());
      }
      const sink = this.env.sink(mix.stream);
      if (!sink) {
        await this.stopMic();
        this.store.set((s) => ({ ...s, micError: 'This app cannot play sound to another output on this computer.' }));
        return;
      }
      this.sink = sink;
    }
    this.store.set((s) => ({ ...s, mic: 'starting' }));
    await this.applyDevice();
  }

  private async chooseTarget(): Promise<string | null> {
    const outputs = await this.refreshOutputs();
    const want = this.settings.micDevice;
    if (want && outputs.some((d) => d.id === want)) return want;
    return pickVirtualCable(outputs);
  }

  private async applyDevice(): Promise<void> {
    const target = await this.chooseTarget();
    if (!target || !this.sink) {
      this.store.set((s) => ({ ...s, mic: 'waiting', micTarget: null }));
      return;
    }
    const ok = await this.sink.setDevice(target);
    if (this.store.get().mic === 'off') return;
    if (!ok) {
      this.store.set((s) => ({ ...s, micError: 'That sound output did not accept the sound. Pick another one.', mic: 'waiting', micTarget: null }));
      return;
    }
    this.store.set((s) => ({ ...s, mic: 'on', micTarget: target, micError: null }));
  }

  private async stopMic(): Promise<void> {
    this.watchDevices(false);
    for (const off of this.micStops.splice(0)) off();
    this.sink?.close();
    this.sink = null;
    for (const t of this.micStream?.getTracks() ?? []) t.stop();
    this.micStream = null;
    this.mix?.close();
    this.mix = null;
    this.store.set((s) => ({ ...s, mic: 'off', micTarget: null }));
    try {
      await this.api.micStop();
    } catch {
      /* nothing to undo */
    }
  }

  /** Everything off (the app is going away). */
  async dispose(): Promise<void> {
    await this.stopCamera(null);
    await this.stopMic();
  }
}

const plain = (err: unknown): string => (err instanceof Error ? err.message : String(err));

const controllers = new WeakMap<Io, VirtualOutController>();

/** One controller per `Io`, made when first asked for. */
export function getVirtualOut(app: { ed: Editor; io: Io }): VirtualOutController {
  let c = controllers.get(app.io);
  if (!c) {
    const { io, ed } = app;
    controllers.set(app.io, (c = new VirtualOutController(io.virtualOut, (m, k) => ed.toast(m, k), io.player, browserVirtualOutEnv, () => io.devices.list('audio-output'))));
  }
  return c;
}
