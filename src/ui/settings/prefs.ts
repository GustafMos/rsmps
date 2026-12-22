/**
 * App preferences (the Settings page). One localStorage key, 'rsmps.app.settings', holds the NEW preferences. Preferences that
 * already existed keep their own keys and modules (audio output, output window, streaming, preview scale, memory, cache quality,
 * wire style, start screen, shortcuts): the Settings page reads and writes them through those modules, so nothing is copied.
 */
import { DEFAULT_PROJECT, type ProjectSettings } from '../../engine/types';
import { createStore, useSelector } from '../store/createStore';

export const SETTINGS_KEY = 'rsmps.app.settings';

export type ThemeId = 'dark' | 'black' | 'dim';
export const THEMES: readonly { id: ThemeId; label: string; hint: string }[] = [
  { id: 'dark', label: 'Dark', hint: 'The usual look.' },
  { id: 'black', label: 'Black', hint: 'Pure black backgrounds: good for phone screens and dark rooms.' },
  { id: 'dim', label: 'Dim', hint: 'Lighter greys, easier in a bright room.' },
];

/** The app look: 'float' = Floating cards (round cards on a dark canvas), 'classic' = the look before 0.9. */
export type LookId = 'float' | 'classic';
export const LOOKS: readonly { id: LookId; label: string; hint: string }[] = [
  { id: 'float', label: 'Floating cards', hint: 'New look, being tested in this beta.' },
  { id: 'classic', label: 'Classic', hint: 'The look before 0.9.' },
];

export type AccentId = 'blue' | 'violet' | 'green' | 'orange' | 'pink' | 'teal';
export const ACCENTS: readonly { id: AccentId; label: string; accent: string; hi: string; lo: string }[] = [
  { id: 'blue', label: 'Blue', accent: '#4f66f2', hi: '#7b8dff', lo: '#2a3590' },
  { id: 'violet', label: 'Violet', accent: '#8b5cf6', hi: '#a98bff', lo: '#4c2a9e' },
  { id: 'green', label: 'Green', accent: '#1f9d63', hi: '#4cd08c', lo: '#0f5c3a' },
  { id: 'orange', label: 'Orange', accent: '#e0701f', hi: '#ff9a52', lo: '#8a420f' },
  { id: 'pink', label: 'Pink', accent: '#d6408f', hi: '#ff74b6', lo: '#85215a' },
  { id: 'teal', label: 'Teal', accent: '#139fb0', hi: '#4fd0e0', lo: '#0a5b66' },
];

/** How the editor's viewer enlarges the picture: 'auto' = hard pixels once it is bigger than real size (the old behaviour), or always one way. */
export type ViewerEnlarge = 'auto' | 'smooth' | 'sharp';
export const VIEWER_ENLARGES: readonly { id: ViewerEnlarge; label: string }[] = [
  { id: 'auto', label: 'Sharp when zoomed in' },
  { id: 'smooth', label: 'Smooth' },
  { id: 'sharp', label: 'Sharp pixels' },
];

export const UI_SIZES = [90, 100, 110, 125] as const;
export type UiSize = (typeof UI_SIZES)[number];

/** What a brand-new project starts with. Projects that already exist never read this. */
export interface NewProjectDefaults {
  width: number;
  height: number;
  fps: number;
  duration: number;
  loop: boolean;
}

export interface AppSettings {
  look: LookId;
  /** Floating cards: wires glow and move while the graph is working. Off = the states still show, nothing moves. */
  wireMotion: boolean;
  theme: ThemeId;
  accent: AccentId;
  uiSize: UiSize;
  /** Default microphone for Microphone nodes left on "System default" ('' = the system default). */
  microphone: string;
  /** Default camera for camera nodes left on "Automatic" ('' = automatic). */
  camera: string;
  /** 'high' = the fastest (dedicated) graphics card; 'low' = battery saver (built-in graphics). Read when the app starts. */
  gpuPower: 'high' | 'low';
  viewerEnlarge: ViewerEnlarge;
  /** The Key button puts a second setting of the same object on the Keyframes node that already feeds it (on), or makes a new node each time (off). */
  keyAddToExisting: boolean;
  newProject: NewProjectDefaults;
  /** Set once the new-project frame rate default moved from 24 to 25 (0.90.0-beta.5): a stored 24 from before then was the old default, not a choice. */
  fps25: true;
}

export const DEFAULT_NEW_PROJECT: NewProjectDefaults = {
  width: DEFAULT_PROJECT.width,
  height: DEFAULT_PROJECT.height,
  fps: DEFAULT_PROJECT.fps,
  duration: DEFAULT_PROJECT.duration,
  loop: DEFAULT_PROJECT.loop,
};

export const DEFAULT_APP_SETTINGS: AppSettings = {
  look: 'float',
  wireMotion: true,
  theme: 'dark',
  accent: 'blue',
  uiSize: 100,
  microphone: '',
  camera: '',
  gpuPower: 'high',
  viewerEnlarge: 'auto',
  keyAddToExisting: true,
  newProject: { ...DEFAULT_NEW_PROJECT },
  fps25: true,
};

const clampInt = (v: unknown, min: number, max: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v))) : d);
const clampNum = (v: unknown, min: number, max: number, d: number): number => (typeof v === 'number' && Number.isFinite(v) ? Math.max(min, Math.min(max, Math.round(v * 100) / 100)) : d);
const idText = (v: unknown): string => (typeof v === 'string' && v.length <= 500 ? v : '');

export function validateNewProject(v: unknown): NewProjectDefaults {
  const o = (v && typeof v === 'object' ? v : {}) as Partial<NewProjectDefaults>;
  const d = DEFAULT_NEW_PROJECT;
  return {
    width: clampInt(o.width, 16, 16384, d.width),
    height: clampInt(o.height, 16, 16384, d.height),
    fps: clampNum(o.fps, 1, 240, d.fps),
    duration: clampNum(o.duration, 0.1, 3600, d.duration),
    loop: typeof o.loop === 'boolean' ? o.loop : d.loop,
  };
}

/** Settings from stored text. Anything missing, damaged or out of range falls back to the default for that one setting. */
export function loadAppSettings(read: () => string | null = readStorage): AppSettings {
  let raw: unknown = null;
  try {
    const text = read();
    raw = text ? JSON.parse(text) : null;
  } catch {
    raw = null;
  }
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_APP_SETTINGS;
  return {
    look: o.look === 'classic' ? 'classic' : 'float',
    wireMotion: o.wireMotion !== false,
    theme: THEMES.some((t) => t.id === o.theme) ? (o.theme as ThemeId) : d.theme,
    accent: ACCENTS.some((a) => a.id === o.accent) ? (o.accent as AccentId) : d.accent,
    uiSize: UI_SIZES.includes(o.uiSize as UiSize) ? (o.uiSize as UiSize) : d.uiSize,
    microphone: idText(o.microphone),
    camera: idText(o.camera),
    gpuPower: o.gpuPower === 'low' ? 'low' : 'high',
    viewerEnlarge: o.viewerEnlarge === 'smooth' || o.viewerEnlarge === 'sharp' ? o.viewerEnlarge : 'auto',
    keyAddToExisting: o.keyAddToExisting !== false,
    newProject: oldDefaultFps(validateNewProject(o.newProject), o.fps25 === true),
    fps25: true,
  };
}

/** Settings saved before the default became 25 fps hold the old default 24 as a copy, not a choice: move those to 25 once. */
function oldDefaultFps(n: NewProjectDefaults, migrated: boolean): NewProjectDefaults {
  return !migrated && n.fps === 24 ? { ...n, fps: 25 } : n;
}

export function saveAppSettings(s: AppSettings, write: (text: string) => void = writeStorage): void {
  try {
    write(JSON.stringify(s));
  } catch {
    /* private window: the choice lasts until reload */
  }
}

function readStorage(): string | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage.getItem(SETTINGS_KEY);
  } catch {
    return null;
  }
}
function writeStorage(text: string): void {
  if (typeof localStorage !== 'undefined') localStorage.setItem(SETTINGS_KEY, text);
}

/** The project settings a brand-new project starts with: the app defaults on top of the built-in ones. Pure. */
export function applyNewProjectDefaults(project: ProjectSettings, s: Pick<AppSettings, 'newProject'> = appSettingsStore.get()): ProjectSettings {
  const n = s.newProject;
  return { ...project, width: n.width, height: n.height, fps: n.fps, duration: n.duration, loop: n.loop };
}

/* --------------------------------------------- the store ----------------------------------------------- */

export const appSettingsStore = createStore<AppSettings>(loadAppSettings());

export function setAppSettings(patch: Partial<AppSettings>): void {
  const next = { ...appSettingsStore.get(), ...patch };
  appSettingsStore.set(next);
  saveAppSettings(next);
}

export function setNewProjectDefaults(patch: Partial<NewProjectDefaults>): void {
  setAppSettings({ newProject: validateNewProject({ ...appSettingsStore.get().newProject, ...patch }) });
}

/** Back to the built-in values, for the named settings only. */
export function resetAppSettings(keys?: readonly (keyof AppSettings)[]): void {
  const d = DEFAULT_APP_SETTINGS;
  const next = { ...appSettingsStore.get() };
  for (const k of keys ?? (Object.keys(d) as (keyof AppSettings)[])) (next as Record<string, unknown>)[k] = k === 'newProject' ? { ...d.newProject } : d[k];
  appSettingsStore.set(next);
  saveAppSettings(next);
}

export function useAppSettings(): AppSettings {
  return useSelector(appSettingsStore, (s) => s);
}
