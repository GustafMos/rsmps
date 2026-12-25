import { canGrade, inGradeFrame } from '../../engine/lib/grade-setup';
import { canFollowSurface, offerTrackSurface } from '../../engine/lib/planar-setup';
import { canPaintOutArea } from '../../engine/lib/paint-out-setup';
import { EXPORT_LUT_LABEL, exportLut, lutChainFor } from '../store/gradeLut';
import { gradeThisAndShow } from './gradeThis';
import { useState, type ComponentType } from 'react';
import type { AnyNodeDef, ImageValue, NodeInstance } from '../../engine/types';
import type { Editor } from '../store/editor';
import type { AppCtx } from '../store/context';
import { frameGraph } from '../graph/gestures';
import { findMeshKeying, meshNow, meshWiredFromElsewhere } from '../lib/meshKeying';
import { SdfConvertPanel } from './SdfConvertPanel';
import { CutPanel, MoveResultPanel } from './CutPanel';
import { canCutWithShape, canFitToLoop, canGiveOwnLoop, canMoveResult } from '../../engine/lib/boolean-setup';
import { inNoScene, lampPort } from '../../engine/lib/light-setup';
import { canPutInScene, sceneOf } from '../../engine/lib/scene-setup';
import { canPlantTrees, scatterOf } from '../../engine/lib/environment/plant-setup';
import { canStampIntoLand, stampIntoLandscape, stampOf } from '../../engine/lib/terrain-stamp-setup';
import { canSetOnFire, fireOf } from '../../engine/lib/fire-setup';
import { canGrowIvy, growIvy } from '../../engine/lib/climbing-setup';
import { nodeRects } from '../lib/geometry';
import { addWear, canChooseGrowth, canWear, chooseGrowth, growMaskOf, WEAR_KINDS, WEAR_LABEL, type WearKind } from '../../engine/lib/wear-setup';
import { canAddTouchInput, touchOf } from '../../engine/lib/touch-setup';
import { landColorsOf } from '../../engine/lib/terrain-land-colors-setup';
import { canAddCape, capeOf } from '../../engine/lib/cape-setup';
import { canMoveAlongPath, canAddFromPath, followOf, madeFromPath, cameraLooksAt, MOTION_PORT } from '../../engine/lib/path-setup';
import { ragdollOf } from '../../engine/lib/ragdoll/setup';
import { animationOf } from '../../engine/lib/anim-setup';
import { ObjectPhysics, canShowObjectPhysics } from './ObjectPhysics';
import { ObjectLiquid, RainOnIt, canShowObjectLiquid } from './ObjectLiquid';
import { canRainOn } from '../../engine/lib/liquid-setup';
import { ObjectAr, canShowObjectAr } from './ObjectAr';
import { TURN_INTO, TURN_INTO_LABEL, canTurnInto, materialOf, turnedIntoOf } from '../../engine/lib/materials-setup';
import { canSoften, softOf } from '../../engine/lib/jelly-setup';
import { looksLikeWebPage } from '../../engine/lib/live-source';
import { FACING_CHOICES, canMakeNormalMap, canMaskByFacing, makeNormalMap, maskByFacing, normalMapOf } from '../../engine/lib/facing-setup';
import { canSteadyDepth, steadierOf, steadyThisDepth } from '../../engine/lib/depth-steady-setup';
import { canSetSmokeOnFire, fireBeside } from '../../engine/lib/smoke-depth-setup';
import { attachAsDepthLayer, attachedDepthOf, canAttachAsDepth } from '../../engine/lib/layer-setup';
import { canLoopThroughEffect, loopEffectOf, loopThroughEffect } from '../../engine/lib/feedback-loop-setup';
import { canCropBefore, cropBeforeBlocked, cropBeforeNode, cropFeeding } from '../../engine/lib/crop-setup';
import { canFreezeInto3d } from '../../engine/lib/freeze-setup';
import { canShowRoomPoints, roomPointsDrawer, showRoomAsPoints } from '../../engine/lib/room-points-setup';
import { canSetUpFindObjects } from '../../engine/lib/find-objects-setup';
import { KNOWN_NAMES, parseLookFor } from '../../engine/lib/find-objects-math';
import { cacheThisShot, cacheShotLabel, canCacheShot } from '../store/cacheShot';
import { ProjectorsSideBySide } from './ProjectorsPanel';
import { ObjectScope, canShowObjectScope } from './ObjectScope';
import { packActionsFor } from '../plugins/actions';

/** The pages of a node's inspector. Settings is always there; the others show only when they have something for the node. */
export type InspectorPage = 'settings' | 'add' | 'physics';

/** What every helper gets: the node it is for and the editor. */
export interface ActionCtx {
  node: NodeInstance;
  def: AnyNodeDef;
  /** the node id at the shown level */
  id: string;
  /** the node id as the viewer and the errors know it (the full path inside a group) */
  fullId: string;
  /** the wires going into this node, by input port */
  wired: ReadonlyMap<string, unknown>;
  ed: Editor;
  app: AppCtx;
}

/** One one-step setup: it adds and wires nodes for the user. A new helper is one more entry in INSPECTOR_ACTIONS. */
export interface InspectorAction {
  /** stable; also the data-insp-action attribute of its wrapper */
  id: string;
  page: Exclude<InspectorPage, 'settings'>;
  /** short plain-words heading the helper is grouped under in its page */
  section: string;
  /** pure and cheap: should the helper be offered for this node? */
  applies: (ctx: ActionCtx) => boolean;
  Panel: ComponentType<ActionCtx>;
}

/** The headings, in the order they appear in a page. */
export const SECTION_ORDER = ['Color', 'Smooth playback', 'Text', 'Shape', 'Turn into', 'Wear and dirt', 'Touch', 'Movement', 'Camera and scene', 'Use it for', 'Land', 'Physics', 'Put in liquid'];

const has = (ed: Editor, type: string) => !!ed.registry.get(type);

function KeyMeshPanel({ id, ed, app }: ActionCtx) {
  const keyed = !!findMeshKeying(ed.level, id);
  const is3d = ed.level.nodes.find((n) => n.id === id)?.type === 'mesh-warp-3d';
  return (
    <div className="rs-insp__sec" data-mesh-key-setup>
      <div className="rs-caps">Animate</div>
      <button className="rs-btn" onClick={() => {
        const size = app.io.player.getState().imageSize;
        const g = ed.level;
        if (is3d) {
          // the cage shown now is what the node drew at the play head (its hidden Handles output)
          const st = app.io.player.getState();
          void app.io.evaluate(ed.state.graph, ed.fullId(id), { port: 'handles', seconds: st.seconds, item: ed.state.item, proxy: 1 })
            .then((v) => {
              const c = (v as ImageValue | null)?.warp3d?.cage;
              if (c && ed.keyCage(id, c) && !keyed) frameGraph(app);
            })
            .catch(() => ed.toast('Wire a picture or a 3D model into Mesh Warp 3D first, then key the cage.', 'info'));
          return;
        }
        const made = ed.keyMesh(id, meshNow(g, id, ed.keyClock()), size ? size.height / Math.max(1, size.width) : 9 / 16);
        if (made && !keyed) frameGraph(app);
      }}>{is3d ? 'Keyframe Cage' : 'Keyframe Mesh'}</button>
      <p className="rs-insp__hint">{keyed ? 'Adds a key with the shape shown now at the play-head time. Move the play-head, drag the points, and the new shape is saved as a key.' : 'Adds a Mesh Keyframes node wired into ' + (is3d ? 'Cage' : 'Mesh') + ', with the shape shown now as the first key. Then move the play-head and drag the points to warp it in time.'}</p>
    </div>
  );
}

function ContinueIn3d({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-continue-3d>
      <div className="rs-caps">3D</div>
      <button className="rs-btn" onClick={() => { if (ed.continueMeshWarpIn3d(id)) frameGraph(app); }}>Continue in 3D</button>
      <p className="rs-insp__hint">Swaps in a Mesh Warp 3D with the same points, so you can pull them in depth and orbit.</p>
    </div>
  );
}

function Wobble({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec">
      <div className="rs-caps">Edge wobble</div>
      <button className="rs-btn" onClick={() => { if (ed.addEdgeWobbleSetup(id)) frameGraph(app); }}>Wobble the edges with a sound</button>
      <p className="rs-insp__hint">Adds an Oscilloscope and wires its Wave into Edge wobble. Then wire a sound into the Oscilloscope and the edge of every copy moves with it.</p>
    </div>
  );
}

function BodyCharacter({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-body-pose-setup>
      <div className="rs-caps">3D character</div>
      <button className="rs-btn" onClick={() => { if (ed.addBodyCharacterSetup(id)) frameGraph(app); }}>Move a 3D character with this</button>
      <p className="rs-insp__hint">Adds a 3D Character and wires Body pose into it, so it copies the person on screen.</p>
    </div>
  );
}

function AnimalSetup({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-animal-pose-setup>
      <div className="rs-caps">3D animal</div>
      <button className="rs-btn" onClick={() => { if (ed.addAnimalSetup(id)) frameGraph(app); }}>Make a 3D animal</button>
      <p className="rs-insp__hint">Adds a 3D Animal and wires Animal pose into it, so a 3D cat or dog copies the real animal like a puppet.</p>
    </div>
  );
}

function FaceCharacter({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-face-capture-setup>
      <div className="rs-caps">3D character</div>
      <button className="rs-btn" onClick={() => { if (ed.addFaceCharacterSetup(id)) frameGraph(app); }}>Move a 3D character's face with this</button>
      <p className="rs-insp__hint">Adds a 3D Character and wires Face into it, so its face and head copy yours. If a character already copies a Body Pose from the same picture, it gets your face too.</p>
    </div>
  );
}

const FREEZE_TEXT: Record<string, { button: string; hint: string }> = {
  'person-mask': { button: 'Freeze this person into 3D', hint: 'Adds Freeze into Points and wires the video and this person into it. The person is caught at the playhead and stays as cubes while the video moves on. If the video comes from a camera node, that camera and a depth are wired too.' },
  'track-camera': { button: 'Freeze something in this shot', hint: 'Adds a Person Mask, an AI Depth and Freeze into Points, all wired to this shot and its camera. Scrub to a moment and press Freeze now: the person stays in the room as cubes while the camera moves.' },
  'world-ar': { button: 'Freeze things in the room', hint: 'Adds a Person Mask and Freeze into Points wired to this camera, so a person you catch stays in the room as cubes while you walk around.' },
};
function FreezeInto3d({ id, node, ed, app }: ActionCtx) {
  const t = FREEZE_TEXT[node.type] ?? FREEZE_TEXT['person-mask'];
  return (
    <div className="rs-insp__sec" data-freeze-setup>
      <div className="rs-caps">Freeze into 3D</div>
      <button className="rs-btn" data-freeze-setup-button onClick={() => { if (ed.freezeIntoSpace(id)) frameGraph(app); }}>{t.button}</button>
      <p className="rs-insp__hint">{t.hint}</p>
    </div>
  );
}

function RoomPoints({ id, ed, app }: ActionCtx) {
  const done = !!roomPointsDrawer(ed.level, id);
  return (
    <div className="rs-insp__sec" data-room-points-setup>
      <div className="rs-caps">Room points</div>
      <button className="rs-btn" data-room-points-button disabled={done} title={done ? 'Already set up: a Draw Points shows the room points.' : undefined} onClick={() => { ed.editLevel((g) => showRoomAsPoints(g, ed.registry, id).graph); frameGraph(app); }}>
        {done ? 'Room shown as points' : 'Show room as points'}
      </button>
      <p className="rs-insp__hint">Adds a Draw Points wired to this shot's room points and camera: dots that stay stuck to the room. Press Track first.</p>
    </div>
  );
}

const FREEZE_NAMES = ['person', 'cup', 'bowl', 'bottle', 'chair', 'dog', 'cat', 'banana', 'apple', 'laptop', 'book', 'car'].filter((n) => KNOWN_NAMES.includes(n));
function FindObjectsLooks({ id, node, ed, app }: ActionCtx) {
  const looking = parseLookFor(String(node.params.lookFor ?? ''));
  const names = looking.length ? looking : FREEZE_NAMES;
  const [pick, setPick] = useState('');
  const name = names.includes(pick) ? pick : names[0] ?? 'person';
  const run = (what: 'looks' | 'names' | 'freeze') => { if (ed.setUpFindObjects(id, what, name)) frameGraph(app); };
  return (
    <div className="rs-insp__sec" data-find-objects-setup>
      <div className="rs-caps">Use what it finds</div>
      <div className="rs-insp__actions">
        <button className="rs-btn" data-find-objects-looks onClick={() => run('looks')}>Give each thing its own look</button>
      </div>
      <p className="rs-insp__hint">Adds Track, Effects On Regions and names, wired for you: every thing gets a different effect and keeps it as it moves.</p>
      <div className="rs-insp__actions">
        <button className="rs-btn" data-find-objects-names onClick={() => run('names')}>Name tags on things</button>
      </div>
      <p className="rs-insp__hint">Adds a Region Overlay that writes each thing's name on it.</p>
      <label>
        <span className="rs-insp__hint">Which thing to freeze</span>
        <select className="rs-select rs-select--lg" aria-label="Which thing to freeze" data-find-objects-name value={name} onChange={(e) => setPick(e.target.value)}>
          {names.map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
      </label>
      <div className="rs-insp__actions">
        <button className="rs-btn" data-find-objects-freeze onClick={() => run('freeze')}>Freeze one object into 3D</button>
      </div>
      <p className="rs-insp__hint">Keeps only the thing with that name, cuts it out by its shape and freezes it as cubes at the playhead.</p>
    </div>
  );
}

function SwitchFade({ id, ed }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-fade-setup>
      <div className="rs-caps">Fade between pictures</div>
      <button className="rs-btn" onClick={() => ed.fadeBetweenSources(id)}>Fade between sources with a fader</button>
      <p className="rs-insp__hint">Adds a Morph / Transition that fades from the first picture to the second, wires it where this Switch sent its picture, and puts a fader for it on the viewer. This Switch stays, no longer wired to anything.</p>
    </div>
  );
}

function UseWebPage({ id, ed }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-use-webpage>
      <div className="rs-caps">This is a web page</div>
      <button className="rs-btn rs-btn--primary" data-use-webpage-button onClick={() => ed.swapUrlForWebPage(id)}>Use a Browser Source node instead</button>
      <p className="rs-insp__hint">This address is a web page (an overlay or alert), not a picture or video. This turns the node into a Browser Source node with the same address, and keeps what its Image is wired to. Works in the desktop app.</p>
    </div>
  );
}

function CutAction({ id, node }: ActionCtx) {
  return <CutPanel id={id} three={node.type === 'object-3d'} />;
}

function OwnLoop({ id, ed }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-own-loop-panel>
      <div className="rs-caps">Own loop</div>
      <button className="rs-btn" data-give-own-loop title="Adds a Repeat node after this one, wired for you." onClick={() => ed.giveOwnLoop(id)}>
        Give it its own loop
      </button>
      <p className="rs-insp__hint">Adds a Repeat after this, so it loops at its own length and speed instead of the project's.</p>
    </div>
  );
}

function FitToLoop({ id, ed }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-fit-to-loop-panel>
      <div className="rs-caps">Fit to the loop</div>
      <button className="rs-btn" data-fit-to-loop title="Adds a Loop Sync node after this video, wired for you." onClick={() => ed.fitToLoop(id)}>
        Fit to the loop
      </button>
      <p className="rs-insp__hint">Adds a Loop Sync after the video, so it plays exactly once per project loop and starts again exactly when the loop does. Its clip length is filled in from the video.</p>
    </div>
  );
}

function FollowSurface({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-follow-surface-panel>
      <div className="rs-caps">Surface</div>
      <button className="rs-btn" data-follow-surface title="Tracks a surface in the video and makes this mask move with it." onClick={() => { if (ed.followSurface(id)) frameGraph(app); }}>
        Follow a surface
      </button>
      <p className="rs-insp__hint">Makes the mask stick to a screen, wall or sign in a video. Select the video together with the mask if there is more than one.</p>
    </div>
  );
}

function PaintOutArea({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-paint-out-panel>
      <div className="rs-caps">Remove</div>
      <button className="rs-btn" data-paint-out-area title="Adds Paint Out on the video, with this mask." onClick={() => { if (ed.paintOutArea(id)) frameGraph(app); }}>
        Paint out this area
      </button>
      <p className="rs-insp__hint">Removes what is under the mask from a video, using what other frames show there. Select the video together with the mask if there is more than one.</p>
    </div>
  );
}

function TrackSurface({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-track-surface-panel>
      <div className="rs-caps">Surface</div>
      <button className="rs-btn" data-track-surface title="Adds Planar Track after this picture." onClick={() => { if (ed.trackSurface(id)) frameGraph(app); }}>
        Track a surface
      </button>
      <p className="rs-insp__hint">Follows a screen, wall or sign in this video, so a picture or a mask can stick to it.</p>
    </div>
  );
}

function GradeThis({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-grade-this-panel>
      <div className="rs-caps">Grade</div>
      <button className="rs-btn" data-grade-this title="Adds white balance, exposure, color wheels and curves after this, wired for you." onClick={() => gradeThisAndShow(ed, app, id)}>
        Add grade
      </button>
      <p className="rs-insp__hint">Adds White Balance, Exposure, Color Wheels and Curves after this, in one frame called Grade. The picture stays the same until you move something.</p>
    </div>
  );
}

function ExportLut({ id, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-export-lut-panel>
      <div className="rs-caps">Grade</div>
      <button className="rs-btn" data-export-lut onClick={() => void exportLut(app, lutChainFor(app, id))}>
        {EXPORT_LUT_LABEL}
      </button>
      <p className="rs-insp__hint">Saves the look of this Grade, as it is right now, in one .cube file for a LUT node or another app.</p>
    </div>
  );
}

function Cape({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-cape-panel>
      <div className="rs-caps">Cape</div>
      <button className="rs-btn" data-add-cape onClick={() => { if (ed.addCape(id)) frameGraph(app); }}>
        {capeOf(ed.level, id) ? 'Show its cape' : 'Add a cape'}
      </button>
      <p className="rs-insp__hint">Puts a cape on this character: it hangs from the shoulders, moves with the body and flutters in the wind. Adds a Cape and wires this character into it.</p>
    </div>
  );
}

function AlongPath({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-path-panel>
      <div className="rs-caps">Path</div>
      <button className="rs-btn" data-move-along-path onClick={() => { if (ed.moveAlongPath(id)) frameGraph(app); }}>
        {followOf(ed.level, id) ? 'Show its path' : 'Move along a path'}
      </button>
      <p className="rs-insp__hint">Makes this travel round a circle, facing where it goes. Adds a 3D Path and a Follow Path and wires them in; change the shape on the 3D Path.</p>
    </div>
  );
}

function TurnInto({ id, ed, app }: ActionCtx) {
  const now = materialOf(ed.level, id);
  const chain = turnedIntoOf(ed.level, id);
  const node = ed.level.nodes.find((n) => n.id === id);
  // Sculpt 3D only offers the soft model
  const materials = node?.type !== 'sculpt-3d' && canTurnInto(node, ed.registry);
  return (
    <div className="rs-insp__sec" data-turn-into>
      <div className="rs-caps">Turn into</div>
      {canSoften(node, ed.registry) && (
        <>
          <button className="rs-btn" data-soft-model onClick={() => { if (ed.softModel(id)) frameGraph(app); }}>
            {softOf(ed.level, id) ? 'Show its Jelly' : 'Soft model'}
          </button>
          <p className="rs-insp__hint">Keeps the shape and its Materials, but it drops and wobbles like jelly when you press play. Adds a Jelly 3D and wires it in.</p>
        </>
      )}
      {materials && (<>
      <div className="rs-objphys__seg rs-objphys__seg--grid" role="radiogroup" aria-label="Turn into">
        {TURN_INTO.map((m) => (
          <button key={m} role="radio" aria-checked={now === m} className={`rs-btn${now === m ? ' is-on' : ''}`} data-turn-into-choice={m} onClick={() => { if (ed.turnObjectInto(id, m)) frameGraph(app); }}>
            {TURN_INTO_LABEL[m]}
          </button>
        ))}
      </div>
      <p className="rs-insp__hint">
        {chain
          ? 'Press play and it falls apart. Press another one to change what it is made of. Crumbles keeps its shape until it lands, Melts goes soft after a moment. Open Material Solver to change gravity, the floor or the detail.'
          : 'Press one and this object falls apart when you press play. Sand, Liquid, Snow and Jelly act at once. Crumbles keeps its shape until it lands, then breaks up. Melts goes runny after a moment. It adds the steps and wires them for you.'}
      </p>
      {chain && (
        <button className="rs-btn" data-turn-into-show onClick={() => ed.select([chain.simulate.id])} title="Select Material Solver">
          Open Material Solver
        </button>
      )}
      </>)}
    </div>
  );
}

function PointCamera({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-look-panel>
      <div className="rs-caps">Camera</div>
      <button className="rs-btn" data-point-camera onClick={() => { if (ed.pointCameraAt(id)) frameGraph(app); }}>
        {cameraLooksAt(ed.level, id) ? 'Show its camera' : 'Point the camera at this'}
      </button>
      <p className="rs-insp__hint">{ed.level.edges.some((e) => e.to.node === id && e.to.port === MOTION_PORT) ? 'The camera keeps this object in the middle as it moves. Wires what moves it into the camera\'s Look at, and adds a 3D Camera if it has none.' : "This object doesn't move, so the camera just points at where it is now. (Wire a Motion into it first to make the camera follow.)"}</p>
    </div>
  );
}

function UsePath({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-use-path>
      <div className="rs-caps">Use this path</div>
      <div className="rs-insp__actions">
        <button className="rs-btn" data-use-path-mask onClick={() => { if (ed.addFromPath(id, 'mask')) frameGraph(app); }}>{madeFromPath(ed.level, id, 'mask') ? 'Show the mask' : 'Make a mask'}</button>
        <button className="rs-btn" data-use-path-text onClick={() => { if (ed.addFromPath(id, 'text')) frameGraph(app); }}>{madeFromPath(ed.level, id, 'text') ? 'Show the text' : 'Put text on it'}</button>
        <button className="rs-btn" data-use-path-tube onClick={() => { if (ed.addFromPath(id, 'tube')) frameGraph(app); }}>{madeFromPath(ed.level, id, 'tube') ? 'Show the tube' : 'Make a tube'}</button>
      </div>
      <p className="rs-insp__hint">Each button adds the next node and wires your path into it. A mask cuts out the shape you drew; text follows the line; a tube gives it real 3D thickness.</p>
    </div>
  );
}

function PlantTrees({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-plant-panel>
      <div className="rs-caps">Trees</div>
      <button className="rs-btn" data-plant-trees onClick={() => { if (ed.plantTrees(id)) frameGraph(app); }}>
        {scatterOf(ed.level, id) ? 'Show its trees' : 'Plant trees'}
      </button>
      <p className="rs-insp__hint">Grows a forest on this land. Adds a Tree and a Scatter on Terrain and wires them into 3D Models. Change Amount or Seed on the Scatter.</p>
    </div>
  );
}

function StampIntoLand({ id, ed, app }: ActionCtx) {
  const run = () => {
    let made = '';
    ed.editLevel((g) => {
      const r = stampIntoLandscape(g, ed.registry, id);
      made = r.stampId;
      return r.graph;
    });
    if (!made) return;
    ed.select([made]);
    frameGraph(app);
  };
  return (
    <div className="rs-insp__sec" data-stamp-land-panel>
      <div className="rs-caps">Landscape</div>
      <button className="rs-btn" data-stamp-land onClick={run}>
        {stampOf(ed.level, id) ? 'Show its landscape' : 'Stamp into a landscape'}
      </button>
      <p className="rs-insp__hint">Presses this shape into rolling land, like a stamp. Adds Hills, Terrain Stamp and Terrain 3D, wired for you. Move and size it on the Stamp.</p>
    </div>
  );
}

function SetOnFire({ id, ed, app }: ActionCtx) {
  const burning = fireOf(ed.level, id) !== null;
  return (
    <div className="rs-insp__sec" data-fire-panel>
      <div className="rs-caps">Fire</div>
      <button className="rs-btn" data-set-on-fire onClick={() => { if (ed.setOnFire(id)) frameGraph(app); }}>
        {burning ? 'Show the fire' : 'Set on fire'}
      </button>
      <p className="rs-insp__hint">{burning ? 'This is already on fire. Change the flames on the Smoke & Fire 3D.' : 'Makes flames and smoke rise from these points. Adds a Smoke & Fire 3D and wires it for you.'}</p>
    </div>
  );
}

function WearAndDirt({ id, ed, app }: ActionCtx) {
  const run = (kind: WearKind) => {
    let made = '';
    ed.editLevel((g) => {
      const r = addWear(g, ed.registry, id, kind, (doc) => nodeRects(doc, ed.registry));
      made = r.maskId;
      return r.graph;
    });
    if (!made) return;
    ed.select([made]);
    frameGraph(app);
  };
  return (
    <div className="rs-insp__sec" data-wear-panel>
      {WEAR_KINDS.map((k) => (
        <button key={k} className="rs-btn" data-wear={k} onClick={() => run(k)}>{WEAR_LABEL[k]}</button>
      ))}
      <p className="rs-insp__hint">Lays a second material over this one, placed by the model's shape. Adds a Material, a Wear Mask and a Mix Material, wired for you. It shows in a 3D Object's picture and in a 3D Scene.</p>
    </div>
  );
}

function ChooseGrowth({ id, ed, app }: ActionCtx) {
  const run = () => {
    let made = '';
    ed.editLevel((g) => {
      const r = chooseGrowth(g, ed.registry, id);
      made = r.maskId;
      return r.graph;
    });
    if (!made) return;
    ed.select([made]);
    frameGraph(app);
  };
  const has = growMaskOf(ed.level, id) !== null;
  return (
    <div className="rs-insp__sec" data-growth-panel>
      <button className="rs-btn" data-choose-growth onClick={run}>{has ? 'Show its mask' : 'Choose where they grow'}</button>
      <p className="rs-insp__hint">{has ? 'The Wear Mask says where copies grow. Change Marks on it.' : 'Adds a Wear Mask into Where: copies grow on the upward faces. Change Marks for corners, edges or ledges.'}</p>
    </div>
  );
}

function GrowIvy({ id, ed, app }: ActionCtx) {
  const run = () => {
    let made = '';
    ed.editLevel((g) => {
      const r = growIvy(g, ed.registry, id);
      made = r.plantId;
      return r.graph;
    });
    if (!made) return;
    ed.select([made]);
    frameGraph(app);
  };
  return (
    <div className="rs-insp__sec" data-ivy-panel>
      <button className="rs-btn" data-grow-ivy onClick={run}>Grow ivy on it</button>
      <p className="rs-insp__hint">Adds a Climbing Plant on this model and puts it in the same 3D Scene, wired for you. Set Reach and Leaf size to fit.</p>
    </div>
  );
}

function AddTouchInput({ id, ed, app }: ActionCtx) {
  const done = touchOf(ed.level, ed.registry, id);
  return (
    <div className="rs-insp__sec" data-touch-input-setup>
      <div className="rs-caps">Touch</div>
      <button
        className="rs-btn"
        data-add-touch-input
        onClick={() => { const made = ed.addTouchInput(id); if (made) frameGraph(app); }}
      >
        {done ? 'Show the touch input' : 'Add touch input'}
      </button>
      <p className="rs-insp__hint">{done ? 'This wall already has a Screen Touch. Wire its Position into anything that should follow a finger.' : 'Touch a screen and a ring follows your finger, even from one screen to the next. Adds a Screen Touch and a ring, wired for you; the ring only shows while a finger is down.'}</p>
    </div>
  );
}

function CacheShot({ node, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-cache-shot-panel>
      <div className="rs-caps">Smooth playback</div>
      <button className="rs-btn" data-cache-shot onClick={() => void cacheThisShot(app, node)}>{cacheShotLabel(app, node)}</button>
      <p className="rs-insp__hint">Is this shot choppy? This adds a Cache / Bake node after it, finishes any fire or explosion that is still calculating, then stores every frame so it plays smoothly. You can see the new node on the graph: delete it to undo.</p>
    </div>
  );
}

function ColorLand({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-land-colors-panel>
      <div className="rs-caps">Colors</div>
      <button className="rs-btn" data-color-land onClick={() => { if (ed.colorLand(id)) frameGraph(app); }}>
        {landColorsOf(ed.level, id) ? 'Show its colors' : 'Color the land'}
      </button>
      <p className="rs-insp__hint">Paints sand, grass, forest, rock and snow by height and steepness. Adds Terrain Colors and wires it into Colors from above.</p>
    </div>
  );
}

function InScene({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-scene-panel>
      <div className="rs-caps">3D Scene</div>
      <button className="rs-btn" data-put-in-scene onClick={() => { if (ed.putInScene(id)) frameGraph(app); }}>
        {sceneOf(ed.level, id) ? 'Show its 3D Scene' : 'Put in a 3D Scene'}
      </button>
      <p className="rs-insp__hint">Draws this model together with other 3D models in one picture, so they hide behind each other. Adds a 3D Scene and wires this model into it.</p>
    </div>
  );
}

function ThreePoint({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-three-point-panel>
      <button className="rs-btn" data-three-point onClick={() => void ed.threePointLight(id).then((made) => { if (made) frameGraph(app); })}>
        Three-point light
      </button>
      <p className="rs-insp__hint">Adds the classic set around your subject: a warm Key light, a soft cool Fill light and a Rim light from behind.</p>
    </div>
  );
}

function LightWithLamps({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-light-with-lamps-panel>
      <button className="rs-btn" data-light-with-lamps onClick={() => { if (ed.lightWithLamps(id)) frameGraph(app); }}>
        Light with lamps
      </button>
      <p className="rs-insp__hint">Puts this model in a 3D Scene with one Light that you drag on the picture.</p>
    </div>
  );
}

function PsxLook({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-psx-panel>
      <button className="rs-btn" data-psx-look onClick={() => { if (ed.psxLook(id)) frameGraph(app); }}>
        Retro 3D look
      </button>
      <p className="rs-insp__hint">Makes the scene look like an old game console: small picture, wobbly corners, 15-bit dithered color.</p>
    </div>
  );
}

function AddLight({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-light-panel>
      <div className="rs-caps">Lights</div>
      <button className="rs-btn" data-add-light onClick={() => { if (ed.addLight(id)) frameGraph(app); }}>
        Add a light
      </button>
      <p className="rs-insp__hint">Adds a Light (a lamp, a spot, a window or a sun) and wires it in.</p>
    </div>
  );
}

function AddAnimation({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-animation-panel>
      <div className="rs-caps">Animation</div>
      <button className="rs-btn" data-add-animation onClick={() => { if (ed.addAnimation(id)) frameGraph(app); }}>
        {animationOf(ed.level, id) ? 'Show its Animation' : 'Add an animation'}
      </button>
      <p className="rs-insp__hint">Makes this character walk, run, jump, wave or dance with no camera. Adds an Animation node and wires it in.</p>
    </div>
  );
}

function AddCornerPin({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-corner-pin-setup>
      <div className="rs-caps">Fit to a surface</div>
      <button className="rs-btn rs-btn--primary" data-add-corner-pin onClick={() => { if (ed.addCornerPinBeforeOutput(id)) frameGraph(app); }}>Add Corner Pin</button>
      <p className="rs-insp__hint">Fit the picture to a wall or screen: drag its four corners.</p>
    </div>
  );
}

function CalibrateProjector({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-calibrate-projector>
      <button className="rs-btn rs-btn--primary" data-calibrate-projector-btn onClick={() => { if (ed.calibrateProjector(id)) frameGraph(app); }}>Calibrate Projector</button>
      <p className="rs-insp__hint">Make the picture land on a real object: tap corners of the model, then drag each to the real corner. Adds a Projector Camera and wires it in.</p>
    </div>
  );
}

function AddProjectionMap({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-projection-map-setup>
      <button className="rs-btn rs-btn--primary" data-add-projection-map onClick={() => { if (ed.addProjectionMapBeforeOutput(id)) frameGraph(app); }}>Add Projection Map</button>
      <p className="rs-insp__hint">Several surfaces from one projector: boxes, walls, screens.</p>
    </div>
  );
}

function AnimateLetters({ id, ed, app }: ActionCtx) {
  const add = (t: 'write-on' | 'letter-offset' | 'letter-colors') => { if (ed.addLetterEffect(id, t)) frameGraph(app); };
  return (
    <div className="rs-insp__sec" data-letters-panel>
      <div className="rs-caps">Animate letters</div>
      <div className="rs-insp__actions">
        <button className="rs-btn rs-btn--primary" data-add-write-on onClick={() => add('write-on')}>Type it in</button>
        <button className="rs-btn" data-add-letter-offset onClick={() => add('letter-offset')}>Wave or jitter the letters</button>
        <button className="rs-btn" data-add-letter-colors onClick={() => add('letter-colors')}>Color the letters</button>
      </div>
      <p className="rs-insp__hint">Each button adds an effect and wires it into this Text. Press more than one to stack them: they work in the order you add them.</p>
    </div>
  );
}

function MakeRagdoll({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-ragdoll-panel>
      <div className="rs-caps">Ragdoll</div>
      <button className="rs-btn" data-make-ragdoll onClick={() => { if (ed.makeRagdoll(id)) frameGraph(app); }}>
        {ragdollOf(ed.level, id) ? 'Show its Ragdoll' : 'Make it a ragdoll'}
      </button>
      <p className="rs-insp__hint">Lets this character go limp and fall at a moment you choose, even a hit by a bullet. Adds a Ragdoll node and wires it in.</p>
    </div>
  );
}

function MaskByFacing({ id, ed, app }: ActionCtx) {
  const run = (facing: (typeof FACING_CHOICES)[number]['value']) => {
    let made = '';
    ed.editLevel((g) => {
      const r = maskByFacing(g, ed.registry, id, facing);
      made = r.maskId;
      return r.graph;
    });
    if (!made) return;
    ed.select([made]);
    frameGraph(app);
    ed.toast('Added the steps and wired them. Wire the Mask output into the Mask socket of an effect.', 'ok');
  };
  return (
    <div className="rs-insp__sec" data-facing-setup>
      <div className="rs-insp__actions">
        {FACING_CHOICES.map((c) => (
          <button key={c.value} className="rs-btn" data-facing-choice={c.value} onClick={() => run(c.value)}>{c.label}</button>
        ))}
      </div>
      <p className="rs-insp__hint">Picks the parts of this picture that face one way, like the undersides of things. Adds Depth from Image, Normal Map and Facing Mask, wired for you. Then wire the Mask into an effect.</p>
    </div>
  );
}

function LoopThroughEffect({ id, ed, app }: ActionCtx) {
  const done = loopEffectOf(ed.level, id);
  return (
    <div className="rs-insp__sec" data-feedback-loop-setup>
      <button
        className="rs-btn"
        data-feedback-loop
        onClick={() => {
          let made = '';
          ed.editLevel((g) => {
            const r = loopThroughEffect(g, ed.registry, id);
            made = r.effectId;
            return r.graph;
          });
          if (made) { ed.select([made]); frameGraph(app); }
        }}
      >
        {done ? 'Show the effect it loops through' : 'Loop through an effect'}
      </button>
      <p className="rs-insp__hint">Adds a Blur and wires Last result into it and back into its Feedback input, so the trail passes through it every frame. Swap the Blur for any effects you like.</p>
    </div>
  );
}

function AttachDepthLayer({ id, ed, app }: ActionCtx) {
  const done = attachedDepthOf(ed.level, id);
  return (
    <div className="rs-insp__sec" data-attach-depth-layer-setup>
      <div className="rs-caps">Depth layer</div>
      <button
        className="rs-btn"
        data-attach-depth-layer
        onClick={() => {
          let made = '';
          ed.editLevel((g) => {
            const r = attachAsDepthLayer(g, ed.registry, id);
            made = r.attachId;
            return r.graph;
          });
          if (made) { ed.select([made]); frameGraph(app); }
        }}
      >
        {done ? 'Show its Attach Layer' : 'Attach as Depth layer'}
      </button>
      <p className="rs-insp__hint">Adds an Attach Layer that puts this depth on the picture, wired for you. The picture then carries its depth along the wire, so colour nodes after it keep it.</p>
    </div>
  );
}

function MakeNormalMap({ id, ed, app }: ActionCtx) {
  const done = normalMapOf(ed.level, id);
  return (
    <div className="rs-insp__sec" data-normal-map-setup>
      <div className="rs-caps">Normal map</div>
      <button
        className="rs-btn"
        data-make-normal-map
        onClick={() => {
          let made = '';
          ed.editLevel((g) => {
            const r = makeNormalMap(g, ed.registry, id);
            made = r.normalId;
            return r.graph;
          });
          if (made) { ed.select([made]); frameGraph(app); }
        }}
      >
        {done ? 'Show its normal map' : 'Make a normal map'}
      </button>
      <p className="rs-insp__hint">Adds a Normal Map set to read this depth and wires it in. Then add a Facing Mask to pick the undersides or the tops.</p>
    </div>
  );
}

function SteadyDepth({ id, ed, app }: ActionCtx) {
  const done = steadierOf(ed.level, id);
  return (
    <div className="rs-insp__sec" data-steady-depth-setup>
      <div className="rs-caps">Steady depth</div>
      <button
        className="rs-btn"
        data-steady-depth
        onClick={() => {
          let made = '';
          ed.editLevel((g) => {
            const r = steadyThisDepth(g, ed.registry, id);
            made = r.steadyId;
            return r.graph;
          });
          if (made) { ed.select([made]); frameGraph(app); }
        }}
      >
        {done ? 'Show its stabilizer' : 'Steady this depth'}
      </button>
      <p className="rs-insp__hint">Adds a Depth Stabilizer that calms flicker and fills holes. What used this depth now reads the steady one.</p>
    </div>
  );
}

function SmokeOnFire({ id, ed, app }: ActionCtx) {
  return (
    <div className="rs-insp__sec" data-smoke-on-fire>
      <div className="rs-caps">Fire</div>
      <button className="rs-btn" data-set-smoke-on-fire onClick={() => { if (ed.setSmokeOnFire(id)) frameGraph(app); }}>
        {fireBeside(ed.level, id) ? 'Show the fire' : 'Set it on fire'}
      </button>
      <p className="rs-insp__hint">Adds a Depth Fire &amp; Smoke fed by the same depth, picture, lights and camera. This Depth Smoke stays as it is.</p>
    </div>
  );
}

/** "Crop": a real Crop node on the wire into this node's Image, selected and viewed so its frame is up. One undo step. Returns the Crop's id, or null. */
export function cropOnPicture(ed: Editor, id: string): string | null {
  let made = '';
  ed.editLevel((g) => {
    const r = cropBeforeNode(g, ed.registry, id);
    made = r.cropId;
    return r.graph;
  });
  if (!made) return null;
  ed.select([made]);
  ed.setViewed(ed.fullId(made));
  return made;
}

function CropBefore({ id, ed, app }: ActionCtx) {
  const why = cropBeforeBlocked(ed.level, id);
  const done = cropFeeding(ed.level, id);
  return (
    <div className="rs-insp__sec" data-crop-setup>
      <div className="rs-caps">Crop</div>
      <button
        className="rs-btn"
        data-crop-before
        disabled={!!why}
        title={why ?? undefined}
        onClick={() => { if (cropOnPicture(ed, id)) frameGraph(app); }}
      >
        {done ? 'Show its Crop' : 'Crop'}
      </button>
      <p className="rs-insp__hint">{why ?? 'Adds a Crop node between the picture and this node, and shows it with a frame you drag on the picture to choose what to keep.'}</p>
    </div>
  );
}

/** Every one-step setup of the inspector. To add one, add an entry here: the tab bar, the count and the page follow. */
export const INSPECTOR_ACTIONS: InspectorAction[] = [
  { id: 'follow-surface', page: 'add', section: 'Movement', applies: ({ ed, node }) => canFollowSurface(ed.registry, node), Panel: FollowSurface },
  { id: 'paint-out-area', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canPaintOutArea(ed.registry, node), Panel: PaintOutArea },
  { id: 'track-surface', page: 'add', section: 'Use it for', applies: ({ ed, node }) => offerTrackSurface(ed.registry, ed.level, node, (n) => ed.isVideoNode(n)), Panel: TrackSurface },
  { id: 'grade-this', page: 'add', section: 'Color', applies: ({ ed, node }) => node.type !== 'wear-mask' && canGrade(ed.registry, node, ed.level), Panel: GradeThis },
  { id: 'export-lut', page: 'add', section: 'Color', applies: ({ ed, node }) => inGradeFrame(ed.level, node), Panel: ExportLut },
  { id: 'touch-input', page: 'add', section: 'Touch', applies: ({ ed, node }) => canAddTouchInput(ed.registry, node), Panel: AddTouchInput },
  { id: 'cache-shot', page: 'add', section: 'Smooth playback', applies: ({ ed, node }) => canCacheShot({ ed }, node), Panel: CacheShot },
  { id: 'crop-before', page: 'add', section: 'Shape', applies: ({ ed, node }) => canCropBefore(node, ed.registry), Panel: CropBefore },
  { id: 'cut', page: 'add', section: 'Shape', applies: ({ node }) => canCutWithShape(node), Panel: CutAction },
  { id: 'move-result', page: 'add', section: 'Shape', applies: ({ node }) => canMoveResult(node), Panel: ({ id }) => <MoveResultPanel id={id} /> },
  { id: 'sdf-convert', page: 'add', section: 'Shape', applies: ({ node }) => node.type === 'sdf-3d', Panel: ({ id }) => <SdfConvertPanel id={id} /> },
  { id: 'wear-dirt', page: 'add', section: 'Wear and dirt', applies: ({ ed, node }) => canWear(ed.level, ed.registry, node), Panel: WearAndDirt },
  { id: 'choose-growth', page: 'add', section: 'Wear and dirt', applies: ({ ed, node }) => canChooseGrowth(ed.level, ed.registry, node), Panel: ChooseGrowth },
  { id: 'grow-ivy', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => canGrowIvy(ed.level, ed.registry, node), Panel: GrowIvy },
  { id: 'turn-into', page: 'add', section: 'Turn into', applies: ({ ed, node }) => ((node.type === 'object-3d' || node.type === 'modeler-3d') && canTurnInto(node, ed.registry)) || canSoften(node, ed.registry), Panel: TurnInto },
  { id: 'own-loop', page: 'add', section: 'Movement', applies: ({ ed, node }) => node.type !== 'wear-mask' && canGiveOwnLoop(ed.registry, node), Panel: OwnLoop },
  { id: 'fit-to-loop', page: 'add', section: 'Movement', applies: ({ ed, node }) => canFitToLoop(ed.registry, node, (a) => ed.io.library.assetInfo(a)), Panel: FitToLoop },
  { id: 'along-path', page: 'add', section: 'Movement', applies: ({ ed, node }) => canMoveAlongPath(node) && has(ed, 'follow-path'), Panel: AlongPath },
  { id: 'animation', page: 'add', section: 'Movement', applies: ({ ed, node }) => node.type === 'character-3d' && has(ed, 'animation'), Panel: AddAnimation },
  { id: 'ragdoll', page: 'add', section: 'Movement', applies: ({ ed, node }) => node.type === 'character-3d' && has(ed, 'ragdoll'), Panel: MakeRagdoll },
  { id: 'cape', page: 'add', section: 'Movement', applies: ({ ed, node }) => canAddCape(node) && has(ed, 'cape'), Panel: Cape },
  { id: 'point-camera', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => node.type === 'object-3d' && has(ed, 'camera'), Panel: PointCamera },
  { id: 'object-ar', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => canShowObjectAr(node, ed.registry), Panel: ({ node }) => <ObjectAr node={node} /> },
  { id: 'in-scene', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => canPutInScene(node) && has(ed, 'scene-3d'), Panel: InScene },
  { id: 'light-with-lamps', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => canPutInScene(node) && inNoScene(ed.level, node.id) && has(ed, 'scene-3d') && has(ed, 'light-3d'), Panel: LightWithLamps },
  { id: 'psx-look', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => node.type === 'scene-3d' && has(ed, 'dither') && has(ed, 'resize'), Panel: PsxLook },
  { id: 'add-light', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => !!lampPort(node) && has(ed, 'light-3d'), Panel: AddLight },
  { id: 'three-point', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => !!lampPort(node) && has(ed, 'light-3d'), Panel: ThreePoint },
  { id: 'scope', page: 'add', section: 'Camera and scene', applies: ({ ed, node }) => canShowObjectScope(node, ed.registry), Panel: ({ node }) => <ObjectScope node={node} /> },
  { id: 'body-character', page: 'add', section: 'Use it for', applies: ({ ed, node }) => node.type === 'body-pose' && has(ed, 'character-3d'), Panel: BodyCharacter },
  { id: 'animal-pose', page: 'add', section: 'Use it for', applies: ({ ed, node }) => node.type === 'animal-pose' && has(ed, 'animal-3d'), Panel: AnimalSetup },
  { id: 'face-character', page: 'add', section: 'Use it for', applies: ({ ed, node }) => node.type === 'face-capture' && !!ed.registry.get('character-3d')?.inputs.face, Panel: FaceCharacter },
  { id: 'freeze-into-3d', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canFreezeInto3d(node, ed.registry), Panel: FreezeInto3d },
  { id: 'room-points', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canShowRoomPoints(node, ed.registry), Panel: RoomPoints },
  { id: 'find-objects-looks', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canSetUpFindObjects(node, ed.registry), Panel: FindObjectsLooks },
  { id: 'use-path', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canAddFromPath(node) && has(ed, 'polygon-mask'), Panel: UsePath },
  { id: 'corner-pin', page: 'add', section: 'Fit to a surface', applies: ({ ed, node }) => node.type === 'image-out' && has(ed, 'corner-pin') && !ed.hasCornerPinBefore(node.id), Panel: AddCornerPin },
  { id: 'projectors-side-by-side', page: 'add', section: 'Fit to a surface', applies: ({ ed, node }) => node.type === 'image-out' && ed.canSetUpProjectors(node.id), Panel: ProjectorsSideBySide },
  { id: 'projection-map', page: 'add', section: 'Fit to a surface', applies: ({ ed, node }) => node.type === 'image-out' && has(ed, 'projection-map') && !ed.hasNodeBefore(node.id, 'projection-map'), Panel: AddProjectionMap },
  { id: 'calibrate-projector', page: 'add', section: 'Fit to a surface', applies: ({ ed, node }) => node.type === 'scene-3d' && has(ed, 'projector-camera') && has(ed, 'stack') && !ed.hasProjectorCameraFor(node.id), Panel: CalibrateProjector },
  { id: 'animate-letters', page: 'add', section: 'Text', applies: ({ ed, node }) => node.type === 'text' && has(ed, 'write-on') && has(ed, 'letter-offset') && has(ed, 'letter-colors') && !!ed.registry.get('text')?.inputs.letters, Panel: AnimateLetters },
  { id: 'droste-wobble', page: 'add', section: 'Use it for', applies: ({ node, wired }) => node.type === 'droste' && !wired.has('edge'), Panel: Wobble },
  { id: 'switch-fade', page: 'add', section: 'Use it for', applies: ({ node }) => node.type === 'switch', Panel: SwitchFade },
  { id: 'plant-trees', page: 'add', section: 'Land', applies: ({ ed, node }) => canPlantTrees(node) && has(ed, 'scatter-terrain'), Panel: PlantTrees },
  { id: 'color-land', page: 'add', section: 'Land', applies: ({ ed, node }) => canPlantTrees(node) && has(ed, 'land-colors'), Panel: ColorLand },
  { id: 'stamp-land', page: 'add', section: 'Land', applies: ({ ed, node }) => canStampIntoLand(node, ed.registry), Panel: StampIntoLand },
  { id: 'set-on-fire', page: 'add', section: 'Fire', applies: ({ ed, node }) => canSetOnFire(ed.registry, node) && has(ed, 'smoke-fire-3d'), Panel: SetOnFire },
  { id: 'smoke-on-fire', page: 'add', section: 'Fire', applies: ({ ed, node }) => canSetSmokeOnFire(node, ed.registry), Panel: SmokeOnFire },
  { id: 'facing-setup', page: 'add', section: 'Mask by facing direction', applies: ({ ed, node }) => canMaskByFacing(node, ed.registry), Panel: MaskByFacing },
  { id: 'feedback-loop', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canLoopThroughEffect(node, ed.registry), Panel: LoopThroughEffect },
  { id: 'steady-depth', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canSteadyDepth(node, ed.registry), Panel: SteadyDepth },
  { id: 'normal-map-setup', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canMakeNormalMap(node, ed.registry), Panel: MakeNormalMap },
  { id: 'attach-depth-layer', page: 'add', section: 'Use it for', applies: ({ ed, node }) => canAttachAsDepth(node, ed.registry), Panel: AttachDepthLayer },
  { id: 'use-webpage', page: 'add', section: 'Use it for', applies: ({ ed, node }) => node.type === 'url-in' && has(ed, 'webpage-in') && looksLikeWebPage(String(node.params.url ?? '')), Panel: UseWebPage },
  { id: 'key-mesh', page: 'add', section: 'Movement', applies: ({ node, ed }) => (node.type === 'mesh-warp' || node.type === 'mesh-warp-3d') && !!ed.registry.get('keyframes-mesh') && !meshWiredFromElsewhere(ed.level, node.id), Panel: KeyMeshPanel },
  { id: 'continue-3d', page: 'add', section: 'Turn into', applies: ({ node, ed }) => node.type === 'mesh-warp' && !!ed.registry.get('mesh-warp-3d'), Panel: ContinueIn3d },
  { id: 'object-physics', page: 'physics', section: 'Physics', applies: ({ ed, node }) => canShowObjectPhysics(node, ed.registry), Panel: ({ node }) => <ObjectPhysics node={node} /> },
  { id: 'rain-on', page: 'physics', section: 'Put in liquid', applies: ({ ed, node }) => canRainOn(node) && has(ed, 'liquid-3d') && has(ed, 'scene-3d'), Panel: ({ node }) => <RainOnIt node={node} /> },
  { id: 'object-liquid', page: 'physics', section: 'Put in liquid', applies: ({ ed, node }) => canShowObjectLiquid(node, ed.registry), Panel: ({ node }) => <ObjectLiquid node={node} /> },
];

/** The helpers that apply to this node, in list order. */
export function actionsFor(ctx: ActionCtx): InspectorAction[] {
  const own = INSPECTOR_ACTIONS.filter((a) => {
    try { return a.applies(ctx); } catch { return false; }
  });
  return [...own, ...packActionsFor(ctx.node.type)]; // plus the buttons installed plugin packs add for this node type
}

/** The applying helpers of one page, grouped by section heading (SECTION_ORDER first, then any new heading in list order). */
export function sectionsOf(actions: InspectorAction[], page: InspectorPage): { section: string; actions: InspectorAction[] }[] {
  const out: { section: string; actions: InspectorAction[] }[] = [];
  for (const a of actions) {
    if (a.page !== page) continue;
    let s = out.find((x) => x.section === a.section);
    if (!s) out.push((s = { section: a.section, actions: [] }));
    s.actions.push(a);
  }
  const rank = (s: string) => { const i = SECTION_ORDER.indexOf(s); return i < 0 ? SECTION_ORDER.length : i; };
  return out.map((s, i) => ({ s, i })).sort((a, b) => rank(a.s.section) - rank(b.s.section) || a.i - b.i).map((x) => x.s);
}

/** One page of helpers: each section heading once, then its helpers. */
export function ActionsPage({ ctx, actions, page }: { ctx: ActionCtx; actions: InspectorAction[]; page: Exclude<InspectorPage, 'settings'> }) {
  return (
    <div className="rs-insp__page" data-insp-page={page}>
      {sectionsOf(actions, page).map((s) => (
        <div key={s.section} className="rs-insp__acts" data-insp-section={s.section}>
          <div className="rs-caps rs-insp__acthead">{s.section}</div>
          {s.actions.map((a) => (
            <div key={a.id} className="rs-insp__act" data-insp-action={a.id}>
              <a.Panel {...ctx} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
