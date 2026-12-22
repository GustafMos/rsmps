import { useEffect, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/Icon';
import { describeItem, type MediaItem, type TypeGroup } from '../lib/mediaFilter';
import { useApp } from '../store/context';
import { importFilesInto } from '../sidebar/pickImport';
import { MediaThumb } from '../sidebar/MediaThumb';
import { useMediaItems } from '../sidebar/useMediaData';

/** Which items of the library a timeline can take. */
export const SOUND_GROUPS: readonly TypeGroup[] = ['audio'];
export const PICTURE_GROUPS: readonly TypeGroup[] = ['video', 'image', 'sequence'];

/**
 * "Add sound" / "Add clip": the project's own media of the right kind as a list (44 px rows), plus "Import from device...".
 * On a phone (`anchor` missing) it fills the editor sheet as a second page; on desktop it is a small popover above / below the button.
 * Tapping a row calls `onPick` and closes. It only chooses: the caller adds the clip with the same store action as drag and drop.
 */
export function AddPicker({ title, groups, accept, emptyText, anchor, extra, onPick, onClose }: {
  title: string;
  groups: readonly TypeGroup[];
  accept: string;
  emptyText: string;
  anchor?: DOMRect | null;
  /** One more way in, as the last row. */
  extra?: { label: string; onClick: () => void };
  onPick: (item: MediaItem) => void;
  onClose: () => void;
}) {
  const app = useApp();
  const all = useMediaItems();
  const items = useMemo(() => all.filter((a) => groups.includes(a.group) && (a.kind !== 'midi')), [all, groups]);
  const file = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); onClose(); } };
    const down = (e: PointerEvent) => { if (anchor && box.current && !box.current.contains(e.target as Node)) onClose(); };
    document.addEventListener('keydown', key, true);
    document.addEventListener('pointerdown', down, true);
    return () => { document.removeEventListener('keydown', key, true); document.removeEventListener('pointerdown', down, true); };
  }, [anchor, onClose]);

  const body = (
    <div ref={box} className={`rs-addpick${anchor ? ' is-pop' : ' is-page'}`} role="dialog" aria-label={title} style={anchor ? popStyle(anchor) : undefined} onPointerDown={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <div className="rs-addpick__head">
        <span className="rs-addpick__title">{title}</span>
        <button className="rs-btn rs-btn--icon rs-btn--ghost rs-addpick__close" onClick={onClose} aria-label="Close"><Icon name="close" size={anchor ? 12 : 16} /></button>
      </div>
      <div className="rs-addpick__list">
        {items.length === 0 && <div className="rs-addpick__empty">{emptyText}</div>}
        {items.map((a) => (
          <button key={a.id} className="rs-addpick__row" onClick={() => onPick(a)}>
            <MediaThumb item={a} size={32} />
            <span className="rs-addpick__name">{a.name}</span>
            <span className="rs-addpick__meta rs-num">{describeItem(a)}</span>
          </button>
        ))}
        <button className="rs-addpick__row rs-addpick__import" onClick={() => file.current?.click()}>
          <span className="rs-addpick__plus"><Icon name="plus" size={16} /></span>
          <span className="rs-addpick__name">Import from device...</span>
        </button>
        {extra && (
          <button className="rs-addpick__row rs-addpick__import" onClick={extra.onClick}>
            <span className="rs-addpick__plus"><Icon name="open" size={16} /></span>
            <span className="rs-addpick__name">{extra.label}</span>
          </button>
        )}
      </div>
      <input ref={file} type="file" multiple accept={accept} hidden onChange={(e) => {
        const files = Array.from(e.target.files ?? []);
        e.target.value = '';
        void importFilesInto(app, files);
      }} />
    </div>
  );
  return anchor ? createPortal(body, document.body) : body;
}

/** Above the button when it sits in the lower half of the window (the strip is at the bottom), else below; always inside the window. */
function popStyle(a: DOMRect): React.CSSProperties {
  const w = 300;
  const left = Math.max(8, Math.min(window.innerWidth - w - 8, a.right - w));
  const up = a.top > window.innerHeight / 2;
  return up
    ? { left, width: w, bottom: window.innerHeight - a.top + 4, maxHeight: Math.max(160, a.top - 16) }
    : { left, width: w, top: a.bottom + 4, maxHeight: Math.max(160, window.innerHeight - a.bottom - 16) };
}
