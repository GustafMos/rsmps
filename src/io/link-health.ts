/**
 * Delay manager: how good is the video link to one phone or screen, and should it switch route?
 *
 * No new chatter: WebRTC's own receiver reports (RTCP) are the "got it" feedback, and `getStats()` on the operator's peer connection already
 * holds them. Every few seconds `deriveHealth` turns a stats report into a small `LinkHealth`, and `nextRoute` decides (pure, tested) whether to
 * ask the device for Cloudflare TURN or to go back to a direct route. `LinkMonitor` runs both for many devices; the callers send the answer.
 */

export type LinkRoute = 'wifi' | 'internet' | 'turn' | 'unknown';

export interface LinkHealth {
  route: LinkRoute;
  /** Round trip in ms, null when no number is known yet. */
  rttMs: number | null;
  /** Packets lost, percent of the last few seconds (0-100). */
  lossPct: number;
  /** Frames per second over the last interval (0 when none). */
  fps: number;
  /** Time since frames last advanced (Crowd Cameras only; a still Screen Wall picture sends no new frames, so it stays 0 there). */
  stalledMs: number;
  /** The other end looks to be on this device's own network (same /24 or same public address): a direct route is likely to work. */
  sameLan: boolean;
}

/** What `deriveHealth` keeps between two samples. */
export interface StatsMemory {
  at: number;
  frames: number;
  lost: number;
  received: number;
  lastFrameAt: number;
}

type Stat = Record<string, unknown> & { type?: string; id?: string };
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' ? v : null);

const statsList = (report: unknown): Stat[] => {
  if (!report) return [];
  const r = report as { values?: () => Iterable<Stat>; forEach?: (f: (s: Stat) => void) => void };
  if (typeof r.values === 'function') return [...r.values()];
  const out: Stat[] = [];
  if (typeof r.forEach === 'function') r.forEach((s) => out.push(s));
  return out;
};

const v4 = (a: string | null): string | null => {
  const m = a ? /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.\d{1,3}$/.exec(a) : null;
  return m ? `${m[1]}.${m[2]}.${m[3]}` : null;
};

/** Pure: a stats report (Map-like or array) in, health + the memory for the next sample out. `dir`: 'in' = this side receives video (Crowd Cameras), 'out' = it sends (Screen Wall). */
export function deriveHealth(report: unknown, prev: StatsMemory | null, now: number, dir: 'in' | 'out'): { health: LinkHealth; mem: StatsMemory } {
  const list = statsList(report);
  const byId = new Map(list.map((s) => [str(s.id) ?? '', s]));
  const transport = list.find((s) => s.type === 'transport' && str(s.selectedCandidatePairId));
  let pair = transport ? byId.get(str(transport.selectedCandidatePairId)!) : undefined;
  pair ??= list.find((s) => s.type === 'candidate-pair' && (s.selected === true || (s.nominated === true && s.state === 'succeeded')));
  const local = pair ? byId.get(str(pair.localCandidateId) ?? '') : undefined;
  const remote = pair ? byId.get(str(pair.remoteCandidateId) ?? '') : undefined;
  const lt = str(local?.candidateType);
  const rt = str(remote?.candidateType);
  let route: LinkRoute = 'unknown';
  if (lt && rt) route = lt === 'relay' || rt === 'relay' ? 'turn' : lt === 'host' && rt === 'host' ? 'wifi' : 'internet';

  const remoteIn = list.find((s) => s.type === 'remote-inbound-rtp' && (str(s.kind) ?? str(s.mediaType)) !== 'audio');
  let rtt = num(pair?.currentRoundTripTime);
  if (rtt === null) rtt = num(remoteIn?.roundTripTime);
  const rttMs = rtt === null ? null : Math.round(rtt * 1000);

  const video = (s: Stat) => (str(s.kind) ?? str(s.mediaType)) !== 'audio';
  const inb = list.find((s) => s.type === 'inbound-rtp' && video(s));
  const outb = list.find((s) => s.type === 'outbound-rtp' && video(s));
  const frames = dir === 'in' ? (num(inb?.framesDecoded) ?? 0) : (num(outb?.framesSent) ?? num(outb?.framesEncoded) ?? 0);
  const lost = dir === 'in' ? (num(inb?.packetsLost) ?? 0) : 0;
  const received = dir === 'in' ? (num(inb?.packetsReceived) ?? 0) : 0;

  let lossPct = 0;
  if (dir === 'in') {
    if (prev) {
      const dl = Math.max(0, lost - prev.lost);
      const dr = Math.max(0, received - prev.received);
      lossPct = dl + dr > 0 ? (dl / (dl + dr)) * 100 : 0;
    }
  } else {
    lossPct = (num(remoteIn?.fractionLost) ?? 0) * 100;
  }

  let fps = 0;
  let lastFrameAt = prev?.lastFrameAt ?? now;
  if (prev && now > prev.at) {
    const df = frames - prev.frames;
    if (df > 0) { fps = (df * 1000) / (now - prev.at); lastFrameAt = now; }
  }
  const stalledMs = dir === 'in' ? Math.max(0, now - lastFrameAt) : 0;

  // same network? a host candidate in the same /24, or the same public address on both ends
  let sameLan = false;
  const locals = list.filter((s) => s.type === 'local-candidate');
  const remotes = list.filter((s) => s.type === 'remote-candidate');
  const addr = (s: Stat) => str(s.address) ?? str(s.ip);
  const hostNets = new Set(locals.filter((s) => s.candidateType === 'host').map((s) => v4(addr(s))).filter(Boolean));
  const pubs = new Set(locals.filter((s) => s.candidateType === 'srflx').map(addr).filter(Boolean));
  for (const s of remotes) {
    const a = addr(s);
    if (s.candidateType === 'host' && hostNets.has(v4(a))) sameLan = true;
    if (s.candidateType === 'srflx' && a && pubs.has(a)) sameLan = true;
  }
  if (route === 'wifi') sameLan = true;

  return {
    health: { route, rttMs, lossPct: Math.round(lossPct * 10) / 10, fps: Math.round(fps * 10) / 10, stalledMs, sameLan },
    mem: { at: now, frames, lost, received, lastFrameAt },
  };
}

// ---- deciding ---------------------------------------------------------------------------------------------------------

export interface RouteOptions {
  rttBadMs: number;
  lossBadPct: number;
  stalledBadMs: number;
  /** a link must be bad this long, continuously, before anything changes */
  badForMs: number;
  /** at least this long between two changes for one device */
  cooldownMs: number;
  /** a link on TURN is tried direct again after this long, when it is bad */
  turnRetryMs: number;
  /** a link on TURN that has been good this long and looks to be on the same network goes direct again (saves TURN data) */
  goodBackMs: number;
  /** after "no TURN" (no key, budget used up) do not ask again for this long */
  noTurnMs: number;
}

export const ROUTE_DEFAULTS: RouteOptions = {
  rttBadMs: 400,
  lossBadPct: 8,
  stalledBadMs: 4000,
  badForMs: 8000,
  cooldownMs: 20_000,
  turnRetryMs: 60_000,
  goodBackMs: 120_000,
  noTurnMs: 120_000,
};

export interface RouteState {
  badSince: number | null;
  goodSince: number | null;
  turnSince: number | null;
  lastChangeAt: number;
  turnUnavailableUntil: number;
}

export const newRouteState = (now: number): RouteState => ({ badSince: null, goodSince: null, turnSince: null, lastChangeAt: now - 1e9, turnUnavailableUntil: 0 });

export const isBad = (h: LinkHealth, o: RouteOptions = ROUTE_DEFAULTS): boolean =>
  (h.rttMs !== null && h.rttMs > o.rttBadMs) || h.lossPct > o.lossBadPct || h.stalledMs > o.stalledBadMs;

/** Pure: one new sample in, the new state and what to ask the device (if anything) out. */
export function nextRoute(st: RouteState, h: LinkHealth, now: number, opts: RouteOptions = ROUTE_DEFAULTS): { state: RouteState; action: 'turn' | 'direct' | null } {
  const s: RouteState = { ...st };
  if (h.route === 'unknown') { s.badSince = null; s.goodSince = null; return { state: s, action: null }; }
  const bad = isBad(h, opts);
  if (bad) { s.badSince ??= now; s.goodSince = null; } else { s.goodSince ??= now; s.badSince = null; }
  if (h.route === 'turn') s.turnSince ??= now; else s.turnSince = null;
  if (now - s.lastChangeAt < opts.cooldownMs) return { state: s, action: null };
  const act = (a: 'turn' | 'direct') => {
    s.lastChangeAt = now;
    s.badSince = null;
    s.goodSince = null;
    return { state: s, action: a };
  };
  if (bad && s.badSince !== null && now - s.badSince >= opts.badForMs) {
    if (h.route !== 'turn') return now < s.turnUnavailableUntil ? { state: s, action: null } : act('turn');
    if (s.turnSince !== null && now - s.turnSince >= opts.turnRetryMs) return act('direct');
  }
  if (!bad && h.route === 'turn' && h.sameLan && s.goodSince !== null && now - s.goodSince >= opts.goodBackMs) return act('direct');
  return { state: s, action: null };
}

/** The device answered a 'turn' request: false = no TURN (no key or the budget is used up), so do not ask again for a while. */
export function noteTurnResult(st: RouteState, turn: boolean, now: number, opts: RouteOptions = ROUTE_DEFAULTS): RouteState {
  return turn ? st : { ...st, turnUnavailableUntil: now + opts.noTurnMs };
}

// ---- running it ---------------------------------------------------------------------------------------------------------

export const SAMPLE_MS = 3000;

interface Watched {
  getPc: () => { getStats(): Promise<unknown> } | null;
  dir: 'in' | 'out';
  pcSeen: unknown;
  mem: StatsMemory | null;
  route: RouteState;
  health: LinkHealth | null;
}

/** Samples the connection of each watched device every 3 s, keeps its health, and tells `ask` when to change route. */
export class LinkMonitor {
  private items = new Map<string, Watched>();
  private timer: ReturnType<typeof setInterval> | null = null;
  constructor(
    private ask: (id: string, want: 'turn' | 'direct') => void,
    private changed: () => void,
    private opts: RouteOptions = ROUTE_DEFAULTS,
    private clock: () => number = Date.now,
  ) {}

  watch(id: string, getPc: Watched['getPc'], dir: 'in' | 'out'): void {
    if (this.items.has(id)) return;
    this.items.set(id, { getPc, dir, pcSeen: null, mem: null, route: newRouteState(this.clock()), health: null });
    if (!this.timer) this.timer = setInterval(() => void this.tick(), SAMPLE_MS);
  }

  unwatch(id: string): void {
    this.items.delete(id);
    if (!this.items.size && this.timer) { clearInterval(this.timer); this.timer = null; }
  }

  stop(): void {
    this.items.clear();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }

  health(id: string): LinkHealth | null {
    return this.items.get(id)?.health ?? null;
  }

  turnResult(id: string, turn: boolean): void {
    const w = this.items.get(id);
    if (w) w.route = noteTurnResult(w.route, turn, this.clock(), this.opts);
  }

  /** One sampling round (the timer calls it; tests call it directly). */
  async tick(): Promise<void> {
    let any = false;
    for (const [id, w] of [...this.items]) {
      const pc = w.getPc();
      if (!pc) { if (w.health) { w.health = null; any = true; } continue; }
      if (pc !== w.pcSeen) { w.pcSeen = pc; w.mem = null; }
      let report: unknown;
      try { report = await pc.getStats(); } catch { continue; }
      if (this.items.get(id) !== w) continue;
      const now = this.clock();
      const { health, mem } = deriveHealth(report, w.mem, now, w.dir);
      w.mem = mem;
      const was = w.health;
      w.health = health;
      if (!was || was.route !== health.route || was.rttMs !== health.rttMs || was.lossPct !== health.lossPct || Math.abs(was.fps - health.fps) >= 1 || (was.stalledMs > 0) !== (health.stalledMs > 0)) any = true;
      const r = nextRoute(w.route, health, now, this.opts);
      w.route = r.state;
      if (r.action) this.ask(id, r.action);
    }
    if (any) this.changed();
  }
}

// ---- words for the chip ---------------------------------------------------------------------------------------------

export type LinkLevel = 'ok' | 'slow' | 'bad';
export const linkLevel = (h: LinkHealth, o: RouteOptions = ROUTE_DEFAULTS): LinkLevel =>
  isBad(h, o) ? 'bad' : (h.rttMs !== null && h.rttMs > 150) || h.lossPct > 2 ? 'slow' : 'ok';

const ROUTE_LABEL: Record<LinkRoute, string> = { wifi: 'Wi-Fi', internet: 'Internet', turn: 'Cloudflare', unknown: '' };
/** "Wi-Fi · 40 ms", "Cloudflare · 90 ms"; '' while nothing is known. */
export function linkLabel(h: LinkHealth | null | undefined): string {
  if (!h || h.route === 'unknown') return '';
  return h.rttMs === null ? ROUTE_LABEL[h.route] : `${ROUTE_LABEL[h.route]} · ${h.rttMs} ms`;
}
/** Plain words for the tooltip and the screen reader. */
export function linkSentence(h: LinkHealth | null | undefined): string {
  if (!h || h.route === 'unknown') return 'Connection not measured yet';
  const way = h.route === 'wifi' ? 'directly on the same Wi-Fi' : h.route === 'turn' ? 'through Cloudflare (a relay, used when the direct way is slow)' : 'directly over the internet';
  const lvl = linkLevel(h);
  const how = lvl === 'ok' ? 'Good' : lvl === 'slow' ? 'A little slow' : 'Slow';
  const lag = h.rttMs === null ? '' : `, delay about ${h.rttMs} ms`;
  const loss = h.lossPct >= 1 ? `, ${Math.round(h.lossPct)} % of packets lost` : '';
  return `${how}: connected ${way}${lag}${loss}`;
}
