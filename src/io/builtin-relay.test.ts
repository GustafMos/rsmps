import { describe, expect, it } from 'vitest';
import { DesktopBuiltInRelay, loopbackBase, publicBaseOf } from './builtin-relay';
import type { LanCandidate, LanInfo } from './desktop';

const cand = (kind: LanCandidate['kind'], address: string): LanCandidate => ({ kind, address, label: address, url: `https://${address}:47831` });
const info = (o: Partial<LanInfo> = {}): LanInfo => ({ lan: true, desktop: true, state: 'on', origins: [], candidates: [cand('other', '169.254.1.1'), cand('lan', '192.168.1.20')], ws: 'wss://127.0.0.1:47831', port: 47831, ...o });

describe('built-in relay addresses', () => {
  it('the app uses loopback, phones the Wi-Fi address (Tailscale name first)', () => {
    expect(loopbackBase(info())).toBe('https://127.0.0.1:47831');
    expect(loopbackBase(info({ ws: '' }))).toBe('');
    expect(loopbackBase(info({ ws: 'wss://evil.example:1' }))).toBe('');
    expect(publicBaseOf(info())).toBe('https://192.168.1.20:47831');
    expect(publicBaseOf(info({ candidates: [cand('lan', '192.168.1.20'), cand('tailscale', 'pc.tail1234.ts.net')] }))).toBe('https://pc.tail1234.ts.net:47831');
    expect(publicBaseOf(info({ candidates: [] }))).toBe('');
  });
  it('ensure starts the link and says where; plain words when declined or offline', async () => {
    const r = new DesktopBuiltInRelay({ lanInfo: async () => info(), lanStart: async () => info() });
    expect(r.running()).toBe(false);
    expect(await r.ensure()).toEqual({ base: 'https://127.0.0.1:47831', publicBase: 'https://192.168.1.20:47831' });
    expect(r.running()).toBe(true);
    expect(r.owns('https://127.0.0.1:47831/')).toBe(true);
    expect(r.owns('https://a.workers.dev')).toBe(false);
    expect(r.publicOf('https://127.0.0.1:47831')).toBe('https://192.168.1.20:47831');
    await expect(new DesktopBuiltInRelay({ lanInfo: async () => info(), lanStart: async () => info({ state: 'off', declined: true }) }).ensure()).rejects.toThrow(/your OK/);
    await expect(new DesktopBuiltInRelay({ lanInfo: async () => info(), lanStart: async () => info({ candidates: [] }) }).ensure()).rejects.toThrow(/network address/);
    await expect(new DesktopBuiltInRelay({ lanInfo: async () => info(), lanStart: async () => { throw new Error('boom'); } }).ensure()).rejects.toThrow(/boom/);
  });
});
