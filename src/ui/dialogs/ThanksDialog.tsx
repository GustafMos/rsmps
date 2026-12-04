import { useState } from 'react';
import pkg from '../../../package.json';
import { hideSupportLinks } from '../../io/android';
import { FUND_URL } from '../../io/update-links';
import { markSupportAsked } from '../../io/updates';
import { useApp } from '../store/context';
import { Dialog } from './Dialog';

/** Shown once after each install or update (desktop). The box is ticked; Continue opens the support page only if it still is. */
export function ThanksDialog() {
  const { ed } = useApp();
  const [open, setOpen] = useState(true);
  if (hideSupportLinks()) return null; // Google Play build: no outside payment or donation links
  const done = (openPage: boolean) => {
    markSupportAsked(localStorage, pkg.version);
    ed.openDialog(null);
    if (openPage && !hideSupportLinks()) window.open(FUND_URL, '_blank', 'noopener,noreferrer'); // the desktop shell sends this to the system browser
  };
  return (
    <Dialog
      title={`Thanks for using RSMPS ${pkg.version}`}
      width={440}
      onClose={() => done(false)}
      footer={<button className="rs-btn rs-btn--primary" autoFocus onClick={() => done(open)}>Continue</button>}
    >
      <p className="rs-dlg__note" style={{ fontSize: 'var(--fs-md)', color: 'var(--text)' }}>RSMPS is free. One-time or monthly support keeps it going.</p>
      <label className="rs-dlg__row" style={{ cursor: 'pointer' }}>
        <input type="checkbox" checked={open} onChange={(e) => setOpen(e.target.checked)} />
        <span>Open the support page (fund.scorpy.rip)</span>
      </label>
      <p className="rs-dlg__note">It opens in your web browser. Untick the box to skip it; you can always find it under File &gt; Support RSMPS.</p>
    </Dialog>
  );
}
