import { useEffect, useRef, useState, useSyncExternalStore, type DragEvent } from 'react';
import { LinkChip } from './LinkChip';
import { MARKER_CELLS } from '../../engine/lib/marker-code';
import { WALL_COUNT, wallCellWhite } from '../../engine/lib/wall-code';
import { SHAPES, codeRectOnScreen, readAspect, readScreens, reshapeScreen, shapeOf, addBlankScreen, placeByHand, type WallScreen } from '../../engine/lib/wall-layout';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { CheckField, SelectField } from '../components/fields';
import { useOverlay } from '../lib/overlay';
import { useApp, useEd } from '../store/context';
import { selectWallScreen, useWallScreen } from './wallSelect';
import { qrMatrix } from '../../io/qr';
import { DOT_TEXT, WALL_RELAY_OLD, addWiredScreen, dotOf, liveSummary, notInPhoto, placeNote, unplacedLine, type ScreenState } from '../../io/wall-compose';
import type { WallRoomView } from '../../io/wall';
import { applyWallPhoto, clearWallPhotoBy, makeWallRoom, setWallMode, setWallNote, useWallError, useWallMode, useWallNote, useWallPhotoBy } from '../store/wallRooms';
import { DEPLOY_URL } from './CrowdPanel';
import { BuiltInRelayNote, RelayRow } from './BuiltInRelayNote';
import { forgetRelay } from '../store/forgetRelay';
import { useRoomHeld } from '../store/roomHold';
import { DisplayPicker } from './DisplayRow';
import { useSelector } from '../store/createStore';
import { getLive } from '../store/live';
import './screen-wall-panel.css';

export const WALL_NODE = 'screen-wall';

const SHAPE_OPTIONS = [...SHAPES.map((s) => ({ value: s.key as string, label: s.label })), { value: 'custom', label: 'Custom size' }];

/** One wall code drawn the way a screen shows it: white page, the code in the middle (the same place and size as in the photo calibration). */
function CodePage({ code, width, height }: { code: number; width: number; height: number }) {
  const r = codeRectOnScreen(width, height);
  const cell = r.size / MARKER_CELLS;
  const cells: React.ReactNode[] = [];
  for (let y = 0; y < MARKER_CELLS; y++)
    for (let x = 0; x < MARKER_CELLS; x++) if (!wallCellWhite(code, x, y)) cells.push(<rect key={`${x}-${y}`} x={r.x + x * cell} y={r.y + y * cell} width={cell + 0.5} height={cell + 0.5} fill="#000" />);
  return (
    <svg className="rs-wall__page" width={width} height={height} viewBox={`0 0 ${width} ${height}`} shapeRendering="crispEdges" role="img" aria-label={`Code ${code + 1}`}>
      <rect width={width} height={height} fill="#fff" />
      {cells}
    </svg>
  );
}

/** "Show a code here": a full-window page with one wall code, so a second browser window (or a spare monitor) can act as a screen. */
function ShowCode({ start, onClose }: { start: number; onClose: () => void }) {
  const [code, setCode] = useState(Math.max(0, Math.min(WALL_COUNT - 1, start)));
  const [size, setSize] = useState({ w: window.innerWidth, h: window.innerHeight });
  useOverlay(onClose, true);
  useEffect(() => {
    const on = () => setSize({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', on);
    return () => window.removeEventListener('resize', on);
  }, []);
  const step = (by: number) => setCode((c) => (c + by + WALL_COUNT) % WALL_COUNT);
  return (
    <div className="rs-wall__show" role="dialog" aria-modal="true" aria-label="Show a code" data-wall-code-dialog>
      <CodePage code={code} width={size.w} height={size.h} />
      <p className="rs-wall__showhint">Let the photo see this code. Use − and + to change it, Done to close.</p>
      <div className="rs-wall__showbar" data-nodrag>
        <button className="rs-btn" aria-label="Previous code" onClick={() => step(-1)}>−</button>
        <span className="rs-wall__showlabel" role="status">Code {code + 1} of {WALL_COUNT}</span>
        <button className="rs-btn" aria-label="Next code" onClick={() => step(1)}>+</button>
        <button className="rs-btn rs-btn--primary" onClick={onClose}>Done</button>
      </div>
    </div>
  );
}


/** The live state of a wall room (re-read when anything in it changes). */
export function useWallRoom(room: string): WallRoomView | null {
  const { io } = useApp();
  return useSyncExternalStore(
    (fn) => io.wall.subscribe(fn),
    () => (room ? io.wall.room(room) : null),
  );
}

/** The node's summary line (replaces the plain summary): how many screens are in and how many show the picture, or what is missing. */
export function WallChip({ node }: { node: NodeInstance }) {
  const { io } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === node.id)?.params) ?? node.params;
  const room = String(params.session ?? '');
  const relay = String(params.relay ?? '');
  const v = useWallRoom(room);
  const mode = useWallMode(node.id);
  const failed = !!useWallError(node.id);
  const hint = useSyncExternalStore((fn) => io.crowd.subscribe(fn), () => io.crowd.hint(relay));
  const wins = useSelector(getLive(useApp()).wall.store, (s) => s.wins);
  const list = readScreens(params.screens);
  const states = new Map<string, ScreenState>();
  for (const sc of v?.screens ?? []) states.set(sc.client, { here: true, rtc: sc.rtc, camera: sc.camera });
  for (const s of list) if (s.wired) { const open = !!wins[`${node.id}|${s.id}`]; states.set(s.id, { here: open, rtc: open, camera: false }); }
  const text = liveSummary(list, states, mode, { made: !!v, failed, norelay: hint === 'setup', ended: v?.link === 'ended', offline: v?.link === 'offline' || v?.link === 'connecting' });
  const tone = v?.link === 'ended' ? ' is-bad' : [...states.values()].some((x) => x.rtc) ? ' is-ok' : '';
  return (
    <div className={`rs-phonechip${tone}`} title={text} role="status">
      <Icon name="plug" size={11} />
      <span>{text}</span>
    </div>
  );
}

/** A QR code as a picture (white ground and quiet zone, so a phone can scan it from the screen). */
function Qr({ text }: { text: string }) {
  const m = qrMatrix(text);
  const quiet = 3;
  const n = m.length + quiet * 2;
  let d = '';
  for (let y = 0; y < m.length; y++) for (let x = 0; x < m.length; x++) if (m[y][x]) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
  return (
    <svg className="rs-wall__qr" viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={`QR code for ${text}`} data-wall-qr>
      <rect width={n} height={n} fill="#fff" />
      <path d={d} fill="#000" />
    </svg>
  );
}

/** The one-time relay setup, the same two steps as Crowd Cameras (the relay is shared: set it up once for both). */
function WallRelaySetup({ node, onDone }: { node: NodeInstance; onDone: () => void }) {
  const app = useApp();
  const { io, ed } = app;
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await io.crowd.connectRelay(text);
      if (!r.ok) {
        setMsg({ ok: false, text: r.why });
        return;
      }
      const old = String(node.params.session ?? '');
      if (old) io.wall.close(old);
      ed.setParams(node.id, { relay: r.base, session: '' });
      try {
        await makeWallRoom(app, node.id);
        onDone();
      } catch (e) {
        setMsg({ ok: false, text: `The relay answered, but making a room failed: ${e instanceof Error ? e.message : String(e)}` });
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rs-crowd__setup" data-testid="wall-setup">
      <div className="rs-crowd__step"><b>1.</b> Make your own relay (one time, free)</div>
      <a className="rs-btn rs-btn--primary rs-crowd__big rs-crowd__deploy" href={DEPLOY_URL} target="_blank" rel="noopener noreferrer">Deploy to Cloudflare</a>
      <p className="rs-insp__hint">Free Cloudflare account. Press Deploy, wait about a minute, and copy the address it shows (ends in .workers.dev).</p>
      <div className="rs-crowd__step"><b>2.</b> Paste your relay address</div>
      <input className="rs-input" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="https://rsmps-crowd.yourname.workers.dev" aria-label="Paste your relay address" value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }} onKeyDown={(e) => { if (e.key === 'Enter') void connect(); }} />
      <button className="rs-btn rs-btn--primary rs-crowd__big" disabled={busy} onClick={() => void connect()}>{busy ? 'Checking…' : 'Connect'}</button>
      {msg && <p className={msg.ok ? 'rs-insp__hint' : 'rs-insp__warn'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </div>
  );
}

/**
 * Inspector panel of the Screen Wall node: drop or take a photo of the screens (each showing its code), see which were found, tidy the
 * list (name, size, on / off, remove). The photo is read in the page and never stored. Everything is written to the node's `screens`
 * (and `aspect`) in ONE undo step.
 */
export function ScreenWallPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  const { ed, io } = app;
  const params = useEd((s) => s.level.nodes.find((n) => n.id === node.id)?.params) ?? node.params;
  const list = readScreens(params.screens);
  const aspect = readAspect(params.aspect);
  const room = String(params.session ?? '');
  const relay = String(params.relay ?? '');
  const sel = useWallScreen(node.id);
  const v = useWallRoom(room);
  const note = useWallNote(node.id);
  const error = useWallError(node.id);
  const mode = useWallMode(node.id);
  const shotBy = useWallPhotoBy(node.id);
  const [placedNow, setPlacedNow] = useState('');
  const held = useRoomHeld(node.id);
  const hint = useSyncExternalStore(
    (fn) => io.crowd.subscribe(fn),
    () => io.crowd.hint(relay),
  );
  const builtIn = io.crowd.usesBuiltIn(relay); // desktop app, no relay of the person's own: this computer is the relay
  const [busy, setBusy] = useState(false);
  const [making, setMaking] = useState(false);
  const [over, setOver] = useState(false);
  const [pickCam, setPickCam] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showCode, setShowCode] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  const wall = getLive(app).wall;
  const wins = useSelector(wall.store, (s) => s.wins);
  const choices = useSelector(wall.store, (s) => s.choice);
  const states = new Map<string, ScreenState>();
  for (const sc of v?.screens ?? []) states.set(sc.client, { here: true, rtc: sc.rtc, camera: sc.camera });
  // a wired screen is "here" while its window is open
  for (const s of list) if (s.wired) { const open = !!wins[`${node.id}|${s.id}`]; states.set(s.id, { here: open, rtc: open, camera: false }); }
  const wiredCount = list.filter((s) => s.wired).length;
  const wiredOpen = list.filter((s) => s.wired && wins[`${node.id}|${s.id}`]).length;
  const cameraClient = [...states].find(([, st]) => st.camera)?.[0] ?? '';
  const connected = (v?.screens ?? []).length + wiredOpen;

  const write = (next: WallScreen[]) => ed.setParam(node.id, 'screens', next);
  const patch = (i: number, p: Partial<WallScreen>) => write(list.map((s, k) => (k === i ? { ...s, ...p } : s)));

  // an old project's room is taken up again when its key is still known
  useEffect(() => {
    if (room) io.wall.open(room);
  }, [io, room]);

  const take = async (f: File | undefined | null) => {
    if (!f || busy) return;
    if (!f.type.startsWith('image/')) { setWallNote(node.id, { ok: false, text: 'That is not a picture. Drop a photo of the screens.' }); return; }
    setBusy(true);
    setWallNote(node.id, null);
    try {
      const r = await applyWallPhoto(app, node.id, f);
      if (r.ok) selectWallScreen(node.id, '');
      setWallNote(node.id, r);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };
  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    void take(e.dataTransfer.files?.[0]);
  };
  const choose = () => {
    setWallMode(node.id, 'codes'); // the screens must show their codes for the photo
    file.current?.click();
  };
  const setShape = (i: number, key: string) => {
    const shape = SHAPES.find((x) => x.key === key);
    if (!shape) return; // "Custom size" only shows the size fields
    write(list.map((x, k) => (k === i ? reshapeScreen(x, shape.w, shape.h, aspect) : x)));
  };
  const setSize = (i: number, w: number, h: number) => write(list.map((x, k) => (k === i ? reshapeScreen(x, w, h, aspect) : x)));
  const remove = (i: number) => {
    if (list[i].wired) wall.stop(node.id, list[i].id);
    else if (room) io.wall.kick(room, list[i].id);
    write(list.filter((_, k) => k !== i));
    if (list[i].id === sel) selectWallScreen(node.id, '');
  };
  /** Give a screen a place on the wall picture by hand: it shows the picture at once and is selected, so its handles are on the picture. */
  const placeHand = (id: string) => {
    write(placeByHand(list, id, aspect));
    clearWallPhotoBy(node.id, id);
    selectWallScreen(node.id, id);
    setWallMode(node.id, 'picture');
    setPlacedNow(id);
    // on a phone the picture is above or below the panel: bring it into view
    requestAnimationFrame(() => document.querySelector('.rs-viewer')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }));
  };
  const addWired = () => {
    const next = addWiredScreen(list);
    if (next.length === list.length) return;
    write(next);
    selectWallScreen(node.id, next[next.length - 1].id);
  };
  const addByHand = () => {
    const next = addBlankScreen(list, aspect);
    if (next.length === list.length) return;
    write(next);
    const id = next[next.length - 1].id;
    selectWallScreen(node.id, id);
    setWallMode(node.id, 'picture');
    setPlacedNow(id);
  };
  const keep = (s: WallScreen) => !!states.get(s.id)?.here || s.wired === true || s.placed === 'hand';
  const removeGone = () => write(list.filter(keep));
  const [custom, setCustom] = useState<Set<string>>(new Set());
  const nextCode = () => Math.max(0, ...list.map((s) => s.code)) + (list.length ? 1 : 0);

  const make = async () => {
    setMaking(true);
    try {
      await makeWallRoom(app, node.id);
    } catch {
      /* the reason is shown from useWallError */
    } finally {
      setMaking(false);
    }
  };
  const copy = () => {
    if (!v) return;
    void navigator.clipboard?.writeText(v.joinUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    }).catch(() => undefined);
  };
  const tooOld = error === WALL_RELAY_OLD;
  const gone = list.filter((s) => !(!!states.get(s.id)?.here || s.wired === true || s.placed === 'hand')).length;
  const notes = notInPhoto(list);

  return (
    <div className="rs-insp__sec rs-wall" data-wall-panel>
      <div className="rs-caps">Screens join here</div>
      {/* a failure to make the new room is shown below from useWallError */}
      <RelayRow key={node.id} relay={relay} connected={v?.screens.length ?? 0} what="screen" onForget={() => forgetRelay(app, node.id).catch(() => undefined)} />
      {!v && hint === 'setup' && !tooOld && <WallRelaySetup node={node} onDone={() => undefined} />}
      {!v && hint !== 'setup' && !error && <p className="rs-insp__hint">{making ? 'Making the room…' : hint === 'make' ? 'This node points at a relay this app has not used yet. Press the button to make a room there.' : 'Making the room…'}</p>}
      {tooOld && (
        <div className="rs-wall__old" role="alert" data-wall-old>
          <p className="rs-insp__warn">{WALL_RELAY_OLD}</p>
          <a className="rs-btn rs-btn--primary rs-crowd__big rs-crowd__deploy" href={DEPLOY_URL} target="_blank" rel="noopener noreferrer">Deploy to Cloudflare</a>
        </div>
      )}
      {error && !tooOld && !(!v && hint === 'setup') && <p className="rs-insp__warn" role="alert">{error}</p>}
      {(!v || v.link === 'ended') && !(hint === 'setup' && !error) && (
        <button className="rs-btn rs-btn--primary rs-wall__big" disabled={making || held} onClick={() => void make()}>{error ? 'Try again' : 'Make a new room'}</button>
      )}
      {v && v.link !== 'ended' && (
        <div className="rs-wall__join" data-wall-join>
          <Qr text={v.joinUrl} />
          <div className="rs-wall__joinbody">
            <b>Screens scan this</b>
            <span className="rs-insp__hint">Open it on each phone, tablet or monitor, then tap the screen once.</span>
            <code className="rs-wall__link" data-wall-link>{v.joinUrl.replace(/^https?:\/\//, '')}</code>
            <button className="rs-btn rs-wall__big" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
          </div>
        </div>
      )}
      {v && v.link !== 'open' && v.link !== 'ended' && <p className="rs-insp__hint" role="status">Reconnecting to the relay…</p>}
      {v?.link === 'ended' && v.error && <p className="rs-insp__hint" role="status">{v.error}</p>}
      {builtIn && <BuiltInRelayNote setup={<WallRelaySetup node={node} onDone={() => undefined} />} />}

      <div className="rs-caps">Wired displays</div>
      <p className="rs-insp__hint">Screens plugged into this computer need no internet. Each one opens a full-screen window that shows its code, then its part of the picture.</p>
      <button className="rs-btn rs-wall__big" data-wall-add-wired onClick={addWired}>Add a wired display</button>
      {wiredCount > 0 && (
        <div className="rs-insp__actions" data-wall-wired-all>
          <button className="rs-btn rs-btn--primary rs-wall__big" data-wall-wired-start onClick={() => wall.startAll(node.id)}>Start wired screens</button>
          <button className="rs-btn rs-wall__big" data-wall-wired-stop disabled={wiredOpen === 0} onClick={() => wall.stopAll(node.id)}>Stop</button>
        </div>
      )}

      <div className="rs-caps">Where the screens are</div>
      <div
        className={`rs-wall__drop${over ? ' is-over' : ''}`}
        data-wall-drop
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="rs-wall__droptitle">Photo of the screens</span>
        <span className="rs-insp__hint">{connected ? 'Every screen shows its code. Take one photo of all of them, or drop one here. Then they switch to the picture.' : list.length ? 'Moved a screen? Take the photo again.' : 'Every screen shows its code. Drop one photo of all of them here.'}</span>
        <button className="rs-btn rs-btn--primary rs-wall__big" disabled={busy} onClick={choose}>{busy ? 'Looking for codes…' : 'Choose photo'}</button>
        <input ref={file} type="file" accept="image/*" {...(coarse ? { capture: 'environment' as const } : {})} hidden data-wall-file onChange={(e) => void take(e.target.files?.[0])} />
        {connected > 0 && !cameraClient && !pickCam && <button className="rs-btn rs-wall__big" data-wall-camera onClick={() => (connected === 1 ? io.wall.setCamera(room, [...states.keys()][0]) : setPickCam(true))}>Use a joined phone as the camera</button>}
        {pickCam && !cameraClient && (
          <div className="rs-wall__cams" data-wall-cams>
            <span className="rs-insp__hint">Which phone takes the photo? It will not be part of the wall.</span>
            {list.filter((x) => states.get(x.id)?.here).map((x) => <button key={x.id} className="rs-btn rs-wall__big" onClick={() => { io.wall.setCamera(room, x.id); setPickCam(false); }}>{x.name}</button>)}
            <button className="rs-btn rs-btn--ghost rs-wall__big" onClick={() => setPickCam(false)}>Cancel</button>
          </div>
        )}
        {cameraClient && (
          <div className="rs-wall__cams" role="status" data-wall-cam-on>
            <span className="rs-insp__hint">{list.find((x) => x.id === cameraClient)?.name ?? 'A phone'} shows a Take the photo button. Point it at all the screens and take one photo.</span>
            <button className="rs-btn rs-wall__big" onClick={() => io.wall.setCamera(room, null)}>Cancel</button>
          </div>
        )}
      </div>
      {list.length > 0 && (
        <div className="rs-insp__actions">
          <button className="rs-btn rs-wall__big" data-wall-mode onClick={() => setWallMode(node.id, mode === 'picture' ? 'codes' : 'picture')}>{mode === 'picture' ? 'Show codes' : 'Show picture'}</button>
        </div>
      )}
      {note && <p className={note.ok ? 'rs-insp__hint' : 'rs-insp__warn'} role={note.ok ? 'status' : 'alert'} data-wall-status>{note.text}</p>}
      {!note && notes.length > 0 && connected > 0 && <p className="rs-insp__hint" data-wall-notes>{notes.slice(0, 3).join('. ')}{notes.length > 3 ? ` and ${notes.length - 3} more` : ''}. Take the photo again with their codes showing.</p>}
      <ol className="rs-wall__list" aria-label="Screens">
        {list.map((s, i) => {
          const shape = shapeOf(s.w, s.h);
          const st = states.get(s.id);
          const here = !!st?.here;
          const dot = dotOf(s, st, mode);
          const isCustom = !here && !s.wired && (shape === 'custom' || custom.has(s.id));
          return (
            <li key={s.id} className={`rs-wall__row${s.id === sel ? ' is-sel' : ''}${s.found === false ? ' is-lost' : ''}`} data-wall-row={s.id}>
              <div className="rs-wall__line">
                <CheckField value={s.on} onChange={(v2) => patch(i, { on: v2 })} title={s.on ? 'Shown: tap to switch this screen off' : 'Off: tap to switch this screen on'} />
                <button className="rs-wall__pick" title="Select this screen" onClick={() => selectWallScreen(node.id, s.id === sel ? '' : s.id)}>
                  <span className="rs-wall__num">{i + 1}</span>
                  <span className="rs-wall__name">{s.name}</span>
                </button>
                <span className={`rs-wall__dot is-${dot}`} role="img" aria-label={DOT_TEXT[dot]} title={DOT_TEXT[dot]} data-wall-dot={dot} />
                <button className="rs-btn rs-btn--ghost rs-wall__btn" aria-label={`Remove ${s.name}`} title="Remove this screen" onClick={() => remove(i)}><Icon name="trash" size={14} /></button>
              </div>
              <p className="rs-insp__hint rs-wall__state">{s.wired && !here ? 'Wired display, not started' : `${s.wired ? 'Wired display · ' : ''}${DOT_TEXT[dot]}`}{here ? ` · ${s.w} × ${s.h}` : ''}{here && !s.wired && <> <LinkChip link={v?.screens.find((x) => x.client === s.id)?.link} via={v?.screens.find((x) => x.client === s.id)?.via} /></>}</p>
              {s.found === false && (
                <>
                  <p className="rs-insp__hint" data-wall-unplaced>{unplacedLine(list, s, { shotBy: s.id === shotBy, here })}</p>
                  <button className="rs-btn rs-wall__big" data-wall-place={s.id} onClick={() => placeHand(s.id)}>Place by hand</button>
                </>
              )}
              {s.found !== false && s.placed === 'hand' && <p className="rs-insp__hint" data-wall-hand>{s.id === shotBy ? 'Took the photo. Placed by hand' : 'Placed by hand'}{placedNow === s.id ? '. Drag it on the picture to line it up with the real screen. Drag the round handle to turn it.' : ''}</p>}
              {placeNote(s) && <p className="rs-insp__hint" data-wall-note={s.resized ? 'resized' : 'check'}>{placeNote(s)}</p>}
              <div className="rs-wall__line">
                <input
                  className="rs-text rs-wall__rename"
                  type="text"
                  maxLength={40}
                  aria-label={`Name of screen ${i + 1}`}
                  defaultValue={s.name}
                  key={`${s.id}:${s.name}`}
                  data-nodrag
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); }}
                  onBlur={(e) => { const v2 = e.target.value.trim().slice(0, 40); if (v2 && v2 !== s.name) patch(i, { name: v2 }); }}
                />
                {!here && !s.wired && <SelectField large value={isCustom ? 'custom' : shape} options={SHAPE_OPTIONS} label={`Shape of screen ${i + 1}`} onChange={(v2) => { if (v2 === 'custom') setCustom(new Set(custom).add(s.id)); else { const c = new Set(custom); c.delete(s.id); setCustom(c); setShape(i, v2); } }} />}
              </div>
              {s.wired && (
                <div className="rs-wall__line rs-disp" data-wall-wired={s.id}>
                  <DisplayPicker value={choices[`${node.id}|${s.id}`] ?? 'auto'} onChange={(d) => wall.setChoice(node.id, s.id, d)} label={`Display for ${s.name}`} />
                  <button className={`rs-btn rs-disp__go rs-wall__big${here ? '' : ' rs-btn--primary'}`} aria-label={`${here ? 'Stop' : 'Start'} ${s.name}`} onClick={() => (here ? wall.stop(node.id, s.id) : void wall.start(node.id, s.id))}>{here ? 'Stop' : 'Start'}</button>
                </div>
              )}
              {isCustom && !s.wired && (
                <div className="rs-wall__line">
                  <NumberField large name="Width" value={s.w} min={100} max={8000} step={10} integer unit="px" defaultValue={390} onChange={(v2) => setSize(i, v2, s.h)} />
                  <span className="rs-wall__x">×</span>
                  <NumberField large name="Height" value={s.h} min={100} max={8000} step={10} integer unit="px" defaultValue={844} onChange={(v2) => setSize(i, s.w, v2)} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button className="rs-btn rs-wall__big" data-wall-add-hand title="Adds a screen to the list and puts it on the picture. It has no device yet: use it for a screen that cannot show a code." onClick={addByHand}>Add a screen by hand</button>
      {room && gone > 0 && gone < list.length + 1 && <button className="rs-btn rs-wall__big" data-wall-remove-gone onClick={removeGone}>Remove screens that are not connected ({gone})</button>}
      <button className="rs-btn rs-wall__big" data-wall-show-code onClick={() => setShowCode(nextCode() % WALL_COUNT)} title="Opens a full-window code. Open it in a second browser window or on a spare monitor to try the wall without phones.">Show a code here</button>
      {showCode !== null && <ShowCode start={showCode} onClose={() => setShowCode(null)} />}
    </div>
  );
}
