/**
 * Node params -> live picture source, for the three live picture inputs (Webcam, Phone Camera, URL / Stream).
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

/** Frame rates the Webcam node offers (besides Auto and Match project). */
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
 * What the Webcam node asks of the camera itself, from its params (defaults applied) and the project's frame rate.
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

/** Webcam: always a source (an empty device is the default camera). */
export function cameraSource(p: Params): LiveSourceRequest {
  const size = CAMERA_SIZES[String(p.resolution ?? 'auto')];
  const deviceId = String(p.device ?? '');
  // "Side" picks one of a phone's own cameras; a camera chosen by name wins over it.
  const facing = deviceId ? undefined : p.facing === 'back' ? ('environment' as const) : p.facing === 'front' ? ('user' as const) : undefined;
  return { kind: 'camera', deviceId, ...size, ...(facing ? { facing } : {}), freeze: !!p.freeze };
}

/** The Webcam source as the node asks for it: the stream plus what to do to the camera itself (`projectFps` feeds "Match project"). */
export function cameraRequest(p: Params, projectFps: number): LiveSourceRequest {
  return { ...(cameraSource(p) as Extract<LiveSourceRequest, { kind: 'camera' }>), controls: cameraControlsOf(p, projectFps), turns: turnSettingsOf(p) };
}

/** Phone Camera: null until a phone was linked. */
export function phoneSource(p: Params): LiveSourceRequest | null {
  const session = String(p.session ?? '');
  return session ? { kind: 'phone', session, freeze: !!p.freeze } : null;
}

/** URL / Stream: null while the address is empty. */
export function urlSource(p: Params): LiveSourceRequest | null {
  const url = String(p.url ?? '').trim();
  if (!url) return null;
  return { kind: 'url', url, mode: p.kind as 'auto' | 'image' | 'mjpeg' | 'video' | 'hls' | undefined, refresh: p.refresh as number | undefined };
}

export const SCREEN_NOT_CHOSEN = 'Press Choose what to capture in its settings.';
export const SCREEN_STOPPED = 'Sharing stopped. Press Choose what to capture to start again.';
export const SCREEN_LIVE_ONLY = 'Screen capture works in the live preview only. Press Record to save it as a clip first.';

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
