import { useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { AssetsParam } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { ACCEPT_ATTR, Thumb, fileMatches } from '../components/Thumb';
import { Popover } from '../components/fields';
import { ColorPopover } from '../components/ColorPicker';
import { hexOf, rgbOf } from '../lib/drag';
import { useOverlay } from '../lib/overlay';
import { useIsPhone } from '../viewer/toolDock';
import { makeStop, stopAlpha, stopText, swatchBg, type Stop } from '../lib/stops';
import type { StopWire } from '../lib/stopWires';
import { useAssets, useEditor, useIo } from '../store/context';

type RGB = [number, number, number];

/* ----------------------------- Palette editor ----------------------------- */

const lum = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

function hslToRgb(h: number, s: number, l: number): RGB {
  const k = (n: number) => (n + h * 12) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = (n: number) => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return [f(0), f(8), f(4)];
}

export function parseHexList(text: string): RGB[] {
  const out: RGB[] = [];
  for (const m of text.matchAll(/#?\b([0-9a-f]{6})\b/gi)) {
    const rgb = rgbOf(m[1]);
    if (rgb) out.push(rgb);
  }
  return out;
}

/** Where the stops of a list that has a dot per stop are wired from (Inspector side of `stopSockets`). */
export interface StopRowsInfo {
  nodeId: string;
  max: number;
  wires: ReadonlyMap<number, StopWire>;
  onSelect: (fromNode: string) => void;
  onUnwire: (edgeId: string) => void;
}

/** `map[newIndex]` = old index: how the stops moved, so the wires move with them. */
type Moved = (number | null)[];

export function PaletteEditor({ value, onChange, onStudio, stops }: { value: Stop[]; onChange: (v: Stop[], map?: Moved) => void; onStudio?: () => void; stops?: StopRowsInfo }) {
  const editBtn = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState<number | null>(null);
  const colors = Array.isArray(value) ? value : [];
  const [sel, setSel] = useState(0);
  const [paste, setPaste] = useState('');
  const [steps, setSteps] = useState(8);
  const dragFrom = useRef<number | null>(null);
  const cur = colors[Math.min(sel, colors.length - 1)];
  const idx = Math.min(sel, colors.length - 1);
  const rows = !!stops;

  const update = (i: number, c: Stop) => onChange(colors.map((x, j) => (j === i ? makeStop(c, c[3] ?? stopAlpha(x)) : x)));
  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || to >= colors.length) return;
    const next = [...colors];
    const order = colors.map((_, i) => i);
    const [c] = next.splice(from, 1);
    const [o] = order.splice(from, 1);
    next.splice(to, 0, c);
    order.splice(to, 0, o);
    onChange(next, order);
    setSel(to);
  };
  const remove = (i: number) => {
    onChange(colors.filter((_, j) => j !== i), colors.flatMap((_, j) => (j === i ? [] : [j])));
    setSel(Math.max(0, i - 1));
  };
  const add = () => { onChange([...colors, cur ? [...cur] : [0.5, 0.5, 0.5]], [...colors.map((_, i) => i), null]); setSel(colors.length); };
  const reorder = (order: number[]) => onChange(order.map((i) => colors[i]), order);
  const gradient = () => {
    if (colors.length < 2) return;
    const a = colors[0];
    const b = colors[colors.length - 1];
    onChange(Array.from({ length: steps }, (_, i) => [0, 1, 2].map((k) => a[k] + ((b[k] - a[k]) * i) / Math.max(1, steps - 1)) as RGB));
  };
  const greys = () => onChange(Array.from({ length: steps }, (_, i) => [i / Math.max(1, steps - 1), i / Math.max(1, steps - 1), i / Math.max(1, steps - 1)] as RGB));
  const harmony = () => {
    const h = Math.random();
    onChange(Array.from({ length: steps }, (_, i) => hslToRgb((h + (i % 3) * 0.08 + i * 0.02) % 1, 0.45 + 0.4 * ((i * 37) % 10) / 10, 0.15 + (0.7 * i) / Math.max(1, steps - 1))));
  };

  return (
    <div className="rs-pal">
      {rows ? (
        <div className="rs-pal__rows" role="list">
          {colors.map((c, i) => {
            const w = stops.wires.get(i);
            return (
              <div
                key={i}
                role="listitem"
                className={`rs-pal__row${i === idx ? ' is-sel' : ''}${w ? ' is-wired' : ''}`}
                data-stop-row={i + 1}
                {...(i < stops.max ? { 'data-insp-sock': '', 'data-node': stops.nodeId, 'data-port': `stop${i + 1}`, 'data-dir': 'in', 'data-type': 'image' } : {})}
                draggable
                onDragStart={() => (dragFrom.current = i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={() => { if (dragFrom.current !== null) move(dragFrom.current, i); dragFrom.current = null; }}
                onClick={() => setSel(i)}
              >
                <span className="rs-pal__num rs-num">{i + 1}</span>
                {w ? (
                  <>
                    <Icon name="plug" size={13} />
                    <button className="rs-insp__chip2 rs-pal__from" onClick={(e) => { e.stopPropagation(); stops.onSelect(w.fromNode); }} title="Select the node this color comes from">picture from {w.name}</button>
                    <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={(e) => { e.stopPropagation(); stops.onUnwire(w.edgeId); }} title="Disconnect and use the color again" aria-label={`Disconnect color ${i + 1}`}><Icon name="close" size={12} /></button>
                  </>
                ) : (
                  <>
                    <button
                      className="rs-pal__rowsw"
                      style={{ background: swatchBg(c) }}
                      title="Change this color and its opacity"
                      aria-label={`Color ${i + 1}, ${stopText(c)}. Change`}
                      onClick={(e) => { e.stopPropagation(); setSel(i); (editBtn as { current: HTMLButtonElement | null }).current = e.currentTarget; setPicking(picking === i ? null : i); }}
                    />
                    <span className="rs-pal__hex rs-mono">{stopText(c)}</span>
                  </>
                )}
                <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={i === 0} onClick={(e) => { e.stopPropagation(); move(i, i - 1); }} title="Move up (its wire moves with it)" aria-label={`Move color ${i + 1} up`}><Icon name="chevronUp" /></button>
                <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={i === colors.length - 1} onClick={(e) => { e.stopPropagation(); move(i, i + 1); }} title="Move down (its wire moves with it)" aria-label={`Move color ${i + 1} down`}><Icon name="chevronDown" /></button>
                <button className="rs-btn rs-btn--icon rs-btn--ghost rs-btn--danger" onClick={(e) => { e.stopPropagation(); remove(i); }} title="Remove this color" aria-label={`Remove color ${i + 1}`}><Icon name="trash" /></button>
              </div>
            );
          })}
          <button className="rs-pal__rowadd" onClick={add}><Icon name="plus" size={14} /> add color</button>
          {colors.length > stops.max && <div className="rs-pal__note">Only the first {stops.max} colors can take a wire.</div>}
          {picking !== null && colors[picking] && (
            <ColorPopover anchor={editBtn.current} extra={colors as RGB[]} value={[colors[picking][0], colors[picking][1], colors[picking][2], stopAlpha(colors[picking])]} onChange={(v) => update(picking, [v[0], v[1], v[2], v[3]])} onClose={() => setPicking(null)} />
          )}
          <div className="rs-pal__note">Drag a wire from a picture or a color onto a row (or onto its dot on the node) to use it for that color.</div>
        </div>
      ) : (
        <>
          <div className="rs-pal__grid">
            {colors.map((c, i) => (
              <div key={i} className="rs-pal__cell">
                <button
                  className={`rs-pal__sw${i === idx ? ' is-sel' : ''}`}
                  style={{ background: swatchBg(c) }}
                  title={stopText(c)}
                  draggable
                  onDragStart={() => (dragFrom.current = i)}
                  onDragOver={(e) => e.preventDefault()}
                  onDrop={() => dragFrom.current !== null && move(dragFrom.current, i)}
                  onClick={() => setSel(i)}
                />
              </div>
            ))}
            <button className="rs-pal__sw rs-pal__add" title="Add color" onClick={add}>
              <Icon name="plus" size={14} />
            </button>
          </div>
          {cur && (
            <div className="rs-pal__edit">
              <button ref={editBtn} className="rs-pal__cur" style={{ background: swatchBg(cur) }} title="Edit this color and its opacity" aria-label="Edit color" onClick={() => setPicking(picking === null ? idx : null)} />
              {picking !== null && <ColorPopover anchor={editBtn.current} extra={colors as RGB[]} value={[cur[0], cur[1], cur[2], stopAlpha(cur)]} onChange={(v) => update(idx, [v[0], v[1], v[2], v[3]])} onClose={() => setPicking(null)} />}
              <input
                className="rs-input rs-mono"
                style={{ width: 84 }}
                defaultValue={hexOf(cur)}
                key={hexOf(cur) + idx}
                spellCheck={false}
                onKeyDown={(e) => e.stopPropagation()}
                onChange={(e) => { const rgb = rgbOf(e.target.value); if (rgb) update(idx, rgb); }}
              />
              <button className="rs-btn rs-btn--icon rs-btn--ghost" title="Move left" onClick={() => move(idx, idx - 1)}><Icon name="chevronLeft" /></button>
              <button className="rs-btn rs-btn--icon rs-btn--ghost" title="Move right" onClick={() => move(idx, idx + 1)}><Icon name="chevronRight" /></button>
              <button className="rs-btn rs-btn--icon rs-btn--ghost rs-btn--danger" title="Remove color" onClick={() => remove(idx)}><Icon name="trash" /></button>
            </div>
          )}
        </>
      )}
      <div className="rs-pal__tools">
        <NumberField label="Steps" value={steps} min={2} max={64} integer defaultValue={8} onChange={setSteps} />
        <div className="rs-pal__btns">
          <button className="rs-btn" onClick={gradient} disabled={colors.length < 2} title="Fill with a gradient between the first and last color">Gradient</button>
          <button className="rs-btn" onClick={greys} title="Grayscale ramp">Grays</button>
          <button className="rs-btn" onClick={harmony} title="Random harmonious ramp">Random</button>
          <button className="rs-btn" onClick={() => reorder(colors.map((_, i) => i).sort((a, b) => lum(colors[a]) - lum(colors[b])))} title="Sort dark to light (wires go with their colors)">Sort</button>
          <button className="rs-btn" onClick={() => reorder(colors.map((_, i) => colors.length - 1 - i))} title="Reverse order (wires go with their colors)">Reverse</button>
        </div>
      </div>
      <textarea
        className="rs-input rs-mono"
        rows={2}
        placeholder="Paste hex colors (#1a1c2c #5d275d …) to import"
        value={paste}
        spellCheck={false}
        onKeyDown={(e) => e.stopPropagation()}
        onChange={(e) => setPaste(e.target.value)}
      />
      {paste.trim() && (
        <div className="rs-pal__btns">
          <button className="rs-btn rs-btn--primary" onClick={() => { const l = parseHexList(paste); if (l.length) { onChange(l); setPaste(''); } }}>Replace with {parseHexList(paste).length}</button>
          <button className="rs-btn" onClick={() => { const l = parseHexList(paste); if (l.length) { onChange([...colors, ...l], [...colors.map((_, i) => i), ...l.map(() => null)]); setPaste(''); } }}>Append</button>
        </div>
      )}
      <div className="rs-pal__count rs-caps">{colors.length} colors</div>
      {onStudio && <button className="rs-btn rs-btn--primary" onClick={onStudio}>Edit in Palette Studio</button>}
    </div>
  );
}

/* ------------------------------ Assets editor ----------------------------- */

export function AssetsEditor({ value, accept, batch = true, onChange }: { value: string[]; accept: AssetsParam['accept']; batch?: boolean; onChange: (v: string[]) => void }) {
  const io = useIo();
  const ed = useEditor();
  const assets = useAssets();
  const ids = Array.isArray(value) ? value : [];
  const byId = new Map(assets.map((a) => [a.id, a]));
  const fileIn = useRef<HTMLInputElement>(null);
  const dirIn = useRef<HTMLInputElement>(null);
  const libBtn = useRef<HTMLButtonElement>(null);
  const [libOpen, setLibOpen] = useState(false);
  const dragFrom = useRef<number | null>(null);
  const [busy, setBusy] = useState(false);

  const addFiles = async (list: FileList | File[] | null) => {
    if (!list) return;
    const files = Array.from(list).filter((f) => fileMatches(f, accept));
    if (!files.length) {
      ed.toast('No matching files for this node.', 'error');
      return;
    }
    setBusy(true);
    try {
      const infos = await io.library.add(files);
      onChange([...ids, ...infos.map((i) => i.id)]);
    } catch (err) {
      ed.toast(`Import failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      setBusy(false);
    }
  };
  const move = (from: number, to: number) => {
    if (from === to) return;
    const next = [...ids];
    const [x] = next.splice(from, 1);
    next.splice(to, 0, x);
    onChange(next);
  };
  const candidates = assets.filter((a) => (accept === 'any' ? true : accept === 'image-video' ? a.kind === 'image' || a.kind === 'video' : a.kind === accept));

  return (
    <div
      className="rs-assets"
      onDragOver={(e) => { if (e.dataTransfer.types.includes('Files')) e.preventDefault(); }}
      onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles(e.dataTransfer.files); } }}
    >
      <div className="rs-assets__bar">
        <button className="rs-btn" onClick={() => fileIn.current?.click()} disabled={busy}><Icon name="plus" /> Files</button>
        <button className="rs-btn" onClick={() => dirIn.current?.click()} disabled={busy}><Icon name="folder" /> Folder</button>
        <button ref={libBtn} className="rs-btn" onClick={() => setLibOpen((o) => !o)} disabled={!candidates.length} title="Pick from the media library">Library</button>
        {ids.length > 0 && <button className="rs-btn rs-btn--ghost rs-btn--danger" onClick={() => onChange([])} title="Remove all">Clear</button>}
      </div>
      <input ref={fileIn} type="file" hidden multiple accept={ACCEPT_ATTR[accept]} onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
      <input
        ref={dirIn}
        type="file"
        hidden
        multiple
        {...({ webkitdirectory: '' } as Record<string, string>)}
        onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }}
      />
      {ids.length === 0 ? (
        <div className="rs-assets__empty">{busy ? 'Importing…' : batch ? 'Drop files here, or use the buttons. Several files make a batch: the graph runs once per file.' : 'Drop files here, or use the buttons. Add as many as you like.'}</div>
      ) : (
        <>
          <div className="rs-assets__grid">
            {ids.map((id, i) => (
              <div
                key={`${id}:${i}`}
                className="rs-assets__cell"
                draggable
                onDragStart={() => (dragFrom.current = i)}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => { e.stopPropagation(); if (dragFrom.current !== null) move(dragFrom.current, i); dragFrom.current = null; }}
              >
                <Thumb asset={byId.get(id)} size={64} />
                <span className="rs-assets__idx rs-num">{i + 1}</span>
                <button className="rs-assets__x" title="Remove" onClick={() => onChange(ids.filter((_, j) => j !== i))}><Icon name="close" size={12} /></button>
              </div>
            ))}
          </div>
          <div className="rs-assets__count rs-caps">{ids.length} file{ids.length > 1 ? 's' : ''}{batch && ids.length > 1 ? ' · batch' : ''} · drag to reorder</div>
        </>
      )}
      {libOpen && (
        <Popover anchor={libBtn.current} onClose={() => setLibOpen(false)} width={260}>
          <div className="rs-assets__lib">
            {candidates.map((a) => (
              <button key={a.id} className="rs-assets__libitem" title={a.name} onClick={() => onChange([...ids, a.id])}>
                <Thumb asset={a} size={48} />
              </button>
            ))}
          </div>
        </Popover>
      )}
    </div>
  );
}

/* ------------------------------- JSON (read-only) ------------------------- */

export function JsonEditor({ value, onChange, empty = 'Empty' }: { value: unknown; onChange: (v: unknown) => void; empty?: string }) {
  const text = (() => {
    try {
      return JSON.stringify(value, null, 1) ?? '';
    } catch {
      return '';
    }
  })();
  const isEmpty = value === null || value === undefined || value === '' || (Array.isArray(value) && value.length === 0) || (typeof value === 'object' && !Array.isArray(value) && Object.keys(value as object).length === 0);
  if (isEmpty) return <div className="rs-json"><span className="rs-insp__hint rs-json__empty">{empty}</span></div>;
  const count = Array.isArray(value) ? value.length : null;
  const fields = value && typeof value === 'object' && !Array.isArray(value) ? Object.keys(value as object).length : null;
  const summary = count !== null ? `${count} item${count === 1 ? '' : 's'}` : fields !== null ? `${fields} field${fields === 1 ? '' : 's'}` : 'Value';
  return (
    <div className="rs-json">
      <div className="rs-json__row">
        <span className="rs-num">{summary}</span>
        {count !== null && <button className="rs-btn rs-btn--ghost rs-btn--danger" onClick={() => onChange([])}>Clear</button>}
      </div>
      <details className="rs-json__details">
        <summary>Show data</summary>
        <pre className="rs-json__pre rs-mono">{text.length > 700 ? text.slice(0, 700) + '\n…' : text}</pre>
      </details>
    </div>
  );
}

/* ------------------------------- Code editor ------------------------------ */

interface CodeEditorProps {
  value: string;
  onChange: (v: string) => void;
  examples?: readonly { label: string; code: string }[];
  /** The word on the examples menu ("Examples" when absent). */
  examplesLabel?: string;
  /** Tap chips that insert a piece of text at the cursor. */
  chips?: readonly string[];
  help?: string;
  defaultValue?: string;
  problem?: (text: string, wired?: ReadonlySet<string>) => string | null;
  /** Input sockets that have a wire (some problems depend on it). */
  wired?: ReadonlySet<string>;
  /** Name of the full-screen editor on a phone. */
  title?: string;
}

/**
 * Plain monospace editor for `kind: 'code'` string params (WGSL in the Custom Shader node, the lines of Point / Image Expression). Edits stay in a
 * local draft and are applied on blur or Ctrl/Cmd+Enter, so a half-typed shader never recompiles on every key. Tab inserts two spaces
 * (Escape then Tab leaves the field for keyboard users). The Examples menu replaces the code and applies at once, as one undo step.
 * Chips (when the setting has them) insert words at the cursor and apply at once. On a phone the inspector shows the text with an
 * "Edit lines" button and the editor opens full screen with a Done button (docs/UI_RULES.md section 3).
 */
export function CodeEditor({ value, onChange, examples, examplesLabel = 'Examples', chips, help, defaultValue, problem, wired, title = 'Edit lines' }: CodeEditorProps) {
  const [draft, setDraft] = useState(value);
  const [open, setOpen] = useState(false);
  const applied = useRef(value);
  const area = useRef<HTMLTextAreaElement>(null);
  const escaped = useRef(false);
  const phone = useIsPhone();
  // Follow outside changes (undo, loading a project, another editor) but never overwrite what is being typed.
  if (value !== applied.current) {
    applied.current = value;
    if (draft !== value) setDraft(value);
  }
  const apply = (text: string) => {
    if (text === applied.current) return;
    applied.current = text;
    onChange(text);
  };
  const dirty = draft !== applied.current;
  const lines = draft.split('\n').length;
  const msg = problem?.(applied.current, wired) ?? null;

  const insert = (piece: string) => {
    const el = area.current;
    const s = el ? el.selectionStart : draft.length;
    const e = el ? el.selectionEnd : draft.length;
    const next = draft.slice(0, s) + piece + draft.slice(e);
    setDraft(next);
    apply(next);
    requestAnimationFrame(() => {
      if (!el) return;
      el.focus({ preventScroll: true });
      el.selectionStart = el.selectionEnd = s + piece.length;
    });
  };

  const bar = (
    <div className="rs-code__bar">
      {examples && examples.length > 0 && (
        <select
          className="rs-input rs-code__examples"
          value=""
          aria-label={examplesLabel}
          title={`Replace the lines with one of the ${examplesLabel.toLowerCase()}`}
          onChange={(e) => {
            const ex = examples[Number(e.target.value)];
            if (ex) { setDraft(ex.code); apply(ex.code); }
          }}
        >
          <option value="">{examplesLabel}…</option>
          {examples.map((ex, i) => <option key={ex.label} value={i}>{ex.label}</option>)}
        </select>
      )}
      {defaultValue !== undefined && (
        <button className="rs-btn rs-btn--ghost" title="Restore the starting lines" onClick={() => { setDraft(defaultValue); apply(defaultValue); }}>Reset</button>
      )}
      <span className="rs-code__state rs-caps">{dirty ? 'Ctrl+Enter to apply' : `${lines} line${lines === 1 ? '' : 's'}`}</span>
    </div>
  );

  const textarea = (rows: number) => (
    <textarea
      ref={area}
      className="rs-code__area rs-mono"
      data-nodrag
      value={draft}
      rows={rows}
      spellCheck={false}
      autoCapitalize="off"
      autoCorrect="off"
      wrap="off"
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => apply(draft)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
          e.preventDefault();
          apply(draft);
          return;
        }
        if (e.key === 'Escape') { escaped.current = true; return; }
        if (e.key === 'Tab' && !e.shiftKey && !escaped.current) {
          e.preventDefault();
          const el = e.currentTarget;
          const { selectionStart: s, selectionEnd: en } = el;
          const next = draft.slice(0, s) + '  ' + draft.slice(en);
          setDraft(next);
          requestAnimationFrame(() => { el.selectionStart = el.selectionEnd = s + 2; });
          return;
        }
        escaped.current = false;
      }}
    />
  );

  const chipRow = chips && chips.length > 0 && (
    <div className="rs-code__chips" role="group" aria-label="Tap to add">
      {chips.map((c) => (
        // pointer-down is cancelled so the text box keeps its cursor (and the phone keyboard stays up)
        <button key={c} type="button" className="rs-code__chip rs-mono" onPointerDown={(e) => e.preventDefault()} onClick={() => insert(c)} title={`Add ${c.trim()}`}>{c.trim() === '' ? 'space' : c.trim()}</button>
      ))}
    </div>
  );

  const problemEl = msg ? <div className="rs-code__problem" role="status">{msg}</div> : null;
  const helpEl = help && (
    <details className="rs-code__help">
      <summary className="rs-caps">What can I use?</summary>
      <pre className="rs-mono">{help}</pre>
    </details>
  );

  if (phone) {
    return (
      <div className="rs-code rs-code--phone">
        <pre className="rs-code__peek rs-mono">{draft.length > 400 ? draft.slice(0, 400) + '\n…' : draft}</pre>
        {problemEl}
        <button className="rs-btn rs-btn--primary rs-code__open" onClick={() => setOpen(true)}>Edit lines</button>
        {open && (
          <CodeFullScreen title={title} onDone={() => { apply(draft); setOpen(false); }}>
            {bar}
            {textarea(8)}
            {problemEl}
            {chipRow}
            {helpEl}
          </CodeFullScreen>
        )}
      </div>
    );
  }

  return (
    <div className="rs-code">
      {bar}
      {textarea(Math.min(24, Math.max(chips?.length ? 6 : 10, lines + 1)))}
      {problemEl}
      {chipRow}
      {helpEl}
    </div>
  );
}

/** The full-screen shell of a code editor on a phone: a title, a clear Done, then the editor. It sits on the visible part of the screen (above the keyboard). */
function CodeFullScreen({ title, onDone, children }: { title: string; onDone: () => void; children: ReactNode }) {
  useOverlay(onDone, true);
  return createPortal(
    <div className="rs-codefull" role="dialog" aria-modal="true" aria-label={title} data-sheet>
      <header className="rs-codefull__head">
        <span className="rs-codefull__title">{title}</span>
        <button className="rs-btn rs-btn--primary rs-codefull__done" onClick={onDone}>Done</button>
      </header>
      <div className="rs-codefull__body">{children}</div>
    </div>,
    document.body,
  );
}
