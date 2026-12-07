import { useRef, useState } from 'react';
import type { AssetsParam } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { ACCEPT_ATTR, Thumb, fileMatches } from '../components/Thumb';
import { Popover } from '../components/fields';
import { ColorPopover } from '../components/ColorPicker';
import { hexOf, rgbOf } from '../lib/drag';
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

/** A stop is [r, g, b] (full opacity) or [r, g, b, opacity, pictureFlag]. Keep it short when nothing extra is set, so old files stay as they were. */
type Stop = number[];
const stopAlpha = (c: Stop): number => c[3] ?? 1;
const withExtras = (rgb: readonly number[], alpha: number, picture: boolean): Stop => (picture ? [rgb[0], rgb[1], rgb[2], alpha, 1] : alpha < 1 ? [rgb[0], rgb[1], rgb[2], alpha] : [rgb[0], rgb[1], rgb[2]]);
const cssOf = (c: Stop) => `rgba(${Math.round(c[0] * 255)},${Math.round(c[1] * 255)},${Math.round(c[2] * 255)},${stopAlpha(c)})`;
/** Colour over a checkerboard so a see-through stop reads as see-through. */
const swatchBg = (c: Stop) => (stopAlpha(c) < 1 ? `linear-gradient(${cssOf(c)},${cssOf(c)}), repeating-conic-gradient(#888 0 25%, #ccc 0 50%) 0 0 / 8px 8px` : hexOf(c));

export function PaletteEditor({ value, onChange, onStudio, stopPictures = 0 }: { value: Stop[]; onChange: (v: Stop[]) => void; onStudio?: () => void; stopPictures?: number }) {
  const editBtn = useRef<HTMLButtonElement>(null);
  const [picking, setPicking] = useState(false);
  const colors = Array.isArray(value) ? value : [];
  const [sel, setSel] = useState(0);
  const [paste, setPaste] = useState('');
  const [steps, setSteps] = useState(8);
  const dragFrom = useRef<number | null>(null);
  const cur = colors[Math.min(sel, colors.length - 1)];
  const idx = Math.min(sel, colors.length - 1);

  const update = (i: number, c: Stop) => onChange(colors.map((x, j) => (j === i ? withExtras(c, c[3] ?? stopAlpha(x), x[4] === 1) : x)));
  const togglePicture = (i: number) => onChange(colors.map((x, j) => (j === i ? withExtras(x, stopAlpha(x), x[4] !== 1) : x)));
  const move = (from: number, to: number) => {
    if (from === to || from < 0 || to < 0 || to >= colors.length) return;
    const next = [...colors];
    const [c] = next.splice(from, 1);
    next.splice(to, 0, c);
    onChange(next);
    setSel(to);
  };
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
      <div className="rs-pal__grid">
        {colors.map((c, i) => (
          <div key={i} className="rs-pal__cell">
            <button
              className={`rs-pal__sw${i === idx ? ' is-sel' : ''}`}
              style={{ background: swatchBg(c) }}
              title={`${hexOf(c).toUpperCase()}${stopAlpha(c) < 1 ? ` · ${Math.round(stopAlpha(c) * 100)}% opacity` : ''}${c[4] === 1 ? ` · picture stop ${i + 1}` : ''}`}
              draggable
              onDragStart={() => (dragFrom.current = i)}
              onDragOver={(e) => e.preventDefault()}
              onDrop={() => dragFrom.current !== null && move(dragFrom.current, i)}
              onClick={() => setSel(i)}
            />
            {stopPictures > 0 && (
              <button
                className={`rs-pal__pic${c[4] === 1 ? ' is-on' : ''}`}
                disabled={i >= stopPictures && c[4] !== 1}
                title={i >= stopPictures && c[4] !== 1 ? `Only the first ${stopPictures} stops can be pictures` : c[4] === 1 ? `Stop ${i + 1} is a picture: wire one into "Stop ${i + 1} picture" on the node. Tap to go back to a plain color.` : `Make stop ${i + 1} a picture (adds a "Stop ${i + 1} picture" socket on the node)`}
                aria-label={c[4] === 1 ? `Stop ${i + 1} is a picture` : `Make stop ${i + 1} a picture`}
                onClick={() => togglePicture(i)}
              >
                {c[4] === 1 ? <Icon name="image" size={10} /> : <Icon name="plus" size={10} />}
              </button>
            )}
          </div>
        ))}
        <button className="rs-pal__sw rs-pal__add" title="Add color" onClick={() => { onChange([...colors, cur ? [...cur] : [0.5, 0.5, 0.5]]); setSel(colors.length); }}>
          <Icon name="plus" size={14} />
        </button>
      </div>
      {stopPictures > 0 && colors.some((c) => c[4] === 1) && (
        <div className="rs-pal__note">
          {colors.flatMap((c, i) => (c[4] === 1 ? [i + 1] : [])).map((n) => (n > stopPictures ? `Stop ${n} cannot be a picture (the first ${stopPictures} only).` : `Stop ${n} is a picture: wire one into "Stop ${n} picture" on the node. Until then it uses its color.`)).join(' ')}
        </div>
      )}
      {cur && (
        <div className="rs-pal__edit">
          <button ref={editBtn} className="rs-pal__cur" style={{ background: swatchBg(cur) }} title="Edit this color and its opacity" aria-label="Edit color" onClick={() => setPicking((p) => !p)} />
          {picking && <ColorPopover anchor={editBtn.current} extra={colors as RGB[]} value={[cur[0], cur[1], cur[2], stopAlpha(cur)]} onChange={(v) => update(idx, [v[0], v[1], v[2], v[3]])} onClose={() => setPicking(false)} />}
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
          <button className="rs-btn rs-btn--icon rs-btn--ghost rs-btn--danger" title="Remove color" onClick={() => { onChange(colors.filter((_, j) => j !== idx)); setSel(Math.max(0, idx - 1)); }}><Icon name="trash" /></button>
        </div>
      )}
      <div className="rs-pal__tools">
        <NumberField label="Steps" value={steps} min={2} max={64} integer defaultValue={8} onChange={setSteps} />
        <div className="rs-pal__btns">
          <button className="rs-btn" onClick={gradient} disabled={colors.length < 2} title="Fill with a gradient between the first and last color">Gradient</button>
          <button className="rs-btn" onClick={greys} title="Grayscale ramp">Grays</button>
          <button className="rs-btn" onClick={harmony} title="Random harmonious ramp">Random</button>
          <button className="rs-btn" onClick={() => onChange([...colors].sort((a, b) => lum(a) - lum(b)))} title="Sort dark to light">Sort</button>
          <button className="rs-btn" onClick={() => onChange([...colors].reverse())} title="Reverse order">Reverse</button>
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
          <button className="rs-btn" onClick={() => { const l = parseHexList(paste); if (l.length) { onChange([...colors, ...l]); setPaste(''); } }}>Append</button>
        </div>
      )}
      <div className="rs-pal__count rs-caps">{colors.length} colors</div>
      {onStudio && <button className="rs-btn rs-btn--primary" onClick={onStudio}>Edit in Palette Studio</button>}
    </div>
  );
}

/* ------------------------------ Assets editor ----------------------------- */

export function AssetsEditor({ value, accept, onChange }: { value: string[]; accept: AssetsParam['accept']; onChange: (v: string[]) => void }) {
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
        <div className="rs-assets__empty">{busy ? 'Importing…' : 'Drop files here, or use the buttons. Several files make a batch: the graph runs once per file.'}</div>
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
          <div className="rs-assets__count rs-caps">{ids.length} file{ids.length > 1 ? 's' : ''}{ids.length > 1 ? ' · batch' : ''} · drag to reorder</div>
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

/**
 * Plain monospace editor for `kind: 'code'` string params (WGSL in the Custom Shader node). Edits stay in a local draft and are
 * applied on blur or Ctrl/Cmd+Enter, so a half-typed shader never recompiles on every key. Tab inserts two spaces
 * (Escape then Tab leaves the field for keyboard users). The Examples menu replaces the code and applies at once.
 */
export function CodeEditor({ value, onChange, examples, help, defaultValue }: { value: string; onChange: (v: string) => void; examples?: readonly { label: string; code: string }[]; help?: string; defaultValue?: string }) {
  const [draft, setDraft] = useState(value);
  const applied = useRef(value);
  const area = useRef<HTMLTextAreaElement>(null);
  const escaped = useRef(false);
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

  return (
    <div className="rs-code">
      <div className="rs-code__bar">
        {examples && examples.length > 0 && (
          <select
            className="rs-input rs-code__examples"
            value=""
            aria-label="Examples"
            title="Replace the code with an example"
            onChange={(e) => {
              const ex = examples[Number(e.target.value)];
              if (ex) { setDraft(ex.code); apply(ex.code); }
            }}
          >
            <option value="">Examples…</option>
            {examples.map((ex, i) => <option key={ex.label} value={i}>{ex.label}</option>)}
          </select>
        )}
        {defaultValue !== undefined && (
          <button className="rs-btn rs-btn--ghost" title="Restore the default code" onClick={() => { setDraft(defaultValue); apply(defaultValue); }}>Reset</button>
        )}
        <span className="rs-code__state rs-caps">{dirty ? 'Ctrl+Enter to apply' : `${lines} line${lines === 1 ? '' : 's'}`}</span>
      </div>
      <textarea
        ref={area}
        className="rs-code__area rs-mono"
        data-nodrag
        value={draft}
        rows={Math.min(24, Math.max(10, lines + 1))}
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
      {help && (
        <details className="rs-code__help">
          <summary className="rs-caps">What can I use?</summary>
          <pre className="rs-mono">{help}</pre>
        </details>
      )}
    </div>
  );
}
