import { useEffect, useRef, useState, type DragEvent } from 'react';
import { MARKER_CELLS } from '../../engine/lib/marker-code';
import { WALL_COUNT, wallCellWhite } from '../../engine/lib/wall-code';
import { SHAPES, codeRectOnScreen, readAspect, readScreens, reshapeScreen, shapeOf, type WallScreen } from '../../engine/lib/wall-layout';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { CheckField, SelectField } from '../components/fields';
import { useOverlay } from '../lib/overlay';
import { useApp, useEd } from '../store/context';
import { calibrateFromPhoto } from './wallPhoto';
import { selectWallScreen, useWallScreen } from './wallSelect';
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

/**
 * Inspector panel of the Screen Wall node: drop or take a photo of the screens (each showing its code), see which were found, tidy the
 * list (name, size, on / off, remove). The photo is read in the page and never stored. Everything is written to the node's `screens`
 * (and `aspect`) in ONE undo step.
 */
export function ScreenWallPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === node.id)?.params) ?? node.params;
  const list = readScreens(params.screens);
  const aspect = readAspect(params.aspect);
  const sel = useWallScreen(node.id);
  const [status, setStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [over, setOver] = useState(false);
  const [showCode, setShowCode] = useState<number | null>(null);
  const file = useRef<HTMLInputElement>(null);
  const coarse = typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

  const write = (next: WallScreen[]) => ed.setParam(node.id, 'screens', next);
  const patch = (i: number, p: Partial<WallScreen>) => write(list.map((s, k) => (k === i ? { ...s, ...p } : s)));

  const take = async (f: File | undefined | null) => {
    if (!f || busy) return;
    if (!f.type.startsWith('image/')) { setStatus({ ok: false, text: 'That is not a picture. Drop a photo of the screens.' }); return; }
    setBusy(true);
    setStatus(null);
    try {
      const r = await calibrateFromPhoto(f, list, aspect);
      if (!r.found) {
        setStatus({ ok: false, text: 'No codes found. Make sure every screen shows its code and the photo is sharp.' });
        return;
      }
      ed.setParams(node.id, { screens: r.screens, aspect: Number(r.aspect.toFixed(4)) });
      selectWallScreen(node.id, '');
      const lost = r.missing.length;
      setStatus({ ok: true, text: `${r.found} code${r.found === 1 ? '' : 's'} found${lost ? `, ${lost} not in the photo` : ''}.` });
    } catch (e) {
      setStatus({ ok: false, text: `The photo could not be read: ${e instanceof Error ? e.message : String(e)}` });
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
  const setShape = (i: number, key: string) => {
    const shape = SHAPES.find((x) => x.key === key);
    if (!shape) return; // "Custom size" only shows the size fields
    write(list.map((x, k) => (k === i ? reshapeScreen(x, shape.w, shape.h, aspect) : x)));
  };
  const setSize = (i: number, w: number, h: number) => write(list.map((x, k) => (k === i ? reshapeScreen(x, w, h, aspect) : x)));
  const remove = (i: number) => {
    write(list.filter((_, k) => k !== i));
    if (list[i].id === sel) selectWallScreen(node.id, '');
  };
  const [custom, setCustom] = useState<Set<string>>(new Set());
  const nextCode = () => Math.max(0, ...list.map((s) => s.code)) + (list.length ? 1 : 0);

  return (
    <div className="rs-insp__sec rs-wall" data-wall-panel>
      <div className="rs-caps">Screens</div>
      <div
        className={`rs-wall__drop${over ? ' is-over' : ''}`}
        data-wall-drop
        onDragOver={(e) => { e.preventDefault(); setOver(true); }}
        onDragLeave={() => setOver(false)}
        onDrop={onDrop}
      >
        <span className="rs-wall__droptitle">Photo of the screens</span>
        <span className="rs-insp__hint">{list.length ? 'Moved a screen? Take the photo again.' : 'Every screen shows its code. Drop one photo of all of them here.'}</span>
        <button className="rs-btn rs-btn--primary rs-wall__big" disabled={busy} onClick={() => file.current?.click()}>{busy ? 'Looking for codes…' : 'Choose photo'}</button>
        <input ref={file} type="file" accept="image/*" {...(coarse ? { capture: 'environment' as const } : {})} hidden data-wall-file onChange={(e) => void take(e.target.files?.[0])} />
      </div>
      {status && <p className={status.ok ? 'rs-insp__hint' : 'rs-insp__warn'} role={status.ok ? 'status' : 'alert'} data-wall-status>{status.text}</p>}
      <ol className="rs-wall__list" aria-label="Screens">
        {list.map((s, i) => {
          const shape = shapeOf(s.w, s.h);
          const isCustom = shape === 'custom' || custom.has(s.id);
          return (
            <li key={s.id} className={`rs-wall__row${s.id === sel ? ' is-sel' : ''}${s.found === false ? ' is-lost' : ''}`} data-wall-row={s.id}>
              <div className="rs-wall__line">
                <CheckField value={s.on} onChange={(v) => patch(i, { on: v })} title={s.on ? 'Shown: tap to switch this screen off' : 'Off: tap to switch this screen on'} />
                <button className="rs-wall__pick" title="Select this screen" onClick={() => selectWallScreen(node.id, s.id === sel ? '' : s.id)}>
                  <span className="rs-wall__num">{i + 1}</span>
                  <span className="rs-wall__name">{s.name}</span>
                </button>
                <button className="rs-btn rs-btn--ghost rs-wall__btn" aria-label={`Remove ${s.name}`} title="Remove this screen" onClick={() => remove(i)}><Icon name="trash" size={14} /></button>
              </div>
              {s.found === false && <p className="rs-insp__hint">Not in the last photo. Take the photo again with its code showing.</p>}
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
                  onBlur={(e) => { const v = e.target.value.trim().slice(0, 40); if (v && v !== s.name) patch(i, { name: v }); }}
                />
                <SelectField large value={isCustom ? 'custom' : shape} options={SHAPE_OPTIONS} label={`Shape of screen ${i + 1}`} onChange={(v) => { if (v === 'custom') setCustom(new Set(custom).add(s.id)); else { const c = new Set(custom); c.delete(s.id); setCustom(c); setShape(i, v); } }} />
              </div>
              {isCustom && (
                <div className="rs-wall__line">
                  <NumberField large name="Width" value={s.w} min={100} max={8000} step={10} integer unit="px" defaultValue={390} onChange={(v) => setSize(i, v, s.h)} />
                  <span className="rs-wall__x">×</span>
                  <NumberField large name="Height" value={s.h} min={100} max={8000} step={10} integer unit="px" defaultValue={844} onChange={(v) => setSize(i, s.w, v)} />
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button className="rs-btn rs-wall__big" data-wall-show-code onClick={() => setShowCode(nextCode() % WALL_COUNT)} title="Opens a full-window code. Open it in a second browser window or on a spare monitor to try the wall without phones.">Show a code here</button>
      {showCode !== null && <ShowCode start={showCode} onClose={() => setShowCode(null)} />}
    </div>
  );
}
