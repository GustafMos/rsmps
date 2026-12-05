/** The exported web game's page: a start screen, then the game picture filling the window. No editor. */
import { controlsFromStick, readGameControl } from '../io/game-input';
import { GameKeys } from '../io/game-keys';
import { startRuntime, type Runtime } from './runtime';

const $ = <T extends HTMLElement>(id: string): T => document.getElementById(id) as T;
const box = $('box');
const stage = $('stage');
const canvas = $<HTMLCanvasElement>('screen');
const cover = $('cover');
const go = $<HTMLButtonElement>('go');
const msg = $('msg');
const touch = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;
document.body.dataset.touch = touch ? 'on' : 'off';
document.addEventListener('contextmenu', (e) => e.preventDefault());

const fail = (text: string): void => {
  go.hidden = true;
  $('help').hidden = true;
  msg.textContent = text;
  cover.hidden = false;
};

let rt: Runtime | null = null;
let fill = false;
let size = { w: 16, h: 9 };

/** Fit the picture in the window (or cover it with the project's "Fill the screen" option), like the editor's play view. */
function layout(): void {
  const bw = box.clientWidth;
  const bh = box.clientHeight;
  const z = fill ? Math.max(bw / size.w, bh / size.h) : Math.min(bw / size.w, bh / size.h);
  const x = (bw - size.w * z) / 2;
  const y = (bh - size.h * z) / 2;
  stage.style.transform = `translate(${x}px, ${y}px) scale(${z})`;
  canvas.style.imageRendering = 'auto';
  rt?.player.setViewerTarget({ cssWidth: size.w * z, cssHeight: size.h * z, dpr: window.devicePixelRatio || 1 });
}
window.addEventListener('resize', layout);

const keys = new GameKeys(); // no Esc handling: Esc is left to the browser (it leaves full screen)
function wireTouch(): void {
  const stick = $('stick');
  const thumb = $('thumb');
  const R = 52;
  const move = (e: PointerEvent) => {
    const r = stick.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    keys.setStick(controlsFromStick(dx, dy, R));
    const m = Math.hypot(dx, dy);
    const k = m > R ? R / m : 1;
    thumb.style.transform = `translate(${dx * k}px, ${dy * k}px)`;
  };
  const release = () => {
    keys.setStick({});
    thumb.style.transform = '';
  };
  // Losing focus clears the held keys (GameKeys); the on-screen pad must look released too.
  const resetPad = () => {
    release();
    for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('#btns button'))) b.classList.remove('on');
  };
  window.addEventListener('blur', resetPad);
  document.addEventListener('visibilitychange', resetPad);
  stick.addEventListener('pointerdown', (e) => { stick.setPointerCapture(e.pointerId); move(e); });
  stick.addEventListener('pointermove', (e) => { if (e.buttons || e.pointerType === 'touch') move(e); });
  stick.addEventListener('pointerup', release);
  stick.addEventListener('pointercancel', release);
  for (const b of Array.from(document.querySelectorAll<HTMLButtonElement>('#btns button'))) {
    const name = b.dataset.b as 'a' | 'b' | 'c';
    const set = (on: boolean) => { keys.setButton(name, on); b.classList.toggle('on', on); };
    b.addEventListener('pointerdown', (e) => { b.setPointerCapture(e.pointerId); set(true); });
    b.addEventListener('pointerup', () => set(false));
    b.addEventListener('pointercancel', () => set(false));
  }
}

async function begin(): Promise<void> {
  if (!rt) return;
  go.disabled = true;
  rt.player.pause();
  document.body.dataset.playing = 'on';
  cover.hidden = true;
  keys.start();
  rt.player.seek(0);
  rt.player.play(); // starts the sound too: this runs inside the tap, which the browser requires
  if (touch) void document.documentElement.requestFullscreen?.().catch(() => undefined);
}

window.addEventListener('keydown', (e) => {
  if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey && rt) {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }
});

async function main(): Promise<void> {
  if (!('gpu' in navigator) || !navigator.gpu) {
    fail('This game needs a browser with WebGPU, such as a recent Chrome, Edge or Safari.');
    return;
  }
  wireTouch();
  try {
    await document.fonts?.load("700 16px 'Pixeloid'").catch(() => undefined); // the Text node's own font, before the first picture
    rt = await startRuntime(canvas, location.href);
  } catch (err) {
    const m = err instanceof Error ? err.message : String(err);
    fail(/adapter|webgpu|device/i.test(m) ? 'This game needs a browser with WebGPU, such as a recent Chrome, Edge or Safari.' : `The game could not start. ${m}`);
    return;
  }
  if (location.search.includes('debug')) (window as unknown as Record<string, unknown>).__rsmpsGame = { ...rt, controls: readGameControl }; // for testing the page from a script
  document.title = rt.game.title;
  $('title').textContent = rt.game.title;
  fill = !!rt.game.graph.project.fillScreen;
  size = { w: rt.game.graph.project.width, h: rt.game.graph.project.height };
  rt.player.subscribe((s) => {
    const sz = s.imageSize;
    if (sz && (sz.width !== size.w || sz.height !== size.h)) {
      size = { w: sz.width, h: sz.height };
      layout();
    }
    if (s.errors.size && !cover.hidden) msg.textContent = '';
  });
  layout();
  go.textContent = touch ? 'Tap to play' : 'Click to play';
  go.disabled = false;
  cover.addEventListener('click', () => void begin());
  go.focus();
}
void main();
