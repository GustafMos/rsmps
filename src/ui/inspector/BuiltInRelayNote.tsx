import { useState, type ReactNode } from 'react';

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

/** The way back from a Cloudflare relay to this computer (desktop app). `onUse` does the switch (one undo step in the panel). */
export function UseThisComputer({ onUse }: { onUse: () => Promise<void> }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  return (
    <>
      <button
        className="rs-crowd__link"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          setErr('');
          onUse().catch((e) => setErr(e instanceof Error ? e.message : String(e))).finally(() => setBusy(false));
        }}
      >
        {busy ? 'Switching…' : 'Use this computer instead (no Cloudflare)'}
      </button>
      {err && <p className="rs-insp__warn" role="alert">{err}</p>}
    </>
  );
}
