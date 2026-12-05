import { useEffect, useState } from 'react';
import { DesktopClient, isDesktop, type LanInfo, type PhoneSettings } from '../../../io/desktop';
import type { AppCtx } from '../../store/context';
import { useApp } from '../../store/context';
import { Note, Row, Section, Switch } from './ui';

/** The crowd-camera relay memory, when this build has it (it arrives with the Crowd Cameras relay change): feature-checked, so this compiles and runs either way. */
interface RelayMemory {
  remembered?: () => string;
  connectRelay?: (input: string) => Promise<{ ok: true; base: string } | { ok: false; why: string }>;
  forgetRelay?: () => void;
}
const relayOf = (app: Pick<AppCtx, 'io'>): RelayMemory | null => {
  const c = app.io.crowd as unknown as RelayMemory | undefined;
  return c && typeof c.remembered === 'function' && typeof c.connectRelay === 'function' ? c : null;
};

export const hasPhoneNetworkRows = (app: AppCtx): boolean => !!relayOf(app);

export function copyText(text: string): Promise<boolean> {
  return navigator.clipboard.writeText(text).then(() => true, () => false);
}

function RelayRow({ relay }: { relay: RelayMemory }) {
  const { ed } = useApp();
  const [saved, setSaved] = useState(() => relay.remembered?.() ?? '');
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    const r = await relay.connectRelay!(text.trim());
    setBusy(false);
    if (r.ok) {
      setSaved(r.base);
      setText('');
      ed.toast('The relay is saved.', 'ok');
    } else ed.toast(r.why, 'error');
  };
  return (
    <Row label="Crowd camera relay address" hint="The web address of the relay that audience phones connect through." id="rs-set-relay">
      {saved && <div className="rs-set__copy"><code>{saved}</code><button type="button" className="rs-btn" onClick={() => { relay.forgetRelay?.(); setSaved(''); }}>Forget</button></div>}
      <input id="rs-set-relay" className="rs-input" value={text} placeholder="https://…" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => e.stopPropagation()} />
      <button type="button" className="rs-btn" disabled={busy || !text.trim()} onClick={() => void connect()}>{busy ? 'Checking…' : 'Save this relay'}</button>
    </Row>
  );
}

/** The phone link of the desktop app (which turns this computer into a place phones can send their camera to). */
function PhoneLink() {
  const { ed } = useApp();
  const [client] = useState(() => new DesktopClient());
  const [info, setInfo] = useState<LanInfo | null>(null);
  const [opts, setOpts] = useState<PhoneSettings | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => {
    let alive = true;
    client.lanInfo().then((i) => alive && setInfo(i)).catch((e: unknown) => alive && setErr(e instanceof Error ? e.message : String(e)));
    client.phoneSettings().then((o) => alive && setOpts(o)).catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [client]);
  const on = info?.state === 'on' || info?.state === 'starting';
  const toggle = async (v: boolean) => {
    try {
      setErr('');
      setInfo(v ? await client.lanStart() : await client.lanStop());
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    }
  };
  const patch = (p: Partial<PhoneSettings>) => void client.setPhoneSettings(p).then(setOpts, () => ed.toast('Could not save that.', 'error'));
  const status = err || (info?.state === 'error' ? info.error || 'The phone link could not start.' : info?.state === 'on' ? 'On. Phones on your Wi-Fi can send their camera to this computer.' : info?.state === 'starting' ? 'Starting…' : info?.declined ? 'Off. You said no when asked to open it.' : 'Off.');
  return (
    <>
      <Row label="Phone link" hint={status}>
        <Switch label="Phone link" on={on} onChange={(v) => void toggle(v)} disabled={!info} />
      </Row>
      {info?.state === 'on' && info.origins.length > 0 && (
        <Row label="Addresses" hint="Open one on your phone, or scan the code in the Phone Camera node.">
          {info.origins.map((o) => (
            <div key={o} className="rs-set__copy"><code>{o}</code><button type="button" className="rs-btn" onClick={() => void copyText(o).then((ok) => ed.toast(ok ? 'Copied.' : 'Could not copy.', ok ? 'ok' : 'error'))}>Copy</button></div>
          ))}
        </Row>
      )}
      {opts && (
        <>
          <Row label="Use the Tailscale certificate" hint="When Tailscale is running, phones get a trusted secure address.">
            <Switch label="Use the Tailscale certificate" on={opts.tailscale} onChange={(tailscale) => patch({ tailscale })} />
          </Row>
          <Row label="Ask before opening the network port" hint="RSMPS asks first, the first time a phone link starts.">
            <Switch label="Ask before opening the network port" on={opts.consent === 'ask'} onChange={(v) => patch({ consent: v ? 'ask' : 'allow' })} />
          </Row>
        </>
      )}
    </>
  );
}

export function PhoneNetworkSection() {
  const app = useApp();
  const relay = relayOf(app);
  return (
    <Section title="Phone & network">
      {isDesktop() ? <PhoneLink /> : null}
      {relay && <RelayRow relay={relay} />}
      {!isDesktop() && !relay && <Note>Nothing to set here in the web version.</Note>}
    </Section>
  );
}
