import { useState } from 'react';
import { effectiveDuration } from '../../engine/graph';
import type { InputSchema, OutputSchema } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { FPS_HINT, LOOP_HINT, clockFieldView, lengthHint, patchLoop, patchLoops } from '../transport/clockFields';
import { CheckField, SelectField } from '../components/fields';
import { FILL_CACHE_HINT, fillCacheText } from '../../io/fill-cache';
import { FillCacheSwitch } from '../transport/FillCacheSwitch';
import { MemoryMeter } from '../transport/MemoryMeter';
import { ProcessesButton } from '../transport/ProcessesButton';
import { RenderPause } from '../transport/RenderPause';
import { Readout, Scrubber } from '../transport/Transport';
import { RecordButton } from '../timeline/RecordButton';
import { useApp, useEd, usePlayer } from '../store/context';
import { PREVIEW_SCALES, currentPreviewScale, savePreviewScale, type PreviewScale } from './deviceDefaults';
import { Sheet } from './Sheet';

const hasAudioSockets = (def: { outputs: unknown; inputs: unknown } | undefined): boolean =>
  !!def && (Object.values(def.outputs as OutputSchema).some((o) => o.type === 'audio') || Object.values(def.inputs as InputSchema).some((i) => i.type === 'audio'));

/**
 * The transport on a phone: play, the time and scrub bar, loop, and a "…" for the rest (fps, length, pause rendering, processes,
 * memory, preview scale, audio). Same player and same Scrubber as the desktop transport, just fewer things on one row.
 */
export function PhoneTransport() {
  const { io, ed } = useApp();
  const playing = usePlayer((s) => s.playing);
  const loop = useEd((s) => s.graph.project.loop);
  const keepGoing = useEd((s) => !!s.graph.project.keepGoing);
  const [more, setMore] = useState(false);
  const hasAudio = useEd((s) => s.graph.nodes.some((n) => hasAudioSockets(io.registry.get(n.type))));
  const audio = usePlayer((s) => s.audio);
  // Sound needs a tap before the phone allows it (and the microphone needs its permission): never hide that button in the "…" sheet.
  const needsTap = (hasAudio || audio.needed) && (!audio.running || audio.interrupted);
  return (
    <footer className="rs-ptp">
      <button className={`rs-btn rs-btn--icon rs-ptp__play${playing ? ' is-on' : ''}`} onClick={() => io.player.toggle()} aria-label={playing ? 'Pause' : 'Play'}>
        <Icon name={playing ? 'pause' : 'play'} size={20} />
      </button>
      {needsTap && (
        <button
          className="rs-btn rs-btn--primary rs-ptp__audio"
          onClick={() => {
            if (!audio.interrupted) ed.ensureAudioOutput();
            io.player.enableAudio().catch((e) => ed.toast(`Audio: ${e instanceof Error ? e.message : String(e)}`, 'error'));
          }}
          aria-label={audio.micNodes > 0 ? 'Enable audio and microphone' : 'Enable audio'}
          title={audio.micNodes > 0 ? 'Turn on sound and the microphone (the browser will ask to allow it)' : 'Turn on sound'}
        >
          <Icon name="volume" size={18} /> <span className="rs-ptp__audioword">{audio.micNodes > 0 && !audio.interrupted ? 'Mic' : 'Sound'}</span>
        </button>
      )}
      <Readout />
      <Scrubber />
      <FillCacheSwitch compact />
      <button className={`rs-btn rs-btn--icon${loop ? ' rs-ptp__loop is-on' : ' rs-ptp__loop'}${keepGoing ? ' is-na' : ''}`} onClick={() => ed.setProject({ loop: !loop })} role="switch" aria-checked={loop} aria-label="Loop" title="Loop: every animated node repeats exactly over the Loop length">
        <Icon name="loop" size={18} />
      </button>
      <button className="rs-btn rs-btn--icon" onClick={() => setMore(true)} aria-label="More playback settings" aria-haspopup="dialog">
        <Icon name="more" size={18} />
      </button>
      {more && <TransportSheet onClose={() => setMore(false)} />}
    </footer>
  );
}

function TransportSheet({ onClose }: { onClose: () => void }) {
  const { io, ed } = useApp();
  const project = useEd((s) => s.graph.project);
  const lengthSet = useEd((s) => effectiveDuration(s.graph, io.registry) !== null);
  const view = clockFieldView(project);
  const hasAudio = useEd((s) => s.graph.nodes.some((n) => hasAudioSockets(io.registry.get(n.type))));
  const audio = usePlayer((s) => s.audio);
  const fc = usePlayer((s) => s.fillCache);
  const [scale, setScale] = useState<PreviewScale>(() => currentPreviewScale());
  return (
    <Sheet title="Playback" onClose={onClose}>
      <div className="rs-sheet__grid">
        <NumberField label="Loop" value={view.loopSeconds} min={0.1} max={600} step={0.1} unit="s" defaultValue={4} title={LOOP_HINT} onChange={(v) => ed.setProject(patchLoop(project, v, lengthSet))} />
        <NumberField label="FPS" value={project.fps} min={1} max={120} integer defaultValue={24} title={FPS_HINT} onChange={(v) => ed.setProject({ fps: v })} />
        <div className="rs-sheet__span">
          {view.length.whole ? (
            <NumberField label="Length" value={view.length.value} min={1} max={100} integer unit={view.length.unit} defaultValue={1} disabled={lengthSet} title={lengthHint(true, lengthSet)} onChange={(v) => ed.setProject(patchLoops(project, v))} />
          ) : (
            <NumberField label="Length" value={view.length.value} min={0.1} max={600} step={0.1} unit="s" defaultValue={view.loopSeconds} disabled={lengthSet} title={lengthHint(false, lengthSet)} onChange={(v) => ed.setProject({ duration: v })} />
          )}
        </div>
        <div className="rs-sheet__span">
          <NumberField label="Frames" value={Math.max(1, Math.round(project.duration * project.fps))} min={1} max={600 * project.fps} integer defaultValue={4 * project.fps} disabled={lengthSet} title={lengthSet ? 'The length follows the Media Timeline' : 'The project length counted in frames'} onChange={(v) => ed.setProject({ duration: v / project.fps })} />
        </div>
        {(project.loops ?? 1) > 1 && <div className="rs-sheet__span"><NumberField label="Export x" value={project.loops ?? 1} min={1} max={100} integer unit="cycles" defaultValue={1} title="An older setting: how many times the project plays in an exported video or sound file. It multiplies the Length." onChange={(v) => ed.setProject({ loops: v })} /></div>}
      </div>
      <p className="rs-insp__hint">{view.length.whole ? 'Loop is how long one loop lasts. Length is how many loops the project runs. Changing fps does not change the speed.' : 'Loop is how long one loop lasts. This length is not a whole number of loops (an older project, or the Media Timeline sets it), so it is shown in seconds.'}</p>
      <div className="rs-sheet__row">
        <span className="rs-sheet__lbl">Keep going</span>
        <CheckField value={!!project.keepGoing} onChange={(v) => ed.setProject({ keepGoing: v })} label={project.keepGoing ? 'On: time never starts over' : 'Off'} />
      </div>
      <div className="rs-sheet__row">
        <span className="rs-sheet__lbl">Fill cache</span>
        <CheckField value={fc.on} onChange={(v) => io.player.setFillCache(v)} label={fc.on ? fillCacheText(fc) || 'On' : 'Off'} />
      </div>
      <p className="rs-insp__hint">{FILL_CACHE_HINT}</p>
      <div className="rs-sheet__row">
        <span className="rs-sheet__lbl">Preview scale</span>
        <SelectField
          label="Preview scale"
          value={String(scale)}
          options={PREVIEW_SCALES.map((s) => ({ value: String(s), label: s === 'auto' ? 'Auto (lower while playing)' : `${Math.round(s * 100)} %` }))}
          onChange={(v) => {
            const next: PreviewScale = v === 'auto' ? 'auto' : Number(v);
            setScale(next);
            savePreviewScale(io, next);
          }}
        />
      </div>
      <p className="rs-insp__hint">Phones start at a lower preview scale to stay smooth. "Full res" in the viewer renders the current frame once at final quality.</p>
      <div className="rs-sheet__actions">
        <RenderPause />
        <RecordButton compact />
        {(hasAudio || audio.needed) &&
          (!audio.running && !audio.interrupted ? (
            <button
              className="rs-btn rs-btn--primary"
              onClick={() => {
                ed.ensureAudioOutput(); // a clip with sound and no Audio Output yet: add one, wired
                io.player.enableAudio().catch((e) => ed.toast(`Audio: ${e instanceof Error ? e.message : String(e)}`, 'error'));
              }}
            >
              <Icon name="volume" /> Enable audio{audio.micNodes > 0 ? ' + mic' : ''}
            </button>
          ) : audio.interrupted ? (
            <button
              className="rs-btn rs-btn--primary"
              onClick={() => io.player.enableAudio().catch((e) => ed.toast(`Audio: ${e instanceof Error ? e.message : String(e)}`, 'error'))}
              title="The device paused the sound. Tap to start it again."
            >
              <Icon name="volume" /> Tap to turn sound back on
            </button>
          ) : (
            <span className="rs-tp__audio"><span className="rs-ps__dot" /> Audio on</span>
          ))}
      </div>
      <div className="rs-sheet__actions">
        <ProcessesButton />
        <MemoryMeter />
      </div>
    </Sheet>
  );
}
