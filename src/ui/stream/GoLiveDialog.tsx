import { useEffect, useState } from 'react';
import { CheckField } from '../components/fields';
import { Dialog } from '../dialogs/Dialog';
import { useApp, useEd } from '../store/context';
import { liveWarnings } from '../../engine/lib/work-mode';
import { useSelector } from '../store/createStore';
import { openFeature } from '../store/features';
import { getLive } from '../store/live';
import type { AudioDevice } from '../../engine/audio/api';
import { STREAM_QUALITIES, loadStreamSettings, qualityOf, saveStreamSettings, streamClock, MAX_DESTINATIONS, SERVICE_LABELS, defaultShape, destinationMissing, destinationsReady, needsAddress, newDestination, type StreamDestination, type StreamService, type StreamSettings } from '../store/stream';

const HELP: Record<StreamService, string> = {
  twitch: 'Twitch: Creator Dashboard > Settings > Stream > Primary Stream key.',
  youtube: 'YouTube Studio: Go live > Stream > Stream key. The broadcast starts when YouTube receives the picture.',
  tiktok: 'TikTok: open LIVE Producer on tiktok.com, copy the Server URL and Stream key. Not every account has them, and they change each time.',
  custom: 'Any service or server that takes RTMP: paste its address, and the stream key if it has a separate one.',
};
const SERVICE_LIST: StreamService[] = ['twitch', 'youtube', 'tiktok', 'custom'];

/** Go live: where to, in what quality, and the state of a running stream. Desktop app only (the menu entry is hidden elsewhere). */
export function GoLiveDialog() {
  const app = useApp();
  const { io, ed } = app;
  const stream = getLive(app).stream;
  const ui = useSelector(stream.store, (s) => s);
  const [settings, setSettings] = useState<StreamSettings>(() => loadStreamSettings());
  const [ffmpeg, setFfmpeg] = useState<boolean | null>(null);
  const [mics, setMics] = useState<AudioDevice[]>([]);
  const close = () => openFeature(null);
  const set = (patch: Partial<StreamSettings>) => setSettings((s) => ({ ...s, ...patch }));
  const q = qualityOf(settings.quality);
  const setDest = (id: string, patch: Partial<StreamDestination>) => setSettings((s) => ({ ...s, destinations: s.destinations.map((d) => (d.id === id ? { ...d, ...patch } : d)) }));
  const addDest = () =>
    setSettings((s) => {
      const used = new Set(s.destinations.map((d) => d.service));
      return s.destinations.length >= MAX_DESTINATIONS ? s : { ...s, destinations: [...s.destinations, newDestination(SERVICE_LIST.find((x) => !used.has(x)) ?? 'custom')] };
    });
  const removeDest = (id: string) => setSettings((s) => (s.destinations.length <= 1 ? s : { ...s, destinations: s.destinations.filter((d) => d.id !== id) }));
  const busy = ui.phase !== 'idle';
  const graph = useEd((s) => s.graph);
  const stutter = liveWarnings(graph, io.registry, (id) => io.processes.status(graph, id));

  useEffect(() => {
    let alive = true;
    void io.stream.info().then((i) => alive && setFfmpeg(i.available), () => alive && setFfmpeg(false));
    return () => {
      alive = false;
    };
  }, [io]);

  useEffect(() => {
    let alive = true;
    const load = () => void io.devices.list('audio-input').then((l) => alive && setMics(l), () => undefined);
    load();
    const off = io.devices.onChanged(load);
    return () => {
      alive = false;
      off();
    };
  }, [io]);

  const go = async () => {
    saveStreamSettings(settings);
    // Sound first, still inside the click (browsers only start audio from a click): a wire from a sound to an Audio Output if
    // there is none, then the audio engine. The stream then always has its sound.
    try {
      ed.ensureAudioOutput();
    } catch {
      /* nothing to wire: the stream still goes out, and picks up sound when it starts */
    }
    const audioOn = io.player.enableAudio().catch(() => ed.toast('The sound could not be started. The stream goes out without project sound for now.', 'info'));
    await audioOn;
    await stream.start(settings);
  };
  const ready = ffmpeg === true && destinationsReady(settings.destinations);
  const anyVertical = settings.destinations.some((d) => d.on && d.shape === 'vertical');

  return (
    <Dialog
      title="Go live"
      onClose={close}
      width={520}
      footer={
        <>
          <button className="rs-btn" onClick={close}>{busy ? 'Hide' : 'Close'}</button>
          {busy ? (
            <button className="rs-btn rs-btn--primary" disabled={ui.phase === 'stopping'} onClick={() => void stream.stop()}>
              {ui.phase === 'stopping' ? 'Stopping…' : 'End stream'}
            </button>
          ) : (
            <button className="rs-btn rs-btn--primary" disabled={!ready} onClick={() => void go()}>Go live</button>
          )}
        </>
      }
    >
      {ffmpeg === false && (
        <div className="rs-dlg__sec" role="alert">
          <p className="rs-dlg__note">Going live uses the FFmpeg add-on, which is not installed yet.</p>
          <div className="rs-dlg__row">
            <button className="rs-btn" onClick={() => { close(); ed.openDialog('plugins'); }}>Install FFmpeg…</button>
          </div>
        </div>
      )}
      {busy ? (
        <div className="rs-dlg__sec">
          <span className="rs-caps">{ui.phase === 'starting' ? 'Connecting' : 'On air'}</span>
          <p className="rs-dlg__note">
            {streamClock(ui.seconds)}
            {ui.kbps > 0 ? ` · ${(ui.kbps / 1000).toFixed(1)} Mbit/s` : ''}
            {ui.fps > 0 ? ` · ${Math.round(ui.fps)} fps` : ''}
          </p>
          <ul className="rs-dlg__note" style={{ listStyle: 'none', padding: 0, margin: 0 }} aria-label="Places you are streaming to">
            {ui.destinations.map((d, i) => (
              <li key={i} style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                <span aria-hidden style={{ width: 10, height: 10, borderRadius: 5, background: d.ok ? '#2fbf5b' : '#e5484d', flex: 'none' }} />
                <span>{d.label}: {d.ok ? (ui.phase === 'starting' ? 'connecting' : 'live') : `${d.error ?? 'stopped'} (the others keep going)`}</span>
              </li>
            ))}
          </ul>
          {(ui.behind || (ui.speed > 0 && ui.speed < 0.9)) && (
            <p className="rs-dlg__note" role="alert">The computer or the connection is not keeping up: viewers will see stutter. End the stream and pick a smaller size or a lower bitrate.</p>
          )}
          {ui.liveMode && <p className="rs-dlg__note">Live mode: time keeps running, no looping.</p>}
          <p className="rs-dlg__note">On air: the Output. The viewer is your private preview: look at any node without it going live. Keep this window visible: a minimised window stops drawing.</p>
        </div>
      ) : (
        <>
          {stutter.length > 0 && (
            <div className="rs-dlg__sec" role="note">
              <span className="rs-caps">These may stutter live:</span>
              <ul className="rs-dlg__note" style={{ margin: 0, paddingLeft: 18 }}>
                {stutter.slice(0, 6).map((w) => <li key={w.nodeId}><strong>{w.title}</strong>: {w.text}</li>)}
                {stutter.length > 6 && <li>and {stutter.length - 6} more</li>}
              </ul>
            </div>
          )}
          <div className="rs-dlg__sec">
            <span className="rs-caps">Where to</span>
            {settings.destinations.map((d) => {
              const missing = d.on ? destinationMissing(d) : null;
              return (
                <div key={d.id} className="rs-dlg__sec" style={{ border: '1px solid var(--rs-line, #3a3a3a)', borderRadius: 8, padding: 8, opacity: d.on ? 1 : 0.6 }}>
                  <div className="rs-dlg__row" style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
                    <label style={{ display: 'flex', gap: 6, alignItems: 'center' }}><input type="checkbox" checked={d.on} onChange={(e) => setDest(d.id, { on: e.target.checked })} aria-label={`Stream to ${SERVICE_LABELS[d.service]}`} />On</label>
                    <select className="rs-select" style={{ flex: 1, minWidth: 120 }} aria-label="Service" value={d.service} onChange={(e) => { const service = e.target.value as StreamService; setDest(d.id, { service, shape: defaultShape(service) }); }}>
                      {SERVICE_LIST.map((x) => <option key={x} value={x}>{SERVICE_LABELS[x]}</option>)}
                    </select>
                    {settings.destinations.length > 1 && <button className="rs-btn" onClick={() => removeDest(d.id)}>Remove</button>}
                  </div>
                  {needsAddress(d.service) && (
                    <input className="rs-input" type="text" spellCheck={false} placeholder={d.service === 'tiktok' ? 'Server URL (rtmp:// or rtmps://)' : 'rtmp://server/app'} aria-label="Stream address" value={d.url} onChange={(e) => setDest(d.id, { url: e.target.value })} />
                  )}
                  <input className="rs-input" type="password" autoComplete="off" spellCheck={false} placeholder={d.service === 'custom' ? 'Stream key (if separate)' : 'Stream key'} aria-label="Stream key" value={d.key} onChange={(e) => setDest(d.id, { key: e.target.value })} />
                  {needsAddress(d.service) && (
                    <select className="rs-select" aria-label="Picture shape" value={d.shape} onChange={(e) => setDest(d.id, { shape: e.target.value === 'vertical' ? 'vertical' : 'same' })}>
                      <option value="same">Same as the picture</option>
                      <option value="vertical">Vertical (TikTok)</option>
                    </select>
                  )}
                  <p className="rs-dlg__note">{missing ? `${missing} ` : null}{HELP[d.service]}</p>
                </div>
              );
            })}
            {settings.destinations.length < MAX_DESTINATIONS && <button className="rs-btn" onClick={addDest}>+ Add another place</button>}
            <p className="rs-dlg__note">Stream keys are like passwords to your channel: they go only to FFmpeg on this computer.</p>
            <CheckField value={settings.remember} onChange={(v) => set({ remember: v })} label="Remember the key on this computer" />
          </div>
          <div className="rs-dlg__sec">
            <span className="rs-caps">Quality</span>
            <select className="rs-select" aria-label="Stream size" value={settings.quality} onChange={(e) => set({ quality: e.target.value, kbps: 0 })}>
              {STREAM_QUALITIES.map((x) => <option key={x.id} value={x.id}>{x.label}</option>)}
            </select>
            <label className="rs-dlg__note" style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              Video bitrate
              <input className="rs-input" style={{ width: 90 }} type="number" min={200} max={51000} step={100} aria-label="Video bitrate in kilobits per second" value={settings.kbps || q.kbps} onChange={(e) => set({ kbps: Math.max(0, Math.round(Number(e.target.value) || 0)) })} />
              kbit/s
            </label>
            <p className="rs-dlg__note">The picture is fitted into {q.width} × {q.height} with black bars where it has another shape.{anyVertical ? ' Vertical places get the middle of it, cut to 9:16 with no bars.' : ''} Sound from your project is included automatically.</p>
          </div>
          <div className="rs-dlg__sec">
            <span className="rs-caps">Sound</span>
            <select className="rs-select" aria-label="Microphone in the stream" value={settings.mic} onChange={(e) => set({ mic: e.target.value })}>
              <option value="">Microphone in the stream: None</option>
              <option value="default">Microphone in the stream: System default</option>
              {mics.filter((d) => d.id && d.id !== 'default').map((d) => <option key={d.id} value={d.id}>Microphone in the stream: {d.label || 'Microphone'}</option>)}
            </select>
            <p className="rs-dlg__note">Your voice goes into the stream only. You won&apos;t hear yourself, so there is no echo.</p>
            <CheckField value={settings.live} onChange={(v) => set({ live: v })} label="Live: keep time running (no looping)" />
            <p className="rs-dlg__note">Animations carry on from where they are instead of starting over. Cameras and microphones are always live.</p>
          </div>
          {ui.error && <p className="rs-dlg__note" role="alert">Last stream: {ui.error}</p>}
        </>
      )}
    </Dialog>
  );
}

/** Transport: "Go live" in the desktop app, a red clock while on air. Nothing in the web version. */
export function GoLiveButton() {
  const app = useApp();
  const stream = getLive(app).stream;
  const ui = useSelector(stream.store, (s) => s);
  if (!stream.supported) return null;
  if (ui.phase === 'idle') {
    return (
      <button className="rs-btn" onClick={() => openFeature('golive')} title="Stream the output with its sound to Twitch, YouTube, TikTok or any RTMP address, all at once">
        Go live
      </button>
    );
  }
  return (
    <button className="rs-btn rs-tp__live" onClick={() => openFeature('golive')} title="On air. Click for details or to end the stream.">
      <span className="rs-tp__livedot" /> LIVE {streamClock(ui.seconds)}
    </button>
  );
}
