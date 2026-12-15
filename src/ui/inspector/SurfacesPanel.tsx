import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { cleanSlice, newSurface, readSurfaces, withGrid, withKind, MAX_SURFACES, WHOLE_SLICE, type Surface } from '../../engine/lib/projection-map';
import type { NodeInstance } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { CheckField, SelectField } from '../components/fields';
import { trackPointer } from '../lib/drag';
import { useApp, useEd } from '../store/context';
import './surfaces-panel.css';

type Slice = [number, number, number, number];
const SOURCES = [1, 2, 3, 4].map((n) => ({ value: String(n), label: n === 1 ? 'Image' : `Image ${n}` }));

/** A pasted mapping: only ever read through readSurfaces, and only when it is a non-empty JSON list of surfaces. Otherwise null. */
export function surfacesFromText(text: string): Surface[] | null {
  if (text.length > 2_000_000) return null;
  let raw: unknown;
  try { raw = JSON.parse(text); } catch { return null; }
  if (!Array.isArray(raw) || !raw.some((r) => r && typeof r === 'object' && !Array.isArray(r))) return null;
  const list = readSurfaces(raw);
  return list.length ? list : null;
}
const PORT = (n: number) => (n === 1 ? 'image' : `image${n}`);

/**
 * The Surfaces list of a Projection Map: one row per surface (switch, number, name, order, delete), and under it the settings of the
 * selected one, with a picture of its source and a rectangle to drag for the Slice. Everything is stored in the node's `surfaces`
 * setting (one undo step per change); which row is selected is the node's `selected` setting (no undo step).
 */
export function SurfacesPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const params = useEd((s) => s.level.nodes.find((n) => n.id === node.id)?.params) ?? node.params;
  const list = readSurfaces(params.surfaces);
  const selId = String(params.selected ?? '');
  const selIdx = list.findIndex((s) => s.id === selId);
  const sel = selIdx >= 0 ? list[selIdx] : null;
  const [renaming, setRenaming] = useState<string | null>(null);
  const write = (next: Surface[]) => ed.setParam(node.id, 'surfaces', next);
  const patch = (i: number, p: Partial<Surface>) => write(list.map((s, k) => (k === i ? { ...s, ...p } : s)));
  const move = (i: number, by: -1 | 1) => {
    const j = i + by;
    if (j < 0 || j >= list.length) return;
    const next = [...list];
    [next[i], next[j]] = [next[j], next[i]];
    write(next);
  };
  const remove = (i: number) => {
    const next = list.filter((_, k) => k !== i);
    write(next);
    if (list[i].id === selId) ed.selectSurface(node.id, next.length ? next[Math.min(i, next.length - 1)].id : '');
  };
  const copy = () => {
    const text = JSON.stringify(list);
    if (!navigator.clipboard?.writeText) { ed.toast('Could not copy: this browser does not allow it.', 'error'); return; }
    navigator.clipboard.writeText(text).then(() => ed.toast('Copied the mapping.', 'ok'), () => ed.toast('Could not copy: this browser does not allow it.', 'error'));
  };
  const paste = () => {
    const bad = () => ed.toast('That is not a copied mapping.', 'error');
    if (!navigator.clipboard?.readText) { ed.toast('Could not paste: this browser does not allow it.', 'error'); return; }
    navigator.clipboard.readText().then((text) => {
      const next = surfacesFromText(text);
      if (!next) { bad(); return; }
      write(next);
      ed.selectSurface(node.id, next[0].id);
      ed.toast('Pasted the mapping.', 'ok');
    }, () => ed.toast('Could not paste: this browser does not allow it.', 'error'));
  };
  const add = () => {
    if (list.length >= MAX_SURFACES) return;
    const n = newSurface(list);
    write([...list, n]);
    ed.selectSurface(node.id, n.id);
  };

  return (
    <div className="rs-insp__sec rs-surf" data-surfaces-panel>
      <div className="rs-caps">Surfaces</div>
      {list.length === 0 ? (
        <p className="rs-insp__hint" data-surfaces-empty>No surfaces. Add one to show the picture.</p>
      ) : (
        <ol className="rs-surf__list" aria-label="Surfaces, bottom to top of the picture">
          {list.map((s, i) => (
            <li key={s.id} className={`rs-surf__row${s.id === selId ? ' is-sel' : ''}`} data-surface-row={s.id}>
              <CheckField value={s.on} onChange={(v) => patch(i, { on: v })} title={s.on ? 'Shown: tap to hide this surface' : 'Hidden: tap to show this surface'} />
              {renaming === s.id ? (
                <input
                  className="rs-text rs-surf__name"
                  data-nodrag
                  autoFocus
                  defaultValue={s.name}
                  aria-label="Surface name"
                  onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') (e.target as HTMLInputElement).blur(); if (e.key === 'Escape') setRenaming(null); }}
                  onBlur={(e) => { const v = e.target.value.trim().slice(0, 40); setRenaming(null); if (v && v !== s.name) patch(i, { name: v }); }}
                />
              ) : (
                <button className="rs-surf__pick" title={s.id === selId ? 'Tap again to rename' : 'Select this surface'} onClick={() => (s.id === selId ? setRenaming(s.id) : ed.selectSurface(node.id, s.id))}>
                  <span className="rs-surf__num">{i + 1}</span>
                  <span className="rs-surf__label">{s.name}</span>
                </button>
              )}
              <button className="rs-btn rs-btn--ghost rs-surf__btn" aria-label={`Move ${s.name} down a layer`} title="Move down (drawn earlier)" disabled={i === 0} onClick={() => move(i, -1)}>↓</button>
              <button className="rs-btn rs-btn--ghost rs-surf__btn" aria-label={`Move ${s.name} up a layer`} title="Move up (drawn on top)" disabled={i === list.length - 1} onClick={() => move(i, 1)}>↑</button>
              <button className="rs-btn rs-btn--ghost rs-surf__btn" aria-label={`Delete ${s.name}`} title="Delete this surface" onClick={() => remove(i)}><Icon name="trash" size={14} /></button>
            </li>
          ))}
        </ol>
      )}
      <button className="rs-btn" data-add-surface onClick={add} disabled={list.length >= MAX_SURFACES}>+ Surface</button>
      <div className="rs-surf__copy">
        <button className="rs-btn" data-copy-mapping onClick={copy} title="Copy this list of surfaces, to paste into another Projection Map">Copy mapping</button>
        <button className="rs-btn" data-paste-mapping onClick={paste} title="Replace this list with a copied mapping">Paste mapping</button>
      </div>
      {list.length > 1 && <p className="rs-insp__hint">Later rows are drawn on top. Arrows change the order.</p>}
      {sel && <SurfaceSettings node={node} s={sel} onChange={(p) => patch(selIdx, p)} onWhole={(next) => write(list.map((x, k) => (k === selIdx ? next : x)))} />}
    </div>
  );
}

function SurfaceSettings({ node, s, onChange, onWhole }: { node: NodeInstance; s: Surface; onChange: (p: Partial<Surface>) => void; onWhole: (s: Surface) => void }) {
  const wired = useEd((st) => st.level.edges.some((e) => e.to.node === node.id && e.to.port === PORT(s.source)));
  return (
    <div className="rs-surf__detail" data-surface-detail={s.id}>
      <div className="rs-caps">{s.name}</div>
      <Row label="Source">
        <SelectField large value={String(s.source)} options={SOURCES} onChange={(v) => onChange({ source: Number(v) })} label="Source" />
      </Row>
      {!wired && <p className="rs-insp__hint" role="status" data-source-missing>{s.source === 1 ? 'Wire a picture into Image on the node.' : `Wire a picture into Image ${s.source} on the node; this surface is skipped until then.`}</p>}
      <Row label="Shape">
        <SelectField large value={s.kind} options={[{ value: 'quad', label: 'Quad' }, { value: 'mesh', label: 'Mesh' }]} onChange={(v) => onWhole(withKind(s, v as 'quad' | 'mesh'))} label="Shape" />
      </Row>
      {s.kind === 'mesh' && (
        <>
          <Row label="Columns"><NumberField large name="Columns" value={s.cols} min={2} max={12} step={1} integer defaultValue={4} onChange={(v) => onWhole(withGrid(s, v, s.rows))} /></Row>
          <Row label="Rows"><NumberField large name="Rows" value={s.rows} min={2} max={12} step={1} integer defaultValue={4} onChange={(v) => onWhole(withGrid(s, s.cols, v))} /></Row>
        </>
      )}
      <Row label="Opacity"><NumberField large name="Opacity" value={s.opacity} min={0} max={1} step={0.01} defaultValue={1} onChange={(v) => onChange({ opacity: v })} /></Row>
      <Row label="Brightness"><NumberField large name="Brightness" value={s.brightness} min={0} max={2} step={0.01} defaultValue={1} onChange={(v) => onChange({ brightness: v })} /></Row>
      <Row label="Soften"><NumberField large name="Soften" value={s.soften} min={0} max={200} softMax={50} step={0.5} unit="px" defaultValue={0} onChange={(v) => onChange({ soften: v })} /></Row>
      <SliceEditor node={node} s={s} onSlice={(slice) => onChange({ slice })} />
    </div>
  );
}

function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="rs-insp__row">
      <label className="rs-insp__label"><span className="rs-insp__lt">{label}</span></label>
      <div className="rs-insp__ctl">{children}</div>
    </div>
  );
}

type Grip = 'move' | 'nw' | 'ne' | 'sw' | 'se';

/** The picture of the source and the rectangle of it this surface shows: drag inside to move it, drag a corner to resize; X, Y, W, H in percent below. */
function SliceEditor({ node, s, onSlice }: { node: NodeInstance; s: Surface; onSlice: (slice: Slice) => void }) {
  const { ed, io } = useApp();
  const srcNode = useEd((st) => st.level.edges.find((e) => e.to.node === node.id && e.to.port === PORT(s.source))?.from.node ?? null);
  const [url, setUrl] = useState<string | null>(null);
  const [again, setAgain] = useState(0);
  const box = useRef<HTMLDivElement>(null);
  const live = useRef(s.slice);
  live.current = s.slice;

  useEffect(() => {
    setUrl(null);
    if (!srcNode) return;
    let dead = false;
    let made: string | null = null;
    const t = window.setTimeout(() => {
      io.player.grabNode(ed.fullId(srcNode), undefined, 360, 'image/jpeg').then((blob) => {
        if (dead || !blob) return;
        made = URL.createObjectURL(blob);
        setUrl(made);
      }, () => {});
    }, 150);
    return () => { dead = true; window.clearTimeout(t); if (made) URL.revokeObjectURL(made); };
  }, [srcNode, io, ed, again]);

  const [x, y, w, h] = s.slice;
  const set = (v: Slice) => onSlice(cleanSlice(v.map((n) => Number(n.toFixed(4)))));
  const start = (e: ReactPointerEvent, grip: Grip) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    const el = box.current;
    if (!el) return;
    e.stopPropagation();
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const base = [...live.current] as Slice;
    const x0 = e.clientX;
    const y0 = e.clientY;
    ed.beginHold();
    trackPointer(e.nativeEvent, (ev) => {
      const dx = (ev.clientX - x0) / r.width;
      const dy = (ev.clientY - y0) / r.height;
      let [bx, by, bw, bh] = base;
      if (grip === 'move') {
        bx = Math.min(1 - bw, Math.max(0, bx + dx));
        by = Math.min(1 - bh, Math.max(0, by + dy));
      } else {
        let x1 = bx + bw;
        let y1 = by + bh;
        if (grip === 'nw' || grip === 'sw') bx = Math.min(x1 - 0.01, Math.max(0, bx + dx)); else x1 = Math.max(bx + 0.01, Math.min(1, x1 + dx));
        if (grip === 'nw' || grip === 'ne') by = Math.min(y1 - 0.01, Math.max(0, by + dy)); else y1 = Math.max(by + 0.01, Math.min(1, y1 + dy));
        bw = x1 - bx;
        bh = y1 - by;
      }
      set([bx, by, bw, bh]);
    }, (_ev, cancelled) => ed.endHold(cancelled));
  };
  const pct = (v: number) => Math.round(v * 1000) / 10;
  const field = (name: string, k: 0 | 1 | 2 | 3, lo: number) => (
    <label className="rs-surf__num2" key={name}>
      <span>{name}</span>
      <NumberField large name={`Slice ${name}`} value={pct(s.slice[k])} min={lo} max={100} step={1} unit="%" defaultValue={pct(WHOLE_SLICE[k])} onChange={(v) => { const n = [...s.slice] as Slice; n[k] = v / 100; set(n); }} />
    </label>
  );
  const whole = x === 0 && y === 0 && w === 1 && h === 1;
  return (
    <div className="rs-surf__slice" data-slice-editor>
      <div className="rs-surf__cap">
        <div className="rs-caps">Slice: the part of the picture this surface shows</div>
        {srcNode && <button className="rs-btn rs-btn--ghost rs-surf__btn" data-refresh-picture aria-label="Refresh picture" title="Refresh picture" onClick={() => setAgain((n) => n + 1)}>↻</button>}
      </div>
      {url ? (
        <div className="rs-surf__thumb" ref={box} data-nodrag>
          <img src={url} alt="The source picture" draggable={false} />
          <div className="rs-surf__shade" style={{ clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${x * 100}% ${y * 100}%,${x * 100}% ${(y + h) * 100}%,${(x + w) * 100}% ${(y + h) * 100}%,${(x + w) * 100}% ${y * 100}%,${x * 100}% ${y * 100}%)` }} />
          <div className="rs-surf__rect" data-slice-rect style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%` }} onPointerDown={(e) => start(e, 'move')}>
            {(['nw', 'ne', 'sw', 'se'] as const).map((g) => <span key={g} className={`rs-surf__grip rs-surf__grip--${g}`} data-grip={g} onPointerDown={(e) => start(e, g)} />)}
          </div>
        </div>
      ) : (
        <p className="rs-insp__hint">{srcNode ? 'Making a small picture of the source...' : 'No picture to show here yet. Type the numbers below.'}</p>
      )}
      <div className="rs-surf__nums">{field('X', 0, 0)}{field('Y', 1, 0)}{field('W', 2, 1)}{field('H', 3, 1)}</div>
      <button className="rs-btn" data-whole-picture disabled={whole} onClick={() => onSlice([...WHOLE_SLICE])}>Whole picture</button>
    </div>
  );
}
