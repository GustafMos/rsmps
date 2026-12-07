import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useOwnerDoc, useOwnerWin } from '../lib/ownerDoc';
import { createPortal } from 'react-dom';
import { useOverlay } from '../lib/overlay';
import { Icon, type IconName } from './Icon';
import { useViewport } from '../responsive/viewport';
import { menuKey, placeMenu } from '../menus/menuModel';
import '../menus/menus.css';

export interface MenuItem {
  label?: string;
  onClick?: () => void;
  shortcut?: string;
  disabled?: boolean;
  /** Why the item is greyed out, in plain words. Shown under the label so nobody wonders. */
  reason?: string;
  sep?: boolean;
  head?: string;
  icon?: IconName;
  /** A tick before the label: the item is a switch and this is its state. */
  checked?: boolean;
  /** A group of items that opens beside this one (on a phone: listed under this one, indented). */
  items?: MenuItem[];
}

/** On a phone or tablet the menu is a bottom sheet with finger-sized rows. */
function flattenForSheet(items: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const it of items) {
    if (it.items && !it.sep && !it.head) out.push({ sep: true }, { head: it.label ?? '' }, ...flattenForSheet(it.items), { sep: true });
    else out.push(it);
  }
  // no doubled or edge separators
  return out.filter((it, i, a) => !(it.sep && (i === 0 || i === a.length - 1 || a[i - 1]!.sep)));
}

export function MenuPopup({ x, y, items, onClose, title, sub = false, closeAll }: { x: number; y: number; items: MenuItem[]; onClose: () => void; title?: string; sub?: boolean; closeAll?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState<{ index: number; x: number; y: number } | null>(null);
  const doc = useOwnerDoc();
  const win = useOwnerWin();
  const vp = useViewport();
  const sheet = !sub && (vp.cls !== 'desktop' || (vp.coarse && vp.noHover));
  const rows = useMemo(() => (sheet ? flattenForSheet(items) : items), [items, sheet]);
  const hasSub = (i: number) => !!rows[i]?.items?.length;
  useLayoutEffect(() => {
    if (sheet) return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos(sub ? { x, y: Math.max(8, Math.min(y, win.innerHeight - r.height - 8)) } : placeMenu({ x, y }, { w: r.width, h: r.height }, { w: win.innerWidth, h: win.innerHeight }));
  }, [x, y, win, sheet, sub, rows]);
  useEffect(() => {
    if (sub) return;
    const down = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || (t as Element).closest?.('.rs-menu')) return;
      onClose();
    };
    win.addEventListener('pointerdown', down, true);
    return () => win.removeEventListener('pointerdown', down, true);
  }, [onClose, win, sub]);
  useOverlay(sub ? undefined : onClose);
  useEffect(() => {
    ref.current?.focus({ preventScroll: true });
  }, []);
  // A choice needs a press that began on the menu: the finger of a long press lifting over a row (the press began on the graph) is not one
  const pressedHere = useRef(false);
  const run = (it: MenuItem, viaKey = false) => {
    if (it.disabled || it.sep || it.head || it.items) return;
    if (!viaKey && !pressedHere.current) return;
    (closeAll ?? onClose)();
    it.onClick?.();
  };
  const openSub = (i: number, el?: HTMLElement | null) => {
    const r = (el ?? ref.current?.querySelector<HTMLElement>(`[data-mi="${i}"]`))?.getBoundingClientRect();
    if (r) setOpen({ index: i, x: r.right - 2, y: r.top - 4 });
  };
  const onKeyDown = (e: React.KeyboardEvent) => {
    const a = menuKey(e.key, rows, active, hasSub, sub);
    if (a.kind === 'none') return;
    e.preventDefault();
    e.stopPropagation();
    if (a.kind === 'move') setActive(a.to);
    else if (a.kind === 'run') run(rows[a.index]!, true);
    else if (a.kind === 'open') openSub(a.index);
    else if (a.kind === 'close-sub') onClose();
    else onClose();
    if (a.kind === 'move') ref.current?.querySelector(`[data-mi="${a.to}"]`)?.scrollIntoView({ block: 'nearest' });
  };
  const body = rows.map((it, i) =>
    it.sep ? (
      <div key={i} className="rs-menu__sep" role="separator" />
    ) : it.head ? (
      <div key={i} className="rs-menu__head rs-caps" role="presentation">
        {it.head}
      </div>
    ) : (
      <button
        key={i}
        data-mi={i}
        tabIndex={-1}
        className={`rs-menu__item${active === i ? ' is-active' : ''}${it.disabled ? ' is-disabled' : ''}`}
        role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
        aria-checked={it.checked}
        aria-disabled={it.disabled || undefined}
        aria-haspopup={it.items ? 'menu' : undefined}
        title={it.disabled ? it.reason : undefined}
        onPointerDown={() => { pressedHere.current = true; }}
        onMouseEnter={(e) => {
          setActive(i);
          if (it.items?.length && !it.disabled) openSub(i, e.currentTarget);
          else setOpen(null);
        }}
        onClick={(e) => {
          if (it.items?.length && !it.disabled) openSub(i, e.currentTarget);
          else run(it);
        }}
      >
        <span className="rs-menu__ico">{it.checked ? <Icon name="check" size={16} /> : it.icon && <Icon name={it.icon} size={16} />}</span>
        <span className="rs-menu__lbl">
          {it.label}
          {it.disabled && it.reason && <span className="rs-menu__reason">{it.reason}</span>}
        </span>
        {it.shortcut && !sheet && <span className="rs-kbd">{it.shortcut}</span>}
        {it.items && <Icon name="chevRight" size={14} />}
      </button>
    ),
  );
  const sub0 = open ? rows[open.index]?.items : undefined;
  const subMenu = open && sub0 && (
    <MenuPopup
      x={open.x}
      y={open.y}
      items={sub0}
      sub
      closeAll={closeAll ?? onClose}
      onClose={() => {
        setOpen(null);
        ref.current?.focus({ preventScroll: true });
      }}
    />
  );
  if (sheet) {
    return createPortal(
      <div className="rs-menu__scrim" onPointerDown={(e) => e.target === e.currentTarget && onClose()} onContextMenu={(e) => e.preventDefault()}>
        <div ref={ref} className="rs-menu rs-menu--sheet" role="menu" aria-label={title ?? 'Menu'} tabIndex={-1} onKeyDown={onKeyDown}>
          <span className="rs-menu__grab" aria-hidden="true" />
          {title && <div className="rs-menu__title">{title}</div>}
          {body}
        </div>
      </div>,
      doc.body,
    );
  }
  return createPortal(
    <>
      <div
        ref={ref}
        className="rs-menu"
        style={{ left: pos?.x ?? x, top: pos?.y ?? y, visibility: pos ? 'visible' : 'hidden' }}
        role="menu"
        aria-label={title ?? 'Menu'}
        tabIndex={-1}
        onKeyDown={onKeyDown}
        onContextMenu={(e) => e.preventDefault()}
      >
        {body}
      </div>
      {subMenu}
    </>,
    doc.body,
  );
}

/** A button that opens a menu below it. */
export function MenuButton({ children, items, className, title, ariaLabel }: { children: ReactNode; items: MenuItem[]; className?: string; title?: string; ariaLabel?: string }) {
  const [open, setOpen] = useState<{ x: number; y: number } | null>(null);
  return (
    <>
      <button
        className={className ?? 'rs-btn rs-btn--ghost'}
        title={title}
        aria-label={ariaLabel}
        aria-haspopup="menu"
        onClick={(e) => {
          const r = e.currentTarget.getBoundingClientRect();
          setOpen(open ? null : { x: r.left, y: r.bottom + 2 });
        }}
      >
        {children}
      </button>
      {open && <MenuPopup x={open.x} y={open.y} items={items} onClose={() => setOpen(null)} />}
    </>
  );
}
