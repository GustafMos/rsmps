import type { NodeInstance } from '../../engine/types';
import type { ProcessStatus } from '../../engine/process';
import type { AddonInfo, ProcessJob } from '../../io/api';
import { longClipNote, trackPlan } from '../../engine/nodes/transform/track-camera.node';
import { resolveNodeParams } from '../../engine/engine';
import { useAddons } from '../dialogs/AddonsSection';
import { Icon } from '../components/Icon';
import { isActiveJob } from '../lib/process';
import { useApp, useDef, useEd } from '../store/context';
import { useSelector } from '../store/createStore';
import { processStore } from '../store/processes';
import { add3dToThisShot, putObjectInThisShot, saveTrackFile, shotBlocker, trackBlocker } from '../store/cameraTrack';
import { CameraObjects } from './CameraObjects';
import { ProcessPanel } from './ProcessPanel';

/** Is the COLMAP add-on missing (either build)? Brush is not needed here. ['COLMAP'] or []. */
export function missingTrackAddons(list: AddonInfo[] | null): string[] {
  if (!list) return [];
  const ok = (id: string) => list.some((a) => a.id === id && a.state === 'installed');
  return ok('colmap') || ok('colmap-cuda') ? [] : ['COLMAP'];
}

/** The sentence above the buttons. Pure (tested): says plainly what the node shows in each state. */
export function trackStateText(state: string, job: Pick<ProcessJob, 'state' | 'error'> | null, hasResult = false): string | null {
  if (job && isActiveJob(job as ProcessJob)) return null; // progress: the generic sentences
  if (job?.state === 'failed') return `Tracking failed: ${job.error ?? 'unknown error'} ${hasResult ? 'The last track is still used.' : 'Nothing was stored; the clip passes through unchanged.'}`;
  if (state === 'none') return 'Not tracked yet: the clip passes through unchanged and there is no camera. Press Track to find where the camera was in every frame. It takes a few minutes and runs on this computer.';
  if (state === 'missing') return 'The stored track is gone (cleared storage, or another computer): the clip passes through unchanged. Press Track to make it again.';
  if (state === 'stale') return 'The clip before this node, or a setting that decides which frames are tracked, changed since it was tracked. The old track is still used, so it may no longer fit. Press Track again to update it; it never restarts by itself.';
  if (state === 'done') return 'Tracked. The Camera output follows the footage. Turn on Show track points to see what it locked on to. Changing Adjust needs no new track.';
  return null;
}

/** What the track found, in one line. Pure (tested). */
export function trackFacts(meta: Record<string, unknown>): string | null {
  const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
  const tracked = n(meta.tracked);
  const sent = n(meta.sent);
  if (tracked === null || sent === null) return null;
  const parts = [`${tracked} of ${sent} frames tracked`];
  const err = n(meta.error);
  if (err !== null) parts.push(`error ${err.toFixed(1)} px`);
  if (typeof meta.gaps === 'string' && meta.gaps) parts.push(`could not place ${meta.gaps} (filled in from the frames around)`);
  if (meta.floor === false) parts.push('no floor found: set Floor height by eye');
  return parts.join(' · ');
}

/** Camera Tracker's inspector section: the process panel, the two one-step buttons, and the list of objects that look through this camera. */
export function TrackCameraPanel({ node }: { node: NodeInstance }) {
  const app = useApp();
  const { io, ed } = app;
  const list = useAddons(io);
  const def = useDef(node.type);
  const missing = io.addons.supported ? missingTrackAddons(list) : [];
  const graph = useEd((s) => s.graph);
  useSelector(processStore, (s) => s.jobs); // a finished Track enables the buttons
  const blocked = trackBlocker(app, node);
  const shotOff = shotBlocker(app, node);
  const plan = def ? trackPlan(resolveNodeParams(def, node.params) as { rangeStart: number; rangeEnd: number; everyOther: boolean }, graph.project.duration, graph.project.fps) : null;
  const slow = plan ? longClipNote(plan.sent, node.params.everyOther === true) : null;
  const extra = (
    <>
      {missing.length ? (
        <div className="rs-insp__req" role="note">
          <p>
            Missing add-on: <strong>COLMAP</strong>. It is a separate program that runs on your computer (either build works; Brush is not needed). Install it under Plugins &gt; Official add-ons (nothing is downloaded until you press Install there).
          </p>
          <button className="rs-btn" onClick={() => ed.openDialog('plugins')}>Open add-ons…</button>
        </div>
      ) : null}
      {slow && <p className="rs-insp__hint" role="status">{slow}</p>}
    </>
  );
  return (
    <>
      <ProcessPanel
        node={node}
        extra={extra}
        runLabel="Track"
        rerunLabel="Track again"
        stateText={(status: ProcessStatus | null, job) => trackStateText(status?.state ?? 'none', job, !!status?.result)}
        facts={(st) => trackFacts(st.result?.meta ?? {})}
        hint="Follows the camera through every frame with COLMAP, on this computer. It needs a camera that moves through the scene (walking, a slider, a drone) and sharp, textured footage: see docs/CAMERA_TRACK.md."
      />
      <div className="rs-insp__sec" data-track-use>
        <div className="rs-caps">Use the track</div>
        <div className="rs-insp__actions">
          <button className="rs-btn rs-btn--primary" disabled={!!shotOff} title={shotOff ?? 'Adds a 3D Object standing on the floor, wires this camera into it and layers it over the clean footage. One undo step.'} onClick={() => void putObjectInThisShot(app, node)}>
            <Icon name="plus" /> Put a 3D object in this shot
          </button>
          <button className="rs-btn" disabled={!!shotOff} title={shotOff ?? 'Adds a 3D Scene that looks through this camera, a floor that catches light and shadows, and a Light Wrap over the footage, all wired. Then add an Explosion 3D or any 3D Object. One undo step.'} onClick={() => void add3dToThisShot(app, node)}>
            <Icon name="plus" /> Add 3D to this shot
          </button>
          <button className="rs-btn" disabled={!!blocked} title={blocked ?? 'Saves the camera and the tracked points as a .glb file that Blender opens. Nothing leaves this device.'} onClick={() => void saveTrackFile(app, node)}>
            <Icon name="save" /> Save for Blender
          </button>
        </div>
        <p className="rs-insp__hint" role="status">
          {shotOff ?? 'Put a 3D object in this shot adds a cube standing on the floor, wires this camera into it and lays it over the footage, with real wires you can see. Set Adjust (floor height, turn, scale) first: the object is placed with the values it has now. Save for Blender writes a .glb with the camera, the tracked points and the floor origin.'}
        </p>
      </div>
      <CameraObjects node={node} title="Objects in this shot" empty="No 3D objects yet. Press Put a 3D object in this shot, or add a 3D Object and tick it here: a camera only affects the objects wired to it." />
    </>
  );
}
