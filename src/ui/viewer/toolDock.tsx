import { createContext, useContext, useEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { createPortal } from 'react-dom';

/**
 * The bar under the picture on a phone. Tool rows (Move / Rotate / Scale, Orbit view, the "?" help) are drawn into it instead of over
 * the picture (docs/UI_RULES.md section 3); on desktop there is no dock and they stay at the top of the picture.
 */
const DockContext = createContext<HTMLElement | null>(null);
export const ToolDockProvider = DockContext.Provider;

/** true while the app is in the phone layout (`<html data-vp="phone">`, kept by responsive/viewport.ts) */
export function useIsPhone(): boolean {
  const read = () => typeof document !== 'undefined' && document.documentElement.dataset.vp === 'phone';
  const [phone, setPhone] = useState(read);
  useEffect(() => {
    const mo = new MutationObserver(() => setPhone(read()));
    mo.observe(document.documentElement, { attributes: true, attributeFilter: ['data-vp'] });
    setPhone(read());
    return () => mo.disconnect();
  }, []);
  return phone;
}

/** The dock element when tool rows belong there (phone), else null */
export function useToolDock(): HTMLElement | null {
  const dock = useContext(DockContext);
  const phone = useIsPhone();
  return phone ? dock : null;
}

/** The dock element itself on every layout, for an editor that also docks in a small desktop viewer (3D Modeler) */
export const useDockElement = (): HTMLElement | null => useContext(DockContext);

/** Draws `children` in the dock on a phone, in place everywhere else */
export function InDock({ children }: { children: ReactNode }) {
  const dock = useToolDock();
  return dock ? createPortal(children, dock) : <>{children}</>;
}

/** A "?" button that shows `text` once as a small popover; tap again or anywhere else to close it */
export function HelpButton({ text, label = 'How to use these handles' }: { text: string; label?: string }) {
  const [open, setOpen] = useState(false);
  const [at, setAt] = useState<CSSProperties>({});
  const btn = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const t = window.setTimeout(() => setOpen(false), 9000);
    return () => window.clearTimeout(t);
  }, [open]);
  return (
    <span className="rs-giz__help" data-nodrag>
      <button ref={btn} className={`rs-btn rs-btn--ghost rs-giz__helpbtn${open ? ' is-on' : ''}`} aria-label={label} aria-expanded={open} title={label} onClick={() => {
        const r = btn.current?.getBoundingClientRect();
        if (r) {
          // above the button when it sits low on the screen (the bar under the picture), else below it
          const low = r.top > window.innerHeight / 2;
          setAt({ left: Math.max(8, Math.min(r.left, window.innerWidth - 308)), ...(low ? { bottom: window.innerHeight - r.top + 6 } : { top: r.bottom + 6 }) });
        }
        setOpen((o) => !o);
      }}>?</button>
      {open && <span className="rs-giz__pop rs-viewer__chip" style={at} role="status" onClick={() => setOpen(false)}>{text}</span>}
    </span>
  );
}
