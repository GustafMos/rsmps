/**
 * Screen Capture: a live picture of a screen, an app window, a browser tab or RSMPS itself.
 *
 * Unlike a webcam, the browser only lets a page start a capture from a button press and shows its own picker, so the stream is
 * kept here while its node exists (`LiveSources` never idle-closes it) and is never opened again by itself. When the user stops
 * sharing (the browser's "Stop sharing" bar) the stream ends and the node says so.
 *
 * - Web: `getDisplayMedia` (the browser's picker).
 * - Desktop app: an in-app picker lists "This RSMPS window", screens and windows (`app://rsmps/__rsmps/capture/*`, see desktop/main.mjs);
 *   the choice is sent to the app first, then `getDisplayMedia` is called and the app answers it with that source.
 *
 * The helpers at the top are pure so they can be tested without a browser.
 */
import { DESKTOP_BASE, desktopUrl, isDesktop } from './desktop';

export { SCREEN_NOT_CHOSEN as NOT_CHOSEN_MESSAGE, SCREEN_STOPPED as STOPPED_MESSAGE, SCREEN_LIVE_ONLY as LIVE_ONLY_MESSAGE } from '../engine/lib/live-source';
export const NEEDS_COMPUTER_MESSAGE = 'Screen capture needs a computer (Chrome, Edge or Firefox, or the RSMPS desktop app).';
export const MIRRORS_NOTE = 'This shows RSMPS itself, so the picture repeats inside itself like facing mirrors. Use Crop to keep only part of it, or Freeze to hold a still.';
export const RESTART_NOTE = 'After a restart RSMPS must ask again: press Choose what to capture.';
export const DESKTOP_SOUND_NOTE = 'On the desktop app, sound of the computer can be shared on Windows only.';

export const NO_BROWSER_SOUND_NOTE = "This browser can't share sound from a screen or window. For sound, open RSMPS in Chrome or Edge and share a tab or the whole screen, or use the RSMPS desktop app on Windows.";

export const SOUND_CHOOSE_NOTE = "In the browser's list pick a Chrome tab, or Entire screen and switch on Also share system audio. A single app window has no sound.";

/** What to tell the user when Include sound is on but the capture they chose has no sound. Pure. */
export function screenSoundWarning(kind: ScreenKind): string {
  const again = 'Press Choose what to capture again and';
  switch (kind) {
    case 'window':
      return `This window has no sound. ${again} pick a Chrome tab or Entire screen with Also share system audio switched on.`;
    case 'screen':
      return `No sound was shared. ${again} switch on Also share system audio at the bottom of the browser's list (Windows only; on a Mac share a tab instead).`;
    case 'tab':
      return `No sound was shared. ${again} switch on Also share tab audio at the bottom of the browser's list.`;
    default:
      return `No sound was shared. ${again} pick a Chrome tab (with Also share tab audio) or Entire screen (with Also share system audio, Windows only). Firefox shares no sound.`;
  }
}

export type ScreenKind = 'screen' | 'window' | 'tab' | 'self' | 'unknown';

export interface ScreenInfo {
  kind: ScreenKind;
  /** What is shown in the node's summary, e.g. "Window: OBS". */
  name: string;
  /** The picture contains RSMPS itself (a picture inside a picture). */
  mirrors: boolean;
  /** The capture carries a sound track. */
  hasSound: boolean;
}

/** What the picker on the desktop app lists. `thumbnail` is a small PNG data URL ('' when there is none). */
export interface DesktopSource {
  id: string;
  name: string;
  kind: 'screen' | 'window';
  self?: boolean;
  thumbnail: string;
}

export interface ScreenSupport {
  /** The browser can capture a screen at all. */
  supported: boolean;
  /** "Capture this RSMPS tab" works (Chrome and Edge only). */
  currentTab: boolean;
  desktop: boolean;
  /** Windows desktop app: the computer's sound can be shared. */
  desktopSound: boolean;
  /** The browser can share sound with a capture (Chrome, Edge and other Chromium browsers). False for Firefox and Safari outside the desktop app. */
  browserSound: boolean;
}

/** What this browser can do. Pure: `nav` and `desktop` are passed in. */
export function screenSupport(nav: { mediaDevices?: { getDisplayMedia?: unknown }; userAgent?: string } | undefined, desktop: boolean): ScreenSupport {
  const ua = nav?.userAgent ?? '';
  const supported = typeof nav?.mediaDevices?.getDisplayMedia === 'function';
  const chromium = /Chrom(e|ium)\/|Edg\//.test(ua) && !/Android|iPhone|iPad/.test(ua);
  return { supported, currentTab: supported && chromium && !desktop, desktop, desktopSound: desktop && /Windows/.test(ua), browserSound: desktop || !(/Firefox\//.test(ua) || (/Safari\//.test(ua) && !/Chrome|Chromium|Edg/.test(ua))) };
}

export interface DisplayChoice {
  sound: boolean;
  frameRate?: number;
  cursor: 'always' | 'never';
  /** "Capture this RSMPS tab": the browser offers only this tab. */
  currentTab?: boolean;
  /** Sound can be taken (not on every system). */
  soundPossible?: boolean;
}

/** The options for `getDisplayMedia`. Pure. */
export function displayOptions(c: DisplayChoice): Record<string, unknown> {
  const video: Record<string, unknown> = { cursor: c.cursor };
  if (c.frameRate && c.frameRate > 0) video.frameRate = { ideal: c.frameRate, max: c.frameRate };
  const sound = c.sound && c.soundPossible !== false;
  const o: Record<string, unknown> = { video, audio: sound, surfaceSwitching: 'include' };
  if (c.currentTab) {
    o.preferCurrentTab = true;
    o.selfBrowserSurface = 'include';
  } else {
    o.selfBrowserSurface = 'exclude';
  }
  if (sound) {
    o.systemAudio = 'include';
    o.windowAudio = 'system'; // Chrome 141+: lets a single app window share sound too; other browsers ignore it
  }
  return o;
}

/** "Window: OBS", "Screen: Entire screen", "This RSMPS window". Pure. */
export function captureName(kind: ScreenKind, label: string): string {
  const l = label.trim();
  if (kind === 'self') return 'This RSMPS window';
  const word = kind === 'screen' ? 'Screen' : kind === 'window' ? 'Window' : kind === 'tab' ? 'Tab' : 'Capture';
  return l ? `${word}: ${l.length > 40 ? l.slice(0, 39) + '…' : l}` : word;
}

/** What `getDisplayMedia` reports about the chosen surface. */
export function kindOfSurface(displaySurface: string | undefined): ScreenKind {
  return displaySurface === 'monitor' ? 'screen' : displaySurface === 'window' ? 'window' : displaySurface === 'browser' ? 'tab' : 'unknown';
}

/** The picture shows RSMPS itself: this app's window (desktop), this tab, or the whole screen it is on. */
export function mirrorsItself(x: { self?: boolean; currentTab?: boolean; displaySurface?: string }): boolean {
  return !!x.self || !!x.currentTab || x.displaySurface === 'monitor';
}

/** The info of a finished capture, from the track's settings. Pure. */
export function infoOf(settings: { displaySurface?: string } | undefined, label: string, hasSound: boolean, how: { self?: boolean; currentTab?: boolean; desktopName?: string; desktopKind?: 'screen' | 'window' }): ScreenInfo {
  const kind: ScreenKind = how.self ? 'self' : how.currentTab ? 'tab' : how.desktopKind ?? kindOfSurface(settings?.displaySurface);
  // Chrome labels a screen or a window with an id ("screen:0:0", "window:123:0"): that is no name
  const name = how.desktopName || (/^(screen|window):[\w.:-]*$/.test(label.trim()) ? '' : label);
  const shownName = how.currentTab ? 'This RSMPS tab' : captureName(kind, name);
  return { kind, name: shownName, mirrors: mirrorsItself({ self: how.self, currentTab: how.currentTab, displaySurface: settings?.displaySurface }), hasSound };
}

/** Check and tidy what `capture/sources` returned: drops anything that is not a source, puts "This RSMPS window" first, then screens, then windows. Pure. */
export function parseDesktopSources(raw: unknown): DesktopSource[] {
  const list = (raw as { sources?: unknown } | null)?.sources;
  if (!Array.isArray(list)) return [];
  const out: DesktopSource[] = [];
  for (const s of list as Record<string, unknown>[]) {
    if (!s || typeof s.id !== 'string' || !s.id || typeof s.name !== 'string') continue;
    const kind = s.kind === 'screen' ? 'screen' : 'window';
    const thumbnail = typeof s.thumbnail === 'string' && s.thumbnail.startsWith('data:image/') ? s.thumbnail : '';
    out.push({ id: s.id, name: s.name || 'Untitled', kind, ...(s.self === true ? { self: true } : {}), thumbnail });
  }
  const rank = (s: DesktopSource) => (s.self ? 0 : s.kind === 'screen' ? 1 : 2);
  return out.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
}

/* ----------------------------------------- the desktop app ----------------------------------------- */

/** The list for the in-app picker (desktop app only). Throws a sentence when the app cannot give it. */
export async function fetchDesktopSources(base: string = DESKTOP_BASE): Promise<DesktopSource[]> {
  const res = await fetch(desktopUrl('capture/sources', base));
  if (!res.ok) throw new Error('The app could not list the screens and windows.');
  return parseDesktopSources(await res.json());
}

/** Tell the app what to answer the next `getDisplayMedia` with. */
export async function chooseDesktopSource(id: string, sound: boolean, base: string = DESKTOP_BASE): Promise<void> {
  const res = await fetch(desktopUrl('capture/choose', base), { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id, audio: sound }) });
  if (!res.ok) throw new Error('The app did not accept that choice.');
}

/* ----------------------------------------- kept streams ----------------------------------------- */

/** A capture younger than this is not closed for want of a node (see `keepOnly`). */
export const KEEP_YOUNG_MS = 5000;

/** One kept capture, as `LiveSources` and the audio need it. */
export interface ScreenSource {
  video: HTMLVideoElement;
  stream: MediaStream;
  state: 'live' | 'stopped';
  info: ScreenInfo;
}

export interface ChooseRequest extends DisplayChoice {
  /** Desktop app: the source picked in the in-app picker. */
  desktop?: DesktopSource;
}

export type ChooseResult = { ok: true; info: ScreenInfo } | { ok: false; message: string; cancelled?: boolean };

interface Kept {
  at: number;
  stream: MediaStream;
  video: HTMLVideoElement;
  info: ScreenInfo;
  stopped: boolean;
}

/** What `ScreenCaptures` needs from the page; injected so tests can fake it. */
export interface ScreenEnv {
  getDisplayMedia(options: Record<string, unknown>): Promise<MediaStream>;
  createVideo(): HTMLVideoElement;
  desktop: boolean;
  /** Desktop app: tell it the choice first. */
  choose?: (id: string, sound: boolean) => Promise<void>;
  userAgent: string;
}

export function browserEnv(): ScreenEnv {
  return {
    getDisplayMedia: (o) => navigator.mediaDevices.getDisplayMedia(o as DisplayMediaStreamOptions),
    createVideo: () => document.createElement('video'),
    desktop: isDesktop(),
    choose: chooseDesktopSource,
    userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
  };
}

export function chooseFailure(err: unknown): { message: string; cancelled: boolean } {
  const name = (err as { name?: string })?.name;
  if (name === 'NotAllowedError' || name === 'AbortError') return { message: 'Nothing was chosen. Press Choose what to capture to try again.', cancelled: true };
  if (name === 'NotFoundError') return { message: 'There is nothing to capture on this computer.', cancelled: false };
  if (name === 'NotReadableError') return { message: 'The system would not let RSMPS capture that. Try another screen or window.', cancelled: false };
  if (name === 'SecurityError') return { message: 'Screen capture needs a secure page (https or localhost).', cancelled: false };
  return { message: `The capture could not start (${(err as Error)?.message ?? String(err)}).`, cancelled: false };
}

/**
 * The captures of this page, by the id a Screen Capture node keeps in its `captureId`. A capture stays open until `stop`, until the
 * user stops sharing, or until the node is gone (`keepOnly`).
 */
export class ScreenCaptures {
  private kept = new Map<string, Kept>();
  private listeners = new Set<() => void>();
  /** Bumped at every change, so a panel can tell. */
  version = 0;

  constructor(private env: ScreenEnv | null = null) {}

  private get e(): ScreenEnv {
    return (this.env ??= browserEnv());
  }

  support(): ScreenSupport {
    const e = this.e;
    return screenSupport({ mediaDevices: typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined, userAgent: e.userAgent }, e.desktop);
  }

  subscribe(fn: () => void): () => void {
    this.listeners.add(fn);
    return () => void this.listeners.delete(fn);
  }

  private changed(): void {
    this.version++;
    for (const l of [...this.listeners]) l();
  }

  /** The capture for an id (null: never chosen in this session). */
  source(id: string): ScreenSource | null {
    const k = this.kept.get(id);
    return k ? { video: k.video, stream: k.stream, state: k.stopped ? 'stopped' : 'live', info: k.info } : null;
  }

  info(id: string): ScreenInfo | null {
    return this.kept.get(id)?.info ?? null;
  }

  /** Start (or replace) the capture `id`. Must be called from a button press. */
  async choose(id: string, req: ChooseRequest): Promise<ChooseResult> {
    const env = this.e;
    const sup = this.support();
    if (!sup.supported) return { ok: false, message: NEEDS_COMPUTER_MESSAGE };
    const self = !!req.desktop?.self;
    try {
      let options: Record<string, unknown>;
      if (env.desktop) {
        if (!req.desktop) return { ok: false, message: 'Pick a screen or window first.' };
        const sound = req.sound && sup.desktopSound;
        await env.choose?.(req.desktop.id, sound);
        // the app answers with the chosen source: only the sound and the rate are asked here
        options = { video: req.frameRate ? { frameRate: req.frameRate } : true, audio: sound };
      } else {
        options = displayOptions({ ...req, soundPossible: true });
      }
      const stream = await env.getDisplayMedia(options);
      const track = stream.getVideoTracks()[0];
      if (!track) {
        stream.getTracks().forEach((t) => t.stop());
        return { ok: false, message: 'The capture gave no picture.' };
      }
      const settings = (track.getSettings?.() ?? {}) as { displaySurface?: string };
      const info = infoOf(settings, track.label ?? '', stream.getAudioTracks().length > 0, {
        self,
        currentTab: !!req.currentTab && !env.desktop,
        desktopName: req.desktop?.name,
        desktopKind: req.desktop?.kind,
      });
      this.drop(id);
      const video = env.createVideo();
      video.muted = true; // the sound goes to the audio engine, never through this element
      video.playsInline = true;
      video.srcObject = stream;
      void video.play?.().catch(() => undefined);
      const k: Kept = { at: Date.now(), stream, video, info, stopped: false };
      this.kept.set(id, k);
      const ended = () => {
        if (this.kept.get(id) !== k || k.stopped) return;
        k.stopped = true;
        this.changed();
      };
      track.addEventListener?.('ended', ended);
      stream.addEventListener?.('inactive', ended);
      this.changed();
      return { ok: true, info };
    } catch (err) {
      const f = chooseFailure(err);
      // desktop app: the pick was already made in RSMPS's own list, so a refusal here is the app's, not the user's
      if (env.desktop && f.cancelled) return { ok: false, message: 'The app could not start capturing that. Press Choose what to capture and pick it again; if it keeps happening, restart RSMPS.' };
      return { ok: false, message: f.message, cancelled: f.cancelled };
    }
  }

  /** Ask the running capture for a frame rate (the track is changed in place; a browser that cannot is left alone). */
  tune(id: string, frameRate: number | undefined, cap?: number): void {
    const k = this.kept.get(id);
    const track = k?.stream.getVideoTracks()[0];
    // RSMPS itself in the picture: never faster than the project, so the tunnel cannot run away
    if (k?.info.mirrors && cap) frameRate = Math.min(frameRate ?? cap, cap);
    if (!k || !track || k.stopped || !frameRate) return;
    const have = Number((track.getSettings?.() as { frameRate?: number } | undefined)?.frameRate ?? 0);
    if (have && Math.abs(have - frameRate) < 1) return;
    void track.applyConstraints?.({ frameRate: { ideal: frameRate, max: frameRate } }).catch(() => undefined);
  }

  private drop(id: string): void {
    const k = this.kept.get(id);
    if (!k) return;
    this.kept.delete(id);
    k.stream.getTracks().forEach((t) => t.stop());
    k.video.pause?.();
    k.video.srcObject = null;
  }

  /** Stop sharing now. */
  stop(id: string): void {
    this.drop(id);
    this.changed();
  }

  /** Close every capture whose id is not in `ids` (nodes that were removed or changed). */
  keepOnly(ids: ReadonlySet<string>): void {
    let any = false;
    let young = false;
    for (const [id, k] of [...this.kept]) {
      if (ids.has(id)) continue;
      // a capture is made a moment before its node learns its id: it is checked again later instead of closed now
      if (Date.now() - k.at < KEEP_YOUNG_MS) {
        young = true;
        continue;
      }
      this.drop(id);
      any = true;
    }
    if (any) this.changed();
    if (young && !this.recheck) {
      this.recheck = setTimeout(() => {
        this.recheck = null;
        this.keepOnly(this.lastIds);
      }, KEEP_YOUNG_MS + 100);
    }
    this.lastIds = ids;
  }
  private recheck: ReturnType<typeof setTimeout> | null = null;
  private lastIds: ReadonlySet<string> = new Set();

  closeAll(): void {
    for (const id of [...this.kept.keys()]) this.drop(id);
    this.changed();
  }
}
