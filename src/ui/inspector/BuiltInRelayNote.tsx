import { useState, type ReactNode } from 'react';
import { normalizeRelay } from '../../io/crowd-compose';
import { useApp } from '../store/context';

/**
 * Crowd Cameras and Screen Wall in the desktop app: the relay is this computer (no Cloudflare account). Says so in plain words, warns about
 * the one-time "not secure" page on phones, and keeps the Cloudflare setup (`setup`) in a closed section for phones on other networks.
 */
export function BuiltInRelayNote({ setup }: { setup: ReactNode }) {
  return (
    <div className="rs-crowd__builtin" data-testid="builtin-relay">
      <p className="rs-insp__hint" role="status">Using this computer as the relay: works for phones and screens on the same Wi-Fi, no internet or account needed.</p>
      <p className="rs-insp__hint">Phones show a "not secure" warning once: tap Advanced, then Continue. (Tailscale in Settings removes it.)</p>
      <div className="rs-crowd__turn">
        <details>
          <summary>▸ For phones on other networks: use your own Cloudflare relay</summary>
          {setup}
        </details>
      </div>
    </div>
  );
}

/** "3 phones" / "1 screen". */
const count = (n: number, what: string) => `${n} ${what}${n === 1 ? '' : 's'}`;

/**
 * The node's own relay, at the top of the panel, with "Forget". Hidden while there is none. With `connected` phones or screens in the
 * room, the first tap asks before it cuts them off.
 */
export function RelayRow({ relay, connected, what, onForget }: { relay: string; connected: number; what: 'phone' | 'screen'; onForget: () => Promise<void> }) {
  const { ed, io } = useApp();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState('');
  const [err, setErr] = useState('');
  const own = io.crowd.usesBuiltIn(relay) ? '' : normalizeRelay(relay) || io.crowd.remembered(); // an empty address means the remembered relay (also when it does not answer)
  const address = busy || own; // the row stays while working, although the node's address is already cleared
  const short = address.replace(/^https?:\/\//i, '');
  const forget = () => {
    setAsking(false);
    setBusy(own);
    setErr('');
    onForget()
      .then(() => ed.toast('Relay forgotten.', 'ok'))
      .catch((e) => setErr(e instanceof Error ? e.message : String(e)))
      .finally(() => setBusy(''));
  };
  return (
    <>
      {address && (
        <div className="rs-relay" data-testid="relay-row">
          <div className="rs-relay__line">
            <div className="rs-relay__name">
              <span className="rs-relay__label">{/\.workers\.dev(:\d+)?(\/|$)/i.test(short) ? 'Cloudflare relay' : 'Relay'}</span>
              <code className="rs-relay__address" title={address}>{short}</code>
            </div>
            {!asking && <button className="rs-btn rs-relay__btn" aria-label="Forget this relay" disabled={!!busy} onClick={() => (connected > 0 ? setAsking(true) : forget())}>{busy ? 'Forgetting…' : 'Forget'}</button>}
          </div>
          {asking && (
            <div className="rs-relay__line" role="group" aria-label="Confirm forget">
              <span className="rs-relay__ask">This disconnects {count(connected, what)}.</span>
              <button className="rs-btn rs-relay__btn" onClick={forget}>Forget</button>
              <button className="rs-btn rs-relay__btn" onClick={() => setAsking(false)}>Cancel</button>
            </div>
          )}
          <p className="rs-insp__hint">{io.crowd.builtInAvailable() ? 'Forget it to use this computer as the relay instead.' : 'Forget it to set up another one.'}</p>
        </div>
      )}
      {err && <p className="rs-insp__warn" role="alert">{err}</p>}
    </>
  );
}
