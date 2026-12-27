import { useEffect, useState } from 'react';
import { CheckField } from '../components/fields';
import { Dialog } from '../dialogs/Dialog';
import { useApp, useEd } from '../store/context';
import { resolveProgramOutput } from '../store/editor';
import { useSelector } from '../store/createStore';
import { openFeature } from '../store/features';
import { CAMERA_SIZES, CAMERA_TEXT, OBS_STEPS, OBS_URL, V4L2_COMMANDS, cableAdvice, cameraNotice, getVirtualOut, loadVirtualOutSettings, micPickHint, onLabel, saveVirtualOutSettings, type VirtualOutSettings } from '../store/virtualOut';

const note = { margin: 0 } as const;

/** Use RSMPS in other apps: the Output as a camera and a microphone. Desktop app only. */
export function VirtualOutDialog() {
  const app = useApp();
  const { io, ed } = app;
  const vo = getVirtualOut(app);
  const ui = useSelector(vo.store, (s) => s);
  const [settings, setSettings] = useState<VirtualOutSettings>(() => loadVirtualOutSettings());
  const [copied, setCopied] = useState(false);
  const program = useEd((s) => resolveProgramOutput(s, io.registry, 'camera'));
  const programName = useEd((s) => { const n = s.graph.nodes.find((x) => x.id === program.id); return n ? n.label || io.registry.get(n.type)?.title || 'Output' : ''; });
  const close = () => openFeature(null);
  const platform = ui.status?.platform ?? '';
  const change = (patch: Partial<VirtualOutSettings>): VirtualOutSettings => {
    const next = { ...settings, ...patch };
    setSettings(next);
    saveVirtualOutSettings(next);
    return next;
  };

  useEffect(() => {
    void vo.refresh();
    const off = io.devices.onChanged(() => void vo.refresh());
    return off;
  }, [io, vo]);

  const notice = cameraNotice(ui.status);
  const camOn = ui.camera !== 'off';
  const micOn = ui.mic !== 'off';
  const cameraBlocked = notice === 'dev' || notice === 'obs' || notice === 'obs-camera';
  const cameraName = platform === 'darwin' ? 'OBS Virtual Camera' : 'RSMPS Camera';
  const advice = cableAdvice(platform);
  const targetLabel = ui.outputs.find((d) => d.id === ui.micTarget)?.label ?? '';

  const switchMic = (on: boolean) => {
    if (on) {
      // Sound first, still inside the click (browsers only start audio from a click), as Go live does.
      try {
        ed.ensureAudioOutput();
      } catch {
        /* nothing to wire: the microphone picks up sound when it starts */
      }
      void io.player.enableAudio().catch(() => ed.toast('The sound could not be started. The microphone gets project sound when it starts.', 'info'));
    }
    void vo.setMic(on, settings);
  };
  const copy = () => {
    void navigator.clipboard?.writeText(V4L2_COMMANDS).then(() => {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }, () => ed.toast('Could not copy. Select the commands and copy them by hand.', 'info'));
  };

  return (
    <Dialog
      title="Use RSMPS in other apps"
      onClose={close}
      width={520}
      footer={<button className="rs-btn rs-btn--primary" onClick={close}>Done</button>}
    >
      <p className="rs-dlg__note" style={note}>Your Output becomes a camera and a microphone that video-call and streaming apps can pick.</p>

      {program.several && programName && <p className="rs-dlg__note" style={note} role="note">More than one Output has Virtual camera switched on. Using {programName}.</p>}
      <div className="rs-dlg__sec">
        <CheckField value={camOn} onChange={(v) => { if (v) ed.ensureLiveRow('camera'); void vo.setCamera(v, settings); }} disabled={cameraBlocked} label="Camera for other apps" />
        {!camOn && !cameraBlocked && <p className="rs-dlg__note" style={note}>Other apps will see a webcam called {cameraName} that shows your Output.</p>}
        {notice === 'dev' && <p className="rs-dlg__note" style={note}>{CAMERA_TEXT[notice]}</p>}
        {(notice === 'obs' || notice === 'obs-camera') && (
          <>
            <p className="rs-dlg__note" style={note}>{CAMERA_TEXT[notice]}</p>
            <ol className="rs-dlg__note" style={{ margin: 0, paddingLeft: 20 }}>
              {OBS_STEPS.map((step) => <li key={step}>{step}</li>)}
            </ol>
            <div className="rs-dlg__row">
              {notice === 'obs' && <button className="rs-btn rs-btn--primary" onClick={() => window.open(OBS_URL, '_blank', 'noopener')}>Download OBS</button>}
              <button className="rs-btn" onClick={() => void vo.checkAgain()}>Check again</button>
            </div>
          </>
        )}
        {camOn && notice === 'setup' && (
          <>
            <div className="rs-dlg__row">
              <button className="rs-btn rs-btn--primary" disabled={ui.busy !== null} onClick={() => void vo.setup()}>{ui.busy === 'setup' ? 'Setting up…' : 'Set up the RSMPS Camera'}</button>
            </div>
            <p className="rs-dlg__note" style={note}>{CAMERA_TEXT.setup}</p>
          </>
        )}
        {camOn && notice === 'loopback' && (
          <>
            <p className="rs-dlg__note" style={note}>{CAMERA_TEXT.loopback}</p>
            <pre style={{ margin: 0, padding: 8, background: 'var(--bg-0)', border: '1px solid var(--line)', fontSize: 'var(--fs-sm)', whiteSpace: 'pre-wrap', wordBreak: 'break-all', userSelect: 'all' }}>{V4L2_COMMANDS}</pre>
            <div className="rs-dlg__row">
              <button className="rs-btn" onClick={copy}>{copied ? 'Copied' : 'Copy'}</button>
              <button className="rs-btn rs-btn--primary" onClick={() => void vo.checkAgain()}>Check again</button>
            </div>
          </>
        )}
        {camOn && notice === 'ffmpeg' && (
          <>
            <p className="rs-dlg__note" style={note}>{CAMERA_TEXT.ffmpeg}</p>
            <div className="rs-dlg__row">
              <button className="rs-btn" onClick={() => { close(); ed.openDialog('plugins'); }}>Install FFmpeg…</button>
              <button className="rs-btn" onClick={() => void vo.checkAgain()}>Check again</button>
            </div>
          </>
        )}
        {camOn && notice === 'pick' && (
          <>
            <p className="rs-dlg__note" style={note}>{ui.camera === 'starting' ? 'Starting the camera…' : `In your other app, pick the camera called ${cameraName}.`}</p>
            <select className="rs-select" aria-label="Camera size" value={settings.size} onChange={(e) => void vo.changeSize(change({ size: e.target.value }))}>
              {CAMERA_SIZES.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
            </select>
          </>
        )}
        {ui.cameraError && <p className="rs-dlg__note" role="alert" style={note}>{ui.cameraError}</p>}
        {platform === 'win32' && ui.status?.camera === 'ready' && (
          <button className="rs-btn rs-btn--ghost" style={{ alignSelf: 'flex-start' }} disabled={ui.busy !== null} onClick={() => void vo.remove()}>
            {ui.busy === 'remove' ? 'Removing…' : 'Remove the RSMPS Camera from this computer'}
          </button>
        )}
      </div>

      <div className="rs-dlg__sec">
        <CheckField value={micOn} onChange={switchMic} label="Microphone for other apps" />
        {!micOn && <p className="rs-dlg__note" style={note}>Sends the sound of your Output to other apps, as a microphone.</p>}
        {micOn && ui.mic === 'on' && (
          <p className="rs-dlg__note" style={note}>
            Sending the Output&apos;s sound to &quot;{targetLabel || 'your virtual cable'}&quot;. {micPickHint(platform, targetLabel)} You still hear it on your speakers as before.
          </p>
        )}
        {micOn && ui.mic !== 'on' && !ui.micTarget && platform === 'linux' && <p className="rs-dlg__note" style={note}>Making the RSMPS microphone…</p>}
        {micOn && ui.mic !== 'on' && !ui.micTarget && advice && (
          <>
            <p className="rs-dlg__note" style={note}>{advice.text}</p>
            <div className="rs-dlg__row">
              <button className="rs-btn rs-btn--primary" onClick={() => window.open(advice.url, '_blank', 'noopener')}>{advice.linkLabel}</button>
              <button className="rs-btn rs-btn--ghost" style={{ fontSize: 'var(--fs-sm)' }} onClick={() => void vo.checkAgain()}>Check again</button>
            </div>
          </>
        )}
        {micOn && ui.outputs.length > 0 && (
          <select className="rs-select" aria-label="Sound goes to" value={settings.micDevice} onChange={(e) => void vo.setMicDevice(change({ micDevice: e.target.value }))}>
            <option value="">Sound goes to: choose for me</option>
            {ui.outputs.map((d) => <option key={d.id} value={d.id}>Sound goes to: {d.label || 'Output'}</option>)}
          </select>
        )}
        {ui.micError && <p className="rs-dlg__note" role="alert" style={note}>{ui.micError}</p>}
        <p className="rs-dlg__note" style={note}>This sends the sound your Output plays. To add your voice, wire a Microphone node into your Output on the node graph.</p>
      </div>
    </Dialog>
  );
}

/** Transport: "Camera & mic" in the desktop app, with a small dot and what is on while something is. Nothing in the web version. */
export function VirtualOutButton() {
  const app = useApp();
  const vo = getVirtualOut(app);
  const ui = useSelector(vo.store, (s) => s);
  if (!vo.supported) return null;
  const label = onLabel(ui.camera === 'on', ui.mic === 'on');
  return (
    <button className="rs-btn" onClick={() => openFeature('vcam')} title="Send your Output to other apps as a camera and a microphone (Zoom, Discord, OBS, browsers)">
      {label ? (
        <>
          <span className="rs-tp__livedot" style={{ background: '#2fbf5b' }} />
          {label}
        </>
      ) : (
        'Camera & mic'
      )}
    </button>
  );
}
