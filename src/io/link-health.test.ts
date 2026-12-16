import { describe, expect, it } from 'vitest';
import { LinkMonitor, deriveHealth, isBad, linkLabel, linkLevel, linkSentence, newRouteState, nextRoute, noteTurnResult, type LinkHealth } from './link-health';

const rep = (lt: string, rt: string, extra: Record<string, unknown>[] = [], rtt = 0.04, dir: 'in' | 'out' = 'in', c = { frames: 100, lost: 0, recv: 1000 }) => [
  { id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
  { id: 'P', type: 'candidate-pair', localCandidateId: 'L', remoteCandidateId: 'R', currentRoundTripTime: rtt },
  { id: 'L', type: 'local-candidate', candidateType: lt, address: '192.168.1.5' },
  { id: 'R', type: 'remote-candidate', candidateType: rt, address: '192.168.1.9' },
  dir === 'in'
    ? { id: 'I', type: 'inbound-rtp', kind: 'video', framesDecoded: c.frames, packetsLost: c.lost, packetsReceived: c.recv }
    : { id: 'O', type: 'outbound-rtp', kind: 'video', framesSent: c.frames },
  ...extra,
];
const asMap = (l: Record<string, unknown>[]) => new Map(l.map((s) => [String(s.id), s]));
const H = (o: Partial<LinkHealth> = {}): LinkHealth => ({ route: 'wifi', rttMs: 40, lossPct: 0, fps: 25, stalledMs: 0, sameLan: false, ...o });

describe('deriveHealth', () => {
  it('route comes from the selected pair', () => {
    expect(deriveHealth(asMap(rep('host', 'host')), null, 0, 'in').health.route).toBe('wifi');
    expect(deriveHealth(asMap(rep('srflx', 'host')), null, 0, 'in').health.route).toBe('internet');
    expect(deriveHealth(asMap(rep('host', 'relay')), null, 0, 'in').health.route).toBe('turn');
    expect(deriveHealth(asMap(rep('relay', 'srflx')), null, 0, 'in').health.route).toBe('turn');
    expect(deriveHealth(new Map(), null, 0, 'in').health.route).toBe('unknown');
  });
  it('rtt in ms, from the pair or remote-inbound-rtp', () => {
    expect(deriveHealth(asMap(rep('host', 'host', [], 0.0426)), null, 0, 'in').health.rttMs).toBe(43);
    const r = rep('host', 'host', [{ id: 'X', type: 'remote-inbound-rtp', kind: 'video', roundTripTime: 0.12 }]);
    delete (r[1] as Record<string, unknown>).currentRoundTripTime;
    expect(deriveHealth(asMap(r), null, 0, 'out').health.rttMs).toBe(120);
  });
  it('inbound loss and fps from deltas; stalled when frames stop', () => {
    const a = deriveHealth(asMap(rep('host', 'host')), null, 0, 'in');
    expect(a.health.lossPct).toBe(0);
    const b = deriveHealth(asMap(rep('host', 'host', [], 0.04, 'in', { frames: 175, lost: 10, recv: 1090 })), a.mem, 3000, 'in');
    expect(b.health.fps).toBe(25);
    expect(b.health.lossPct).toBe(10);
    expect(b.health.stalledMs).toBe(0);
    const c = deriveHealth(asMap(rep('host', 'host', [], 0.04, 'in', { frames: 175, lost: 10, recv: 1190 })), b.mem, 9000, 'in');
    expect(c.health.fps).toBe(0);
    expect(c.health.stalledMs).toBe(6000);
  });
  it('outbound loss from fractionLost, never stalled', () => {
    const r = rep('host', 'host', [{ id: 'X', type: 'remote-inbound-rtp', kind: 'video', fractionLost: 0.1 }], 0.04, 'out');
    const a = deriveHealth(asMap(r), null, 0, 'out');
    const b = deriveHealth(asMap(r), a.mem, 9000, 'out');
    expect(b.health.lossPct).toBe(10);
    expect(b.health.stalledMs).toBe(0);
  });
  it('sameLan: same /24 host candidates, or same public address', () => {
    const hosts = (ra: string) => [...rep('relay', 'relay'), { id: 'L3', type: 'local-candidate', candidateType: 'host', address: '192.168.1.5' }, { id: 'R3', type: 'remote-candidate', candidateType: 'host', address: ra }];
    expect(deriveHealth(asMap(hosts('192.168.1.9')), null, 0, 'in').health.sameLan).toBe(true);
    const far = hosts('10.0.0.4');
    expect(deriveHealth(asMap(far), null, 0, 'in').health.sameLan).toBe(false);
    const pub = [...far, { id: 'L2', type: 'local-candidate', candidateType: 'srflx', address: '1.2.3.4' }, { id: 'R2', type: 'remote-candidate', candidateType: 'srflx', address: '1.2.3.4' }];
    expect(deriveHealth(asMap(pub), null, 0, 'in').health.sameLan).toBe(true);
  });
});

describe('nextRoute', () => {
  const run = (st: ReturnType<typeof newRouteState>, h: LinkHealth, from: number, to: number) => {
    let s = st;
    for (let t = from; t <= to; t += 1000) {
      const r = nextRoute(s, h, t, undefined);
      s = r.state;
      if (r.action) return { s, action: r.action, at: t };
    }
    return { s, action: null, at: to };
  };
  it('isBad thresholds', () => {
    expect(isBad(H({ rttMs: 401 }))).toBe(true);
    expect(isBad(H({ lossPct: 8.5 }))).toBe(true);
    expect(isBad(H({ stalledMs: 4500 }))).toBe(true);
    expect(isBad(H({ rttMs: 400, lossPct: 8, stalledMs: 4000 }))).toBe(false);
  });
  it('asks for TURN only after 8 s of continuous bad', () => {
    const bad = H({ rttMs: 900 });
    const r = run(newRouteState(0), bad, 0, 20_000);
    expect(r.action).toBe('turn');
    expect(r.at).toBe(8000);
    // a good sample in between restarts the clock
    let s = newRouteState(0);
    s = nextRoute(s, bad, 0).state;
    s = nextRoute(s, H(), 5000).state;
    expect(nextRoute(s, bad, 9000).action).toBeNull();
    expect(run(s, bad, 9000, 20_000).at).toBe(17_000);
  });
  it('after "no TURN" stops asking for 2 minutes, then asks again', () => {
    const bad = H({ rttMs: 900 });
    let s = noteTurnResult(newRouteState(0), false, 1000);
    expect(run(s, bad, 1000, 100_000).action).toBeNull();
    s = newRouteState(0);
    s = noteTurnResult(s, false, 1000);
    expect(run(s, bad, 120_500, 135_000).action).toBe('turn');
  });
  it('bad on TURN goes direct only after 60 s on TURN', () => {
    const bad = H({ route: 'turn', rttMs: 900 });
    const r = run(newRouteState(0), bad, 0, 100_000);
    expect(r.action).toBe('direct');
    expect(r.at).toBe(60_000);
  });
  it('never changes twice within 20 s', () => {
    const bad = H({ rttMs: 900 });
    const a = run(newRouteState(0), bad, 0, 20_000);
    expect(a.action).toBe('turn');
    // still bad right after, on the same route: nothing for 20 s
    expect(run(a.s, bad, a.at + 1000, a.at + 19_000).action).toBeNull();
  });
  it('good for 2 min on TURN on the same network goes direct; not when it is elsewhere', () => {
    const good = H({ route: 'turn', sameLan: true });
    const r = run(newRouteState(0), good, 0, 200_000);
    expect(r.action).toBe('direct');
    expect(r.at).toBe(120_000);
    expect(run(newRouteState(0), H({ route: 'turn', sameLan: false }), 0, 400_000).action).toBeNull();
  });
  it('unknown route does nothing', () => {
    expect(run(newRouteState(0), H({ route: 'unknown', rttMs: 9999 }), 0, 60_000).action).toBeNull();
  });
});

describe('LinkMonitor', () => {
  it('samples, keeps health and asks for TURN once the link stays bad', async () => {
    let now = 0;
    const asked: [string, string][] = [];
    let changes = 0;
    let frames = 0;
    const pc = { getStats: async () => asMap(rep('srflx', 'srflx', [], 0.9, 'in', { frames: frames, lost: 0, recv: 100 })) };
    const m = new LinkMonitor((id, w) => asked.push([id, w]), () => changes++, undefined, () => now);
    m.watch('p1', () => pc, 'in');
    for (let i = 0; i < 5; i++) { await m.tick(); now += 3000; }
    expect(m.health('p1')?.route).toBe('internet');
    expect(m.health('p1')?.rttMs).toBe(900);
    expect(asked).toEqual([['p1', 'turn']]);
    expect(changes).toBeGreaterThan(0);
    m.unwatch('p1');
    expect(m.health('p1')).toBeNull();
    m.stop();
  });
});

describe('words', () => {
  it('chip labels and sentences', () => {
    expect(linkLabel(H())).toBe('Wi-Fi · 40 ms');
    expect(linkLabel(H({ route: 'internet', rttMs: 120 }))).toBe('Internet · 120 ms');
    expect(linkLabel(H({ route: 'turn', rttMs: 90 }))).toBe('Cloudflare · 90 ms');
    expect(linkLabel(null)).toBe('');
    expect(linkLevel(H())).toBe('ok');
    expect(linkLevel(H({ rttMs: 200 }))).toBe('slow');
    expect(linkLevel(H({ rttMs: 500 }))).toBe('bad');
    expect(linkSentence(H({ route: 'turn', rttMs: 90 }))).toContain('Cloudflare');
  });
});
