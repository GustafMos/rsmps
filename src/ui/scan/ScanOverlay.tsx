import type { ReactNode } from 'react';
import { Dialog } from '../dialogs/Dialog';
import { PhoneEditorSheet } from '../responsive/PhoneEditorSheet';
import { useViewport } from '../responsive/viewport';

/** A dialog on desktop, a full-screen sheet with a "Done" button on a phone (UI_RULES 3: one thing at a time). */
export function ScanOverlay({ title, onClose, children, footer, width = 480 }: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  const vp = useViewport();
  if (vp.cls === 'phone') {
    return (
      <div className="rs-sc__sheet">
        <PhoneEditorSheet title={title} onDone={onClose}>
          <div className="rs-sc__sheetbody">
            {children}
            {footer && <div className="rs-sc__sheetfoot">{footer}</div>}
          </div>
        </PhoneEditorSheet>
      </div>
    );
  }
  return <Dialog title={title} onClose={onClose} footer={footer} width={width}>{children}</Dialog>;
}
