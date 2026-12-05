import { useState } from 'react';
import { useApp } from '../../store/context';
import { openFeature } from '../../store/features';
import { CAMERA_SIZES, DEFAULT_VIRTUAL_OUT_SETTINGS, loadVirtualOutSettings, saveVirtualOutSettings, type VirtualOutSettings } from '../../store/virtualOut';
import { Note, Row, Section } from './ui';

/** Settings > Virtual camera & mic: the starting size, and the way to the Camera & mic panel where the switches are. */
export function VirtualOutSection() {
  const { io, ed } = useApp();
  const [s, setS] = useState<VirtualOutSettings>(() => loadVirtualOutSettings());
  const update = (patch: Partial<VirtualOutSettings>) => {
    // read again so a choice made in the Camera & mic panel meanwhile is not overwritten
    const next = { ...loadVirtualOutSettings(), ...patch };
    setS(next);
    saveVirtualOutSettings(next);
  };
  return (
    <Section
      title="Virtual camera & mic"
      intro="Your Output as a camera and a microphone that video-call and streaming apps can pick. Both start off each time; switch them on in the Camera & mic panel."
      onReset={() => update({ ...DEFAULT_VIRTUAL_OUT_SETTINGS })}
    >
      {!io.virtualOut.supported && <Note tone="warn">The virtual camera and mic need the desktop app.</Note>}
      <Row label="Camera size" hint="Most video calls look best at 720p." id="rs-set-vcs">
        <select id="rs-set-vcs" className="rs-select" value={s.size} onChange={(e) => update({ size: e.target.value })}>
          {CAMERA_SIZES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select>
      </Row>
      <Row label="Switch them on" hint="Opens the Camera & mic panel (the same as the button next to Go live).">
        <button type="button" className="rs-btn" disabled={!io.virtualOut.supported} onClick={() => { ed.openDialog(null); openFeature('vcam'); }}>Open Camera &amp; mic…</button>
      </Row>
    </Section>
  );
}
