/**
 * The live wallpaper, editor side (docs/WALLPAPER.md): talks to the desktop app over `app://rsmps/__rsmps/wallpaper…`. The web version,
 * and macOS and Linux, answer "not available", so nothing of it shows there.
 */
import { desktopUrl, errorText, isDesktop } from './desktop';
import { GAME_JSON, type GameFile } from './web-game';

export interface WallpaperState {
  /** This computer can show a live wallpaper. */
  available: boolean;
  /** The wallpaper process is running (playing, paused or showing a problem). */
  running: boolean;
  title: string;
  state: 'starting' | 'playing' | 'paused' | 'error' | 'stopped';
  reason: string;
  message: string;
}

type Fetch = (url: string, init?: RequestInit) => Promise<Response>;
export interface WallpaperEnv {
  fetch?: Fetch;
  desktop?: boolean;
}

const send = (env: WallpaperEnv): Fetch => env.fetch ?? ((url, init) => fetch(url, init));

async function call(env: WallpaperEnv, path: string, init: RequestInit): Promise<unknown> {
  const res = await send(env)(desktopUrl(path), init);
  const body: unknown = await res.json().catch(() => null);
  if (!res.ok) throw new Error(errorText(body, res.status));
  return body;
}

const post = (env: WallpaperEnv, path: string, body?: BodyInit): Promise<unknown> => call(env, path, { method: 'POST', body });

export function parseWallpaperState(raw: unknown): WallpaperState | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const states = ['starting', 'playing', 'paused', 'error', 'stopped'] as const;
  return {
    available: r.available === true,
    running: r.running === true,
    title: typeof r.title === 'string' ? r.title : '',
    state: states.find((s) => s === r.state) ?? 'stopped',
    reason: typeof r.reason === 'string' ? r.reason : '',
    message: typeof r.message === 'string' ? r.message : '',
  };
}

/** Null in the web version and on any failure. */
export async function wallpaperState(env: WallpaperEnv = {}): Promise<WallpaperState | null> {
  if (!(env.desktop ?? isDesktop())) return null;
  try {
    return parseWallpaperState(await call(env, 'wallpaper', { method: 'GET' }));
  } catch {
    return null;
  }
}

/** Hand a packed project (`packGame`) to the desktop app, one request per file, and switch the wallpaper to it. */
export async function setWallpaper(game: GameFile, media: Record<string, Uint8Array>, env: WallpaperEnv = {}): Promise<void> {
  const begun = (await post(env, 'wallpaper/begin', JSON.stringify({ title: game.title }))) as { id?: unknown } | null;
  const id = typeof begun?.id === 'string' ? begun.id : '';
  if (!id) throw new Error('The desktop app could not do that.');
  // Blobs, never bare byte arrays: Electron's app:// protocol takes a large Blob from a stream, but hangs or crashes on a large array
  const file = (path: string, data: BlobPart) => post(env, `wallpaper/file?id=${encodeURIComponent(id)}&path=${encodeURIComponent(path)}`, new Blob([data]));
  for (const [path, data] of Object.entries(media)) await file(path, data as Uint8Array<ArrayBuffer>);
  await file(GAME_JSON, JSON.stringify(game));
  await post(env, 'wallpaper/commit', JSON.stringify({ id }));
  changed();
}

export async function stopWallpaper(env: WallpaperEnv = {}): Promise<void> {
  await post(env, 'wallpaper/stop');
  changed();
}

const listeners = new Set<() => void>();
const changed = (): void => listeners.forEach((l) => l());
/** Told after the editor itself set or stopped the wallpaper (the menu looks again). */
export function onWallpaperChange(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}
