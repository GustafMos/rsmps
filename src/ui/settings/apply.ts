/**
 * Puts the app preferences to work: the look (theme, accent colour, text size) on <html>, and the default microphone and
 * camera on the io layer. The look is applied before the first paint (main.tsx), so there is no flash of the old look.
 */
import type { Io } from '../../io/api';
import { ACCENTS, appSettingsStore, type AppSettings } from './prefs';

type Root = Pick<HTMLElement, 'setAttribute' | 'removeAttribute' | 'style'>;

/** Theme, accent and interface size on the page. The default values leave the page exactly as the style sheets draw it. */
export function applyAppearance(s: Pick<AppSettings, 'look' | 'theme' | 'accent' | 'uiSize'>, root: Root = document.documentElement): void {
  if (s.look === 'classic') root.removeAttribute('data-look');
  else root.setAttribute('data-look', 'float');
  if (s.theme === 'dark') root.removeAttribute('data-theme');
  else root.setAttribute('data-theme', s.theme);
  const a = ACCENTS.find((x) => x.id === s.accent) ?? ACCENTS[0];
  if (a.id === 'blue') for (const v of ['--accent', '--accent-hi', '--accent-lo']) root.style.removeProperty(v);
  else {
    root.style.setProperty('--accent', a.accent);
    root.style.setProperty('--accent-hi', a.hi);
    root.style.setProperty('--accent-lo', a.lo);
  }
  // Text size: the font-size tokens of tokens.css, scaled. Only text changes: buttons, panels and the node canvas keep their size, so pointer
  // positions (dragging nodes, the viewer, sliders) stay exact. A page-wide CSS zoom would break that maths, so it is not used.
  for (const [name, px] of TEXT_TOKENS) {
    if (s.uiSize === 100) root.style.removeProperty(name);
    else root.style.setProperty(name, `${Math.round(px * s.uiSize) / 100}px`);
  }
}

/** The font-size tokens and their size at 100% (keep in step with tokens.css). */
const TEXT_TOKENS: readonly (readonly [string, number])[] = [['--fs-xs', 11], ['--fs-sm', 12], ['--fs-md', 13], ['--fs-lg', 15]];

/** Apply now and again whenever a setting changes. Returns the stop function. */
export function installAppearance(): () => void {
  applyAppearance(appSettingsStore.get());
  return appSettingsStore.subscribe(() => applyAppearance(appSettingsStore.get()));
}

/** Hand the default microphone and camera to the io layer, now and whenever they change. Returns the stop function. */
export function installDeviceDefaults(io: Io): () => void {
  const push = () => {
    const s = appSettingsStore.get();
    io.devices.setDefaultMicrophone?.(s.microphone);
    io.devices.setDefaultCamera?.(s.camera);
  };
  push();
  return appSettingsStore.subscribe(push);
}
