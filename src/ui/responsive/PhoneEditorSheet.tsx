import type { ReactNode } from 'react';
import { Icon } from '../components/Icon';
import { useOpenSurface } from '../components/openSurfaces';
import { useApp, useEd } from '../store/context';
import { useViewport } from './viewport';

/**
 * Full-screen shell for an editor on a phone (UI_RULES 3: "one thing at a time"). It fills the area between the top bar and the
 * bottom tab bar: a header with the editor's title and a 44 px "Done" button, an optional small live picture under it, and the
 * editor body in the rest (the body scrolls itself; give it `flex: 1; min-height: 0`).
 *
 *   <PhoneEditorSheet title="Edit video" onDone={close}>{editor}</PhoneEditorSheet>
 *
 * `preview` is a slot for any small picture node. PhoneShell leaves it empty and instead docks its one live Viewer (it is mounted
 * once and must not be duplicated) between the header and the body: it sets `data-editing` on `.rs-pshell`, and responsive.css
 * puts the viewer at order 1 of the body column, so the sheet needs no copy of it. Render the sheet as a direct child of
 * `.rs-pshell__body`.
 */
export function PhoneEditorSheet({ title, onDone, preview, children }: { title: string; onDone: () => void; preview?: ReactNode; children: ReactNode }) {
  useOpenSurface();
  const { ed } = useApp();
  // landscape hides the project bar while an editor is open (responsive.css), so Undo and Redo move into this header
  const { landscape } = useViewport();
  const canUndo = useEd((s) => s.canUndo);
  const canRedo = useEd((s) => s.canRedo);
  return (
    <div className="rs-esheet" role="dialog" aria-label={title}>
      <header className="rs-esheet__head">
        <span className="rs-esheet__title">{title}</span>
        {landscape && (
          <>
            <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={!canUndo} onClick={() => ed.undo()} aria-label="Undo"><Icon name="undo" size={18} /></button>
            <button className="rs-btn rs-btn--icon rs-btn--ghost" disabled={!canRedo} onClick={() => ed.redo()} aria-label="Redo"><Icon name="redo" size={18} /></button>
          </>
        )}
        <button className="rs-btn rs-btn--primary rs-esheet__done" onClick={onDone}>Done</button>
      </header>
      {preview && <div className="rs-esheet__preview">{preview}</div>}
      <div className="rs-esheet__body">{children}</div>
    </div>
  );
}
