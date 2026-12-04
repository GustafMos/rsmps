import { useEffect, useRef, useState, useSyncExternalStore } from 'react';
import type { NodeInstance } from '../../engine/types';
import type { CrowdPhone, CrowdRoomView } from '../../io/crowd';
import { Icon } from '../components/Icon';
import { useApp } from '../store/context';

export const CROWD_NODE = 'crowd-cameras';

/** The live state of a room (re-read when anything in it changes). */
export function useCrowdRoom(room: string): CrowdRoomView | null {
  const { io } = useApp();
  return useSyncExternalStore(
    (fn) => io.crowd.subscribe(fn),
    () => (room ? io.crowd.room(room) : null),
  );
}

const BADGE: Record<string, string> = { waiting: 'Waiting', approved: 'Let in', live: 'On screen' };

/** The node's summary line (replaces the plain summary, like the phone chip). */
export function CrowdChip({ node }: { node: NodeInstance }) {
  const { io } = useApp();
  const room = String(node.params.session ?? '');
  const v = useCrowdRoom(room);
  const text = io.crowd.summary(room);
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

/** Inspector panel of the Crowd Cameras node: the room, and the phones that joined. */
export function CrowdPanel({ node }: { node: NodeInstance }) {
  const { ed, io } = useApp();
  const room = String(node.params.session ?? '');
  const v = useCrowdRoom(room);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const relay = String(node.params.relay ?? '');
  const policy = node.params.policy === 'all' ? 'all' : 'ask';

  const make = async () => {
    setBusy(true);
    setErr('');
    try {
      const r = await io.crowd.create({ relay });
      io.crowd.setPolicy(r, policy);
      ed.setParams(node.id, { session: r, pick: '' });
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  // First use: the room is made the first time the node is selected (a new node is), and an old project's room is taken up again.
  const tried = useRef('');
  useEffect(() => {
    if (tried.current === `${node.id}|${room}`) return;
    tried.current = `${node.id}|${room}`;
    if (room && io.crowd.open(room)) return;
    void make();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node.id, room]);
  useEffect(() => {
    if (room) io.crowd.setPolicy(room, policy);
  }, [io, room, policy]);

  const phones = v?.phones ?? [];
  const waiting = phones.filter((p) => p.status === 'waiting');
  const endRoom = () => {
    if (!room) return;
    io.crowd.close(room);
    ed.setParams(node.id, { session: '', pick: '' });
    tried.current = '';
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
      {err && <p className="rs-insp__warn" role="alert">{err}</p>}
      {!v && !err && <p className="rs-insp__hint">{busy ? 'Making the room…' : 'No room yet.'}</p>}
      {(!v || v.link === 'ended') && (
        <div className="rs-insp__actions">
          <button className="rs-btn rs-btn--primary rs-crowd__big" disabled={busy} onClick={() => void make()}>{err ? 'Try again' : 'Make a new room'}</button>
        </div>
      )}
      {v && v.link !== 'ended' && (
        <>
          <label className="rs-crowd__title">
            <span className="rs-insp__hint">Title people see on their phone</span>
            <input className="rs-input" type="text" maxLength={80} placeholder="e.g. Live at the Concert Hall" value={v.title} onChange={(e) => io.crowd.setTitle(room, e.target.value)} />
          </label>
          <div className="rs-insp__actions">
            <button className="rs-btn rs-crowd__big" onClick={copy}>{copied ? 'Copied' : 'Copy link'}</button>
            <button className="rs-btn rs-crowd__big" onClick={endRoom}>End room</button>
          </div>
          {v.link !== 'open' && <p className="rs-insp__hint" role="status">Reconnecting to the relay…</p>}
          <p className="rs-insp__hint">The big QR code is in this node's Image: wire Image to the screen and let people scan it. Keep this page open while people are connected.</p>
          {waiting.length > 1 && <button className="rs-btn rs-btn--primary rs-crowd__big" onClick={() => io.crowd.approveAll(room)}>Let everyone in ({waiting.length})</button>}
          {phones.length === 0 && <p className="rs-insp__hint">No phones yet. They appear here, with a small live picture, as soon as someone scans the code and presses Start.</p>}
          <ul className="rs-crowd__list">
            {phones.map((p) => (
              <li key={p.id} className={`rs-crowd__phone is-${p.status}`}>
                <Thumb phone={p} />
                <div className="rs-crowd__name">
                  <span title={p.name}>{p.name}</span>
                  <span className={`rs-crowd__badge is-${p.status}`}>{p.connected ? BADGE[p.status] : `${BADGE[p.status]} · connecting`}</span>
                </div>
                <div className="rs-crowd__btns">
                  {p.status === 'waiting' && <button className="rs-btn rs-btn--primary" onClick={() => io.crowd.approve(room, p.id)}>Let in</button>}
                  <button className="rs-btn" onClick={() => showNow(p.id)}>{p.status === 'live' && node.params.pick === p.id ? 'On screen' : 'Show now'}</button>
                  <button className="rs-btn" onClick={() => io.crowd.kick(room, p.id)}>Remove</button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  );
}
