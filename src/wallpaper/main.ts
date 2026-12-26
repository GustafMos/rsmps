/**
 * The live wallpaper's page (docs/WALLPAPER.md): the game runtime with no start screen and no controls, the picture always covering the
 * window. The wallpaper process has no other way in than `window.__rsmpsWallpaper`, which exists from the first moment.
 */
import { startRuntime, type Runtime } from '../play/runtime';

/** The packed project the wallpaper process serves beside the app's own files. */
const FILES = './wallpaper-files/';

export interface WallpaperPageState {
  /** The project is loaded and its first picture is on screen. */
  ready: boolean;
  playing: boolean;
  /** Plain words when nothing can be shown, else ''. */
  error: string;
  /** Pictures really drawn since the page loaded. */
  frames: number;
}

const $ = (id: string): HTMLElement => document.getElementById(id)!;
const box = $('box');
const stage = $('stage');
const canvas = $('screen') as HTMLCanvasElement;
document.addEventListener('contextmenu', (e) => e.preventDefault());

let rt: Runtime | null = null;
let size = { w: 16, h: 9 };
let failure = '';
let wantPaused = false;
/** Set while paused: the player is held, so it draws nothing at all (not even the sharper still of an ordinary pause). */
let release: (() => void) | null = null;

/** Cover the window (like the game page's "Fill the screen"). */
function layout(): void {
  const bw = box.clientWidth;
  const bh = box.clientHeight;
  const z = Math.max(bw / size.w, bh / size.h);
  stage.style.transform = `translate(${(bw - size.w * z) / 2}px, ${(bh - size.h * z) / 2}px) scale(${z})`;
  rt?.player.setViewerTarget({ cssWidth: size.w * z, cssHeight: size.h * z, dpr: window.devicePixelRatio || 1 });
}
window.addEventListener('resize', layout);

const frames = (): number => rt?.player.presented() ?? 0;

/** Bring the player in line with `wantPaused`. A pause waits for the first picture, so the desktop is never left black. */
function apply(): void {
  if (!rt) return;
  if (wantPaused) {
    if (release || !frames()) return;
    release = rt.player.hold(); // before pause(), whose own notification comes back here
    rt.player.pause();
  } else {
    release?.();
    release = null;
    rt.player.play();
  }
}

(window as unknown as Record<string, unknown>).__rsmpsWallpaper = {
  state(): WallpaperPageState {
    const s = rt?.player.getState();
    const errors = s?.errors;
    const error = failure || errors?.get('device') || errors?.get('canvas') || (!frames() && errors?.size ? [...errors.values()][0]! : '');
    return { ready: frames() > 0, playing: !!s?.playing, error, frames: frames() };
  },
  pause(): void {
    wantPaused = true;
    apply();
  },
  play(): void {
    wantPaused = false;
    apply();
  },
};

async function main(): Promise<void> {
  if (!('gpu' in navigator) || !navigator.gpu) throw new Error('This computer has no WebGPU, which the wallpaper needs.');
  await document.fonts?.load("700 16px 'Pixeloid'").catch(() => undefined); // the Text node's own font, before the first picture
  const runtime = await startRuntime(canvas, new URL(FILES, location.href).href, { runOn: 'without-loop' });
  rt = runtime;
  size = { w: runtime.game.graph.project.width, h: runtime.game.graph.project.height };
  runtime.player.subscribe((s) => {
    const sz = s.imageSize;
    if (sz && (sz.width !== size.w || sz.height !== size.h)) {
      size = { w: sz.width, h: sz.height };
      layout();
    }
    if (wantPaused && !release) apply();
  });
  layout();
  runtime.player.seek(0);
  runtime.player.play();
  apply();
}

main().catch((err: unknown) => {
  failure = `The wallpaper could not start. ${err instanceof Error ? err.message : String(err)}`;
});
