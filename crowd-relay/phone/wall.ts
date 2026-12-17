/**
 * The Screen Wall page: a device joins the wall by QR, shows its wall code (so one photo of all screens places it), then shows its part of
 * the picture the organiser sends as ONE video, cropped with a CSS matrix. Small and dependency-free (only ../shared and ./wall-logic).
 * Everything the relay or the organiser sends is data: it is validated in wall-logic.ts and only ever used as numbers or as textContent.
 */
import type { FromScreen, Signal } from '../shared/protocol';
import { PHOTO_CHUNK, codeRectOnScreen, photoMessages, wallCellWhite } from '../shared/wall';
import { PHOTO_MAX_SIDE, WALL_TEXT, defaultName, initialWall, parseWallLocation, photoSize, pictureStyle, reduceWall, viewOf, wallReconnectDelay, wallWsUrl, type WallEvent, type WallState } from './wall-logic';
import { clientIdOr, iceFrom, iceHasTurn, iceUrl, routeWant, STUN_ONLY } from './logic';
import { enterFullScreen, layoutBox, mountFullScreenBar, type FullBar } from './wall-fullscreen';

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
let fsBar: FullBar | undefined;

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

function render() {
  const v = viewOf(state);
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
  if (fx.signal) void onSignal(fx.signal);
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

async function onSignal(data: Signal) {
  try {
    if ('sdp' in data) {
      if (data.sdp.type !== 'offer') return;
      closePc();
      const conn = new RTCPeerConnection({ iceServers });
      pc = conn;
      conn.onconnectionstatechange = () => { if (conn.connectionState === 'failed') void fetchTurnOnce(conn); };
      conn.onicecandidate = (e) => { if (pc === conn) send({ t: 'signal', data: { candidate: e.candidate ? (e.candidate.toJSON() as RTCIceCandidateInit) : null } }); };
      conn.ontrack = (e) => {
        const v = $('pic') as HTMLVideoElement;
        v.srcObject = e.streams[0] ?? new MediaStream([e.track]);
        void v.play().catch(() => { /* needs the tap, which happened */ });
      };
      conn.ondatachannel = (e) => { if (pc === conn && e.channel.label === 'wall') channel = e.channel; };
      await conn.setRemoteDescription(data.sdp);
      for (const c of pending.splice(0)) await conn.addIceCandidate(c).catch(() => {});
      const answer = await conn.createAnswer();
      if (pc !== conn) return;
      await conn.setLocalDescription(answer);
      send({ t: 'signal', data: { sdp: conn.localDescription!.toJSON() } });
    } else if (data.candidate) {
      if (pc?.remoteDescription) await pc.addIceCandidate(data.candidate).catch(() => {});
      else if (pending.length < 50) pending.push(data.candidate);
    }
  } catch { /* a bad signal: the organiser offers again */ }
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
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && state.phase === 'live') { void getWake(); if (!ws) connect(); } });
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
  if (again) dispatch({ type: 'tap' });
}
boot();
