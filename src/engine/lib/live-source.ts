/**
 * Node params -> live picture source, for the three live picture inputs (Camera In, Phone Camera, Stream In).
 * The nodes use these in `render` and the live recorder uses them to find the same stream, so the two cannot disagree. Pure.
 */
import type { CameraControls, LiveSource } from '../types';
import { turnSettingsOf } from '../../io/camera-turns';

export type LiveSourceRequest = LiveSource & { freeze?: boolean };

/** Node types that have a live picture (and so a Record button). */
export const LIVE_PICTURE_TYPES = ['camera-in', 'phone-camera', 'url-in', 'screen-in'] as const;
export type LivePictureType = (typeof LIVE_PICTURE_TYPES)[number];

export function isLivePictureType(type: string): type is LivePictureType {
  return (LIVE_PICTURE_TYPES as readonly string[]).includes(type);
}

const CAMERA_SIZES: Record<string, { width: number; height: number } | undefined> = {
  auto: undefined,
  '640x480': { width: 640, height: 480 },
  '1280x720': { width: 1280, height: 720 },
  '1920x1080': { width: 1920, height: 1080 },
};

type Params = Readonly<Record<string, unknown>>;

/** Frame rates the Camera In node offers (besides Auto and Match project). */
export const CAMERA_FRAME_RATES = [24, 25, 30, 50, 60] as const;

/** The panel-only camera settings kept in the hidden `cameraExtra` param (text, so one param holds them all). */
export function parseCameraExtra(raw: unknown): CameraControls {
  if (typeof raw !== 'string' || !raw) return {};
  try {
    const o = JSON.parse(raw) as Record<string, unknown>;
    return o && typeof o === 'object' && !Array.isArray(o) ? (o as CameraControls) : {};
  } catch {
    return {};
  }
}

/**
 * What the Camera In node asks of the camera itself, from its params (defaults applied) and the project's frame rate.
 * Neutral values (zoom 1, no frame rate, no manual modes) ask for nothing, so an old project leaves the camera alone.
 */
export function cameraControlsOf(p: Params, projectFps: number): CameraControls {
  const x = parseCameraExtra(p.cameraExtra);
  const rate = String(p.frameRate ?? 'auto');
  const out: CameraControls = { ...x };
  if (rate === 'project') out.frameRate = Math.max(1, Math.round(projectFps || 0)) || undefined;
  else if (rate !== 'auto' && Number.isFinite(Number(rate))) out.frameRate = Number(rate);
  else delete out.frameRate;
  const zoom = Number(p.zoom ?? 1);
  out.zoom = Number.isFinite(zoom) ? Math.max(0.1, zoom) : 1;
  const comp = Number(p.exposureComp ?? 0);
  out.exposureComp = Number.isFinite(comp) ? comp : 0;
  const fd = Number(p.focusDistance ?? 0.5);
  if (out.focus === 'manual') out.focusDistance = Number.isFinite(fd) ? fd : 0.5;
  const ct = Number(p.colorTemp ?? 5000);
  if (out.whiteBalance === 'manual') out.colorTemp = Number.isFinite(ct) ? ct : 5000;
  return out;
}

/** Camera In: always a source (an empty device is the default camera). */
export function cameraSource(p: Params): LiveSourceRequest {
  const size = CAMERA_SIZES[String(p.resolution ?? 'auto')];
  const deviceId = String(p.device ?? '');
  // "Side" picks one of a phone's own cameras; a camera chosen by name wins over it.
  const facing = deviceId ? undefined : p.facing === 'back' ? ('environment' as const) : p.facing === 'front' ? ('user' as const) : undefined;
  return { kind: 'camera', deviceId, ...size, ...(facing ? { facing } : {}), freeze: !!p.freeze };
}

/** The Camera In source as the node asks for it: the stream plus what to do to the camera itself (`projectFps` feeds "Match project"). */
export function cameraRequest(p: Params, projectFps: number): LiveSourceRequest {
  return { ...(cameraSource(p) as Extract<LiveSourceRequest, { kind: 'camera' }>), controls: cameraControlsOf(p, projectFps), turns: turnSettingsOf(p) };
}

/** Phone Camera: null until a phone was linked. */
export function phoneSource(p: Params): LiveSourceRequest | null {
  const session = String(p.session ?? '');
  return session ? { kind: 'phone', session, freeze: !!p.freeze } : null;
}

/** Stream In: null while the address is empty. */
export function urlSource(p: Params): LiveSourceRequest | null {
  const url = String(p.url ?? '').trim();
  if (!url) return null;
  return { kind: 'url', url, mode: p.kind as 'auto' | 'image' | 'mjpeg' | 'video' | 'hls' | undefined, refresh: p.refresh as number | undefined };
}

export const SCREEN_NOT_CHOSEN = 'Press Choose what to capture in its settings.';
export const SCREEN_STOPPED = 'Sharing stopped. Press Choose what to capture to start again.';
export const SCREEN_LIVE_ONLY = 'Screen capture works in the live preview only. Press Record to save it as a clip first.';

export const WEBPAGE_NODE = 'webpage-in';
export const WEBPAGE_DESKTOP_ONLY = 'Web pages work in the RSMPS desktop app. In the browser version, open the page in its own tab and use Screen Capture.';
export const WEBPAGE_LIVE_ONLY = 'A web page works in the live preview only. It cannot be exported.';
/** The sizes the Browser Source node offers besides Match project (the custom size is in its advanced settings). */
export const WEBPAGE_SIZES: Record<string, { width: number; height: number }> = { '1280x720': { width: 1280, height: 720 }, '1920x1080': { width: 1920, height: 1080 } };

/** Frame rates Screen Capture offers (besides Auto and Match project). */
export const SCREEN_FRAME_RATES = [15, 30, 60] as const;

/**
 * Screen Capture: the frame rate to ask the capture for, or undefined to let the browser decide. Match project (the default) asks for the
 * project's rate. When the picture is RSMPS itself (`mirrors`) the rate never goes above the project's, so the picture-in-picture tunnel cannot run away.
 */
export function screenFrameRate(p: Params, projectFps: number, mirrors = false): number | undefined {
  const fps = Math.max(1, Math.round(projectFps || 0)) || 30;
  const rate = String(p.frameRate ?? 'project');
  let want: number | undefined;
  if (rate === 'project') want = fps;
  else if (rate !== 'auto' && Number.isFinite(Number(rate))) want = Number(rate);
  if (mirrors) want = Math.min(want ?? fps, fps);
  return want;
}

/** Screen Capture: null until the user chose something (the hidden `captureId` is made by the Choose button). */
export function screenSource(p: Params, projectFps = 30): LiveSourceRequest | null {
  const id = String(p.captureId ?? '');
  if (!id) return null;
  const frameRate = screenFrameRate(p, projectFps);
  const capRate = Math.max(1, Math.round(projectFps || 0)) || 30;
  return { kind: 'screen', id, ...(frameRate ? { frameRate } : {}), capRate, cursor: p.cursor === 'never' ? 'never' : 'always', freeze: !!p.freeze };
}

/** Screen Capture crop: the fraction cut from each side, each 0 to 0.49 (so something always remains). */
export function screenCrop(p: Params): { left: number; top: number; right: number; bottom: number } {
  const f = (v: unknown) => {
    const n = Number(v ?? 0);
    return Number.isFinite(n) ? Math.min(0.49, Math.max(0, n)) : 0;
  };
  return { left: f(p.cropLeft), top: f(p.cropTop), right: f(p.cropRight), bottom: f(p.cropBottom) };
}

/** The part of a picture that stays after the crop, in texels (at least 1 x 1). */
export function screenCropRect(width: number, height: number, p: Params): { x: number; y: number; width: number; height: number; cropped: boolean } {
  const c = screenCrop(p);
  const x = Math.round(c.left * width);
  const y = Math.round(c.top * height);
  const w = Math.max(1, Math.round(width - x - c.right * width));
  const h = Math.max(1, Math.round(height - y - c.bottom * height));
  return { x, y, width: w, height: h, cropped: c.left + c.top + c.right + c.bottom > 0 };
}

/** The source of a live picture node (params with defaults applied), or null when it is not set up yet or is another node type. */
export function liveSourceOfNode(type: string, p: Params): LiveSourceRequest | null {
  if (type === 'camera-in') return cameraSource(p);
  if (type === 'phone-camera') return phoneSource(p);
  if (type === 'url-in') return urlSource(p);
  if (type === 'screen-in') return screenSource(p);
  return null;
}

/** How the node shows the incoming picture: mirrored and / or turned clockwise in quarter turns. A recording applies the same. */
export function liveOrientOfNode(type: string, p: Params): { mirror: boolean; turns: number } {
  // a back camera looks at the world, not at you: never mirrored
  if (type === 'camera-in') return { mirror: !!p.mirror && !(p.facing === 'back' && !p.device), turns: 0 };
  if (type === 'phone-camera') {
    const turns = p.rotate === 'auto' || p.rotate === undefined ? 0 : Math.round(Number(p.rotate) / 90);
    return { mirror: !!p.mirror, turns: Number.isFinite(turns) ? ((turns % 4) + 4) % 4 : 0 };
  }
  return { mirror: false, turns: 0 };
}

/** First word of a recorded clip's name. */
export function liveTakeLabel(type: string): string {
  return type === 'camera-in' ? 'Webcam' : type === 'phone-camera' ? 'Phone' : type === 'screen-in' ? 'Screen' : 'Stream';
}

/** Browser Source: the address as typed, or '' when there is none or it is not a web address. */
export function webpageAddress(p: Params): string {
  const raw = String(p.url ?? '').trim();
  if (!raw) return '';
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(raw) ? raw : `https://${raw}`;
  try {
    const u = new URL(withScheme);
    return (u.protocol === 'http:' || u.protocol === 'https:') && u.hostname ? u.toString() : '';
  } catch {
    return '';
  }
}

/** Browser Source: the size of the page window in pixels. Match project uses the project's picture size. */
export function webpageSize(p: Params, project: { width: number; height: number }): { width: number; height: number } {
  const size = String(p.size ?? 'project');
  const clamp = (v: unknown, lo: number, hi: number, fb: number) => {
    const n = Math.round(Number(v));
    return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : fb;
  };
  if (size === 'custom') return { width: clamp(p.width, 16, 3840, 1280), height: clamp(p.height, 16, 2160, 720) };
  const fixed = WEBPAGE_SIZES[size];
  if (fixed) return fixed;
  return { width: clamp(project.width, 16, 3840, 1280), height: clamp(project.height, 16, 2160, 720) };
}

/** Browser Source: what the desktop app is asked for, or null while there is no address. `id` is the node's id. */
export function webpageSource(id: string, p: Params, project: { width: number; height: number }): LiveSourceRequest | null {
  const url = webpageAddress(p);
  if (!url) return null;
  const fps = Math.max(1, Math.min(60, Math.round(Number(p.frameRate ?? 30)) || 30));
  const zoom = Number(p.zoom ?? 1);
  return { kind: 'webpage', id, url, ...webpageSize(p, project), fps, transparent: p.transparent !== false, css: String(p.css ?? ''), zoom: Number.isFinite(zoom) && zoom > 0 ? Math.min(5, Math.max(0.25, zoom)) : 1, freeze: !!p.freeze };
}

/** Short text for the summary line: host and a short path. */
export function webpageShort(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname.replace(/\/+$/, '');
    const text = u.host.replace(/^www\./, '') + path;
    return text.length > 36 ? `${text.slice(0, 35)}…` : text;
  } catch {
    return url.slice(0, 36);
  }
}

/** The words Stream In gives when an address is a web page (an overlay, a widget), not a picture or a video. */
export const WEB_PAGE_ADDRESS_MESSAGE = 'This address is a web page, not a picture or video. Use the Browser Source node (desktop app) for overlays and alerts.';

/** Sites whose links are overlay or alert pages: [host test, path test]. */
const OVERLAY_SITES: Array<[RegExp, RegExp]> = [
  [/(^|\.)ko-fi\.com$/, /^\/(streamalerts|widgets?|overlay)/i],
  [/(^|\.)streamlabs\.com$/, /./],
  [/(^|\.)streamelements\.com$/, /./],
  [/(^|\.)tipeeestream\.com$/, /./],
  [/(^|\.)streamloots\.com$/, /./],
];

const MEDIA_PATH = /\.(jpe?g|png|gif|webp|bmp|avif|svg|mjpe?g|mp4|m4v|webm|mov|ogv|ogg|m3u8|mpd|ts)$/i;
const CAMERA_WORDS = /(mjpe?g|stream|video|snapshot|shot|cam|image|picture|live|feed|still)/i;

/** True for the address of a known overlay or alert page (Ko-fi stream alerts, Streamlabs, StreamElements...). */
export function isOverlayAddress(url: string): boolean {
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    return OVERLAY_SITES.some(([h, path]) => h.test(host) && path.test(u.pathname));
  } catch {
    return false;
  }
}

/**
 * True when an address looks like a web page and not a picture, stream or video: a known overlay site, or an https address on the internet
 * (not a camera on the home network) whose path has no media file ending and does not talk about a stream or picture.
 */
export function looksLikeWebPage(url: string): boolean {
  if (isOverlayAddress(url)) return true;
  try {
    const u = new URL(url.trim());
    if (u.protocol !== 'https:') return false;
    const host = u.hostname.toLowerCase();
    if (host === 'localhost' || /^[\d.]+$/.test(host) || host.startsWith('[') || host.endsWith('.local')) return false;
    return !MEDIA_PATH.test(u.pathname) && !CAMERA_WORDS.test(u.pathname + u.search);
  } catch {
    return false;
  }
}
