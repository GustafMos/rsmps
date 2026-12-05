import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { useOwnerDoc, useOwnerWin } from '../lib/ownerDoc';
import { createPortal } from 'react-dom';
import { useOverlay } from '../lib/overlay';
import { Icon, type IconName } from './Icon';
import '../menus/menus.css';

export interface MenuItem {
  label?: string;
  onClick?: () => void;
  shortcut?: string;
  disabled?: boolean;
  sep?: boolean;
  head?: string;
  icon?: IconName;
  /** A tick before the label: the item is a switch and this is its state. */
  checked?: boolean;
}

export function MenuPopup({ x, y, items, onClose }: { x: number; y: number; items: MenuItem[]; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x, y });
  const doc = useOwnerDoc();
  const win = useOwnerWin();
  useLayoutEffect(() => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setPos({ x: Math.max(8, Math.min(x, win.innerWidth - r.width - 8)), y: Math.max(8, Math.min(y, win.innerHeight - r.height - 8)) });
  }, [x, y, win]);
  useEffect(() => {
    const down = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    win.addEventListener('pointerdown', down, true);
    return () => win.removeEventListener('pointerdown', down, true);
  }, [onClose, win]);
  useOverlay(onClose);
  return createPortal(
    <div ref={ref} className="rs-menu" style={{ left: pos.x, top: pos.y }} role="menu">
      {items.map((it, i) =>
        it.sep ? (
          <div key={i} className="rs-menu__sep" />
        ) : it.head ? (
          <div key={i} className="rs-menu__head rs-caps">
            {it.head}
          </div>
        ) : (
          <button
            key={i}
            className="rs-menu__item"
            role={it.checked === undefined ? 'menuitem' : 'menuitemcheckbox'}
            aria-checked={it.checked}
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.onClick?.();
            }}
          >
            <span className="rs-menu__ico">{it.checked ? <Icon name="check" size={16} /> : it.icon && <Icon name={it.icon} size={16} />}</span>
            <span className="rs-menu__lbl">{it.label}</span>
            {it.shortcut && <span className="rs-kbd">{it.shortcut}</span>}
          </button>
        ),
      )}
    </div>,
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
