import { useState } from 'react';
import { useDevices } from '../../components/DeviceField';
import { useApp } from '../../store/context';
import { DEFAULT_STREAM_SETTINGS, STREAM_QUALITIES, loadStreamSettings, saveStreamSettings, type StreamSettings } from '../../store/stream';
import { Note, NumBox, Row, Section, Switch } from './ui';

export function StreamingSection() {
  const { io, ed } = useApp();
  const [s, setS] = useState<StreamSettings>(() => loadStreamSettings());
  const { devices: mics } = useDevices('audio-input');
  const update = (patch: Partial<StreamSettings>) => {
    // read again so an edit made in the Go live panel meanwhile is not overwritten
    const next = { ...loadStreamSettings(), ...patch };
    setS(next);
    saveStreamSettings(next);
  };
  const quality = STREAM_QUALITIES.find((q) => q.id === s.quality) ?? STREAM_QUALITIES[0];
  const forgetKeys = () => {
    const next = { ...loadStreamSettings(), remember: false, destinations: loadStreamSettings().destinations.map((d) => ({ ...d, key: '' })) };
    setS(next);
    saveStreamSettings(next);
    ed.toast('Saved stream keys were forgotten.', 'ok');
  };
  return (
    <Section title="Going live" intro="Starting points for Go live. You can still change them each time you go live." onReset={() => { const d = { ...DEFAULT_STREAM_SETTINGS, destinations: loadStreamSettings().destinations }; setS(d); saveStreamSettings(d); }}>
      {!io.stream.supported && <Note tone="warn">Going live needs the desktop app.</Note>}
      <Row label="Quality" hint="Bigger pictures need a faster internet connection." id="rs-set-sq">
        <select id="rs-set-sq" className="rs-select" value={s.quality} onChange={(e) => update({ quality: e.target.value })}>
          {STREAM_QUALITIES.map((q) => <option key={q.id} value={q.id}>{q.label}</option>)}
        </select>
      </Row>
      <Row label="Data rate (kbit/s)" hint={s.kbps === 0 ? `0 means the suggested ${quality.kbps}.` : 'Higher is sharper but needs more upload speed.'}>
        <NumBox label="Data rate in kilobits per second" value={s.kbps} min={0} max={51000} onCommit={(kbps) => update({ kbps: Math.round(kbps) })} />
      </Row>
      <Row label="Microphone in the stream" hint="Your voice is added to the stream, not played through the speakers." id="rs-set-sm">
        <select id="rs-set-sm" className="rs-select" value={s.mic} onChange={(e) => update({ mic: e.target.value })}>
          <option value="">No microphone</option>
          <option value="default">System default</option>
          {mics.filter((d) => d.id !== '').map((d) => <option key={d.id} value={d.id}>{d.label || 'Unnamed microphone'}</option>)}
        </select>
      </Row>
      <Row label="Live mode" hint="Time keeps running while you stream instead of looping.">
        <Switch label="Live mode" on={s.live} onChange={(live) => update({ live })} />
      </Row>
      <Row label="Remember stream keys" hint="A stream key works like a password for your channel. Keep this off on a shared computer.">
        <Switch label="Remember stream keys" on={s.remember} onChange={(remember) => update({ remember })} />
      </Row>
      <Row label="Saved stream keys" hint="Wipes every stream key kept on this computer.">
        <button type="button" className="rs-btn rs-btn--danger" onClick={forgetKeys}>Forget saved stream keys</button>
      </Row>
    </Section>
  );
}
