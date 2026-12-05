// Screen Capture in the desktop app: the pure parts (no Electron imports, so they can be tested).
//
// The page cannot pick a source by itself in Electron: `getDisplayMedia` is answered by the main process
// (`session.setDisplayMediaRequestHandler` in main.mjs). The page first POSTs its choice to `capture/choose`; the handler then
// takes that one pending choice, once, and answers with exactly that source. No choice pending: the request is refused.

/** A choice that was not used within this time is forgotten. */
export const PENDING_MS = 30_000;

/** Ids look like `screen:1:0` and `window:123456:0` (desktopCapturer). Anything else is refused. */
const ID_RE = /^(screen|window):[A-Za-z0-9_.:-]{1,120}$/;

/** The body of `capture/choose` -> `{ id, audio }`, or null when it is not a well-formed choice. */
export function validChoice(body) {
  if (!body || typeof body !== 'object' || typeof body.id !== 'string' || !ID_RE.test(body.id)) return null;
  return { id: body.id, audio: body.audio === true };
}

/** One pending choice at a time, used once. `now` is injected for tests. */
export function createPending(now = () => Date.now()) {
  let choice = null;
  let at = 0;
  return {
    set(c) {
      choice = c;
      at = now();
    },
    /** The choice, once (null when none is pending or it is too old). */
    take() {
      const c = choice;
      const fresh = c && now() - at <= PENDING_MS;
      choice = null;
      return fresh ? c : null;
    },
    has: () => choice !== null && now() - at <= PENDING_MS,
  };
}

/**
 * What `desktopCapturer.getSources` returned -> the list the in-app picker shows: id, name, kind, a small picture (data URL) and `self`
 * for RSMPS's own window. `selfId` is `win.getMediaSourceId()`. RSMPS's own window is always listed (a placeholder without a picture when
 * the system did not return it).
 */
export function toSourceList(sources, selfId) {
  const out = [];
  let hasSelf = false;
  for (const s of sources ?? []) {
    if (!s || typeof s.id !== 'string' || !ID_RE.test(s.id)) continue;
    let thumbnail = '';
    try {
      if (s.thumbnail && !s.thumbnail.isEmpty()) thumbnail = s.thumbnail.toDataURL();
    } catch {
      thumbnail = '';
    }
    const self = !!selfId && s.id === selfId;
    if (self) hasSelf = true;
    out.push({ id: s.id, name: self ? 'This RSMPS window' : String(s.name || 'Untitled').slice(0, 120), kind: s.id.startsWith('screen:') ? 'screen' : 'window', ...(self ? { self: true } : {}), thumbnail });
  }
  if (selfId && !hasSelf && ID_RE.test(selfId)) out.unshift({ id: selfId, name: 'This RSMPS window', kind: 'window', self: true, thumbnail: '' });
  const rank = (s) => (s.self ? 0 : s.kind === 'screen' ? 1 : 2);
  return out.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i).map((x) => x.s);
}

/** The sound of the whole computer can be shared on Windows only ('loopback'); elsewhere there is none. */
export function loopbackFor(platform, wantSound) {
  return wantSound && platform === 'win32' ? 'loopback' : undefined;
}
