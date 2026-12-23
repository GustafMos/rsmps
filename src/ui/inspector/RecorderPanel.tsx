import { useMemo } from 'react';
import { findLiveInputs, recorderFeeds } from '../../engine/lib/take-graph';
import { bestQualityChoices } from '../../engine/lib/work-mode';
import { useApp, useEd } from '../store/context';
import { useSelector } from '../store/createStore';
import { getLive } from '../store/live';
import { formatRemaining, recordLabel, recorderSettings } from '../store/recorder';
import { RenderQualityList } from './RenderQualityList';

/** Inspector section of the Recorder node: Record what flows through it into a clip in Media. `fullId` is the node's path id. */
export function RecorderPanel({ fullId, params }: { fullId: string; params: Readonly<Record<string, unknown>> }) {
  const app = useApp();
  const recorder = getLive(app).recorder;
  const ui = useSelector(recorder.store, (s) => s);
  const mine = ui.nodeId === fullId;
  const recording = mine && ui.phase === 'recording';
  const rendering = mine && ui.phase === 'rendering';
  const settings = recorderSettings(params);
  const smooth = ui.phase === 'idle' ? settings.quality === 'smooth' : ui.smooth;
  const left = formatRemaining(ui.remaining);
  const graph = useEd((s) => s.graph);
  const projectId = useEd((s) => s.activeProject);
  // the take is offered on the Recorder that made it, in the project it was recorded in
  const hasTake = ui.phase === 'idle' && ui.take?.nodeId === fullId && ui.take.projectId === projectId;
  const toProject = settings.whenDone === 'project';
  const listed = ui.phase === 'idle' && settings.quality === 'smooth' && settings.render === 'best' && !toProject;
  /** What "Best" raises for this Recorder's clip; null while there is nothing to say (no live picture feeds it). */
  const choices = useMemo(
    () => (listed && findLiveInputs(graph, fullId).length ? bestQualityChoices(graph, app.io.registry, recorderFeeds(graph, fullId)) : null),
    [listed, graph, fullId, app.io.registry],
  );
  const where = `Up to 30 minutes. Saved to Media${settings.download ? ' and as a file' : ''}.`;
  return (
    <div className="rs-insp__sec">
      <div className="rs-caps">Record</div>
      <div className="rs-insp__actions">
        <button
          className={`rs-btn${recording ? ' is-on' : ''}`}
          disabled={ui.phase === 'saving' || ui.phase === 'rendering'}
          title={recording ? (smooth ? 'Stop: the clip is then rendered and saved to Media' : 'Stop and save the clip to Media') : 'Shows this node in the viewer, starts playback and records it with the sound into a clip in Media'}
          onClick={() => recorder.toggle(fullId, settings)}
        >
          {recordLabel(ui, mine)}
        </button>
        <button
          className="rs-btn"
          disabled={ui.phase === 'saving' || ui.phase === 'rendering' || ui.picture}
          title="Save one picture of what goes through this node, at full quality, to Media"
          onClick={() => void recorder.takePicture(fullId, settings)}
        >
          {ui.picture ? 'Saving…' : 'Take picture'}
        </button>
        {rendering && (
          <button className="rs-btn rs-btn--danger" title="Stop rendering. The raw camera clip stays in Media and can be rendered again" onClick={() => recorder.cancelRender()}>
            Cancel
          </button>
        )}
        {hasTake && (
          <>
            <button className="rs-btn" title="A copy of this project with the recorded clip in place of the camera" onClick={() => void recorder.openAsProject()}>
              Open as new project
            </button>
            <button className="rs-btn" title="Make the clip from the raw camera clip of the last take, with the effects as they are now" onClick={() => recorder.renderAgain(settings)}>
              Render again
            </button>
          </>
        )}
        {ui.lastName && ui.phase === 'idle' && (
          <button className="rs-btn" title={`Save ${ui.lastName} as a video file on this device`} onClick={() => recorder.saveLast()}>
            Save last clip as file
          </button>
        )}
      </div>
      {rendering && (
        <div className="rs-dlg__bar" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(ui.progress * 100)}>
          <div style={{ width: `${Math.round(ui.progress * 100)}%` }} />
        </div>
      )}
      <p className="rs-insp__hint">
        {rendering
          ? `Rendering the effects onto the recording, every frame${left ? `, ${left}` : ''}. This can take longer than the recording itself. Keep this page open and on screen.`
          : recording && smooth
            ? `Recording the camera itself${settings.time === 'run' ? '; time runs on until you stop' : '; the project loops'}. The preview may stutter. ${toProject ? 'When you stop, the copy opens.' : 'The clip is made when you stop.'}`
            : recording
              ? settings.time === 'run'
                ? 'Recording. Time runs on until you stop; Stop saves the clip.'
                : 'Recording. The project loops; Stop saves the clip.'
              : settings.quality === 'seen'
                ? `Records what the viewer shows. ${where}`
                : toProject
                  ? 'Records the camera. When you stop, a copy of this project opens with that clip in it.'
                  : `${settings.auto ? 'With a camera wired in, effects' : 'Effects'} are added when you stop, so the clip is smooth. ${where}`}
      </p>
      {choices && (
        <>
          <p className="rs-insp__hint">
            {choices.length ? 'Preview settings stay as they are. When you stop, these are raised for the clip. Switch one off if its low quality is the look:' : 'Everything that feeds it is already at its best settings.'}
          </p>
          {choices.length > 0 && <RenderQualityList choices={choices} />}
        </>
      )}
      <p className="rs-insp__hint">Take picture saves one still of it at full size{settings.download ? ', as a file on this device and in Media' : ', in Media'}. It works while recording too.</p>
      {mine && ui.notes.map((n) => (
        <p key={n} className="rs-insp__hint">{n}</p>
      ))}
    </div>
  );
}
