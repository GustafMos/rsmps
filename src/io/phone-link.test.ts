/**
 * Phone Link: ONE session (one QR code, one socket) carries the camera picture and the movement together. No network: a fake
 * WebSocket stands in for the relay, and the phone's messages are the ones the real phone page sends.
 */
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { PhoneLink } from './phone';
import { phoneLinkStatus } from './phone-link-status';
import { linkPageFromSearch } from '../phone/link-modes';

class FakeWS {
  static all: FakeWS[] = [];
  readyState = 0;
  binaryType = '';
  sent: (string | Uint8Array | ArrayBuffer)[] = [];
  onopen: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onclose: ((e: { code: number }) => void) | null = null;
  onmessage: ((e: { data: unknown }) => void) | null = null;
  constructor(public url: string) {
    FakeWS.all.push(this);
    queueMicrotask(() => {
      this.readyState = 1;
      this.onopen?.();
    });
  }
  send(d: string | Uint8Array | ArrayBuffer) {
    this.sent.push(d);
  }
  close() {
    this.readyState = 3;
  }
  get bufferedAmount() {
    return 0;
  }
}
(FakeWS as unknown as Record<string, number>).OPEN = 1;

const ORIGIN = 'https://192.168.0.5:5173';

beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  g.WebSocket = FakeWS;
  g.location = { protocol: 'https:', host: 'localhost:5173', hostname: 'localhost', port: '5173', origin: 'https://localhost:5173' };
  g.document = { createElement: () => ({ muted: false, playsInline: false, srcObject: null, currentTime: 0, play: async () => undefined }) };
  g.createImageBitmap = async () => ({ close: () => undefined, width: 4, height: 2 });
});

afterEach(() => {
  FakeWS.all.length = 0;
});

async function linkSession() {
  const link = new PhoneLink(null);
  link.available = true;
  const info = await link.createSession({ address: ORIGIN, link: true });
  const ws = FakeWS.all.at(-1)!;
  const msg = async (m: unknown) => {
    ws.onmessage!({ data: JSON.stringify(m) });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };
  const frame = async () => {
    ws.onmessage!({ data: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer });
    await new Promise((r) => setTimeout(r, 0));
    await new Promise((r) => setTimeout(r, 0));
  };
  const facts = (thisDevice = false) => {
    const m = link.motion.has(info.token) ? link.motion.session(info.token).status() : null;
    return { thisDevice, token: info.token, state: link.state(info.token), media: link.link(info.token)?.media ?? null, motionLive: !!m?.live, motionOn: !!m?.caps?.on.motion };
  };
  return { link, info, ws, msg, frame, facts, token: info.token };
}

const caps = (motion: boolean) => ({ type: 'caps', v: 1, orientation: true, motion: true, absolute: false, geo: false, ar: false, touch: true, ios: false, hz: 60, on: { motion, touch: false, geo: false, ar: false } });

describe('Phone Link: one code, one connection', () => {
  it('the code is one link with &link=1 (the camera link otherwise unchanged), and the page recognises it', async () => {
    const s = await linkSession();
    expect(s.info.url).toBe(`${ORIGIN}/phone?token=${s.token}&link=1`);
    expect(linkPageFromSearch(new URL(s.info.url).search)).toBe(true);
    expect(linkPageFromSearch('?token=abc')).toBe(false);
    s.link.close(s.token);
  });

  it('picture and movement arrive through the SAME session: one socket, one token', async () => {
    const s = await linkSession();
    expect(FakeWS.all).toHaveLength(1);
    expect(phoneLinkStatus(s.facts()).text).toBe('Waiting for the phone…');
    await s.msg({ type: 'phone-joined' });
    await s.msg(caps(true));
    await s.msg({ type: 'hello', v: 1, mode: 'camera', media: 'video' });
    // the picture: JPEG frames over the same socket (the fallback path) make the session connected
    await s.frame();
    expect(s.link.state(s.token)).toBe('connected');
    expect(s.link.source(s.token)?.bitmap).not.toBeNull();
    // the movement: sensor frames over the same socket
    for (let i = 0; i < 5; i++) await s.msg({ type: 'motion', t: 1000 + i * 16, q: [0, 0, 0, 1], a: [0, 0, 0] });
    const status = s.link.motion.session(s.token).status();
    expect(status.live).toBe(true);
    expect(phoneLinkStatus(s.facts())).toEqual({ text: 'Picture + movement', tone: 'ok' });
    expect(FakeWS.all).toHaveLength(1); // still the only connection
    s.link.close(s.token);
  });

  it('camera refused: the link still completes and says movement only', async () => {
    const s = await linkSession();
    await s.msg({ type: 'phone-joined' });
    await s.msg({ type: 'hello', v: 1, mode: 'camera', media: 'refused' });
    for (let i = 0; i < 5; i++) await s.msg({ type: 'motion', t: 1000 + i * 16, q: [0, 0, 0, 1] });
    expect(s.link.state(s.token)).toBe('connected');
    expect(phoneLinkStatus(s.facts()).text).toBe('Movement only: camera not allowed on the phone');
    s.link.close(s.token);
  });

  it('picture switched off on the phone: movement only, and the picture is not asked for', async () => {
    const s = await linkSession();
    await s.msg({ type: 'phone-joined' });
    await s.msg({ type: 'hello', v: 1, mode: 'camera', media: 'none' });
    for (let i = 0; i < 5; i++) await s.msg({ type: 'motion', t: 1000 + i * 16, q: [0, 0, 0, 1] });
    expect(phoneLinkStatus(s.facts()).text).toBe('Movement only: picture is off on the phone');
    s.link.close(s.token);
  });

  it('motion refused: the picture still works and the node says what to do', async () => {
    const s = await linkSession();
    await s.msg({ type: 'phone-joined' });
    await s.msg(caps(false));
    await s.msg({ type: 'hello', v: 1, mode: 'camera', media: 'video' });
    await s.frame();
    expect(phoneLinkStatus(s.facts()).text).toBe('Picture only: movement is off on the phone');
    s.link.close(s.token);
  });
});

describe('phoneLinkStatus words', () => {
  const base = { thisDevice: false, token: 't', state: 'connected' as const, media: null, motionLive: false, motionOn: false };
  it('covers every stage in plain words', () => {
    expect(phoneLinkStatus({ ...base, token: '', state: null }).text).toBe('Not linked: scan the code');
    expect(phoneLinkStatus({ ...base, state: 'expired' }).tone).toBe('bad');
    expect(phoneLinkStatus({ ...base, state: 'disconnected' }).text).toBe('Phone disconnected');
    expect(phoneLinkStatus({ ...base, state: 'waiting' }).text).toBe('Waiting for the phone…');
    expect(phoneLinkStatus({ ...base }).text).toBe('Linked: press Start on the phone');
    expect(phoneLinkStatus({ ...base, thisDevice: true, motionLive: true }).text).toBe("This device's movement");
  });
});
