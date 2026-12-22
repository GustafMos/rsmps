import { useEffect, useRef, useState } from 'react';
import type { AnyNodeDef, NodeInstance, ParamDef } from '../../engine/types';
import type { PhoneAddress, PhoneProgress, PhoneSessionInfo, PhoneState } from '../../io/api';
import { phoneSteps } from '../../io/phone';
import { phoneLinkStatus, type PhoneLinkStatus } from '../../io/phone-link-status';
import { THIS_DEVICE } from '../../engine/lib/motion-source';
import { thirdStepLabel } from '../../phone/link-modes';
import { Icon } from '../components/Icon';
import { useApp } from '../store/context';

/** Shape-based: a hidden string param called `session` marks a node that links to a phone. */
export function hasSessionParam(def: AnyNodeDef | undefined): boolean {
  const p = def && (def.params as Record<string, ParamDef>).session;
  return !!p && p.type === 'string' && def.id !== 'crowd-cameras' && def.id !== 'screen-wall'; // Crowd Cameras and Screen Wall have their own panel
}

const LABEL: Record<PhoneState, string> = { waiting: 'Waiting for phone', connected: 'Phone connected', disconnected: 'Phone disconnected', expired: 'Code expired' };

/** Tokens made during this page load: sessions live in memory, so a token saved in a project is dead after a reload. */
const madeHere = new Set<string>();

/** Live state of a pairing token (null when there is no token, or the saved token no longer has a session). */
export function usePhoneState(token: string): PhoneState | null {
  const { io } = useApp();
  const read = (): PhoneState | null => {
    if (!token) return null;
    const s = io.phone.state(token);
    return s === 'expired' && !madeHere.has(token) ? null : s;
  };
  const [state, setState] = useState<PhoneState | null>(read);
  useEffect(() => {
    setState(read());
    if (!token) return;
    return io.phone.onState((t, s) => {
      if (t === token) setState(s);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [io, token]);
  return state;
}

/** Help line for a token (what the phone reported, or the firewall checklist after a while). */
export function usePhoneDetail(token: string): string {
  const { io } = useApp();
  const [detail, setDetail] = useState(() => (token ? io.phone.detail(token) : ''));
  useEffect(() => {
    setDetail(token ? io.phone.detail(token) : '');
    if (!token) return;
    return io.phone.onState((t, _s, d) => {
      if (t === token) setDetail(d);
    });
  }, [io, token]);
  return detail;
}

/** How far the pairing got (typed: the ticks never depend on the wording of the help text). */
export function usePhoneProgress(token: string): PhoneProgress {
  const { io } = useApp();
  const [p, setP] = useState<PhoneProgress>(() => (token ? io.phone.progress(token) : 'waiting'));
  useEffect(() => {
    setP(token ? io.phone.progress(token) : 'waiting');
    if (!token) return;
    return io.phone.onState((t, _s, _d, progress) => {
      if (t === token) setP(progress);
    });
  }, [io, token]);
  return p;
}

export function useCountdown(until: number | null, on: boolean): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!on || until === null) return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [until, on]);
  return until === null ? 0 : Math.max(0, Math.ceil((until - now) / 1000));
}

/** What a Phone Link node is receiving right now, in plain words (polled twice a second; the UI only updates when the words change). */
export function usePhoneLinkStatus(node: NodeInstance): PhoneLinkStatus {
  const { io } = useApp();
  const token = String(node.params.session ?? '');
  const thisDevice = node.params.device === 'this';
  const state = usePhoneState(token);
  const read = (): PhoneLinkStatus => {
    const motion = io.phone.motion;
    const key = thisDevice ? THIS_DEVICE : token;
    const m = key && motion?.has(key) ? motion.session(key).status() : null;
    return phoneLinkStatus({ thisDevice, token, state, media: token ? io.phone.link?.(token)?.media ?? null : null, motionLive: !!m?.live, motionOn: !!m?.caps?.on.motion });
  };
  const [st, setSt] = useState<PhoneLinkStatus>(read);
  useEffect(() => {
    const tick = () => setSt((cur) => {
      const next = read();
      return next.text === cur.text && next.tone === cur.tone ? cur : next;
    });
    tick();
    const t = setInterval(tick, 500);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [io, token, thisDevice, state]);
  return st;
}

/** Small status chip shown on the node. */
export function PhoneChip({ node }: { node: NodeInstance }) {
  if (node.type === 'phone-link') return <PhoneLinkChip node={node} />;
  const token = String(node.params.session ?? '');
  const state = usePhoneState(token);
  const text = !token ? 'Not linked' : state ? LABEL[state] : 'Not linked';
  const tone = state === 'connected' ? ' is-ok' : state === 'waiting' ? ' is-wait' : state ? ' is-bad' : '';
  return (
    <div className={`rs-phonechip${tone}`} title="Phone link status">
      <Icon name="plug" size={11} />
      <span>{text}</span>
    </div>
  );
}

/** The Phone Link node's summary line: what is arriving from the phone ("Picture + movement", "Movement only: camera not allowed on the phone"). */
function PhoneLinkChip({ node }: { node: NodeInstance }) {
  const st = usePhoneLinkStatus(node);
  const tone = st.tone === 'ok' ? ' is-ok' : st.tone === 'wait' ? ' is-wait' : ' is-bad';
  return (
    <div className={`rs-phonechip${tone}`} title={st.text} role="status">
      <Icon name="plug" size={11} />
      <span>{st.text}</span>
    </div>
  );
}

export function CopyCode({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="rs-phone__code">
      <code className="rs-mono">{text}</code>
      <button
        className="rs-btn rs-btn--ghost"
        onClick={() => {
          void navigator.clipboard?.writeText(text).then(() => {
            setDone(true);
            setTimeout(() => setDone(false), 1200);
          }).catch(() => undefined);
        }}
      >
        {done ? 'Copied' : 'Copy'}
      </button>
    </div>
  );
}

/** Inspector panel: link a phone camera by QR code. */
export function PhonePanel({ node, link = false }: { node: NodeInstance; link?: boolean }) {
  const { ed, io } = useApp();
  const token = String(node.params.session ?? '');
  const state = usePhoneState(token);
  const [info, setInfo] = useState<PhoneSessionInfo | null>(null);
  const [addrs, setAddrs] = useState<PhoneAddress[]>([]);
  const [address, setAddress] = useState('');
  const detail = usePhoneDetail(token);
  const progress = usePhoneProgress(token);
  useEffect(() => {
    let live = true;
    if (io.phone.available) void io.phone.addresses().then((a) => { if (live) { setAddrs(a); setAddress((cur) => cur || a[0]?.url || ''); } }).catch(() => undefined);
    return () => { live = false; };
  }, [io]);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [server, setServer] = useState<'ok' | 'declined' | 'error'>('ok');
  const mine = info && info.token === token ? info : null;
  const expires = token && state === 'waiting' ? io.phone.expiresAt(token) ?? mine?.expiresAt ?? null : null;
  const left = useCountdown(expires, state === 'waiting');

  const create = async (addr: string = address) => {
    setBusy(true);
    setErr('');
    setServer('ok');
    try {
      if (token) io.phone.close(token);
      // the packaged app starts its phone server on demand (it asks the user the first time)
      const started = await io.phone.startServer?.();
      if (started && !started.ok) {
        setServer(started.declined ? 'declined' : 'error');
        setErr(started.declined ? 'Phone connections were not allowed, so a phone cannot link. Allow them to continue.' : started.error || 'The phone link could not start.');
        return;
      }
      setServer('ok');
      const s = await io.phone.createSession(addr || link ? { ...(addr ? { address: addr } : {}), ...(link ? { link: true } : {}) } : undefined);
      madeHere.add(s.token);
      setInfo(s);
      ed.setParam(node.id, 'session', s.token);
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const disconnect = () => {
    if (token) io.phone.close(token);
    setInfo(null);
    ed.setParam(node.id, 'session', '');
  };

  if (!io.phone.available) {
    return (
      <div className="rs-insp__sec rs-phone">
        <div className="rs-caps">Link a phone</div>
        <p className="rs-insp__hint">Phones only share their camera over a secure connection, and this app must be reachable from your network.</p>
        {location.protocol === 'app:' ? (
          <p className="rs-insp__hint">The phone link is not available in this build of the app. Restart the app; if it is still missing, please report it.</p>
        ) : (
          <>
            <p className="rs-insp__hint">The desktop app starts the phone link for you when you ask. In the web version, run a local copy: stop the app and start it again with:</p>
            <CopyCode text="npm run dev:lan" />
          </>
        )}
      </div>
    );
  }
  // Phone Link shows its code as soon as the node is selected for the first time: one less button to find
  const auto = useRef(false);
  useEffect(() => {
    if (!link || auto.current || token || !io.phone.available) return;
    auto.current = true;
    void create();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [link, token, io]);
  const mm = String(Math.floor(left / 60)) + ':' + String(left % 60).padStart(2, '0');
  const status = !token || !state ? 'Not linked' : state === 'waiting' ? `${LABEL.waiting} · code expires in ${mm}` : state ? LABEL[state] : 'Not linked';
  return (
    <div className="rs-insp__sec rs-phone">
      <div className="rs-caps">{link ? 'Link your phone' : 'Link a phone'}</div>
      {link && <p className="rs-insp__hint rs-phone__lead">Scan this code with your phone, open the link and press Start. One code sends the camera picture and the movement.</p>}
      <div className="rs-insp__actions">
        <button className="rs-btn rs-btn--primary" disabled={busy} onClick={() => void create()}>{token && state ? 'New code' : link ? 'Show the code' : 'Link a phone'}</button>
        {token && <button className="rs-btn" onClick={disconnect}>Disconnect</button>}
      </div>
      {addrs.length > 1 && (
        <label className="rs-phone__addr">
          <span className="rs-insp__hint">Address the phone will use</span>
          <select className="rs-select" value={address} aria-label="Address the phone will use" onChange={(e) => { setAddress(e.target.value); if (token && state) void create(e.target.value); }}>
            {addrs.map((a) => <option key={a.url} value={a.url}>{a.label}</option>)}
          </select>
        </label>
      )}
      {err && (
        <div className="rs-phone__err" role="alert">
          <p className="rs-insp__warn">{err}</p>
          {server !== 'ok' && <button className="rs-btn" disabled={busy} onClick={() => void create()}>{server === 'declined' ? 'Allow and try again' : 'Try again'}</button>}
        </div>
      )}
      {token && state && (
        <div className={`rs-phone__status${state === 'connected' ? ' is-ok' : ''}`} role="status">{status}</div>
      )}
      {token && state && state !== 'expired' && (
        <ol className="rs-phone__steps" aria-label="Progress">
          {(['Reached your computer', 'Code accepted', thirdStepLabel(io.phone.link?.(token)?.mode ?? 'camera', io.phone.link?.(token)?.media ?? null)] as const).map((label, i) => {
            const ok = phoneSteps(progress, state)[i];
            return <li key={label} className={ok ? 'is-done' : ''}><Icon name={ok ? 'check' : 'more'} size={16} />{label}</li>;
          })}
        </ol>
      )}
      {token && state && detail && state !== 'connected' && <p className="rs-insp__hint rs-phone__detail">{detail}</p>}
      {mine && state !== 'expired' && !(link && state === 'connected') && (
        <>
          <div className="rs-phone__qr" aria-label="QR code to scan with the phone" dangerouslySetInnerHTML={{ __html: mine.qrSvg }} />
          <CopyCode text={mine.url} />
          <p className="rs-insp__hint">Your phone will warn that the connection is not private. Choose Advanced → Proceed: it is your own computer.</p>
        </>
      )}
      {link && state === 'connected' && <p className="rs-insp__hint">Linked. The code is hidden now; New code starts over with a fresh one.</p>}
      {token && state && !mine && !(link && state === 'connected') && <p className="rs-insp__hint">The code is only kept while this page stays open. Use New code to show it again.</p>}
    </div>
  );
}
