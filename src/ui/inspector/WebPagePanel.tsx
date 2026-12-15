import { useState } from 'react';
import type { NodeInstance } from '../../engine/types';
import { WEBPAGE_DESKTOP_ONLY, webpageAddress } from '../../engine/lib/live-source';
import { useApp } from '../store/context';

/** Inspector section of Browser Source: what it is doing in plain words and the Reload page button. */
export function WebPagePanel({ node }: { node: NodeInstance }) {
  const { io } = useApp();
  const pages = io.webpage;
  const [note, setNote] = useState('');
  if (!pages) {
    // the node itself already shows the error once it has an address; before that say what it needs
    if (webpageAddress(node.params)) return null;
    return (
      <div className="rs-insp__sec" data-webpage-panel>
        <div className="rs-caps">Page</div>
        <p className="rs-insp__hint" role="status" data-webpage-desktop-only>{WEBPAGE_DESKTOP_ONLY}</p>
      </div>
    );
  }
  const has = !!webpageAddress(node.params);
  return (
    <div className="rs-insp__sec" data-webpage-panel>
      <div className="rs-caps">Page</div>
      <button
        className="rs-btn rs-btn--primary"
        disabled={!has}
        data-reload-page
        onClick={() => {
          void pages.reload(node.id);
          setNote('Loading the page again…');
        }}
      >
        Reload page
      </button>
      <p className="rs-insp__hint" role="status">{note || (has ? 'Stuck or blank? Press Reload page. To try an alert, use the "send test alert" button on the site that made the overlay.' : 'Paste the address of the page into URL below. For stream alerts, use your overlay link.')}</p>
    </div>
  );
}
