import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useOwnerDoc, useOwnerWin } from '../lib/ownerDoc';
import { createPortal } from 'react-dom';
import { useOverlay } from '../lib/overlay';
import { Icon, type IconName } from './Icon';
import { useViewport } from '../responsive/viewport';
import { menuKey, placeMenu, placeSubmenu } from '../menus/menuModel';
import '../menus/menus.css';

export interface MenuItem {
  label?: string;
  onClick?: () => void;
  shortcut?: string;
  disabled?: boolean;
  /** Why the item is greyed out, in plain words. Shown under the label so nobody wonders. */
  reason?: string;
  /** What the item does, in plain words, always shown under the label. */
  hint?: string;
  sep?: boolean;
  head?: string;
  icon?: IconName;
  /** A tick before the label: the item is a switch and this is its state. */
  checked?: boolean;
  /** A group of items that opens beside this one (on a phone: listed under this one, indented). */
  items?: MenuItem[];
  /** On a phone the group opens as a second page of the sheet (with a back button) instead of being listed inline. Desktop: still a submenu. */
  page?: boolean;
  /** False: left out of the macOS system menu (desktopMenu.ts): the system has its own, or the row changes all the time. */
  systemMenu?: boolean;
}

/** On a phone or tablet the menu is a bottom sheet with finger-sized rows. */
function flattenForSheet(items: MenuItem[]): MenuItem[] {
  const out: MenuItem[] = [];
  for (const it of items) {
    if (it.items && !it.sep && !it.head && it.page) out.push(it);
    else if (it.items && !it.sep && !it.head) out.push({ sep: true }, { head: it.label ?? '' }, ...flattenForSheet(it.items), { sep: true });
    else out.push(it);
  }
  // no doubled or edge separators
  return out.filter((it, i, a) => !(it.sep && (i === 0 || i === a.length - 1 || a[i - 1]!.sep)));
}

export function MenuPopup({ x, y, items, onClose, title, sub = false, closeAll, xLeft }: { x: number; y: number; xLeft?: number; items: MenuItem[]; onClose: () => void; title?: string; sub?: boolean; closeAll?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const [active, setActive] = useState(-1);
  const [open, setOpen] = useState<{ index: number; x: number; y: number; left: number } | null>(null);
  /** Phone sheet: the group page that is open (null = the first page). */
  const [page, setPage] = useState<MenuItem | null>(null);
  const doc = useOwnerDoc();
  const win = useOwnerWin();
  const vp = useViewport();
  const sheet = !sub && (vp.cls !== 'desktop' || (vp.coarse && vp.noHover));
  const rows = useMemo(() => (sheet ? (page?.items ? flattenForSheet(page.items) : flattenForSheet(items)) : items), [items, sheet, page]);
  const hasSub = (i: number) => !!rows[i]?.items?.length;
  useLayoutEffect(() => {
    if (sheet) return;
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos(sub ? placeSubmenu({ left: xLeft ?? x, right: x + 2, top: y + 4 }, { w: r.width, h: r.height }, { w: win.innerWidth, h: win.innerHeight }) : placeMenu({ x, y }, { w: r.width, h: r.height }, { w: win.innerWidth, h: win.innerHeight }));
  }, [x, y, xLeft, win, sheet, sub, rows]);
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
    if (!r) return;
    if (sheet) {
      setPage(rows[i] ?? null);
      setActive(-1);
      return;
    }
    setOpen({ index: i, x: r.right - 2, y: r.top - 4, left: r.left });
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
    else if (sheet && page) {
      setPage(null);
      setActive(-1);
    } else onClose();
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
          // a sheet opens a group by a tap only: a finger lifting on a row also "enters" it
          if (it.items?.length && !it.disabled && !sheet) openSub(i, e.currentTarget);
          else setOpen(null);
        }}
        onClick={(e) => {
          if (it.items?.length && !it.disabled) {
            if (!sheet || pressedHere.current) openSub(i, e.currentTarget);
          } else run(it);
        }}
      >
        <span className="rs-menu__ico">{it.checked ? <Icon name="check" size={16} /> : it.icon && <Icon name={it.icon} size={16} />}</span>
        <span className="rs-menu__lbl">
          {it.label}
          {(it.disabled && it.reason) || it.hint ? <span className={`rs-menu__reason${it.hint ? ' rs-menu__hint' : ''}`}>{(it.disabled && it.reason) || it.hint}</span> : null}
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
      xLeft={open.left}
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
          <button type="button" className="rs-menu__close" aria-label="Close menu" onClick={onClose}>
            <Icon name="close" size={16} />
          </button>
          {page ? (
            <button className="rs-menu__back" onClick={() => { setPage(null); setActive(-1); }}>
              <Icon name="chevronLeft" size={16} /> <span>{page.label}</span>
            </button>
          ) : (
            title && <div className="rs-menu__title">{title}</div>
          )}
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
