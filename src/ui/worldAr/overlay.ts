/**
 * What is on the screen over the camera picture in the World AR view: a hint, four buttons (Place, Reset, Record, Exit), a slim Height strip on the right edge (drag it up or down to raise or lower the object, double tap to put it back on the surface) and a line of
 * numbers for reporting problems. Plain DOM, not React: the browser lifts this one element out of the page and shows it full-screen
 * over the camera (the WebXR "DOM overlay"), so it must stand on its own, with its own styles.
 *
 * Fingers anywhere but on the buttons go to the gesture reader (tap, drag, twist, pinch). Where the browser does not grant the
 * overlay, none of this is visible; the AR view then works with taps only and is left with the phone's Back button.
 */
import { formatElapsed } from '../../io/elapsed';
import type { WorldArHandle, WorldArViewState } from '../../io/world-ar/controller';
import { GestureReader } from '../../io/world-ar/placement';
import { lightReadout } from '../../io/world-ar/support';
import { ROOM_MEANING, type RoomViewState } from '../../engine/lib/scan-room';

export interface ArOverlay {
  root: HTMLElement;
  /** Connect the buttons and fingers to an opened view. */
  attach(handle: WorldArHandle): void;
  update(state: WorldArViewState): void;
  remove(): void;
}

const BTN = 'font:600 15px system-ui,sans-serif;color:#fff;background:rgba(20,24,32,.72);border:1px solid rgba(255,255,255,.35);border-radius:999px;padding:0 14px;min-height:44px;min-width:64px;touch-action:manipulation;';

export function createArOverlay(doc: Document = document, opts: { scan?: boolean; freeze?: () => void } = {}): ArOverlay {
  const root = doc.createElement('div');
  // hidden in the page; the browser shows it by itself as the overlay of the session
  root.style.cssText = 'position:fixed;inset:0;z-index:2147483000;display:none;user-select:none;-webkit-user-select:none;touch-action:none;color:#fff;font:14px/1.4 system-ui,sans-serif;';
  root.setAttribute('role', 'application');
  root.setAttribute('aria-label', 'AR view');

  const touch = doc.createElement('div');
  touch.style.cssText = 'position:absolute;inset:0;touch-action:none;';
  // the hint, the "Move" switch and the notes under it stand in one column, so a hint that wraps onto three lines pushes them down instead of overlapping them
  const top = doc.createElement('div');
  top.style.cssText = 'position:absolute;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 40px);display:flex;flex-direction:column;align-items:center;gap:6px;pointer-events:none;';
  const hint = doc.createElement('div');
  hint.style.cssText = 'align-self:stretch;padding:10px 12px;border-radius:12px;background:rgba(20,24,32,.72);text-align:center;pointer-events:none;';
  hint.setAttribute('role', 'status');
  const badge = doc.createElement('div');
  badge.textContent = 'Experimental';
  badge.style.cssText = 'position:absolute;left:12px;top:calc(env(safe-area-inset-top,0px) + 12px);font-size:11px;padding:2px 8px;border-radius:999px;background:rgba(180,120,0,.8);pointer-events:none;';
  const stats = doc.createElement('div');
  // between the two strips, above the button rows: nothing else is drawn there
  stats.style.cssText = 'position:absolute;left:calc(max(8px,env(safe-area-inset-left)) + 60px);right:calc(max(8px,env(safe-area-inset-right)) + 60px);bottom:calc(max(16px,env(safe-area-inset-bottom)) + 104px);font:11px ui-monospace,monospace;opacity:.85;text-shadow:0 1px 2px #000;pointer-events:none;text-align:center;white-space:pre-wrap;overflow-wrap:anywhere;';
  // on a narrow phone the line of numbers has no room between the two strips and the button rows: it is left out (Copy AR report has them)
  stats.className = 'rs-ar-stats';
  const narrow = doc.createElement('style');
  narrow.textContent = '@media (max-width:520px){.rs-ar-stats{display:none !important}}';
  root.appendChild(narrow);
  const bar = doc.createElement('div');
  bar.style.cssText = 'position:absolute;left:0;right:0;bottom:max(16px,env(safe-area-inset-bottom));display:flex;gap:8px;justify-content:center;flex-wrap:wrap;padding:0 8px;pointer-events:none;';
  const button = (label: string, title: string): HTMLButtonElement => {
    const b = doc.createElement('button');
    b.type = 'button';
    b.textContent = label;
    b.title = title;
    b.style.cssText = BTN + 'pointer-events:auto;';
    // a press on a button is not a tap on the room
    for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) b.addEventListener(ev, (e) => e.stopPropagation());
    bar.appendChild(b);
    return b;
  };
  const place = button('Place', 'Put it on the ring');
  const reset = button('Place again', 'Pick it up and choose another spot, for example a table. The floor is then that surface, and physics starts again from there.');
  const restart = button('Restart', 'Put the falling objects back where they start and let them fall again');
  restart.style.display = 'none';
  // the scan view has no Record button (a detached one keeps the rest of this file the same); its own buttons come in this order
  const record = opts.scan ? doc.createElement('button') : button('Record', 'Record the movement (and the camera picture where the browser hands it over)');
  // "Freeze now": only when a Freeze into Points is wired to what is shown. It sits next to Record in the same bar, under the picture.
  const freeze = opts.freeze && !opts.scan ? button('Freeze', 'Keep what the camera sees right now as cubes standing in the room. Walk on: they stay where they were.') : null;
  const start = opts.scan ? button('Start', 'Start the walk: the dome stays where it is and photos are taken as you move round it') : null;
  const shutter = opts.scan ? button('Photo', 'Take one photo now') : null;
  const autoBtn = opts.scan ? button('Auto: on', 'Automatic photos: one whenever you are steady, aiming at the object, and at a new angle') : null;
  const photosBtn = opts.scan ? button('Show photos', 'Show or hide the small copies of your photos hovering where you took them (lit = shown)') : null;
  const exit = button('Exit', opts.scan ? 'Done: saves the photos and leaves the AR view' : 'Leave the AR view');
  // Two slim, full-reach strips (at least 44 px wide, clear of the notch and the gesture bar): Height on the right edge, Zoom on the left.
  // Each has its own finger, never a tap or drag on the room. Travel up the screen raises / zooms in; a quick double tap resets.
  const makeStrip = (side: 'left' | 'right', name: string, title: string, move: (dy: number) => void, reset: () => void, done?: () => void) => {
    const el = doc.createElement('div');
    el.style.cssText = `position:absolute;${side}:max(8px,env(safe-area-inset-${side}));top:max(28%,calc(env(safe-area-inset-top,0px) + 140px));bottom:calc(max(16px,env(safe-area-inset-bottom)) + 120px);width:52px;display:none;flex-direction:column;align-items:center;justify-content:space-between;border-radius:26px;background:rgba(20,24,32,.55);border:1px solid rgba(255,255,255,.35);touch-action:none;font:600 12px system-ui,sans-serif;`;
    el.setAttribute('role', 'slider');
    el.setAttribute('aria-label', name);
    el.title = title;
    const up = doc.createElement('div');
    up.textContent = '▲';
    up.style.cssText = 'padding-top:10px;pointer-events:none;';
    const label = doc.createElement('div');
    label.style.cssText = 'pointer-events:none;writing-mode:vertical-rl;transform:rotate(180deg);letter-spacing:.05em;white-space:nowrap;';
    label.textContent = name;
    const down = doc.createElement('div');
    down.textContent = '▼';
    down.style.cssText = 'padding-bottom:10px;pointer-events:none;';
    el.append(up, label, down);
    let y: number | null = null;
    let id = -1;
    let lastTap = -1e9;
    let moved = 0;
    el.addEventListener('pointerdown', (e) => {
      e.stopPropagation();
      if (y !== null) return;
      y = e.clientY;
      id = e.pointerId;
      moved = 0;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* the moves still arrive while the finger stays on the strip */
      }
    });
    el.addEventListener('pointermove', (e) => {
      e.stopPropagation();
      if (y === null || e.pointerId !== id) return;
      const dy = y - e.clientY;
      y = e.clientY;
      moved += Math.abs(dy);
      if (dy) move(dy);
    });
    const end = (e: PointerEvent, cancelled: boolean) => {
      e.stopPropagation();
      if (y === null || e.pointerId !== id) return;
      y = null;
      done?.();
      if (cancelled || moved >= 8) return;
      if (e.timeStamp - lastTap <= 400) {
        reset();
        lastTap = -1e9;
      } else lastTap = e.timeStamp;
    };
    el.addEventListener('pointerup', (e) => end(e, false));
    el.addEventListener('pointercancel', (e) => end(e, true));
    // the number shows briefly while it changes, then the word again
    let timer: ReturnType<typeof setTimeout> | null = null;
    const show = (text: string) => {
      label.textContent = text;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        label.textContent = name;
        timer = null;
      }, 1500);
    };
    const stop = () => {
      if (timer) clearTimeout(timer);
    };
    return { el, show, stop };
  };
  const heightStrip = makeStrip('right', 'Height', 'Drag up or down to raise or lower it. Double tap to put it back on the surface.', (dy) => handle?.gesture({ type: 'lift', dy }), () => handle?.gesture({ type: 'lift-reset' }), () => oneMode && handle?.gesture({ type: 'edit-end' }));
  const zoomStrip = makeStrip('left', opts.scan ? 'Size' : 'Zoom', opts.scan ? 'Drag up to make the dome wider, down to make it smaller (0.1 to 5 metres). Double tap for 0.5 m. Pinching does the same.' : 'Drag up to zoom in, down to zoom out (1x to 4x). Double tap to go back to 1x. The recording keeps the full picture.', (dy) => handle?.gesture({ type: 'zoom', dy }), () => handle?.gesture({ type: 'zoom-reset' }));
  const strip = heightStrip.el;
  const raised = doc.createElement('div');
  raised.setAttribute('role', 'status');
  raised.textContent = 'Raised: the objects drop from here.';
  raised.style.cssText = 'align-self:stretch;padding:6px 10px;border-radius:12px;background:rgba(20,24,32,.72);text-align:center;font-size:13px;pointer-events:none;display:none;';
  // "Move: Everything / One object": shown only when there is more than one thing to move. Two 44 px parts, thumb reachable, under the hint.
  const modeRow = doc.createElement('div');
  modeRow.setAttribute('role', 'group');
  modeRow.setAttribute('aria-label', 'Move');
  modeRow.style.cssText = 'display:none;align-items:center;gap:8px;pointer-events:auto;';
  const modeWord = doc.createElement('span');
  modeWord.textContent = 'Move';
  modeWord.style.cssText = 'font:600 13px system-ui,sans-serif;text-shadow:0 1px 2px #000;';
  const SEG = 'font:600 14px system-ui,sans-serif;min-height:44px;min-width:44px;padding:0 12px;border:1px solid rgba(255,255,255,.35);touch-action:manipulation;pointer-events:auto;';
  const segAll = doc.createElement('button');
  segAll.type = 'button';
  segAll.textContent = 'Everything';
  segAll.title = 'Every object on this camera moves together, as one frame.';
  const segOne = doc.createElement('button');
  segOne.type = 'button';
  segOne.textContent = 'One object';
  segOne.title = 'Tap an object, then drag, raise, turn or resize just that one.';
  for (const b of [segAll, segOne]) for (const ev of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel']) b.addEventListener(ev, (e) => e.stopPropagation());
  modeRow.append(modeWord, segAll, segOne);
  const moving = doc.createElement('div');
  moving.setAttribute('role', 'status');
  moving.style.cssText = 'display:none;max-width:100%;padding:6px 12px;border-radius:12px;background:rgba(20,24,32,.72);text-align:center;font-size:14px;pointer-events:none;overflow-wrap:anywhere;';
  const movingName = doc.createElement('div');
  movingName.style.cssText = 'font-weight:600;';
  const movingNote = doc.createElement('div');
  movingNote.style.cssText = 'font-size:13px;color:#ffd27a;';
  moving.append(movingName, movingNote);
  top.append(hint, modeRow, moving, raised);
  root.append(touch, top, badge, stats, strip, zoomStrip.el, bar);
  // the scan view's coverage box: one plain line and a small map (azimuth across, elevation up) of which directions have photos
  const box = opts.scan ? doc.createElement('div') : null;
  const map = opts.scan ? doc.createElement('canvas') : null;
  const covLine = opts.scan ? doc.createElement('div') : null;
  const covNote = opts.scan ? doc.createElement('div') : null;
  const flashEl = opts.scan ? doc.createElement('div') : null;
  // the room scan's compass: the way round (filled as photos are taken), the ceiling and the floor, and the spot the phone is at
  const roomMap = doc.createElement('canvas');
  roomMap.width = 352;
  roomMap.height = 264;
  roomMap.style.cssText = 'display:none;width:176px;height:132px;border-radius:4px;';
  const surfLine = doc.createElement('div');
  surfLine.style.cssText = 'display:none;font:12px/1.35 system-ui,sans-serif;opacity:.92;margin:-2px 0 6px;';
  const roomNote = doc.createElement('div');
  roomNote.style.cssText = 'display:none;font:11px system-ui,sans-serif;opacity:.8;margin-top:4px;';
  roomNote.textContent = 'Red = not photographed yet. Turn until it goes green.';
  // before Start: what to do, in four lines
  const intro = opts.scan ? doc.createElement('div') : null;
  if (intro) {
    intro.style.cssText = 'position:absolute;left:12px;right:12px;top:calc(env(safe-area-inset-top,0px) + 112px);display:none;padding:10px 12px;border-radius:12px;background:rgba(20,24,32,.72);pointer-events:none;font:14px/1.45 system-ui,sans-serif;';
    root.append(intro);
  }
  if (box && map && covLine && covNote && flashEl) {
    box.style.cssText = 'position:absolute;left:12px;top:calc(env(safe-area-inset-top,0px) + 116px);display:none;padding:8px 10px;border-radius:12px;background:rgba(20,24,32,.72);pointer-events:none;max-width:210px;';
    box.title = 'Coverage is the share of viewing directions around the object that have a sharp photo. Straight underneath, and any low angle that would put the phone below the floor, are not counted.';
    covLine.style.cssText = 'font:600 14px system-ui,sans-serif;margin-bottom:6px;';
    covNote.style.cssText = 'font:11px system-ui,sans-serif;opacity:.75;margin-top:4px;';
    covNote.textContent = 'Counts the sides you can reach. Not straight underneath.';
    map.width = 168;
    map.height = 60;
    map.style.cssText = 'display:block;width:168px;height:60px;border-radius:4px;';
    box.append(covLine, surfLine, map, covNote);
    box.append(roomMap, roomNote);
    flashEl.style.cssText = 'position:absolute;inset:0;background:#fff;opacity:0;pointer-events:none;transition:opacity .25s ease-out;';
    root.append(box, flashEl);
  }
  doc.body.appendChild(root);

  let handle: WorldArHandle | null = null;
  const reader = new GestureReader();
  const send = (list: ReturnType<GestureReader['down']>) => {
    for (const g of list) handle?.gesture(g);
  };
  // fingers on the room, to tell when the last one lets go (the end of a gesture on one object)
  const down = new Set<number>();
  let oneMode = false;
  const settle = () => {
    if (!down.size && oneMode) handle?.gesture({ type: 'edit-end' });
  };
  touch.addEventListener('pointerdown', (e) => {
    down.add(e.pointerId);
    try {
      touch.setPointerCapture(e.pointerId); // a finger that slides onto a button keeps dragging the object
    } catch {
      /* not capturable: the moves still arrive while it stays on the layer */
    }
    send(reader.down(e.pointerId, e.clientX, e.clientY, e.timeStamp));
  });
  touch.addEventListener('pointermove', (e) => send(reader.move(e.pointerId, e.clientX, e.clientY)));
  touch.addEventListener('pointerup', (e) => {
    send(reader.up(e.pointerId, e.timeStamp));
    down.delete(e.pointerId);
    settle();
  });
  touch.addEventListener('pointercancel', (e) => {
    send(reader.cancel(e.pointerId));
    down.delete(e.pointerId);
    settle();
  });
  // The session would also report every tap as its own "select". The page handles the fingers itself, so that one is switched off
  // for the whole overlay (the DOM Overlays module's `beforexrselect`).
  root.addEventListener('beforexrselect', (e) => e.preventDefault());
  let shownHeight = 0;
  let shownZoom = 1;
  const showHeight = (metres: number) => heightStrip.show(`${metres >= 0 ? '+' : '-'}${Math.round(Math.abs(metres) * 100)} cm`);
  segAll.addEventListener('click', () => handle?.setMoveMode('all'));
  segOne.addEventListener('click', () => handle?.setMoveMode('one'));
  place.addEventListener('click', () => handle?.place());
  reset.addEventListener('click', () => handle?.reset());
  restart.addEventListener('click', () => handle?.restartPhysics());
  record.addEventListener('click', () => handle?.toggleRecord());
  let freezeTimer: ReturnType<typeof setTimeout> | null = null;
  freeze?.addEventListener('click', () => {
    opts.freeze?.();
    freeze.textContent = 'Frozen';
    if (freezeTimer) clearTimeout(freezeTimer);
    freezeTimer = setTimeout(() => {
      freeze.textContent = 'Freeze now';
      freezeTimer = null;
    }, 900);
  });
  exit.addEventListener('click', () => void handle?.close());
  start?.addEventListener('click', () => handle?.scan?.begin());
  shutter?.addEventListener('click', () => handle?.scan?.shutter());
  let autoOn = true;
  autoBtn?.addEventListener('click', () => {
    autoOn = !autoOn;
    handle?.scan?.setAuto(autoOn);
  });
  let photosOn = true;
  photosBtn?.addEventListener('click', () => {
    photosOn = !photosOn;
    handle?.scan?.setPhotos(photosOn);
  });
  let shownFlash = 0;
  let shownRadius = -1;
  const drawMap = (sc: NonNullable<WorldArViewState['scan']>) => {
    const ctx = (map as unknown as HTMLCanvasElement | null)?.getContext?.('2d');
    if (!ctx || !map) return;
    const { az, el } = sc.grid;
    const cw = map.width / az;
    const ch = map.height / el;
    ctx.clearRect(0, 0, map.width, map.height);
    const colors = ['#555a63', '#d33b3b', '#e0a43a', '#35c25a'];
    for (let row = 0; row < el; row++)
      for (let col = 0; col < az; col++) {
        ctx.fillStyle = colors[sc.cells[row * az + col] ?? 1];
        ctx.fillRect(col * cw + 0.5, (el - 1 - row) * ch + 0.5, cw - 1, ch - 1);
      }
    if (sc.here) {
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 2;
      ctx.strokeRect(sc.here.col * cw + 1, (el - 1 - sc.here.row) * ch + 1, cw - 2, ch - 2);
    }
  };
  const INTRO = ['1. Stand near the middle of the room and press Start.', '2. Turn slowly all the way round, then look up and down.', '3. Step sideways about a metre and turn all the way round again. Do three spots.', 'Photos are taken by themselves. A small copy of each hovers where you took it. Red patches on the walls, floor and ceiling are not photographed yet. Avoid blank white walls, mirrors and windows, and keep the lights on.'];
  const drawRoom = (r: RoomViewState) => {
    const ctx = roomMap.getContext?.('2d');
    if (!ctx) return;
    const W = roomMap.width;
    const H = roomMap.height;
    ctx.clearRect(0, 0, W, H);
    const cx = 124;
    const cy = 132;
    const R = 112;
    const ri = 70;
    const GREEN = '#35c25a';
    const RED = '#d33b3b';
    const n = r.level.length;
    // the ring is turned so that what the phone looks at is at the top: the way round fills in as you turn
    for (let k = 0; k < n; k++) {
      const mid = (((k + 0.5) / n) * 360 - r.heading) * (Math.PI / 180) - Math.PI / 2;
      const half = (Math.PI / n) * 0.88;
      ctx.beginPath();
      ctx.arc(cx, cy, R, mid - half, mid + half);
      ctx.arc(cx, cy, ri, mid + half, mid - half, true);
      ctx.closePath();
      ctx.fillStyle = r.level[k] ? GREEN : RED;
      ctx.globalAlpha = r.band === 'level' && Math.abs((((k + 0.5) / n) * 360 - r.heading + 540) % 360 - 180) < 180 / n ? 1 : 0.85;
      ctx.fill();
    }
    ctx.globalAlpha = 1;
    // the pointer: where the phone looks
    ctx.fillStyle = '#fff';
    ctx.beginPath();
    ctx.moveTo(cx, cy - R - 2);
    ctx.lineTo(cx - 12, cy - R - 20);
    ctx.lineTo(cx + 12, cy - R - 20);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.textAlign = 'center';
    ctx.font = '600 26px system-ui,sans-serif';
    ctx.fillText(`Spot ${Math.min(r.spot, 9)}`, cx, cy + 4);
    ctx.font = '22px system-ui,sans-serif';
    ctx.fillText(r.fresh ? 'new' : `${r.level.filter(Boolean).length}/${n}`, cx, cy + 34);
    // turn hint on the side the missing part is on
    if (r.turn) {
      ctx.fillStyle = '#ffd24a';
      ctx.font = '700 44px system-ui,sans-serif';
      ctx.fillText(r.turn === 'left' ? '◀' : '▶', r.turn === 'left' ? cx - R - 2 : cx + R + 2, cy + 16);
    }
    // ceiling and floor
    const row = (label: string, a: number[], y: number, on: boolean) => {
      ctx.textAlign = 'left';
      ctx.font = `${on ? 700 : 600} 21px system-ui,sans-serif`;
      ctx.fillStyle = on ? '#ffd24a' : '#fff';
      ctx.fillText(label, 240, y);
      a.forEach((v, i) => {
        ctx.fillStyle = v ? GREEN : RED;
        ctx.fillRect(240 + i * 26, y + 8, 22, 20);
      });
    };
    row('▲ Ceiling', r.up, 76, r.band === 'up');
    row('▼ Floor', r.down, 168, r.band === 'down');
  };
  const scanUpdate = (s: WorldArViewState, sc: NonNullable<WorldArViewState['scan']>) => {
    const capture = sc.phase === 'capture';
    const room = sc.mode === 'room';
    if (intro) {
      intro.style.display = room && !capture && sc.phase === 'setup' ? 'block' : 'none';
      if (!intro.childElementCount) for (const t of INTRO) intro.appendChild(Object.assign(doc.createElement('div'), { textContent: t, style: t.startsWith('Photos') ? 'margin-top:6px;font-size:12px;opacity:.85;' : '' }));
    }
    place.style.display = room ? 'none' : '';
    reset.style.display = room ? 'none' : '';
    place.disabled = capture || s.phase !== 'aiming';
    place.style.opacity = place.disabled ? '0.4' : '1';
    reset.disabled = capture || s.phase !== 'placed';
    reset.style.opacity = reset.disabled ? '0.4' : '1';
    record.style.display = 'none';
    if (start) {
      start.title = room ? 'Start the room scan: photos are taken by themselves as you turn round and move through the room' : 'Start the walk: the dome stays where it is and photos are taken as you move round it';
      start.style.display = capture ? 'none' : '';
      start.disabled = sc.phase !== 'setup';
      start.style.opacity = start.disabled ? '0.4' : '1';
    }
    if (shutter) {
      shutter.style.display = capture ? '' : 'none';
      shutter.disabled = s.saving;
    }
    if (autoBtn) {
      autoBtn.title = room ? 'Automatic photos: one whenever you are steady and looking at a part of the room not photographed yet from this spot' : 'Automatic photos: one whenever you are steady, aiming at the object, and at a new angle';
      autoBtn.style.display = capture ? '' : 'none';
      autoBtn.textContent = sc.auto ? 'Auto: on' : 'Auto: off';
      autoOn = sc.auto;
    }
    if (photosBtn) {
      photosBtn.style.display = capture ? '' : 'none';
      photosBtn.setAttribute('aria-pressed', String(sc.photos));
      // lit = the small photos are shown (the same look as the Move switch)
      photosBtn.style.background = sc.photos ? 'rgba(255,255,255,.92)' : 'rgba(20,24,32,.72)';
      photosBtn.style.color = sc.photos ? '#111' : '#fff';
      photosOn = sc.photos;
    }
    // in the scan's buttons the words are short and the padding small, so Photo, Auto, Photos and Done fit on one row of a phone
    if (capture) for (const b of [shutter, autoBtn, photosBtn, exit]) if (b) b.style.padding = '0 10px';
    exit.textContent = s.saving ? 'Saving' : capture ? 'Done' : 'Exit';
    exit.disabled = s.saving;
    // the Size strip and the Height strip are for sizing the dome, before the walk
    const sizing = !room && !capture && s.phase === 'placed';
    zoomStrip.el.style.display = sizing ? 'flex' : 'none';
    strip.style.display = sizing ? 'flex' : 'none';
    if (Math.abs(sc.radius - shownRadius) > 1e-4) {
      shownRadius = sc.radius;
      zoomStrip.show(`${sc.radius.toFixed(2)} m`);
    }
    if (box && covLine && flashEl) {
      box.style.display = capture ? 'block' : 'none';
      covLine.textContent = sc.line;
      if (map) map.style.display = room ? 'none' : 'block';
      if (covNote) covNote.style.display = room ? 'none' : 'block';
      roomMap.style.display = room ? 'block' : 'none';
      roomNote.style.display = room ? 'block' : 'none';
      box.title = room ? ROOM_MEANING : 'Coverage is the share of viewing directions around the object that have a sharp photo. Straight underneath, and any low angle that would put the phone below the floor, are not counted.';
      box.style.maxWidth = room ? '230px' : '210px';
      const sv = room && capture ? sc.surfaces : null;
      surfLine.style.display = sv && sv.line ? 'block' : 'none';
      surfLine.textContent = sv ? sv.line : '';
      if (capture && room && sc.room) drawRoom(sc.room);
      else if (capture) drawMap(sc);
      if (sc.flash !== shownFlash) {
        shownFlash = sc.flash;
        flashEl.style.opacity = '0.35';
        setTimeout(() => (flashEl.style.opacity = '0'), 60);
      }
    }
    const f = s.features;
    stats.textContent = [
      `${s.fps} fps · ${sc.pending} saving · ${sc.rejected} blurry`,
      sc.depth ? 'depth: yes' : 'depth: no',
      sc.picture ? `photo ${sc.picture.width}x${sc.picture.height}${sc.aspectOff > 0.03 ? ` · shape off by ${Math.round(sc.aspectOff * 100)}%` : ''}` : 'no photo yet',
      `${f.hitTest ? 'surfaces' : 'NO surfaces'} · ${s.anchored ? 'anchored' : f.anchors ? 'anchor pending' : 'no anchors'}`,
      ...(sc.surfaces ? [`room: ${sc.surfaces.walls} wall${sc.surfaces.walls === 1 ? '' : 's'}${sc.surfaces.floor ? ' · floor' : ''}${sc.surfaces.ceiling ? ' · ceiling' : ''} (${sc.surfaces.source}) · ${sc.surfaces.stats.voxels} points · fit ${sc.surfaces.stats.fitMs} ms (max ${sc.surfaces.stats.maxFitMs})`] : []),
      ...(sc.cards.count ? [`${sc.cards.count} cards · ${sc.cards.textured} with a picture`] : []),
    ].join('\n');
  };

  /** The "Move" switch, the name of the picked object and the sentence about a refused gesture. */
  const editUpdate = (s: WorldArViewState) => {
    const e = s.edit;
    const show = !!e && e.available && s.phase === 'placed' && !s.scan;
    oneMode = !!e && e.mode === 'one' && !e.locked;
    modeRow.style.display = show ? 'flex' : 'none';
    if (!e || !show) {
      moving.style.display = 'none';
      return;
    }
    const mark = (b: HTMLButtonElement, on: boolean, left: boolean) => {
      b.style.cssText = SEG + (left ? 'border-radius:999px 0 0 999px;' : 'border-radius:0 999px 999px 0;') + (on ? 'background:#fff;color:#111;' : 'background:rgba(20,24,32,.72);color:#fff;') + (e.locked ? 'opacity:.4;' : '');
      b.setAttribute('aria-pressed', String(on));
      b.disabled = e.locked;
    };
    mark(segAll, e.mode === 'all', true);
    mark(segOne, e.mode === 'one', false);
    const note = e.locked ? 'Stop recording to move single objects.' : e.mode === 'one' ? e.note : null;
    const picked = e.mode === 'one' && !e.locked && e.selected ? `Moving: ${e.selected}` : '';
    movingName.textContent = picked;
    movingName.style.display = picked ? '' : 'none';
    movingNote.textContent = note ?? '';
    movingNote.style.display = note ? '' : 'none';
    moving.style.display = picked || note ? 'block' : 'none';
  };

  return {
    root,
    attach(h) {
      handle = h;
      root.style.display = 'block';
    },
    update(s) {
      const zoom = s.zoom ?? 1;
      hint.textContent = s.error ?? s.hint;
      place.disabled = s.phase !== 'aiming';
      place.style.opacity = place.disabled ? '0.4' : '1';
      reset.disabled = s.phase !== 'placed';
      reset.style.opacity = reset.disabled ? '0.4' : '1';
      strip.style.display = s.phase === 'placed' ? 'flex' : 'none';
      // physics runs live: a button to start the fall again, and a word about what raising does to it
      restart.style.display = s.physics === true && s.phase === 'placed' ? '' : 'none';
      raised.style.display = s.physics === true && s.phase === 'placed' && s.height > 0.005 ? 'block' : 'none';
      strip.setAttribute('aria-valuenow', String(Math.round(s.height * 100)));
      // Zoom needs the camera picture (the page draws it larger itself); without it the strip is not shown and the readout says why
      zoomStrip.el.style.display = s.zoomAvailable === true ? 'flex' : 'none';
      zoomStrip.el.setAttribute('aria-valuenow', zoom.toFixed(1));
      if (Math.abs(zoom - shownZoom) > 1e-3) {
        shownZoom = zoom;
        zoomStrip.show(`${zoom.toFixed(1)}x`);
      }
      if (Math.abs(s.height - shownHeight) > 1e-4) {
        shownHeight = s.height;
        showHeight(s.height); // the number shows briefly while it changes, then the word again
      }
      record.textContent = s.saving ? 'Saving' : s.recording ? `Stop ${formatElapsed(s.recSeconds)}` : 'Record';
      record.disabled = s.saving;
      if (freeze) {
        freeze.disabled = s.phase !== 'placed'; // nothing stands in the room until it is placed
        freeze.style.opacity = freeze.disabled ? '0.4' : '1';
      }
      record.style.background = s.recording ? 'rgba(200,30,30,.85)' : 'rgba(20,24,32,.72)';
      // numbers worth reading out when something is wrong: camera frames per second, pictures of the object per second and what one
      // costs, how the picture gets into the view, and which extras this phone granted
      const f = s.features;
      const rate = s.recordFps !== s.askedFps ? `${s.recording ? 'recording' : 'will record'} at ${s.recordFps} per second: the phone's AR camera gives ${s.cameraFps}, ${s.askedFps} was asked` : s.recording ? `recording at ${s.recordFps} per second` : '';
      stats.textContent = [
        `${s.fps} fps${zoom !== 1 ? ` · zoom ${zoom.toFixed(1)}x` : ''} · object ${s.pictureFps}/s · steadying ${s.steadying}`,
        ...(rate ? [rate] : []),
        ...(f.cameraAccess ? [] : ['no zoom: this phone does not hand over the camera picture']),
        `render ${s.renderMs} ms · copy ${s.copyMs} ms (${s.route})`,
        ...(typeof s.pictureBehindMs === 'number' && s.pictureBehindMs > 0 ? [`object picture is ${s.pictureBehindMs} ms behind`] : []),
        `${f.hitTest ? 'surfaces' : 'NO surfaces'} · ${s.anchored ? 'anchored' : f.anchors ? 'anchor pending' : 'no anchors'} · ${f.cameraAccess ? 'camera clip' : 'motion only'} · ${lightReadout(s.light === true)}`,
      ].join('\n');
      if (s.scan) scanUpdate(s, s.scan);
      editUpdate(s);
    },
    remove() {
      if (freezeTimer) clearTimeout(freezeTimer);
      heightStrip.stop();
      zoomStrip.stop();
      handle = null;
      root.remove();
    },
  };
}
