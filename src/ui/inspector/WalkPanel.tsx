import { useMemo } from 'react';
import { hasCameraInput, walkNodeOf } from '../../engine/lib/ar-setup';
import { defOf } from '../../engine/group';
import { isHome, WALK_ZERO } from '../../engine/lib/walk';
import type { NodeInstance } from '../../engine/types';
import { nodeDisplayName } from '../lib/nodeTitle';
import { useApp, useEd } from '../store/context';
import { startWalking, stopWalking, useWalkingId } from '../store/walk';
import { showTab } from '../responsive/shellStore';
import { viewportStore } from '../responsive/viewport';
import '../viewer/walk.css';

/** Starts walking; on a phone also opens the View tab, so the full-size picture and joystick are on screen (the inspector would leave a thin strip). */
function startWalkingHere(id: string): void {
  startWalking(id);
  if (viewportStore.snapshot().cls === 'phone') showTab('view');
}

/** "Walking" switch, Reset, and what this Walk Controls node moves. */
export function WalkPanel({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  const walking = useWalkingId() === node.id;
  const p = node.params;
  const num = (k: string): number => (typeof p[k] === 'number' ? (p[k] as number) : 0);
  const state = { moveX: num('moveX'), moveY: num('moveY'), moveZ: num('moveZ'), turn: num('turn'), lookUp: num('lookUp') };
  const targets = useMemo(
    () => level.edges.filter((e) => e.from.node === node.id && e.from.port === 'camera').map((e) => level.nodes.find((n) => n.id === e.to.node)).filter((n): n is NodeInstance => !!n),
    [level, node.id],
  );
  const name = (n: NodeInstance) => nodeDisplayName(n, defOf(ed.registry, n));
  return (
    <div className="rs-insp__sec rs-walkpanel" data-walk-panel>
      <div className="rs-caps">Walk</div>
      <button className={`rs-btn rs-walkpanel__big${walking ? ' is-on' : ''}`} aria-pressed={walking} data-walk-toggle onClick={() => (walking ? stopWalking() : startWalkingHere(node.id))}>
        {walking ? 'Walking — press to stop' : 'Walking: start'}
      </button>
      <p className="rs-insp__hint" role="status">
        {walking
          ? 'W A S D to move, drag in the picture to look, Q down, E up, Shift to run, Esc to stop. On a phone, use the joystick to move and drag the picture to look.'
          : 'Press Walking, then use W A S D and drag in the picture. On a phone the picture opens full size: use the joystick to move and drag the picture to look. The place you walk to is saved.'}
      </p>
      {targets.length === 0 ? (
        <p className="rs-insp__warn" role="status">Nothing uses this camera yet. Wire its Camera output into a Gaussian Splat, Scan 3D or 3D Object, or press Walk around on that object.</p>
      ) : (
        <p className="rs-insp__hint">Moves the view of: {targets.map(name).join(', ')}.</p>
      )}
      <div className="rs-insp__actions">
        <button className="rs-btn" disabled={isHome(state)} title="Go back to where you started, looking the first way" onClick={() => ed.setParams(node.id, { ...WALK_ZERO })}>
          Reset
        </button>
      </div>
    </div>
  );
}

/** "Walk around" in the inspector of a splat or scan: sets a Walk Controls node up with real wires and starts walking (one undo step). */
export function WalkAroundButton({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  const walkingId = useWalkingId();
  const def = defOf(ed.registry, node);
  const cam = def?.inputs.camera as { visibleIf?: (p: Record<string, unknown>) => boolean } | undefined;
  if (!hasCameraInput(node, ed.registry) || (cam?.visibleIf && !cam.visibleIf(node.params))) return null;
  const have = walkNodeOf(level, node.id);
  const walking = !!have && walkingId === have.id;
  return (
    <div className="rs-insp__sec" data-walk-around>
      <div className="rs-caps">Walk</div>
      <button
        className={`rs-btn rs-btn--primary rs-walkpanel__big${walking ? ' is-on' : ''}`}
        data-walk-around-button
        title="Adds a Walk Controls node, wires it into this object's Camera, and turns walking on."
        onClick={() => {
          if (walking && have) return stopWalking();
          const id = have?.id ?? ed.walkAround(node.id);
          if (id) startWalkingHere(id);
        }}
      >
        {walking ? 'Walking — press to stop' : have ? 'Walk around (start)' : 'Walk around'}
      </button>
      <p className="rs-insp__hint">{have ? 'Uses the Walk Controls node wired into its Camera. W A S D to move, drag to look.' : 'Adds a Walk Controls camera to this object, so you can wander through it with W A S D and the mouse, or the joystick on a phone.'}</p>
    </div>
  );
}
