import { Fragment, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { libraryAssetName, nodeDisplayName } from '../lib/nodeTitle';
import { CATEGORIES, type AnyNodeDef, type InputSchema, type NodeInstance, type ParamDef } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { CheckField, ColorField, SelectField, TextField, Vec2Field } from '../components/fields';
import { parseHex, toHex } from '../lib/colorMath';
import { LayerList } from '../graph/LayerList';
import { paramBundles, paramMotion, paramSocketType, type ParamBundle } from '../../engine/define';
import { outputType } from '../../engine/graph';
import { bundleAxes } from '../lib/compat';
import { useSelector } from '../store/createStore';
import { useWorkModeNote } from '../lib/workModeNote';
import { nodeViewStore, setPin } from '../store/nodeView';
import { effectivePins } from '../lib/layout';
import { isLayerType } from '../lib/layout';
import { Piano } from './Piano';
import { PixelSizePick } from './PixelSizePick';
import { RecordButton } from '../timeline/RecordButton';
import { isTimelineDef } from '../timeline/TimelineEditor';
import { MEDIA_TIMELINE_ID } from '../../engine/lib/media-edit';
import { updateStopMotionCuts } from '../../engine/lib/media-edit-graph';
import { RangeField } from '../components/RangeField';
import { DrumGrid, looksLikeDrumPattern } from './DrumGrid';
import { KindPicker } from '../components/KindPicker';
import { FamilySelect } from '../components/FamilySelect';
import { AUTO_COLLAPSED, KIND_GROUPS, describeOutput, hasKind } from '../lib/outputInfo';
import { PaletteHint } from '../components/PaletteHint';
import { DeviceField } from '../components/DeviceField';
import { FontField } from '../components/FontField';
import { CurveField } from '../components/CurveField';
import { paletteInputPort } from '../lib/sockets';
import { visibleParams } from '../lib/layout';
import { changedAdvanced, hasAdvanced, isAdvancedParam } from '../../engine/lib/advanced';
import { useApp, useDef, useEd, usePlayer } from '../store/context';
import { frameGraph } from '../graph/gestures';
import { bakeSelection } from '../store/bake';
import { AssetsEditor, CodeEditor, JsonEditor, PaletteEditor } from './editors';
import { CopyCode, PhonePanel, hasSessionParam } from './PhonePanel';
import { CROWD_NODE, CrowdPanel } from './CrowdPanel';
import { PhoneMotionPanel } from './PhoneMotionPanel';
import { WorldArPanel } from './WorldArPanel';
import { ScanPanel } from './ScanPanel';
import { MarkerCameraPanel } from './MarkerCameraPanel';
import { LiveRecordPanel } from './LiveRecordPanel';
import { ScreenPanel } from './ScreenPanel';
import { CameraPermissionPanel } from './CameraPermissionPanel';
import { CameraControlsPanel } from './CameraControlsPanel';
import { FastCopyPanel } from './FastCopyPanel';
import { RecorderPanel } from './RecorderPanel';
import { ViewerFaderPanel } from './ViewerFaderPanel';
import { StopMotionPanel } from './StopMotionPanel';
import { SdfConvertPanel } from './SdfConvertPanel';
import { CutPanel, MoveResultPanel } from './CutPanel';
import { canCutWithShape, canGiveOwnLoop, canMoveResult } from '../../engine/lib/boolean-setup';
import { canPutInScene, sceneOf } from '../../engine/lib/scene-setup';
import { canPlantTrees, scatterOf } from '../../engine/lib/environment/plant-setup';
import { landColorsOf } from '../../engine/lib/terrain-land-colors-setup';
import { canAddCape, capeOf } from '../../engine/lib/cape-setup';
import { canMoveAlongPath, canAddFromPath, followOf, madeFromPath, cameraLooksAt, MOTION_PORT } from '../../engine/lib/path-setup';
import { PhysicsPanel } from './PhysicsPanel';
import { RagdollPanel } from './RagdollPanel';
import { ragdollOf } from '../../engine/lib/ragdoll/setup';
import { animationOf } from '../../engine/lib/anim-setup';
import { ObjectPhysics } from './ObjectPhysics';
import { ObjectLiquid } from './ObjectLiquid';
import { ObjectAr, RoomLightNote } from './ObjectAr';
import { ObjectScope } from './ObjectScope';
import { WalkAroundButton, WalkPanel } from './WalkPanel';
import { cameraSource, roomLightFor } from '../../engine/lib/ar-setup';
import { CameraObjects } from './CameraObjects';
import { WaterObjects } from './WaterObjects';
import { isLivePictureType } from '../../engine/lib/live-source';
import { CodecSelect, REGISTRY_PARAMS, hasFfmpegOptions } from './CodecSelect';
import { missingCapabilities } from '../lib/requirements';
import { ProjectSettingsPanel } from './ProjectSettings';
import { BakePanel } from './BakePanel';
import { DatamoshPanel } from './DatamoshPanel';
import { ModelerPanel } from './ModelerPanel';
import { SculptPanel } from './SculptPanel';
import { ShapeDitherPanel } from './ShapeDitherPanel';
import { StabilizePanel } from './StabilizePanel';
import { ProcessPanel } from './ProcessPanel';
import { SplatTrainPanel } from './SplatTrainPanel';
import { TrackCameraPanel } from './TrackCameraPanel';
import { ExportTerrainPanel } from './ExportTerrainPanel';
import { SplatExportPanel } from './SplatExportPanel';
import { isSplatExportNode } from '../store/splatExport';
import { DepthAiPanel } from './DepthAiPanel';
import { AiMaskPanel } from './AiMaskPanel';
import { StyleAiPanel } from './StyleAiPanel';
import { GroupPanel } from './GroupPanel';
import { defOf, GROUP_TYPE } from '../../engine/group';
import { drivenParams, patchIsNoop, resetPatch, transformOf, type ResetKind, type Transform3d } from '../lib/xform3d';
import { PIVOT_GROUP, PIVOT_KEYS, pivotChangePatch } from '../../engine/lib/gen-3d';
import { bottomPivotY, hasKnownBottom } from '../lib/pivotBounds';
import { requestGizmoMode } from '../viewer/gizmoBus';
import { GuidePanel } from './GuidePanel';
import './inspector.css';

/** Messages that only say what to set up first (nothing is broken): shown as a note, not as an error. */
const isSetupNotice = (msg: string) => /^(Not linked|Link a phone|No (phone|camera|microphone|device|file|image|clip|take))/i.test(msg);
/** What an empty JSON-typed parameter says, by parameter key. */
const JSON_EMPTY: Record<string, string> = { take: 'No take recorded', analysis: 'Not analyzed yet', strokes: 'No strokes yet', clips: 'No clips yet', edit: 'No clips yet', iter: 'Not started' };

export function Inspector() {
  const selection = useEd((s) => s.selection);
  const frame = useEd((s) => s.selectedFrame);
  return (
    <div className="rs-insp" data-panel="inspector">
      {selection.length === 1 ? <NodePanel id={selection[0]} /> : selection.length > 1 ? <MultiPanel count={selection.length} /> : frame ? <FramePanel id={frame} /> : <ProjectSettingsPanel />}
    </div>
  );
}

/** Long node descriptions: two lines, with a "more" toggle only when the text really is longer. */
function Description({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [long, setLong] = useState(false);
  const el = useRef<HTMLParagraphElement>(null);
  useLayoutEffect(() => {
    const e = el.current;
    if (e && !open) setLong(e.scrollHeight > e.clientHeight + 1);
  }, [text, open]);
  return (
    <div className="rs-insp__descwrap">
      <p ref={el} className={`rs-insp__desc${open ? '' : ' is-clamped'}`}>{text}</p>
      {(long || open) && (
        <button className="rs-insp__more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? 'less' : 'more'}</button>
      )}
    </div>
  );
}

function MultiPanel({ count }: { count: number }) {
  const app = useApp();
  const { ed } = app;
  return (
    <div className="rs-insp__scroll">
      <div className="rs-insp__sec">
        <div className="rs-insp__title">{count} nodes selected</div>
        <div className="rs-insp__actions">
          <button className="rs-btn" onClick={() => ed.groupNodes()} title="One node made of these nodes (Ctrl+G)"><Icon name="stack" /> Group</button>
          <button className="rs-btn" onClick={() => ed.groupNodes('repeat')} title="A Repeat group: the nodes applied several times">Repeat</button>
          <button className="rs-btn" onClick={() => ed.groupSelection()} title="Put them in a frame (Shift+G)"><Icon name="frame" /> Frame</button>
          <button className="rs-btn" onClick={() => ed.autoLayout(true)}><Icon name="layout" /> Arrange</button>
          <button className="rs-btn" onClick={() => void bakeSelection(app)} title="Group these nodes and bake the group: they stop costing time and memory (Ctrl+Shift+B)"><Icon name="save" /> Bake</button>
          <button className="rs-btn" onClick={() => ed.duplicate()} title="Ctrl+D">Duplicate</button>
          <button className="rs-btn rs-btn--danger" onClick={() => ed.deleteSelection()} title="Delete"><Icon name="trash" /> Delete</button>
        </div>
        <p className="rs-insp__hint">Select a single node to edit its parameters.</p>
      </div>
    </div>
  );
}

const FRAME_COLORS = ['#5b8def', '#c77dff', '#4dd6a8', '#f2c14e', '#ef6f9c', '#58c4dd', '#f78154', '#8fd14f'];

function FramePanel({ id }: { id: string }) {
  const { ed } = useApp();
  const frame = useEd((s) => s.graph.frames?.find((f) => f.id === id));
  if (!frame) return null;
  return (
    <div className="rs-insp__scroll">
      <div className="rs-insp__sec">
        <div className="rs-caps">Frame</div>
        <TextField large value={frame.label} onChange={(v) => ed.updateFrame(id, { label: v })} />
        <div className="rs-insp__swatches">
          {FRAME_COLORS.map((c) => (
            <button key={c} className={`rs-insp__swatch${c === frame.color ? ' is-on' : ''}`} style={{ background: c }} title={c} onClick={() => ed.updateFrame(id, { color: c })} />
          ))}
        </div>
        <FrameColor color={frame.color} onChange={(c) => ed.updateFrame(id, { color: c })} />
        <button className="rs-btn rs-btn--danger" onClick={() => ed.ungroup(id)}>Ungroup</button>
      </div>
    </div>
  );
}

function FrameColor({ color, onChange }: { color: string; onChange: (c: string) => void }) {
  const rgb = parseHex(color)?.rgb ?? [0.4, 0.5, 0.9];
  return <ColorField large label="Custom color" value={[rgb[0], rgb[1], rgb[2], 1]} onChange={(v) => onChange(toHex(v))} />;
}

function NodePanel({ id }: { id: string }) {
  const app = useApp();
  const { ed } = app;
  // the shown level (inside an open group: its nodes); viewer, errors and processes use the full path id
  const node = useEd((s) => s.level.nodes.find((n) => n.id === id));
  const regDef = useDef(node?.type ?? '');
  const def = useMemo(() => defOf({ get: () => regDef }, node) ?? regDef, [regDef, node]);
  const edges = useEd((s) => s.level.edges);
  const fullId = useEd((s) => (s.path.length ? [...s.path, id].join('/') : id));
  const viewed = useEd((s) => s.viewedNodeId === fullId);
  const nodes = useEd((s) => s.level.nodes);
  const error = usePlayer((s) => s.errors.get(fullId));
  const { io } = useApp();
  const missing = missingCapabilities(io, def);
  if (!node) return null;
  if (!def) {
    return (
      <div className="rs-insp__scroll">
        <div className="rs-insp__sec">
          <div className="rs-insp__title" style={{ color: 'var(--danger)' }}>Missing node type</div>
          <p className="rs-insp__hint">"{node.type}" is not installed (it probably comes from a plugin). Its connections are kept, so installing the plugin restores the graph.</p>
          <button className="rs-btn" onClick={() => ed.openDialog('plugins')}><Icon name="plug" /> Plugins…</button>
        </div>
      </div>
    );
  }
  const cat = CATEGORIES[def.category];
  const palPort = paletteInputPort(def);
  const project = useEd((s) => s.graph.project);
  const workNote = useWorkModeNote(node, def, fullId);
  const wired = new Map(edges.filter((e) => e.to.node === id).map((e) => [e.to.port, e] as const));
  const pins = useSelector(nodeViewStore, (s) => s.pins[id]);
  const pinned = pins ?? effectivePins(def, node);
  return (
    <div className="rs-insp__scroll">
      <div className="rs-insp__sec">
        <div className="rs-insp__kind">
          <span className="rs-insp__chip" style={{ background: cat?.color }} />
          <span className="rs-caps">{cat?.title}</span>
          <span className="rs-insp__id rs-mono">{def.id}</span>
        </div>
        {hasKind(def) && (
          <div className="rs-kind rs-kind--inspector">
            <KindPicker node={node} def={def} />
            <div className="rs-kind__what">{describeOutput(def, node, project)}</div>
          </div>
        )}
        <FamilySelect node={node} large />
        <TextField large value={node.label ?? ''} placeholder={nodeDisplayName({ ...node, label: undefined }, def, libraryAssetName(io.library))} onChange={(v) => ed.setNode(id, { label: v || undefined }, `label:${id}`)} />
        {def.guide ? <GuidePanel key={`g${id}`} nodeId={id} description={def.description} /> : <Description key={id} text={def.description} />}
        <div className="rs-insp__actions">
          <button className={`rs-btn${viewed ? ' is-on' : ''}`} onClick={() => ed.setViewed(fullId)} title="Show this node in the viewer">
            <Icon name={viewed ? 'eye' : 'eyeOff'} /> View
          </button>
          <button className={`rs-btn${node.bypass ? ' is-on' : ''}`} onClick={() => ed.toggleBypass(id)} title="Bypass (B)">
            <Icon name="power" /> Bypass
          </button>
          <button className="rs-btn rs-btn--icon rs-btn--danger" onClick={() => ed.deleteSelection()} title="Delete (Del)">
            <Icon name="trash" />
          </button>
        </div>
        {error && !missing.length && <p className={`rs-insp__err${isSetupNotice(error) ? ' is-info' : ''}`} role={isSetupNotice(error) ? 'status' : 'alert'}>{error}</p>}
        {missing.map((m) => (
          <div key={m.capability} className="rs-insp__req" role="note">
            <div className="rs-insp__reqhead"><Icon name="warn" size={16} /><strong>{m.label}</strong></div>
            <p>{m.explanation}</p>
            {m.command && <CopyCode text={m.command} />}
          </div>
        ))}
        {workNote?.kind === 'live' && <p className="rs-insp__livewarn" role="note"><Icon name="warn" size={14} /> {workNote.text}</p>}
        {workNote?.kind === 'best' && <p className="rs-insp__hint" role="note">{workNote.text}</p>}
        {def.cpu && <p className="rs-insp__warn">Heavy CPU node: may be slow on large images.</p>}
      </div>
      {node.type === 'screen-in' && <ScreenPanel node={node} />}
      {node.type === MEDIA_TIMELINE_ID && (
        <div className="rs-insp__sec">
          <div className="rs-caps">Edit</div>
          <div className="rs-insp__actions">
            <button className="rs-btn rs-btn--primary" onClick={() => ed.openTimeline(id)}>Open editor</button>
            {edges.some((e) => e.to.node === id && e.to.port === 'clips' && nodes.find((n) => n.id === e.from.node)?.type === 'stop-motion') && (
              <button className="rs-btn" title="Add a cut for every Stop Motion shot that has none yet and remove the cuts of deleted shots. Cuts you trimmed or moved stay as they are." onClick={() => ed.editLevel((g) => updateStopMotionCuts(g, id))}>
                Update cuts from Stop Motion
              </button>
            )}
          </div>
          <p className="rs-insp__hint">Wire pictures into Clips and sounds into Sounds: each new wire is added at the end. Arrange, trim, fade and layer them in the strip under the graph.</p>
        </div>
      )}
      {isTimelineDef(def) && (
        <div className="rs-insp__sec">
          <div className="rs-caps">Timeline</div>
          <div className="rs-insp__actions">
            <button className="rs-btn rs-btn--primary" onClick={() => ed.openTimeline(id)}>Open timeline</button>
            <RecordButton nodeId={id} />
          </div>
          {!wired.has('recordAudio') && <button className="rs-btn" onClick={() => ed.addRecordSource(id, 'audio')}>Record microphone</button>}
          {!wired.has('recordMidi') && <button className="rs-btn" onClick={() => ed.addRecordSource(id, 'midi')}>Record keyboard</button>}
          {(!wired.has('recordAudio') || !wired.has('recordMidi')) && <p className="rs-insp__hint">Nothing is wired into the record inputs yet: these buttons add the source node and connect it. Then arm a track (the ● button) and press Record.</p>}
        </div>
      )}
      {(node.type === 'splat-3d' || node.type === 'scan-3d') && <WalkAroundButton node={node} />}
      {node.type === GROUP_TYPE ? <GroupPanel node={node} /> : node.type === 'cache' ? <BakePanel node={node} /> : node.type === 'depth-ai' ? <DepthAiPanel node={node} /> : node.type === 'ai-mask' ? <AiMaskPanel node={node} /> : node.type === 'splat-train' ? <SplatTrainPanel node={node} /> : node.type === 'datamosh-real' ? <DatamoshPanel node={node} /> : node.type === 'stabilize' ? <StabilizePanel node={node} /> : node.type === 'track-camera' ? <TrackCameraPanel node={node} /> : node.type === 'style-transfer-ai' ? <StyleAiPanel node={node} /> : def.process && node.type !== 'scan-3d' ? <ProcessPanel node={node} /> : null}
      {node.type === 'shape-dither' && <ShapeDitherPanel node={node} wired={new Set(wired.keys())} />}
      {isSplatExportNode(node.type) && <SplatExportPanel node={node} />}
      {node.type === 'terrain-export' && <ExportTerrainPanel node={node} />}
      {node.type === 'modeler-3d' && <ModelerPanel node={node} />}
      {node.type === 'sculpt-3d' && <SculptPanel node={node} />}
      {hasSessionParam(def) && !missing.length && node.params.device !== 'this' && <PhonePanel node={node} link={node.type === 'phone-link'} />}
      {node.type === CROWD_NODE && !missing.length && <CrowdPanel node={node} />}
      {(node.type === 'phone-motion' || node.type === 'phone-link' || node.type === 'ar-camera') && !missing.length && <PhoneMotionPanel node={node} />}
      {node.type === 'camera' && <CameraObjects node={node} title="Objects of this camera" empty="No 3D objects yet. Add a 3D Object and tick it here: a camera only affects the objects wired to it." />}
      {node.type === 'water-surface' && <WaterObjects node={node} />}
      {node.type === 'droste' && !wired.has('edge') && (
        <div className="rs-insp__sec">
          <div className="rs-caps">Edge wobble</div>
          <button className="rs-btn" onClick={() => { if (ed.addEdgeWobbleSetup(id)) frameGraph(app); }}>Wobble the edges with a sound</button>
          <p className="rs-insp__hint">Adds an Oscilloscope and wires its Wave into Edge wobble. Then wire a sound into the Oscilloscope and the edge of every copy moves with it.</p>
        </div>
      )}
      {node.type === 'body-pose' && !!ed.registry.get('character-3d') && (
        <div className="rs-insp__sec" data-body-pose-setup>
          <div className="rs-caps">3D character</div>
          <button className="rs-btn" onClick={() => { if (ed.addBodyCharacterSetup(id)) frameGraph(app); }}>Move a 3D character with this</button>
          <p className="rs-insp__hint">Adds a 3D Character and wires Body pose into it, so it copies the person on screen.</p>
        </div>
      )}
      {node.type === 'animal-pose' && !!ed.registry.get('animal-3d') && (
        <div className="rs-insp__sec" data-animal-pose-setup>
          <div className="rs-caps">3D animal</div>
          <button className="rs-btn" onClick={() => { if (ed.addAnimalSetup(id)) frameGraph(app); }}>Make a 3D animal</button>
          <p className="rs-insp__hint">Adds a 3D Animal and wires Animal pose into it, so a 3D cat or dog copies the real animal like a puppet.</p>
        </div>
      )}
      {node.type === 'face-capture' && !!ed.registry.get('character-3d')?.inputs.face && (
        <div className="rs-insp__sec" data-face-capture-setup>
          <div className="rs-caps">3D character</div>
          <button className="rs-btn" onClick={() => { if (ed.addFaceCharacterSetup(id)) frameGraph(app); }}>Move a 3D character's face with this</button>
          <p className="rs-insp__hint">Adds a 3D Character and wires Face into it, so its face and head copy yours. If a character already copies a Body Pose from the same picture, it gets your face too.</p>
        </div>
      )}
      {node.type === 'world-ar' && <WorldArPanel node={node} fullId={fullId} />}
      {node.type === 'scan-3d' && <ScanPanel node={node} />}
      {node.type === 'marker-camera' && <MarkerCameraPanel node={node} />}
      {node.type === 'camera-in' && <CameraPermissionPanel />}
      {node.type === 'camera-in' && !missing.length && <CameraControlsPanel node={node} wired={new Set(wired.keys())} />}
      {node.type === 'media-in' && <FastCopyPanel node={node} />}
      {isLivePictureType(node.type) && !missing.length && <LiveRecordPanel fullId={fullId} />}
      {node.type === 'transition' && <ViewerFaderPanel id={id} param="progress" what="the fade" />}
      {node.type === 'switch' && (
        <div className="rs-insp__sec" data-fade-setup>
          <div className="rs-caps">Fade between pictures</div>
          <button className="rs-btn" onClick={() => ed.fadeBetweenSources(id)}>Fade between sources with a fader</button>
          <p className="rs-insp__hint">Adds a Morph / Transition that fades from the first picture to the second, wires it where this Switch sent its picture, and puts a fader for it on the viewer. This Switch stays, no longer wired to anything.</p>
        </div>
      )}
      {node.type === 'recorder' && <RecorderPanel fullId={fullId} params={node.params} />}
      {node.type === 'stop-motion' && <StopMotionPanel id={id} params={node.params} />}
      {node.type === 'sdf-3d' && <SdfConvertPanel id={id} />}
      {canCutWithShape(node) && <CutPanel id={id} three={node.type === 'object-3d'} />}
      {canMoveResult(node) && <MoveResultPanel id={id} />}
      {canGiveOwnLoop(ed.registry, node) && (
        <div className="rs-insp__sec" data-own-loop-panel>
          <div className="rs-caps">Own loop</div>
          <button className="rs-btn" data-give-own-loop title="Adds a Repeat node after this one, wired for you." onClick={() => ed.giveOwnLoop(id)}>
            Give it its own loop
          </button>
          <p className="rs-insp__hint">Adds a Repeat after this, so it loops at its own length and speed instead of the project's.</p>
        </div>
      )}
      {canAddCape(node) && !!ed.registry.get('cape') && (
        <div className="rs-insp__sec" data-cape-panel>
          <div className="rs-caps">Cape</div>
          <button className="rs-btn" data-add-cape onClick={() => { if (ed.addCape(id)) frameGraph(app); }}>
            {capeOf(ed.level, id) ? 'Show its cape' : 'Add a cape'}
          </button>
          <p className="rs-insp__hint">Puts a cape on this character: it hangs from the shoulders, moves with the body and flutters in the wind. Adds a Cape and wires this character into it.</p>
        </div>
      )}
      {canMoveAlongPath(node) && !!ed.registry.get('follow-path') && (
        <div className="rs-insp__sec" data-path-panel>
          <div className="rs-caps">Path</div>
          <button className="rs-btn" data-move-along-path onClick={() => { if (ed.moveAlongPath(id)) frameGraph(app); }}>
            {followOf(ed.level, id) ? 'Show its path' : 'Move along a path'}
          </button>
          <p className="rs-insp__hint">Makes this travel round a circle, facing where it goes. Adds a 3D Path and a Follow Path and wires them in; change the shape on the 3D Path.</p>
        </div>
      )}
      {node.type === 'object-3d' && !!ed.registry.get('camera') && (
        <div className="rs-insp__sec" data-look-panel>
          <div className="rs-caps">Camera</div>
          <button className="rs-btn" data-point-camera onClick={() => { if (ed.pointCameraAt(id)) frameGraph(app); }}>
            {cameraLooksAt(ed.level, id) ? 'Show its camera' : 'Point the camera at this'}
          </button>
          <p className="rs-insp__hint">{ed.level.edges.some((e) => e.to.node === id && e.to.port === MOTION_PORT) ? 'The camera keeps this object in the middle as it moves. Wires what moves it into the camera\'s Look at, and adds a 3D Camera if it has none.' : "This object doesn't move, so the camera just points at where it is now. (Wire a Motion into it first to make the camera follow.)"}</p>
        </div>
      )}
      {canAddFromPath(node) && !!ed.registry.get('polygon-mask') && (
        <div className="rs-insp__sec" data-use-path>
          <div className="rs-caps">Use this path</div>
          <div className="rs-insp__actions">
            <button className="rs-btn" data-use-path-mask onClick={() => { if (ed.addFromPath(id, 'mask')) frameGraph(app); }}>{madeFromPath(ed.level, id, 'mask') ? 'Show the mask' : 'Make a mask'}</button>
            <button className="rs-btn" data-use-path-text onClick={() => { if (ed.addFromPath(id, 'text')) frameGraph(app); }}>{madeFromPath(ed.level, id, 'text') ? 'Show the text' : 'Put text on it'}</button>
            <button className="rs-btn" data-use-path-tube onClick={() => { if (ed.addFromPath(id, 'tube')) frameGraph(app); }}>{madeFromPath(ed.level, id, 'tube') ? 'Show the tube' : 'Make a tube'}</button>
          </div>
          <p className="rs-insp__hint">Each button adds the next node and wires your path into it. A mask cuts out the shape you drew; text follows the line; a tube gives it real 3D thickness.</p>
          </div>
        )}
      {canPlantTrees(node) && !!ed.registry.get('scatter-terrain') && (
        <div className="rs-insp__sec" data-plant-panel>
          <div className="rs-caps">Trees</div>
          <button className="rs-btn" data-plant-trees onClick={() => { if (ed.plantTrees(id)) frameGraph(app); }}>
            {scatterOf(ed.level, id) ? 'Show its trees' : 'Plant trees'}
          </button>
          <p className="rs-insp__hint">Grows a forest on this land. Adds a Tree and a Scatter on Terrain and wires them into 3D Models. Change Amount or Seed on the Scatter.</p>
        </div>
      )}
      {canPlantTrees(node) && !!ed.registry.get('land-colors') && (
        <div className="rs-insp__sec" data-land-colors-panel>
          <div className="rs-caps">Colors</div>
          <button className="rs-btn" data-color-land onClick={() => { if (ed.colorLand(id)) frameGraph(app); }}>
            {landColorsOf(ed.level, id) ? 'Show its colors' : 'Color the land'}
          </button>
          <p className="rs-insp__hint">Paints sand, grass, forest, rock and snow by height and steepness. Adds Land Colors and wires it into Colors from above.</p>
        </div>
      )}
      {canPutInScene(node) && !!ed.registry.get('scene-3d') && (
        <div className="rs-insp__sec" data-scene-panel>
          <div className="rs-caps">3D Scene</div>
          <button className="rs-btn" data-put-in-scene onClick={() => { if (ed.putInScene(id)) frameGraph(app); }}>
            {sceneOf(ed.level, id) ? 'Show its 3D Scene' : 'Put in a 3D Scene'}
          </button>
          <p className="rs-insp__hint">Draws this model together with other 3D models in one picture, so they hide behind each other. Adds a 3D Scene and wires this model into it.</p>
        </div>
      )}
      {node.type === 'character-3d' && !!ed.registry.get('animation') && (
        <div className="rs-insp__sec" data-animation-panel>
          <div className="rs-caps">Animation</div>
          <button className="rs-btn" data-add-animation onClick={() => { if (ed.addAnimation(id)) frameGraph(app); }}>
            {animationOf(ed.level, id) ? 'Show its Animation' : 'Add an animation'}
          </button>
          <p className="rs-insp__hint">Makes this character walk, run, jump, wave or dance with no camera. Adds an Animation node and wires it in.</p>
        </div>
      )}
      {node.type === 'character-3d' && !!ed.registry.get('ragdoll') && (
        <div className="rs-insp__sec" data-ragdoll-panel>
          <div className="rs-caps">Ragdoll</div>
          <button className="rs-btn" data-make-ragdoll onClick={() => { if (ed.makeRagdoll(id)) frameGraph(app); }}>
            {ragdollOf(ed.level, id) ? 'Show its Ragdoll' : 'Make it a ragdoll'}
          </button>
          <p className="rs-insp__hint">Lets this character go limp and fall at a moment you choose, even a hit by a bullet. Adds a Ragdoll node and wires it in.</p>
        </div>
      )}
      {node.type === 'ragdoll' && <RagdollPanel node={node} />}
      {node.type === 'physics' && <PhysicsPanel node={node} />}
      {def.playable && (
        <div className="rs-insp__sec">
          <div className="rs-caps">Keyboard</div>
          <Piano nodeId={id} />
        </div>
      )}
      {palPort && !wired.has(palPort) && (
        <div className="rs-insp__sec">
          <PaletteHint nodeId={id} />
        </div>
      )}
      {Object.entries(def.inputs as InputSchema).filter(([, d]) => d.multi).map(([port, d]) => (
        <div key={port} className="rs-insp__sec">
          <div className="rs-caps">{/^layers/i.test(d.label ?? '') ? d.label : `${isLayerType(d.type) ? 'Layers' : 'Inputs'}: ${d.label ?? port}`}</div>
          <p className="rs-insp__hint">{d.order === 'top-first' ? 'The top row is drawn on top, the bottom row sits underneath. Drag rows or use the arrows to reorder.' : 'Drag rows or use the arrows to reorder.'}</p>
          <LayerList nodeId={id} port={port} type={d.type} variant="inspector" topFirst={d.order === 'top-first'} firstNote={d.firstNote} addLabel={d.addLabel} />
        </div>
      ))}
      <ObjectPhysics node={node} />
      <ObjectLiquid node={node} />
      {node.type === 'walk-controls' && <WalkPanel node={node} />}
      <ObjectAr node={node} />
      <ObjectScope node={node} />
      <TransformReset node={node} def={def} wired={wired} />
      <ParamGroups
        node={node}
        def={def}
        wired={wired}
        pinned={pinned}
        onSelectSource={(port) => { const e = wired.get(port); if (e) ed.select([e.from.node]); }}
        label={(port) => {
          const e = wired.get(port);
          const src = e && nodes.find((n) => n.id === e.from.node);
          return src ? `${src.label || defOf(ed.registry, src)?.title || src.type}` : '';
        }}
        onDisconnect={(port) => {
          const e = wired.get(port);
          if (e) ed.disconnect(e.id);
        }}
      />
    </div>
  );
}

const RESETS: { kind: ResetKind; label: string; title: (t: Transform3d) => string }[] = [
  { kind: 'position', label: 'Reset position', title: () => 'Put it back in the middle of the picture' },
  { kind: 'rotation', label: 'Reset rotation', title: () => 'No rotation at all: every angle to 0 (new nodes start slightly turned so they look 3D; this removes that too)' },
  { kind: 'all', label: 'Reset all', title: () => 'Position to the middle, rotation to 0, the size back to normal and the pivot back to the middle' },
];

/**
 * One-tap "zero it out" for nodes that place something in 3D (which nodes: lib/xform3d.ts). Rotation goes to a true 0, 0, 0, not to
 * the slightly turned pose new nodes start with. Each button is one undo step; settings driven by a wire are left alone.
 */
function TransformReset({ node, def, wired }: { node: NodeInstance; def: AnyNodeDef; wired: ReadonlyMap<string, unknown> }) {
  const { ed } = useApp();
  const t = useMemo(() => transformOf(def), [def]);
  if (!t) return null;
  const skip = drivenParams(def, wired.keys());
  const params: Record<string, unknown> = {};
  for (const [k, p] of Object.entries(def.params as Record<string, ParamDef>)) params[k] = node.params[k] ?? p.default;
  const pivotDriven = [...PIVOT_KEYS, 'posX', 'posY', 'posZ'].some((k) => skip.has(k));
  const pivotAtMiddle = PIVOT_KEYS.every((k) => !Number(params[k]));
  return (
    <div className="rs-insp__sec" data-xform-reset>
      <div className="rs-caps">Place in 3D</div>
      <div className="rs-insp__actions">
        {RESETS.map((r) => {
          const patch = resetPatch(t, r.kind, skip);
          return (
            <button key={r.kind} className="rs-btn" title={r.title(t)} disabled={patchIsNoop(params, patch)} onClick={() => ed.setParams(node.id, patch, `xreset:${node.id}:${r.kind}`)}>
              {r.label}
            </button>
          );
        })}
        {t.pivot && (
          <button className="rs-btn" title="Put the turn-around point back in the middle of the object. The object stays where it is." disabled={pivotAtMiddle || pivotDriven} onClick={() => ed.setObjectPose(node.id, pivotChangePatch(params, [0, 0, 0]), `xreset:${node.id}:pivot`)}>
            Reset pivot
          </button>
        )}
      </div>
      {t.kind === 'object' && <p className="rs-insp__hint">You can also drag the object on the picture: select this node and use Move, Turn and Size in the viewer.</p>}
      {t.pivot && <PivotSection node={node} params={params} driven={pivotDriven} />}
    </div>
  );
}

/**
 * "Turn around point": where the object turns and resizes from. Three quick choices that never make the object jump (Center, Bottom, and Move
 * pivot, which puts the viewer's handles into the Pivot tool: drag the point where you want the hinge). The numbers live in the shut group below.
 */
function PivotSection({ node, params, driven }: { node: NodeInstance; params: Record<string, unknown>; driven: boolean }) {
  const { ed, io } = useApp();
  const [note, setNote] = useState<string | null>(null);
  const pivot = PIVOT_KEYS.map((k) => Number(params[k]) || 0);
  const atMiddle = pivot.every((v) => v === 0);
  const canBottom = hasKnownBottom(node.type);
  const bottom = async () => {
    setNote(null);
    try {
      const y = await bottomPivotY(node, params, (id) => io.library.assetBytes?.(id) ?? Promise.resolve(null));
      if (y === null) return setNote('Choose a file first: the lowest point is read from it.');
      ed.setObjectPose(node.id, pivotChangePatch(params, [0, Math.round(y * 1000) / 1000, 0]), `pivot:${node.id}`);
    } catch (err) {
      setNote(err instanceof Error ? err.message : 'Could not read the file.');
    }
  };
  return (
    <div className="rs-pivot" data-pivot-section>
      <div className="rs-caps">Turn around point</div>
      <p className="rs-insp__hint">{atMiddle ? 'It turns and resizes about its middle. To turn it about a door hinge, its feet or where you stand, move the pivot.' : `It turns and resizes about a point ${pivot.map((v) => Math.round(v * 100) / 100).join(', ')} from its middle.`}</p>
      <div className="rs-insp__actions">
        <button className="rs-btn" disabled={driven} title="Choose the point in the viewer: the handles switch to Pivot, then drag. The object stays where it is." onClick={() => requestGizmoMode('pivot')}>Move pivot in viewer</button>
        <button className="rs-btn" disabled={driven || atMiddle} title="The middle of the object. It stays where it is." onClick={() => ed.setObjectPose(node.id, pivotChangePatch(params, [0, 0, 0]), `pivot:${node.id}`)}>Center</button>
        {canBottom && <button className="rs-btn" disabled={driven} title="The lowest point of the object: it then turns on its feet. It stays where it is." onClick={() => void bottom()}>Bottom</button>}
      </div>
      {driven && <p className="rs-insp__hint">Move or Pivot is driven by a wire here, so the quick choices are off.</p>}
      {note && <p className="rs-insp__hint" role="status">{note}</p>}
    </div>
  );
}

/** Params whose default is a plain setting, so "back to the default" is safe to offer in one tap (files, drawn data and code are left out: they are work, not a setting). */
function canResetParam(p: ParamDef): boolean {
  return p.type !== 'assets' && p.type !== 'json' && !(p.type === 'string' && (p.kind === 'code' || p.multiline));
}

/** The light settings the room light overrides while it is in control. */
const OVERRIDDEN = ['lightAzimuth', 'lightElevation', 'ambient'];

function ParamGroups({
  node,
  def,
  wired,
  pinned,
  onSelectSource,
  label,
  onDisconnect,
}: {
  node: NodeInstance;
  def: AnyNodeDef;
  wired: Map<string, unknown>;
  pinned: string[];
  onSelectSource: (port: string) => void;
  label: (port: string) => string;
  onDisconnect: (port: string) => void;
}) {
  const [collapsed, setCollapsed] = useState<Record<string, boolean>>({});
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  // the room light (from the AR camera) is in control of the light: the node's own light settings are overridden, said and greyed out
  const room = roomLightFor(level, ed.registry, node.id) === 'on';
  const roomAr = cameraSource(level, ed.registry, node.id).camera?.type === 'world-ar';
  const wiredKey = [...wired.keys()].sort().join(',');
  const wiredIn = useMemo(() => new Set(wiredKey ? wiredKey.split(',') : []), [wiredKey]);
  const groups = useMemo(() => {
    const out: { name: string; items: [string, ParamDef][] }[] = [];
    const kindMap = hasKind(def) ? KIND_GROUPS[String(node.params.kind ?? 'auto')] : undefined;
    for (const [key, p] of visibleParams(def, node.params, wiredIn)) {
      if (hasKind(def) && key === 'kind') continue; // shown as the picker at the top
      // advanced settings stay hidden (keeping their values) until the box is ticked; a wired or pinned one is always shown
      if (!node.showAdvanced && isAdvancedParam(p) && !wired.has(key) && !pinned.includes(key)) continue;
      if (kindMap && p.group && !kindMap.includes(p.group)) continue;
      const name = p.group ?? '';
      let g = out.find((x) => x.name === name);
      if (!g) out.push((g = { name, items: [] }));
      g.items.push([key, p]);
    }
    // jsons are skipped by visibleParams; show them last so the user can see their state
    for (const [key, p] of Object.entries(def.params as Record<string, ParamDef>)) {
      if (p.type !== 'json') continue;
      if (node.type === 'ragdoll' && key === 'hitDir') continue; // the picture on the Ragdoll panel sets it
      try { if (p.visibleIf && !p.visibleIf(node.params)) continue; } catch { /* keep it */ }
      if (!node.showAdvanced && isAdvancedParam(p) && !wired.has(key) && !pinned.includes(key)) continue;
      let g = out.find((x) => x.name === (p.group ?? ''));
      if (!g) out.push((g = { name: p.group ?? '', items: [] }));
      g.items.push([key, p]);
    }
    return out;
  }, [def, node.params, node.showAdvanced, wired, pinned, wiredIn]);

  const bundles = useMemo(() => paramBundles(def), [def]);
  // the Motion socket behaves like a bundle for the display: it drives Move and Rotate, and shows "from <node>" on each of them
  const motion = useMemo<ParamBundle | null>(() => {
    const m = paramMotion(def);
    return m ? { port: m.port, stem: '', label: m.label, members: [...m.pos, ...m.rot] } : null;
  }, [def]);
  const advanced = hasAdvanced(def);
  const changed = advanced ? changedAdvanced(def, node.params).length : 0;
  if (!groups.length && !advanced) return <div className="rs-insp__sec"><p className="rs-insp__hint">This node has no parameters.</p></div>;
  // A node with a very long inspector (SDF 3D has about a hundred settings) starts with its groups closed, except the shape slots that are switched on.
  const big = groups.reduce((n, g) => n + g.items.length, 0) > 60;
  const autoClosed = (name: string): boolean => {
    if (hasKind(def) && String(node.params.kind ?? 'auto') === 'auto' && AUTO_COLLAPSED.includes(name)) return true;
    // the Pivot numbers stay shut until a pivot is set: the Turn around point section above has the quick choices
    if (name === PIVOT_GROUP) return PIVOT_KEYS.every((k) => !Number(node.params[k]));
    if (!big || !name) return false;
    const slot = /^Shape (\d+)$/.exec(name);
    return slot ? node.params[`shape${slot[1]}`] === 'off' : true;
  };
  const isClosed = (name: string): boolean => collapsed[name] ?? autoClosed(name);
  return (
    <>
      {groups.map((g) => (
        <div key={g.name} className="rs-insp__sec">
          {g.name && (
            <button className="rs-insp__group" aria-expanded={!isClosed(g.name)} onClick={() => setCollapsed((c) => ({ ...c, [g.name]: !(c[g.name] ?? autoClosed(g.name)) }))}>
              <Icon name={isClosed(g.name) ? 'chevronRight' : 'chevronDown'} size={12} />
              <span className="rs-caps">{g.name}</span>
            </button>
          )}
          {!isClosed(g.name) &&
            g.items.map(([key, p]) => {
              if (room && key === 'lightFromCamera') return null; // the note above the light settings carries this switch
              // a bundle socket sits right above its first setting; a vector wire on it also drives the settings without a wire of their own
              const starts = bundles.find((b) => b.members[0] === key);
              const via = wired.has(key) ? undefined : bundles.find((b) => wired.has(b.port) && b.members.includes(key)) ?? (motion && wired.has(motion.port) && motion.members.includes(key) ? motion : undefined);
              return (
                <Fragment key={key}>
                  {room && g.name === 'Lighting' && key === g.items.find(([k]) => k !== 'lightFromCamera')?.[0] && <RoomLightNote node={node} ar={roomAr} />}
                  {motion && motion.members[0] === key && <BundleRow node={node} bundle={motion} kind="motion" isWired={wired.has(motion.port)} wiredFrom={label(motion.port)} onSelectSource={() => onSelectSource(motion.port)} onDisconnect={() => onDisconnect(motion.port)} />}
                  {starts && <BundleRow node={node} bundle={starts} isWired={wired.has(starts.port)} wiredFrom={label(starts.port)} onSelectSource={() => onSelectSource(starts.port)} onDisconnect={() => onDisconnect(starts.port)} />}
                  {room && OVERRIDDEN.includes(key) ? <div className="rs-insp__overridden" aria-disabled="true" title="The room light is in control: switch it off above to use this."><ParamControl node={node} def={def} keyName={key} p={p} isWired={wired.has(key)} via={via} wiredFrom={label(via ? via.port : key)} pinned={pinned.includes(key)} onPin={(on) => setPin(node.id, key, on, pinned)} onSelectSource={() => onSelectSource(via ? via.port : key)} onDisconnect={() => onDisconnect(key)} /></div> : <ParamControl node={node} def={def} keyName={key} p={p} isWired={wired.has(key)} via={via} wiredFrom={label(via ? via.port : key)} pinned={pinned.includes(key)} onPin={(on) => setPin(node.id, key, on, pinned)} onSelectSource={() => onSelectSource(via ? via.port : key)} onDisconnect={() => onDisconnect(key)} />}
                </Fragment>
              );
            })}
        </div>
      ))}
      {advanced && (
        <div className="rs-insp__sec rs-insp__advanced" data-advanced-box={node.id}>
          <CheckField
            value={!!node.showAdvanced}
            onChange={(v) => ed.setNode(node.id, { showAdvanced: v ? true : undefined })}
            label={changed ? `Advanced settings · ${changed} changed` : 'Advanced settings'}
            title="Show the rarely needed settings of this node. They keep their values while hidden."
          />
          {!node.showAdvanced && <p className="rs-insp__hint">{changed ? 'Some hidden settings are not at their usual value.' : 'More settings for fine control.'}</p>}
        </div>
      )}
    </>
  );
}

/** The socket of a bundle (one vector wire for an X / Y / Z group of settings): a slim row, a drop target like every wireable setting. */
function BundleRow({ node, bundle, kind = 'vector', isWired, wiredFrom, onSelectSource, onDisconnect }: { node: NodeInstance; bundle: ParamBundle; kind?: 'vector' | 'motion'; isWired: boolean; wiredFrom: string; onSelectSource: () => void; onDisconnect: () => void }) {
  const axes = kind === 'motion' ? '' : bundleAxes(bundle);
  const what = kind === 'motion' ? 'Move and Rotate' : `${bundle.label} ${axes.split('').join(', ')}`;
  return (
    <div className="rs-insp__row rs-insp__bundle" title={kind === 'motion' ? 'One Motion wire sets Move and Rotate together (the Physics node makes one for each object). A wire on a single setting or a vector wire still wins for that one.' : `One vector wire sets ${what} together. A number wired into one of them still wins for that one.`} data-bundle-port={bundle.port} data-insp-sock="" data-node={node.id} data-port={bundle.port} data-dir="in" data-type={kind}>
      <label className="rs-insp__label">
        <span className={`rs-insp__dot rs-sock--${kind}`} />
        <span className="rs-insp__lt">{kind === 'motion' ? 'Motion' : bundle.label} <span className="rs-insp__axes">{axes}</span></span>
      </label>
      <div className="rs-insp__ctl">
        {isWired ? (
          <div className="rs-insp__wired">
            <Icon name="plug" size={13} />
            <button className="rs-insp__chip2" onClick={onSelectSource} title="Select the driving node">driven by {wiredFrom || 'a node'}</button>
            <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={onDisconnect} title="Disconnect and use the values below" aria-label="Disconnect"><Icon name="close" size={12} /></button>
          </div>
        ) : (
          <div className="rs-insp__bundlehint">{kind === 'motion' ? 'one wire for Move and Rotate' : `one vector wire for all ${axes.length}`}</div>
        )}
      </div>
    </div>
  );
}

function ParamControl({ node, def, keyName, p, isWired, via, wiredFrom, pinned, onPin, onSelectSource, onDisconnect }: { node: NodeInstance; def: AnyNodeDef; keyName: string; p: ParamDef; isWired: boolean; via?: ParamBundle; wiredFrom: string; pinned: boolean; onPin: (on: boolean) => void; onSelectSource: () => void; onDisconnect: () => void }) {
  const sockType = paramSocketType(def, keyName);
  const { ed, io } = useApp();
  const level = useEd((st) => st.level);
  const label = p.label ?? keyName;
  const value = node.params[keyName] ?? p.absent ?? p.default;
  const set = (v: unknown) => ed.setParam(node.id, keyName, v);
  const isCode = p.type === 'string' && p.kind === 'code';
  // one way to put ANY setting back, the same on every node: a small button beside the name once the value differs (and a double-click on the name)
  const changed = !isWired && canResetParam(p) && JSON.stringify(value) !== JSON.stringify(p.default);
  const resetParam = () => { if (changed) set(p.default); };
  const stacked = (p.type === 'vec2' && p.range) || p.type === 'curve' || p.type === 'palette' || p.type === 'assets' || p.type === 'json' || (p.type === 'string' && (p.multiline || p.kind === 'code'));

  let control: React.ReactNode;
  if (via && !isWired) {
    control = (
      <div className="rs-insp__wired" title="Driven by the vector wire of this group. Wire a number onto this row to set this one yourself.">
        <Icon name="plug" size={13} />
        <button className="rs-insp__chip2" onClick={onSelectSource} title="Select the driving node">from {wiredFrom || 'a node'} <span className="rs-insp__via">{'XYZXYZ'[via.members.indexOf(keyName)]}</span></button>
      </div>
    );
  } else if (isWired) {
    // A picture wired into a color: say in plain words what the picture does there.
    const srcEdge = p.type === 'color' ? level.edges.find((e) => e.to.node === node.id && e.to.port === keyName) : undefined;
    const srcType = srcEdge ? outputType(level, ed.registry, srcEdge.from.node, srcEdge.from.port) : null;
    const fromPicture = srcType === 'image' || srcType === 'mask';
    const perPixel = p.type === 'color' && !!p.perPixel;
    const chipText = fromPicture ? (perPixel ? `painted by ${wiredFrom || 'a picture'}` : `average color of ${wiredFrom || 'a picture'}`) : `driven by ${wiredFrom || 'a node'}`;
    const chipTip = fromPicture ? (perPixel ? 'Each pixel takes the color of the picture under it. Select the picture node.' : 'This setting uses the average color of the whole picture. Select the picture node.') : 'Select the driving node';
    control = (
      <div className="rs-insp__wired">
        <Icon name="plug" size={13} />
        <button className="rs-insp__chip2" onClick={onSelectSource} title={chipTip}>{chipText}</button>
        <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={onDisconnect} title="Disconnect and use the value here" aria-label="Disconnect"><Icon name="close" size={12} /></button>
      </div>
    );
  } else {
    switch (p.type) {
      case 'number':
        control = <NumberField large name={label} askKey={`${node.id}:${keyName}`} softMax={p.softMax} scrubSpan={p.scrubSpan} value={value as number} min={p.min} max={p.max} step={p.step} unit={p.unit} integer={p.integer} defaultValue={p.default} onChange={set} />;
        if (p.unit === 's') {
          control = (
            <div className="rs-insp__nowrap">
              {control}
              <button className="rs-btn" onClick={() => set(Math.round(io.player.getState().seconds * 100) / 100)} title="Set to the current playhead time">Now</button>
            </div>
          );
        }
        break;
      case 'bool':
        control = <CheckField value={!!value} onChange={set} label={value ? 'On' : 'Off'} />;
        break;
      case 'enum':
        control = REGISTRY_PARAMS.includes(keyName) && hasFfmpegOptions(p.options) ? <CodecSelect value={String(value)} options={p.options} onChange={set} label={label} /> : <SelectField large value={String(value)} options={p.options} onChange={set} label={label} />;
        break;
      case 'color':
        control = <ColorField large value={value as [number, number, number, number]} onChange={set} />;
        break;
      case 'string':
        control = p.kind === 'font' ? <FontField large value={String(value ?? '')} onChange={set} /> : p.kind === 'code' ? <CodeEditor value={String(value ?? '')} onChange={set} examples={p.examples} help={p.hint} defaultValue={p.default} /> : <TextField large multiline={p.multiline} value={String(value ?? '')} onChange={set} />;
        break;
      case 'vec2':
        control = p.range ? <RangeField nodeId={node.id} keyName={keyName} value={value as [number, number]} defaultValue={p.default} /> : <Vec2Field large value={value as [number, number]} min={p.min} max={p.max} step={p.step} unit={p.unit} defaultValue={p.default} onChange={set} />;
        break;
      case 'palette':
        control = <PaletteEditor value={value as [number, number, number][]} onChange={set} onStudio={() => { ed.studioTarget = { nodeId: node.id, key: keyName }; ed.openDialog('palette'); }} />;
        break;
      case 'assets':
        control = <AssetsEditor value={value as string[]} accept={p.accept} onChange={set} />;
        break;
      case 'curve':
        control = <CurveField large nodeId={node.id} keyName={keyName} label={label} value={value} min={p.min} max={p.max} />;
        break;
      case 'device':
        control = <DeviceField large value={String(value ?? '')} kind={p.device} onChange={set} />;
        break;
      case 'json':
        control = keyName === 'pattern' && looksLikeDrumPattern(value) ? <DrumGrid nodeId={node.id} keyName={keyName} value={value} /> : <JsonEditor value={value} onChange={set} empty={JSON_EMPTY[keyName] ?? 'Empty'} />;
        break;
    }
  }
  return (
    <div className={`rs-insp__row${stacked ? ' is-stacked' : ''}`} title={isCode ? undefined : p.hint} data-param-node={node.id} data-param-key={keyName} {...(sockType ? { 'data-insp-sock': '', 'data-node': node.id, 'data-port': keyName, 'data-dir': 'in', 'data-type': sockType } : {})}>
      <label className="rs-insp__label">
        <button className={`rs-insp__pin${pinned ? ' is-on' : ''}`} aria-pressed={pinned} title={pinned ? 'Shown on the node: click to hide' : 'Show on the node'} onClick={() => onPin(!pinned)}><Icon name="pin" size={12} /></button>
        {sockType && <span className={`rs-insp__dot rs-sock--${sockType}`} title="Drag a wire from a node's output onto this row to drive it" />}
        <span className="rs-insp__lt" onDoubleClick={resetParam}>{label}</span>
        {changed && <button type="button" className="rs-insp__reset" title="Back to the default value" aria-label={`Reset ${label} to its default`} onClick={(e) => { e.preventDefault(); resetParam(); }}><Icon name="undo" size={12} /></button>}
      </label>
      <div className="rs-insp__ctl">{control}</div>
      {p.type === 'number' && !!(p as { artPixel?: unknown }).artPixel && <PixelSizePick node={node} def={def} keyName={keyName} />}
      {p.hint && !isCode && <div className="rs-insp__phint">{p.hint}</div>}
      {p.type === 'enum' && p.optionHints?.[String(value)] && <div className="rs-insp__phint rs-insp__ohint">{p.optionHints[String(value)]}</div>}
    </div>
  );
}
