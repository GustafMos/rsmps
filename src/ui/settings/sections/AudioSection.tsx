import { useEffect, useState } from 'react';
import { useDevices } from '../../components/DeviceField';
import { useApp } from '../../store/context';
import { useSelector } from '../../store/createStore';
import { audioOutputStore, chooseAudioOutput, outputOptions } from '../../transport/AudioOutputSelect';
import { resetAppSettings, setAppSettings, useAppSettings } from '../prefs';
import { Note, Row, Section } from './ui';

/** A short soft beep through the chosen output, so the choice can be heard. Uses its own audio context; nothing in the project is played. */
async function beep(outputId: string): Promise<void> {
  const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctx) throw new Error('This browser cannot play sound.');
  const ctx = new Ctx();
  try {
    const sink = (ctx as AudioContext & { setSinkId?: (id: string) => Promise<void> }).setSinkId;
    if (outputId && sink) await sink.call(ctx, outputId).catch(() => undefined);
    await ctx.resume();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    const t = ctx.currentTime;
    osc.frequency.value = 523;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(0.18, t + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.7);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.75);
    await new Promise((r) => setTimeout(r, 850));
  } finally {
    void ctx.close();
  }
}

export function AudioSection() {
  const { io, ed } = useApp();
  const s = useAppSettings();
  const { devices: mics, generic } = useDevices('audio-input');
  const chosenOut = useSelector(audioOutputStore, (v) => v);
  const canOut = io.devices.canChooseAudioOutput();
  const [outs, setOuts] = useState<{ id: string; label: string }[]>([]);
  useEffect(() => {
    if (!canOut) return;
    let alive = true;
    const refresh = () => void io.devices.list('audio-output').then((d) => alive && setOuts(d));
    refresh();
    const off = io.devices.onChanged(refresh);
    return () => {
      alive = false;
      off();
    };
  }, [io, canOut]);

  const namesHidden = generic || mics.length === 0 || mics.some((d) => !d.label);
  const allow = async () => {
    try {
      const st = await navigator.mediaDevices.getUserMedia({ audio: true });
      st.getTracks().forEach((t) => t.stop());
      ed.toast('Microphone allowed. The devices now show their names.', 'ok');
    } catch {
      ed.toast('The microphone was not allowed. Allow it in the browser address bar, then try again.', 'error');
    }
  };
  const known = !s.microphone || mics.some((d) => d.id === s.microphone);

  return (
    <Section
      title="Sound"
      onReset={() => {
        resetAppSettings(['microphone']);
        void chooseAudioOutput(io, '');
      }}
    >
      <Row label="Microphone" hint="Used by Microphone nodes that are left on “System default”. A node with its own choice keeps it." id="rs-set-mic">
        <select id="rs-set-mic" className="rs-select" value={s.microphone} onChange={(e) => setAppSettings({ microphone: e.target.value })}>
          <option value="">System default</option>
          {mics.filter((d) => d.id !== '').map((d) => (
            <option key={d.id} value={d.id}>{d.label || 'Unnamed microphone'}</option>
          ))}
          {!known && <option value={s.microphone}>Chosen microphone (not connected)</option>}
        </select>
        {namesHidden && (
          <>
            <Note>Devices are listed with names after you allow the microphone once.</Note>
            <button type="button" className="rs-btn" onClick={() => void allow()}>Allow the microphone</button>
          </>
        )}
      </Row>
      {canOut && (
        <Row label="Sound output" hint="Where the sound plays. Same choice as the sound menu under the picture." id="rs-set-out">
          <select
            id="rs-set-out"
            className="rs-select"
            value={chosenOut}
            onChange={(e) => void chooseAudioOutput(io, e.target.value).then((ok) => !ok && ed.toast('Could not play to that device. The sound stays on the system default.', 'error'))}
          >
            {outputOptions(outs, chosenOut).map((d) => (
              <option key={d.id} value={d.id}>{d.label}</option>
            ))}
          </select>
        </Row>
      )}
      <Row label="Test sound" hint="Plays a short soft beep so you can check the speakers.">
        <button type="button" className="rs-btn" onClick={() => void beep(canOut ? chosenOut : '').catch((e: unknown) => ed.toast(e instanceof Error ? e.message : 'Could not play the test sound.', 'error'))}>Play a test sound</button>
      </Row>
    </Section>
  );
}
