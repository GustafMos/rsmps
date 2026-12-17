import { useEffect, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../components/Icon';
import { isTypingTarget } from '../lib/drag';
import { OwnerDocContext } from '../lib/ownerDoc';
import { watchMouseIn } from '../viewer/keyOp';
import { PopoutMenuHost } from '../menus/MenuHost';
import { POP_TITLES, dockBack, getPopup, getPopupInfo, isUnloading, openPopupWindow, setBounds, type PopId } from '../store/panels';

export const SHELL = (title: string) =>
  `<!doctype html><html><head><meta charset="utf-8"><title>${title}</title></head><body style="margin:0;height:100%;background:#0d0f14"><div id="rs-popout-root" style="height:100vh"></div></body></html>`;

/** The style sheets of the main page (a <style> per tag in dev, <link> in a build), as one string that changes when any does. */
function sheetsOf(doc: Document): HTMLElement[] {
  return Array.from(doc.head.querySelectorAll<HTMLElement>('style, link[rel~="stylesheet"]'));
}
const signature = (els: HTMLElement[]) => els.map((n) => (n instanceof HTMLLinkElement ? `L${n.href}|${n.media}` : `S${n.textContent}`)).join('\u0000');

/** Copy the main page's style sheets and <html> attributes (theme, touch flags) into the pop-out, and keep them in step. */
export function mirrorStyles(win: Window): () => void {
  const doc = win.document;
  let last = '';
  const syncSheets = () => {
    const src = sheetsOf(document);
    const sig = signature(src);
    if (sig === last) return;
    last = sig;
    doc.head.querySelectorAll('[data-rs-clone]').forEach((n) => n.remove());
    for (const n of src) {
      let c: HTMLElement;
      if (n instanceof HTMLLinkElement) {
        const l = doc.createElement('link');
        l.rel = 'stylesheet';
        l.href = n.href; // absolute: the pop-out is an about:blank page
        if (n.media) l.media = n.media;
        c = l;
      } else {
        c = doc.createElement('style');
        c.textContent = n.textContent;
      }
      c.setAttribute('data-rs-clone', '');
      doc.head.appendChild(c);
    }
  };
  const syncAttrs = () => {
    const from = document.documentElement;
    const to = doc.documentElement;
    for (const a of Array.from(to.attributes)) if (!from.hasAttribute(a.name)) to.removeAttribute(a.name);
    for (const a of Array.from(from.attributes)) if (to.getAttribute(a.name) !== a.value) to.setAttribute(a.name, a.value);
  };
  syncSheets();
  syncAttrs();
  let raf = 0;
  const later = () => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      syncSheets();
      syncAttrs();
    });
  };
  const mo = new MutationObserver(later);
  mo.observe(document.head, { childList: true, subtree: true, characterData: true, attributes: true });
  mo.observe(document.documentElement, { attributes: true });
  return () => {
    cancelAnimationFrame(raf);
    mo.disconnect();
  };
}

/** Undo, redo and save also work with the pop-out in front: the main window's shortcuts hear them. */
export function forwardShortcuts(win: Window): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || isTypingTarget(e.target)) return;
    if (!['z', 'y', 's'].includes(e.key.toLowerCase())) return;
    e.preventDefault();
    window.dispatchEvent(new KeyboardEvent('keydown', { key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, bubbles: true, cancelable: true }));
  };
  win.addEventListener('keydown', onKey);
  return () => win.removeEventListener('keydown', onKey);
}

const joinStops = (...f: Array<() => void>) => () => f.forEach((x) => x());

/**
 * Every key (not typed into a field) also reaches the main window's shortcuts, as the Viewer's own keys (F, 1, Z, Delete, Space to play...)
 * listen on the main window. A key the main window handled does not also act in the pop-out.
 */
export function forwardAllKeys(win: Window): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (isTypingTarget(e.target)) return;
    const copy = new KeyboardEvent(e.type, { key: e.key, code: e.code, ctrlKey: e.ctrlKey, metaKey: e.metaKey, shiftKey: e.shiftKey, altKey: e.altKey, repeat: e.repeat, bubbles: true, cancelable: true });
    window.dispatchEvent(copy);
    if (copy.defaultPrevented) e.preventDefault();
  };
  win.addEventListener('keydown', onKey);
  win.addEventListener('keyup', onKey);
  return () => {
    win.removeEventListener('keydown', onKey);
    win.removeEventListener('keyup', onKey);
  };
}

/**
 * A panel shown in a window of its own. It is the same live React tree and the same stores: the panel is rendered through a portal into
 * the new window's document, which gets copies of the page's style sheets. The window is opened by the click that asked for it
 * (`popOut` in store/panels.ts); at app start there is no click, so a blocked pop-up quietly puts the panel back.
 * Closing the window puts the panel back in its column.
 */
export function PopoutWindow({ id, children }: { id: PopId; children: ReactNode }) {
  const [root, setRoot] = useState<{ doc: Document; el: HTMLElement; note: string | null } | null>(null);
  const title = POP_TITLES[id];
  useEffect(() => {
    const win = getPopup(id) ?? openPopupWindow(id);
    if (!win) {
      dockBack(id);
      return;
    }
    const doc = win.document;
    doc.open();
    doc.write(SHELL(`RSMPS – ${title}`));
    doc.close();
    const stopStyles = mirrorStyles(win);
    const stopKeys = id === 'viewer' ? joinStops(forwardAllKeys(win), watchMouseIn(win)) : forwardShortcuts(win);
    const el = doc.getElementById('rs-popout-root');
    if (!el) {
      dockBack(id);
      return;
    }
    let gone = false;
    const onGone = () => {
      if (gone) return;
      gone = true;
      if (!isUnloading()) dockBack(id);
    };
    win.addEventListener('pagehide', onGone);
    let lastBounds = '';
    const info = getPopupInfo(id);
    const timer = window.setInterval(() => {
      if (win.closed) return onGone();
      if (info.onTop) return; // a Picture-in-Picture window cannot be placed, so there is no place to remember
      if (win.outerWidth < 200 || win.outerHeight < 120) return; // minimised
      const b = { x: win.screenX, y: win.screenY, w: win.outerWidth, h: win.outerHeight };
      const key = `${b.x},${b.y},${b.w},${b.h}`;
      if (key !== lastBounds) {
        if (lastBounds) setBounds(id, b); // not for the first reading: the window has just opened where it was asked
        lastBounds = key;
      }
    }, 500);
    setRoot({ doc, el, note: info.note });
    return () => {
      window.clearInterval(timer);
      stopStyles();
      stopKeys();
      try {
        win.removeEventListener('pagehide', onGone);
        if (!win.closed) win.close();
      } catch {
        /* already gone */
      }
      setRoot(null);
    };
  }, [id, title]);
  if (!root) return null;
  return createPortal(
    <OwnerDocContext.Provider value={root.doc}>
      <div className="rs-popout" data-popout={id}>
        <PopoutMenuHost doc={root.doc} />
        <div className="rs-panel__head rs-popout__head">
          <span className="rs-caps">{title}</span>
          <span className="rs-panel__spacer" />
          <button className="rs-btn rs-btn--ghost rs-popout__back" onClick={() => dockBack(id)} title={`Put ${title} back in the main window, in its column`}>
            <Icon name="restore" size={14} /> Put back in the main window
          </button>
        </div>
        {root.note && <p className="rs-popout__note">{root.note}</p>}
        <div className="rs-popout__body">{children}</div>
      </div>
    </OwnerDocContext.Provider>,
    root.el,
  );
}
