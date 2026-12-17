/** The phone page: join a room, stream the camera to the organiser. Small and dependency-free (only ../protocol and ./logic). */
import type { FromPhone, PhoneStatus, Signal } from '../shared/protocol';
import { DEFAULT_TITLE, INTRO, KEEP_OPEN, clientIdOr, iceFrom, iceHasTurn, iceUrl, initialState, parseLocation, qualityParams, reconnectDelay, reduce, routeWant, STUN_ONLY, statusText, wsUrl, type PhoneEvent, type PhoneState } from './logic';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const loc = parseLocation(window.location);
const NAME_KEY = 'crowd.name';
const CAM_KEY = 'crowd.camera';
const CLIENT_KEY = 'crowd.client';
const STARTED_KEY = 'crowd.started.' + loc.room;
const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
/** This tab's id: the organiser recognises the phone after a reconnect or a page reload, and a removed person stays removed. */
let client = '';
try {
  client = clientIdOr(sessionStorage.getItem(CLIENT_KEY), randomBytes);
  sessionStorage.setItem(CLIENT_KEY, client);
} catch { client = clientIdOr(null, randomBytes); }
const rememberStarted = (on: boolean) => { try { if (on) sessionStorage.setItem(STARTED_KEY, '1'); else sessionStorage.removeItem(STARTED_KEY); } catch { /* private mode */ } };

let state: PhoneState = initialState();
let ws: WebSocket | null = null;
let pc: RTCPeerConnection | null = null;
let stream: MediaStream | null = null;
let iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
let facing: 'user' | 'environment' = 'environment';
let attempt = 0;
let timer: number | undefined;
let started = false;
let wake: { release: () => Promise<void> } | null = null;
let pendingCandidates: RTCIceCandidateInit[] = [];
let offerGen = 0;
let status: PhoneStatus = 'waiting';

const show = (id: 'intro' | 'live' | 'stopped') => {
  for (const s of ['intro', 'live', 'stopped']) $(s).hidden = s !== id;
};

function render() {
  if (state.phase === 'stopped') {
    show('stopped');
    $('stoppedMsg').textContent = state.message;
    // "Join again" only makes sense when the code is still good and the person was not sent away
    $('again').hidden = !state.again;
    return;
  }
  if (state.phase === 'intro') { show('intro'); return; }
  show('live');
  const bar = $('bar');
  const live = state.operator && state.status === 'live';
  bar.textContent = statusText(state.status, state.operator);
  bar.className = live ? 'live' : state.operator ? 'ok' : 'wait';
  $('net').hidden = state.connected;
}

function dispatch(ev: PhoneEvent) {
  const r = reduce(state, ev);
  state = r.state;
  const fx = r.fx;
  if (fx.title !== undefined) $('title').textContent = fx.title;
  if (fx.status) { status = fx.status; void applyQuality(); }
  if (fx.vibrate) { try { navigator.vibrate?.(200); } catch { /* not supported */ } }
  if (fx.signal) void onSignal(fx.signal);
  if (fx.teardown) teardown();
  if (fx.reconnect) scheduleReconnect();
  render();
}

// ---- relay socket ----
function send(m: FromPhone) {
  if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m));
}

function connect() {
  if (state.phase === 'stopped') return;
  clearTimeout(timer);
  let sock: WebSocket;
  try { sock = new WebSocket(wsUrl(loc.relay, loc.room)); } catch { scheduleReconnect(); return; }
  ws = sock;
  sock.onopen = () => {
    if (ws !== sock) return;
    attempt = 0;
    dispatch({ type: 'socket-open' });
    if (started) { sendHello(); void startOffer(); }
  };
  sock.onmessage = (e) => {
    if (ws !== sock || typeof e.data !== 'string') return;
    const want = routeWant(e.data);
    if (want) void changeRoute(want);
    else dispatch({ type: 'message', text: e.data });
  };
  sock.onclose = (e) => { if (ws === sock) { ws = null; dispatch({ type: 'socket-close', code: e.code }); } };
  sock.onerror = () => { /* onclose follows */ };
}

function scheduleReconnect() {
  clearTimeout(timer);
  timer = window.setTimeout(connect, reconnectDelay(attempt++));
}

function sendHello() {
  send({ t: 'hello', name: ($('name') as HTMLInputElement).value.trim().slice(0, 24), camera: stream ? facing : 'none', client });
}

// ---- camera ----
async function openCamera(): Promise<void> {
  stream?.getTracks().forEach((t) => t.stop());
  stream = await navigator.mediaDevices.getUserMedia({
    audio: false,
    video: { facingMode: { ideal: facing }, width: { ideal: 1280 }, height: { ideal: 720 } },
  });
  const v = $('preview') as HTMLVideoElement;
  v.srcObject = stream;
  v.play().catch(() => { /* muted autoplay normally works */ });
  v.classList.toggle('mirror', facing === 'user');
}

// ---- video connection ----
function closePc() {
  if (pc) { pc.onicecandidate = null; pc.onconnectionstatechange = null; pc.close(); pc = null; }
  pendingCandidates = [];
}

/** TURN costs the relay's owner bandwidth: ask for it only once, after a direct connection failed. */
let turnAsked = false;
async function fetchTurnOnce() {
  if (turnAsked) return;
  turnAsked = true;
  try {
    const r = await fetch(iceUrl(loc.relay, loc.room, true));
    if (r.ok) { const l = iceFrom(await r.json()); if (l) iceServers = l; }
  } catch { /* keep STUN */ }
}

/** The organiser's delay manager asks for another route: TURN (Cloudflare) when the link is slow, STUN only when it can go direct again. */
async function changeRoute(want: 'turn' | 'direct') {
  if (!started || state.phase !== 'live') return;
  if (want === 'turn') {
    let ok = false;
    try {
      const r = await fetch(iceUrl(loc.relay, loc.room, true));
      if (r.ok) { const j = await r.json(); ok = iceHasTurn(j); const l = iceFrom(j); if (l) iceServers = l; }
    } catch { /* keep what we have */ }
    turnAsked = ok;
    send({ t: 'route-result', turn: ok });
    if (!ok) return;
  } else {
    iceServers = STUN_ONLY;
    turnAsked = false;
  }
  void startOffer();
}

async function startOffer() {
  if (!stream || state.phase !== 'live') return;
  closePc();
  const gen = ++offerGen;
  const conn = new RTCPeerConnection({ iceServers });
  pc = conn;
  const track = stream.getVideoTracks()[0];
  conn.addTransceiver(track, { direction: 'sendonly', streams: [stream] });
  conn.onicecandidate = (e) => { if (pc === conn) send({ t: 'signal', data: { candidate: e.candidate ? (e.candidate.toJSON() as RTCIceCandidateInit) : null } }); };
  conn.onconnectionstatechange = () => {
    if (pc !== conn) return;
    if (conn.connectionState === 'connected') void applyQuality();
    if (conn.connectionState === 'failed') void (async () => { await fetchTurnOnce(); void startOffer(); })();
  };
  try {
    const offer = await conn.createOffer();
    if (gen !== offerGen) return;
    await conn.setLocalDescription(offer);
    if (gen !== offerGen) return;
    send({ t: 'signal', data: { sdp: conn.localDescription!.toJSON() } });
    void applyQuality();
  } catch { /* a later reconnect or failure retries */ }
}

async function onSignal(data: Signal) {
  if (!pc) return;
  try {
    if ('sdp' in data) {
      if (data.sdp.type !== 'answer' || pc.signalingState !== 'have-local-offer') return;
      await pc.setRemoteDescription(data.sdp);
      for (const c of pendingCandidates.splice(0)) await pc.addIceCandidate(c).catch(() => {});
    } else if (data.candidate) {
      if (pc.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
      else pendingCandidates.push(data.candidate);
    }
  } catch { /* ignore a bad signal */ }
}

async function applyQuality() {
  const sender = pc?.getSenders().find((s) => s.track?.kind === 'video');
  if (!sender) return;
  const q = qualityParams(status);
  try {
    const p = sender.getParameters();
    if (!p.encodings || !p.encodings.length) p.encodings = [{}];
    const e = p.encodings[0];
    e.maxBitrate = q.maxBitrate;
    e.scaleResolutionDownBy = q.scale;
    e.maxFramerate = q.maxFramerate;
    await sender.setParameters(p);
  } catch { /* before negotiation setParameters can fail: retried when connected */ }
}

// ---- actions ----
async function start() {
  const btn = $('start') as HTMLButtonElement;
  btn.disabled = true;
  $('err').textContent = '';
  try {
    localStorage.setItem(NAME_KEY, ($('name') as HTMLInputElement).value);
    localStorage.setItem(CAM_KEY, facing);
  } catch { /* private mode */ }
  try {
    await openCamera();
  } catch (e) {
    btn.disabled = false;
    const denied = (e as DOMException)?.name === 'NotAllowedError';
    $('err').textContent = denied
      ? 'The camera is blocked. Allow the camera for this page in your browser settings, then press Start again.'
      : 'The camera could not be started. Close other apps that use the camera and try again.';
    return;
  }
  started = true;
  rememberStarted(true); // a reload of this page in this tab goes on by itself: the person already agreed
  dispatch({ type: 'start' });
  void getWake();
  if (ws && ws.readyState === WebSocket.OPEN) { dispatch({ type: 'socket-open' }); sendHello(); void startOffer(); }
  else if (!ws) connect();
}

async function switchCamera() {
  const next = facing === 'environment' ? 'user' : 'environment';
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: next }, width: { ideal: 1280 }, height: { ideal: 720 } } });
    const track = s.getVideoTracks()[0];
    const sender = pc?.getSenders().find((x) => x.track?.kind === 'video');
    if (sender) await sender.replaceTrack(track);
    stream?.getTracks().forEach((t) => t.stop());
    stream = s;
    facing = next;
    const v = $('preview') as HTMLVideoElement;
    v.srcObject = s;
    v.classList.toggle('mirror', facing === 'user');
    void applyQuality();
    sendHello();
  } catch {
    $('err2').textContent = 'Could not switch the camera.';
    setTimeout(() => ($('err2').textContent = ''), 4000);
  }
}

function teardown() {
  started = false;
  rememberStarted(false);
  clearTimeout(timer);
  offerGen++;
  closePc();
  stream?.getTracks().forEach((t) => t.stop());
  stream = null;
  ($('preview') as HTMLVideoElement).srcObject = null;
  void wake?.release().catch(() => {});
  wake = null;
  const s = ws;
  ws = null;
  try { s?.close(1000); } catch { /* already closed */ }
}

function stop() {
  send({ t: 'bye' });
  dispatch({ type: 'stop' });
}

function joinAgain() {
  state = initialState();
  attempt = 0;
  ($('start') as HTMLButtonElement).disabled = false;
  render();
  connect();
}

async function getWake() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    if (nav.wakeLock && !wake) wake = await nav.wakeLock.request('screen');
    (wake as unknown as EventTarget | null)?.addEventListener?.('release', () => { wake = null; });
  } catch { /* not allowed or not supported */ }
}

document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !started || state.phase !== 'live') return;
  void getWake();
  const track = stream?.getVideoTracks()[0];
  if (!track || track.readyState === 'ended' || track.muted) {
    try { await openCamera(); } catch { return; }
    if (ws && ws.readyState === WebSocket.OPEN) { sendHello(); void startOffer(); }
  }
  if (!ws) connect();
});

// ---- boot ----
async function boot() {
  $('introText').textContent = INTRO;
  $('title').textContent = DEFAULT_TITLE;
  $('keep').textContent = KEEP_OPEN;
  try {
    ($('name') as HTMLInputElement).value = localStorage.getItem(NAME_KEY) ?? '';
    if (localStorage.getItem(CAM_KEY) === 'user') facing = 'user';
  } catch { /* ignore */ }
  ($('facing') as HTMLSelectElement).value = facing;
  $('facing').addEventListener('change', () => { facing = ($('facing') as HTMLSelectElement).value as 'user' | 'environment'; });
  $('start').addEventListener('click', () => void start());
  $('stop').addEventListener('click', stop);
  $('switch').addEventListener('click', () => void switchCamera());
  $('again').addEventListener('click', joinAgain);
  if (!loc.room) {
    state = { phase: 'stopped', message: 'This code has ended. Scan the code on the screen again.', again: false };
    render();
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    $('err').textContent = 'This browser cannot use the camera here. Open the link in Safari (iPhone) or Chrome (Android).';
    ($('start') as HTMLButtonElement).disabled = true;
  }
  render();
  try {
    const r = await fetch(iceUrl(loc.relay, loc.room));
    if (r.ok) { const l = iceFrom(await r.json()); if (l) iceServers = l; }
  } catch { /* keep the fallback */ }
  connect();
  let again = false;
  try { again = sessionStorage.getItem(STARTED_KEY) === '1'; } catch { /* ignore */ }
  if (again && navigator.mediaDevices) void start(); // reloaded while sharing: pick up again
}
void boot();
