import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { LinkChip } from './LinkChip';
import type { NodeInstance } from '../../engine/types';
import type { CrowdPhone, CrowdRoomView } from '../../io/crowd';
import { GB_PER_GRANT } from '../../../crowd-relay/shared/turn-budget';
import { Icon } from '../components/Icon';
import { useApp } from '../store/context';
import { BuiltInRelayNote, RelayRow } from './BuiltInRelayNote';
import { forgetRelay } from '../store/forgetRelay';
import { roomGen, useRoomHeld } from '../store/roomHold';

export const CROWD_NODE = 'crowd-cameras';

/** The live state of a room (re-read when anything in it changes). */
export function useCrowdRoom(room: string): CrowdRoomView | null {
  const { io } = useApp();
  return useSyncExternalStore(
    (fn) => io.crowd.subscribe(fn),
    () => (room ? io.crowd.room(room) : null),
  );
}

export const DEPLOY_URL = 'https://deploy.workers.cloudflare.com/?url=https://github.com/GustafMos/rsmps/tree/main/crowd-relay';

/** The one-time relay setup: step 1 deploy, step 2 paste the address. Used when a node has no relay, and by "Change relay". */
function RelaySetup({ node, onDone, onCancel }: { node: NodeInstance; onDone: () => void; onCancel?: () => void }) {
  const { ed, io } = useApp();
  const [text, setText] = useState('');
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const r = await io.crowd.connectRelay(text);
      if (!r.ok) {
        setMsg({ ok: false, text: r.why });
        return;
      }
      // a new relay: the node's old room (on the old relay) is ended, and a room is made on the new one; address and room in one undo step
      const old = String(node.params.session ?? '');
      let session = '';
      try {
        session = await io.crowd.create({ relay: r.base });
      } catch (e) {
        setMsg({ ok: false, text: `The relay answered, but making a room failed: ${e instanceof Error ? e.message : String(e)}` });
        ed.setParams(node.id, { relay: r.base });
        return;
      }
      if (old) io.crowd.close(old);
      io.crowd.setPolicy(session, node.params.policy === 'all' ? 'all' : 'ask');
      ed.setParams(node.id, { relay: r.base, session, pick: '' });
      setMsg({ ok: true, text: 'Connected. Your relay works, and the QR code is ready on the screen.' });
      onDone();
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="rs-crowd__setup" data-testid="crowd-setup">
      <div className="rs-crowd__step"><b>1.</b> Make your own relay (one time, free)</div>
      <a className="rs-btn rs-btn--primary rs-crowd__big rs-crowd__deploy" href={DEPLOY_URL} target="_blank" rel="noopener noreferrer">Deploy to Cloudflare</a>
      <p className="rs-insp__hint">Free Cloudflare account. Press Deploy (nothing to fill in), wait about a minute, and copy the address it shows (ends in .workers.dev).</p>
      <div className="rs-crowd__step"><b>2.</b> Paste your relay address</div>
      <input className="rs-input" type="url" inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} placeholder="https://rsmps-crowd.yourname.workers.dev" aria-label="Paste your relay address" value={text} onChange={(e) => { setText(e.target.value); setMsg(null); }} onKeyDown={(e) => { if (e.key === 'Enter') void connect(); }} />
      <div className="rs-insp__actions">
        <button className="rs-btn rs-btn--primary rs-crowd__big" disabled={busy} onClick={() => void connect()}>{busy ? 'Checking…' : 'Connect'}</button>
        {onCancel && <button className="rs-btn rs-crowd__big" onClick={onCancel}>Cancel</button>}
      </div>
      {msg && <p className={msg.ok ? 'rs-insp__hint' : 'rs-insp__warn'} role={msg.ok ? 'status' : 'alert'}>{msg.text}</p>}
    </div>
  );
}

const BADGE: Record<string, string> = { waiting: 'Waiting', approved: 'Let in', live: 'On screen' };

/** The node's summary line (replaces the plain summary, like the phone chip). */
export function CrowdChip({ node }: { node: NodeInstance }) {
  const { io } = useApp();
  const room = String(node.params.session ?? '');
  const relay = String(node.params.relay ?? '');
  const v = useCrowdRoom(room);
  const text = useSyncExternalStore(
    (fn) => io.crowd.subscribe(fn),
    () => io.crowd.summary(room, relay),
  );
  const waiting = v?.phones.some((p) => p.status === 'waiting');
  const tone = v?.link === 'ended' ? ' is-bad' : waiting ? ' is-wait' : v?.phones.some((p) => p.status === 'live') ? ' is-ok' : '';
  return (
    <div className={`rs-phonechip${tone}`} title={text} role="status">
      <Icon name="plug" size={11} />
      <span>{text}</span>
    </div>
  );
}

/** A small live picture of one phone. */
function Thumb({ phone }: { phone: CrowdPhone }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = 0;
    const tick = (t: number) => {
      raf = requestAnimationFrame(tick);
      if (t - last < 100) return; // 10 pictures a second is plenty for a thumbnail
      last = t;
      const c = ref.current;
      const v = phone.video;
      if (!c || v.readyState < 2 || !v.videoWidth) return;
      const ctx = c.getContext('2d');
      if (!ctx) return;
      ctx.fillStyle = '#000';
      ctx.fillRect(0, 0, c.width, c.height);
      const k = Math.min(c.width / v.videoWidth, c.height / v.videoHeight);
      const w = v.videoWidth * k;
      const h = v.videoHeight * k;
      ctx.drawImage(v, (c.width - w) / 2, (c.height - h) / 2, w, h);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phone]);
  return <canvas ref={ref} className="rs-crowd__thumb" width={160} height={120} aria-label={`Live picture of ${phone.name}`} />;
}

const TURN_URL = 'https://dash.cloudflare.com/?to=/:account/realtime/turn';

/** Quiet line about phones on mobile data, with the free-TURN-key steps when the relay has none. */
function TurnNote({ relay }: { relay: string }) {
  const { io } = useApp();
  const status = useSyncExternalStore(
    (fn) => io.crowd.subscribe(fn),
    () => io.crowd.turnStatus(relay),
  );
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    void io.crowd.checkTurn(relay);
  }, [io, relay]);
  if (status === 'unknown') return null;
  if (status === 'on') {
    const u = io.crowd.turnUsage(relay);
    if (u && u.used + GB_PER_GRANT > u.cap) return <p className="rs-insp__hint" role="status">TURN paused: the safety cap is reached, so it can never cost you. Phones on mobile data may not connect until older use rolls off.</p>;
    return <p className="rs-insp__hint" role="status">Phones on mobile data: ready (TURN on).{u ? ` Used ${u.used} of ${u.cap} GB safety cap in the last 30 days.` : ''}</p>;
  }
  const again = async () => {
    setChecking(true);
    await io.crowd.checkTurn(relay, true);
    setChecking(false);
  };
  return (
    <div className="rs-crowd__turn">
      <p className="rs-insp__hint" role="status">Phones on mobile data: may not connect</p>
      <details>
        <summary>▸ How to fix (free TURN key)</summary>
        <p className="rs-insp__hint">Most phones on Wi-Fi connect straight to your computer. Mobile data and strict Wi-Fi (hotels, venues) often block that; a TURN server passes the picture along for them. Free up to 1,000 GB a month on your own Cloudflare account.</p>
        <ol className="rs-insp__hint">
          <li>In the Cloudflare dashboard open Realtime &gt; TURN Server and press Create. Copy the Key ID and the API token it shows (the token is shown only once).</li>
          <li>Open Workers &amp; Pages &gt; your relay (rsmps-crowd) &gt; Settings &gt; Variables and Secrets. Add two secrets: TURN_KEY_ID (the Key ID) and TURN_KEY_API_TOKEN (the API token). Save.</li>
          <li>Come back here and press Check again.</li>
        </ol>
        <p className="rs-insp__hint">Safety: the relay stops handing out TURN at {io.crowd.turnUsage(relay)?.cap ?? 500} GB per 30 days (half the free 1,000 GB), so it never costs money.</p>
        <div className="rs-insp__actions">
          <a className="rs-btn rs-crowd__big" href={TURN_URL} target="_blank" rel="noopener noreferrer">Open TURN in Cloudflare</a>
          <button className="rs-btn rs-crowd__big" onClick={() => void again()} disabled={checking}>{checking ? 'Checking…' : 'Check again'}</button>
        </div>
      </details>
    </div>
  );
}

/** Inspector panel of the Crowd Cameras node: the room, and the phones that joined. */
export function CrowdPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  const { ed, io } = app;
  const held = useRoomHeld(node.id);
  const room = String(node.params.session ?? '');
  const v = useCrowdRoom(room);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const [changing, setChanging] = useState(false);
  const relay = String(node.params.relay ?? '');
  const hint = useSyncExternalStore(
    (fn) => io.crowd.subscribe(fn),
    () => io.crowd.hint(relay),
  );
  const policy = node.params.policy === 'all' ? 'all' : 'ask';
  const builtIn = io.crowd.usesBuiltIn(relay); // desktop app, no relay of the person's own: this computer is the relay

  const make = async () => {
    setBusy(true);
    setErr('');
    try {
      const use = relay || io.crowd.remembered(); // the person's own relay goes into the node's visible Relay address
      const gen = roomGen(node.id);
      const r = await io.crowd.create({ relay: use });
      if (gen !== roomGen(node.id)) {
        io.crowd.close(r); // the relay was forgotten while the room was being made
        return;
      }
      io.crowd.setPolicy(r, policy);
      ed.setParams(node.id, { session: r, pick: '', ...(use && !relay ? { relay: use } : {}) });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // The room is made when the node is added (store/crowdRooms.ts); here an old project's room is taken up again.
  useEffect(() => {
    if (room) io.crowd.open(room);
  }, [io, room]);
  useEffect(() => {
    if (room) io.crowd.setPolicy(room, policy);
  }, [io, room, policy]);

  const phones = v?.phones ?? [];
  const waiting = phones.filter((p) => p.status === 'waiting');
  const endRoom = () => {
    if (!room) return;
    io.crowd.close(room);
    ed.setParams(node.id, { session: '', pick: '' });
  };
  const showNow = (id: string) => {
    io.crowd.approve(room, id);
    ed.setParams(node.id, { show: 'one', pick: id }); // one undo step
  };
  const copy = () => {
    if (!v) return;
    void navigator.clipboard?.writeText(v.joinUrl).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    }).catch(() => undefined);
  };

  return (
    <div className="rs-insp__sec rs-crowd">
      <div className="rs-caps">Audience phones</div>
      <RelayRow
        key={node.id}
        relay={relay}
        connected={v?.phones.length ?? 0}
        what="phone"
        onForget={() => {
          setErr('');
          setChanging(false);
          return forgetRelay(app, node.id);
        }}
      />
      {(changing || (!v && hint === 'setup')) && <RelaySetup node={node} onDone={() => { setChanging(false); setErr(''); }} onCancel={changing ? () => setChanging(false) : undefined} />}
      {err && !(!v && hint === 'setup') && <p className="rs-insp__warn" role="alert">{err}</p>}
      {!v && !err && hint !== 'setup' && <p className="rs-insp__hint">{busy ? 'Making the room…' : hint === 'make' ? 'This node points at a relay this app has not used yet. Press the button to make a room there.' : 'No room yet.'}</p>}
      {v?.link === 'ended' && v.error && <p className="rs-insp__hint" role="status">{v.error}</p>}
      {(!v || v.link === 'ended') && !changing && !(!v && hint === 'setup') && (
        <div className="rs-insp__actions">
          <button className="rs-btn rs-btn--primary rs-crowd__big" disabled={busy || held} onClick={() => void make()}>{err ? 'Try again' : 'Make a new room'}</button>
        </div>
      )}
      {v && v.link !== 'ended' && (
        <>
          {waiting.length > 1 && <button className="rs-btn rs-btn--primary rs-crowd__big" onClick={() => io.crowd.approveAll(room)}>Let everyone in ({waiting.length})</button>}
          {phones.length === 0 && <p className="rs-insp__hint">No phones yet. Each phone appears here, with a small live picture, once its owner presses Start.</p>}
          {(v.lookers ?? 0) > 0 && <p className="rs-insp__hint" role="status">{v.lookers === 1 ? '1 person is looking at the join page.' : `${v.lookers} people are looking at the join page.`}</p>}
          <ul className="rs-crowd__list">
            {phones.map((p) => (
              <li key={p.id} className={`rs-crowd__phone is-${p.status}`}>
                <Thumb phone={p} />
                <div className="rs-crowd__name">
                  <span title={p.name}>{p.name}</span>
                  <span className={`rs-crowd__badge is-${p.status}`}>{p.connected ? BADGE[p.status] : `${BADGE[p.status]} · connecting`}</span>
                  <LinkChip link={p.link} />
                </div>
                <div className="rs-crowd__btns">
                  {p.status === 'waiting' && <button className="rs-btn rs-btn--primary" onClick={() => io.crowd.approve(room, p.id)}>Let in</button>}
                  <button className="rs-btn" onClick={() => showNow(p.id)}>{p.status === 'live' && node.params.pick === p.id ? 'On screen' : 'Show now'}</button>
                  <button className="rs-btn" onClick={() => io.crowd.kick(room, p.id)}>Remove</button>
                </div>
              </li>
            ))}
          </ul>
          <label className="rs-crowd__title">
            <span className="rs-insp__hint">Title people see on their phone</span>
            <input className="rs-input" type="text" maxLength={80} placeholder="e.g. Live at the Concert Hall" value={v.title} onChange={(e) => io.crowd.setTitle(room, e.target.value)} />
          </label>
          <div className="rs-insp__actions">
            <button className="rs-btn rs-crowd__big" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
            <button className="rs-btn rs-crowd__big" onClick={endRoom}>End room</button>
          </div>
          {v.link !== 'open' && <p className="rs-insp__hint" role="status">Reconnecting to the relay…</p>}
          <p className="rs-insp__hint">The QR code is on the screen this node is wired to. Keep this page open while people are connected.</p>
        </>
      )}
      {builtIn && <BuiltInRelayNote setup={<RelaySetup node={node} onDone={() => setErr('')} />} />}
      {!builtIn && !changing && (v || hint !== 'setup') && <TurnNote relay={relay} />}
      {!builtIn && !changing && (v || hint !== 'setup') && <button className="rs-crowd__link" onClick={() => setChanging(true)}>Change relay</button>}
    </div>
  );
}
