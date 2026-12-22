/**
 * The Screen Wall page: a device joins the wall by QR, shows its wall code (so one photo of all screens places it), then shows its part of
 * the picture the organiser sends as ONE video, cropped with a CSS matrix. Small and dependency-free (only ../shared and ./wall-logic).
 * Everything the relay or the organiser sends is data: it is validated in wall-logic.ts and only ever used as numbers or as textContent.
 */
import type { FromScreen, Signal } from '../shared/protocol';
import { PHOTO_CHUNK, codeRectOnScreen, photoMessages, wallCellWhite } from '../shared/wall';
import { LINK_REPORT_MS, PHOTO_MAX_SIDE, WALL_TEXT, defaultName, initialWall, jitterTarget, linkFromStats, parseWallLocation, photoSize, pictureStyle, reduceWall, treeDiff, viewOf, wallReconnectDelay, wallWsUrl, type LinkMemory, type WallEvent, type WallState } from './wall-logic';
import { clientIdOr, iceFrom, iceHasTurn, iceUrl, routeWant, STUN_ONLY } from './logic';
import { enterFullScreen, layoutBox, mountFullScreenBar, type FullBar } from './wall-fullscreen';
import { TouchCollector, normalizeTouch } from './wall-touch';
import type { TouchPoint } from '../shared/wall';

const $ = <T extends HTMLElement>(id: string) => document.getElementById(id) as T;
const loc = parseWallLocation(window.location);
const CLIENT_KEY = 'wall.client';
const STARTED_KEY = 'wall.started.' + loc.room;
const randomBytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
let client = '';
try {
  client = clientIdOr(sessionStorage.getItem(CLIENT_KEY), randomBytes);
  sessionStorage.setItem(CLIENT_KEY, client);
} catch { client = clientIdOr(null, randomBytes); }

let state: WallState = initialWall();
let ws: WebSocket | null = null;
let pc: RTCPeerConnection | null = null;
let channel: RTCDataChannel | null = null;
let iceServers: RTCIceServer[] = [{ urls: 'stun:stun.l.google.com:19302' }];
let pending: RTCIceCandidateInit[] = [];
let attempt = 0;
let timer: number | undefined;
let wake: { release: () => Promise<void> } | null = null;
let resizeTimer: number | undefined;
let lastSize = '';
/** passing the picture on: where this screen's picture comes from (null = the organiser) and the screens it feeds */
interface Kid { pc: RTCPeerConnection; pending: RTCIceCandidateInit[] }
const kidTries = new Map<string, number>();
let stream: MediaStream | null = null;
const kids = new Map<string, Kid>();
let linkMem: LinkMemory | null = null;
let linkTimer: number | undefined;
let fsBar: FullBar | undefined;
const touches = new TouchCollector();
let touchTimer: number | undefined;

const send = (m: FromScreen) => { if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(m)); };
const size = () => ({ ...layoutBox(document.body, window), dpr: Math.round((window.devicePixelRatio || 1) * 100) / 100 });
function sendHello() {
  const s = size();
  lastSize = `${s.w}x${s.h}`;
  send({ t: 'hello', name: defaultName(s.w, s.h), client, ...s });
}

function drawCode() {
  const { w, h, dpr } = size();
  const c = $('code') as HTMLCanvasElement;
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  if (c.width !== pw || c.height !== ph) { c.width = pw; c.height = ph; }
  const ctx = c.getContext('2d');
  if (!ctx) return;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  const r = codeRectOnScreen(w, h);
  const cell = r.size / 6;
  ctx.fillStyle = '#000';
  for (let y = 0; y < 6; y++)
    for (let x = 0; x < 6; x++)
      if (!wallCellWhite(state.code, x, y)) ctx.fillRect(r.x + x * cell - 0.25, r.y + y * cell - 0.25, cell + 0.5, cell + 0.5);
}

// ---- touches: fingers on the picture go back to the organiser (data channel when this screen has one, else the relay socket) ----
function sendTouch(p: TouchPoint[] | null) {
  if (!p) return;
  const m: FromScreen = { t: 'touch', p };
  if (channel && channel.readyState === 'open') {
    try { channel.send(JSON.stringify(m)); return; } catch { /* closed meanwhile: the socket carries it */ }
  }
  send(m);
}
function touchTick() {
  sendTouch(touches.tick(performance.now()));
  if (!touches.active) { clearInterval(touchTimer); touchTimer = undefined; }
}
function releaseTouches() {
  sendTouch(touches.releaseAll(performance.now()));
  clearInterval(touchTimer);
  touchTimer = undefined;
}
function bindTouch(el: HTMLElement) {
  const at = (e: PointerEvent) => normalizeTouch(e.clientX, e.clientY, document.body.getBoundingClientRect());
  el.addEventListener('pointerdown', (e) => {
    if (viewOf(state) !== 'picture') return;
    const pos = at(e);
    if (!pos) return;
    e.preventDefault();
    try { el.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    sendTouch(touches.down(e.pointerId, pos.x, pos.y, performance.now()));
    if (touches.active && touchTimer === undefined) touchTimer = window.setInterval(touchTick, 33);
  });
  el.addEventListener('pointermove', (e) => {
    const pos = at(e);
    if (pos) sendTouch(touches.move(e.pointerId, pos.x, pos.y, performance.now()));
  });
  const lift = (e: PointerEvent) => {
    sendTouch(touches.up(e.pointerId, performance.now()));
    if (!touches.active) { clearInterval(touchTimer); touchTimer = undefined; }
  };
  el.addEventListener('pointerup', lift);
  el.addEventListener('pointercancel', lift);
  el.addEventListener('contextmenu', (e) => e.preventDefault());
}

function render() {
  const v = viewOf(state);
  if (v !== 'picture' && touches.active) releaseTouches();
  const vis = (id: string, on: boolean) => { $(id).hidden = !on; };
  vis('join', v === 'join');
  vis('stage', v === 'picture');
  vis('code', v === 'code');
  vis('num', v === 'code' && state.n > 0);
  vis('moved', v === 'code' && state.moved);
  vis('info', v === 'wait' || v === 'stopped' || v === 'blank');
  vis('photo', v === 'camera');
  fsBar?.update(v);
  $('joinTitle').textContent = WALL_TEXT.join;
  $('joinHint').textContent = WALL_TEXT.joinHint;
  $('photoLabel').textContent = WALL_TEXT.camera;
  $('photoHint').textContent = WALL_TEXT.cameraHint;
  $('moved').textContent = WALL_TEXT.moved;
  if (v === 'code') {
    drawCode();
    $('num').textContent = String(state.n);
  }
  if (v === 'wait') $('infoText').textContent = state.operator ? WALL_TEXT.waiting : WALL_TEXT.noOperator;
  else if (v === 'stopped') $('infoText').textContent = state.message;
  else if (v === 'blank') $('infoText').textContent = '';
  const net = $('net');
  net.hidden = state.connected || state.phase !== 'live';
  net.textContent = WALL_TEXT.lost;
  const pic = $('pic') as HTMLVideoElement;
  const st = pictureStyle(state);
  pic.hidden = !st || v !== 'picture';
  if (st) { pic.style.width = st.width; pic.style.height = st.height; pic.style.transform = st.transform; }
  if (v === 'picture') void pic.play().catch(() => { /* muted autoplay normally works */ });
}

function dispatch(ev: WallEvent) {
  const r = reduceWall(state, ev);
  state = r.state;
  const fx = r.fx;
  if (fx.hello) sendHello();
  if (fx.signal && state.parent === null) void onSignal(fx.signal, null);
  if (fx.peerSignal) void onPeerSignal(fx.peerSignal.peer, fx.peerSignal.data);
  if (fx.tree) onTree(fx.tree);
  if (fx.delay !== undefined) applyDelay();
  if (fx.teardown) teardown();
  if (fx.reconnect) scheduleReconnect();
  render();
}

// ---- relay socket ----
function connect() {
  if (state.phase === 'stopped' || !loc.room) return;
  clearTimeout(timer);
  let sock: WebSocket;
  try { sock = new WebSocket(wallWsUrl(loc.relay, loc.room)); } catch { scheduleReconnect(); return; }
  ws = sock;
  sock.onopen = () => { if (ws === sock) { attempt = 0; dispatch({ type: 'socket-open' }); } };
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
  timer = window.setTimeout(connect, wallReconnectDelay(attempt++));
}

// ---- video: the operator offers, this side answers ----
function closePc() {
  linkMem = null;
  if (pc) { pc.onicecandidate = null; pc.onconnectionstatechange = null; pc.ontrack = null; pc.ondatachannel = null; pc.close(); pc = null; }
  channel = null;
  pending = [];
}

/** TURN costs the relay's owner bandwidth: ask for it only once, after a direct connection failed. The operator then offers again and the new connection uses it. */
let turnAsked = false;
async function fetchTurnOnce(conn: RTCPeerConnection) {
  if (turnAsked) return;
  turnAsked = true;
  try {
    const r = await fetch(iceUrl(loc.relay, loc.room, true));
    if (r.ok) {
      const l = iceFrom(await r.json());
      if (l) { iceServers = l; try { conn.setConfiguration({ iceServers: l }); } catch { /* closed */ } }
    }
  } catch { /* keep STUN */ }
}

/** The organiser's delay manager asks for another route; it then offers again with an ICE restart and the new servers apply. */
async function changeRoute(want: 'turn' | 'direct') {
  if (want === 'direct') {
    iceServers = STUN_ONLY;
    turnAsked = false;
    try { pc?.setConfiguration({ iceServers }); } catch { /* closed */ }
    return;
  }
  let ok = false;
  try {
    const r = await fetch(iceUrl(loc.relay, loc.room, true));
    if (r.ok) {
      const j = await r.json();
      ok = iceHasTurn(j);
      const l = iceFrom(j);
      if (l) { iceServers = l; try { pc?.setConfiguration({ iceServers: l }); } catch { /* closed */ } }
    }
  } catch { /* keep STUN */ }
  turnAsked = ok;
  send({ t: 'route-result', turn: ok });
}

/** `via`: the screen the offer comes from, null = the organiser. Answers and candidates go back the same way. */
async function onSignal(data: Signal, via: string | null) {
  const reply = (d: Signal) => send(via === null ? { t: 'signal', data: d } : { t: 'peer-signal', peer: via, data: d });
  try {
    if ('sdp' in data) {
      if (data.sdp.type !== 'offer') return;
      closePc();
      const conn = new RTCPeerConnection({ iceServers });
      pc = conn;
      conn.onconnectionstatechange = () => { if (conn.connectionState === 'failed') void fetchTurnOnce(conn); };
      conn.onicecandidate = (e) => { if (pc === conn) reply({ candidate: e.candidate ? (e.candidate.toJSON() as RTCIceCandidateInit) : null }); };
      conn.ontrack = (e) => {
        const v = $('pic') as HTMLVideoElement;
        stream = e.streams[0] ?? new MediaStream([e.track]);
        v.srcObject = stream;
        void v.play().catch(() => { /* needs the tap, which happened */ });
        applyDelay();
        feedKids(e.track);
      };
      conn.ondatachannel = (e) => { if (pc === conn && e.channel.label === 'wall') channel = e.channel; };
      await conn.setRemoteDescription(data.sdp);
      for (const c of pending.splice(0)) await conn.addIceCandidate(c).catch(() => {});
      const answer = await conn.createAnswer();
      if (pc !== conn) return;
      await conn.setLocalDescription(answer);
      reply({ sdp: conn.localDescription!.toJSON() as RTCSessionDescriptionInit });
    } else if (data.candidate) {
      if (pc?.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
      else if (pending.length < 50) pending.push(data.candidate);
    }
  } catch { /* a bad signal: the organiser offers again */ }
}

// ---- passing the picture on: this screen is a parent of up to two screens ----
const peerSend = (peer: string, data: Signal) => send({ t: 'peer-signal', peer, data });

function applyTree(t: { parent: string | null; children: string[] }, prev: { parent: string | null; children: string[] }) {
  const d = treeDiff(prev, t);
  if (d.parentChanged) { closePc(); stream = null; }
  for (const id of d.closeChildren) { closeKid(id); kidTries.delete(id); }
  const track = stream?.getVideoTracks()[0];
  if (track) for (const id of d.openChildren) void offerKid(id, track);
}
let treeNow: { parent: string | null; children: string[] } = { parent: null, children: [] };
function onTree(t: { parent: string | null; children: string[] }) {
  const prev = treeNow;
  treeNow = t;
  applyTree(t, prev);
}

function closeKid(id: string) {
  const k = kids.get(id);
  if (!k) return;
  kids.delete(id);
  k.pc.onicecandidate = null; k.pc.onconnectionstatechange = null;
  try { k.pc.close(); } catch { /* already closed */ }
}

/** The received picture arrived (or changed): hand it to every child, without a new offer when the link already exists. */
function feedKids(track: MediaStreamTrack) {
  for (const id of treeNow.children) {
    const k = kids.get(id);
    const sender = k?.pc.getSenders().find((x) => x.track?.kind === 'video' || x.track === null);
    if (k && sender) void sender.replaceTrack(track).catch(() => closeKid(id));
    if (!k || !sender) void offerKid(id, track);
  }
}

async function offerKid(id: string, track: MediaStreamTrack) {
  closeKid(id);
  const conn = new RTCPeerConnection({ iceServers });
  const kid: Kid = { pc: conn, pending: [] };
  kids.set(id, kid);
  conn.addTransceiver(track, { direction: 'sendonly', streams: [stream ?? new MediaStream([track])] });
  conn.onicecandidate = (e) => { if (kids.get(id) === kid) peerSend(id, { candidate: e.candidate ? (e.candidate.toJSON() as RTCIceCandidateInit) : null }); };
  conn.onconnectionstatechange = () => {
    if (kids.get(id) !== kid) return;
    if (conn.connectionState === 'connected') kidTries.delete(id);
    if (conn.connectionState !== 'failed') return;
    // up to three more tries with fresh candidates; after that the organiser's delay manager moves this child elsewhere
    const n = (kidTries.get(id) ?? 0) + 1;
    kidTries.set(id, n);
    closeKid(id);
    if (n > 3) return;
    window.setTimeout(() => {
      const t = stream?.getVideoTracks()[0];
      if (t && treeNow.children.includes(id) && !kids.has(id)) void offerKid(id, t);
    }, 2000);
  };
  try {
    const offer = await conn.createOffer();
    if (kids.get(id) !== kid) return;
    await conn.setLocalDescription(offer);
    peerSend(id, { sdp: conn.localDescription!.toJSON() as RTCSessionDescriptionInit });
  } catch { /* the organiser sends the tree again on the next change */ }
}

async function onPeerSignal(peer: string, data: Signal) {
  try {
    if (peer === treeNow.parent) { await onSignal(data, peer); return; }
    const k = kids.get(peer);
    if (!k) return;
    if ('candidate' in data) {
      if (k.pc.remoteDescription && data.candidate) await k.pc.addIceCandidate(data.candidate).catch(() => {});
      else if (data.candidate && k.pending.length < 50) k.pending.push(data.candidate);
    } else if (data.sdp.type === 'answer' && k.pc.signalingState === 'have-local-offer') {
      await k.pc.setRemoteDescription(data.sdp);
      for (const c of k.pending.splice(0)) await k.pc.addIceCandidate(c).catch(() => {});
    }
  } catch { /* a bad signal from a peer: ignored, the link is retried */ }
}

/** Hold the picture back by the extra wait the organiser asked for (all screens then show the same moment). Not every browser has it. */
function applyDelay() {
  const target = jitterTarget(state.delayMs);
  for (const r of pc?.getReceivers() ?? []) {
    try { (r as RTCRtpReceiver & { jitterBufferTarget?: number | null }).jitterBufferTarget = target; } catch { /* not supported */ }
  }
}

/** Every few seconds: how is the link that brings this screen its picture? The organiser cannot see links between screens. */
function reportLink() {
  const conn = pc;
  if (!conn || conn.connectionState !== 'connected') return;
  void conn.getStats().then((rep) => {
    if (pc !== conn) return;
    const hadPrev = linkMem !== null;
    const r = linkFromStats(rep, linkMem, Date.now());
    linkMem = r.mem;
    if (hadPrev) send({ t: 'link', ...r.link }); // the first sample has nothing to compare with, so it is not sent
  }).catch(() => {});
}

// ---- joining, full screen, staying awake ----
async function join() {
  dispatch({ type: 'tap' });
  try { sessionStorage.setItem(STARTED_KEY, '1'); } catch { /* private mode */ }
  await enterFullScreen(document.documentElement); // iPhone Safari has none: the bar then says how (Add to Home Screen)
  void getWake();
  void ($('pic') as HTMLVideoElement).play().catch(() => {});
}
async function getWake() {
  try {
    const nav = navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } };
    if (nav.wakeLock && !wake) wake = await nav.wakeLock.request('screen');
    (wake as unknown as EventTarget | null)?.addEventListener?.('release', () => { wake = null; });
  } catch { /* not allowed or not supported */ }
}
function teardown() {
  clearTimeout(timer);
  clearInterval(linkTimer);
  clearInterval(touchTimer);
  touchTimer = undefined;
  for (const id of [...kids.keys()]) closeKid(id);
  kidTries.clear();
  closePc();
  void wake?.release().catch(() => {});
  wake = null;
  const s = ws; ws = null;
  try { s?.close(1000); } catch { /* already closed */ }
}

// ---- camera duty: one photo, downscaled here, sent over the data channel, never kept ----
async function sendPhoto(file: File) {
  const err = $('photoErr');
  err.textContent = '';
  if (!file.type.startsWith('image/') || file.size > 60 * 1024 * 1024) { err.textContent = 'That is not a usable photo. Try again.'; return; }
  if (!channel || channel.readyState !== 'open') { err.textContent = 'Not connected to the organiser yet. Wait a moment and try again.'; return; }
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: 'from-image' });
    const s = photoSize(bmp.width, bmp.height, PHOTO_MAX_SIDE);
    const cv = document.createElement('canvas');
    cv.width = s.width; cv.height = s.height;
    cv.getContext('2d')!.drawImage(bmp, 0, 0, s.width, s.height);
    bmp.close();
    const blob = await new Promise<Blob | null>((ok) => cv.toBlob(ok, 'image/jpeg', 0.85));
    if (!blob) throw new Error('encode');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const ch = channel;
    ch.bufferedAmountLowThreshold = PHOTO_CHUNK * 8;
    for (const m of photoMessages(bytes)) {
      while (ch.bufferedAmount > PHOTO_CHUNK * 32) await new Promise<void>((r) => { ch.onbufferedamountlow = () => r(); setTimeout(r, 200); });
      if (ch.readyState !== 'open') throw new Error('closed');
      if (typeof m === 'string') ch.send(m); else ch.send(m as unknown as ArrayBuffer);
    }
    err.textContent = 'Sent. You can take another if the organiser asks.';
  } catch {
    err.textContent = 'The photo could not be sent. Try again.';
  }
}

// ---- boot ----
function boot() {
  $('join').addEventListener('click', () => void join());
  bindTouch($('stage'));
  ($('photoFile') as HTMLInputElement).addEventListener('change', (e) => {
    const f = (e.target as HTMLInputElement).files?.[0];
    if (f) void sendPhoto(f);
    (e.target as HTMLInputElement).value = '';
  });
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = window.setTimeout(() => {
      const s = size();
      if (`${s.w}x${s.h}` !== lastSize) dispatch({ type: 'resized' });
    }, 250);
  });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && touches.active) releaseTouches(); if (document.visibilityState === 'visible' && state.phase === 'live') { void getWake(); if (!ws) connect(); } });
  if (!loc.room) {
    state = { ...state, phase: 'stopped', message: 'This link has no wall in it. Scan the code on the organiser\'s screen again.' };
    render();
    return;
  }
  lastSize = `${size().w}x${size().h}`;
  fsBar = mountFullScreenBar({ onChange: () => window.dispatchEvent(new Event('resize')), getSize: () => size() });
  render();
  // a reload of this page in this tab goes on by itself (the person already agreed); full screen and keeping awake need a tap again
  let again = false;
  try { again = sessionStorage.getItem(STARTED_KEY) === '1'; } catch { /* ignore */ }
  void (async () => {
    try {
      const r = await fetch(iceUrl(loc.relay, loc.room));
      if (r.ok) { const l = iceFrom(await r.json()); if (l) iceServers = l; }
    } catch { /* keep the fallback */ }
  })();
  connect();
  linkTimer = window.setInterval(reportLink, LINK_REPORT_MS);
  if (again) dispatch({ type: 'tap' });
}
boot();
