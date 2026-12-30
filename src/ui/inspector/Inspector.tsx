import { Fragment, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { presetMark } from '../../engine/presets';
import { PresetActions } from './PresetActions';
import { conversionWay, readsPerPixel } from '../../engine/conversions';
import { libraryAssetName, nodeDisplayName } from '../lib/nodeTitle';
import { menuSection, nodeColor } from '../lib/family';
import { type AnyNodeDef, type InputSchema, type NodeInstance, type ParamDef } from '../../engine/types';
import { Icon } from '../components/Icon';
import { NumberField } from '../components/NumberField';
import { canGiveOwnLoop } from '../../engine/lib/boolean-setup';
import { showMenu } from '../menus/menuRegistry';
import { settingItems } from '../menus/settingMenu';
import { LoopSyncField } from '../components/LoopSyncField';
import { CheckField, ColorField, SelectField, TextField, Vec2Field } from '../components/fields';
import { parseHex, toHex } from '../lib/colorMath';
import { clampChoice, numberChoices, useWiredValue } from '../lib/inputValue';
import { LayerList } from '../graph/LayerList';
import { frameGraph } from '../graph/gestures';
import { paramBundles, paramMotion, paramSocketType, paramVisitor, type ParamBundle } from '../../engine/define';
import { outputType } from '../../engine/graph';
import { bundleAxes } from '../lib/compat';
import { useSelector } from '../store/createStore';
import { useWorkModeNote } from '../lib/workModeNote';
import { nodeViewStore, setPin, setShowAll } from '../store/nodeView';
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
import { paramHintText } from '../lib/paramHint';
import { PaletteHint } from '../components/PaletteHint';
import { DeviceField } from '../components/DeviceField';
import { FontField } from '../components/FontField';
import { CurveField } from '../components/CurveField';
import { paletteInputPort } from '../lib/sockets';
import { visibleParams } from '../lib/layout';
import { visibleParamsFor } from '../lib/phone-params';
import { useViewport, viewportStore } from '../responsive/viewport';
import { findKeying, keyClockOf, keyKindOf, keyState, valueAt as keyedValueAt } from '../lib/keying';
import { changedAdvanced, hasAdvanced, isAdvancedParam } from '../../engine/lib/advanced';
import { useApp, useDef, useEd, usePlayer } from '../store/context';
import { bakeSelection } from '../store/bake';
import { splitMergeOffers } from '../store/split-merge';
import { AssetsEditor, CodeEditor, JsonEditor, PaletteEditor, type StopRowsInfo } from './editors';
import { stopWires, type StopWire } from '../lib/stopWires';
import { CopyCode, PhonePanel, hasSessionParam } from './PhonePanel';
import { CROWD_NODE, CrowdPanel } from './CrowdPanel';
import { PhoneMotionPanel } from './PhoneMotionPanel';
import { WorldArPanel } from './WorldArPanel';
import { ScanPanel } from './ScanPanel';
import { MarkerCameraPanel } from './MarkerCameraPanel';
import { LiveRecordPanel } from './LiveRecordPanel';
import { ScreenPanel } from './ScreenPanel';
import { WebPagePanel } from './WebPagePanel';
import { CameraPermissionPanel } from './CameraPermissionPanel';
import { CameraControlsPanel } from './CameraControlsPanel';
import { FastCopyPanel } from './FastCopyPanel';
import { RecorderPanel } from './RecorderPanel';
import { ViewerFaderPanel } from './ViewerFaderPanel';
import { StopMotionPanel } from './StopMotionPanel';
import { SendToPanel } from './SendToPanel';
import { PagePanel } from './PagePanel';
import { ProjectListPanel } from './ProjectListPanel';
import { DepthMapsPanel } from './DepthMapsPanel';
import { PartsPanel } from './PartsPanel';
import { PARTS_PORT } from '../../engine/lib/part-port';
import { RoomLooks } from './RoomLooks';
import { STACK_ID } from '../../engine/lib/stack-layers';
import { stackRowControls } from './StackLayerControls';
import { openLayers } from '../layers-panel/layersStore';
import { SurfacesPanel } from './SurfacesPanel';
import { ProjectorPointsPanel } from './ProjectorPointsPanel';
import { ScreenWallPanel, WALL_NODE } from './ScreenWallPanel';
import { ScreenTouchPanel, TOUCH_NODE } from './ScreenTouchPanel';
import { PhysicsPanel } from './PhysicsPanel';
import { ColorWheelsPanel, WHEEL_PARAM_KEYS } from './ColorWheelsPanel';
import { RagdollPanel } from './RagdollPanel';
import { RoomLightNote } from './ObjectAr';
import { WalkAroundButton, WalkPanel } from './WalkPanel';
import { cameraSource, roomLightFor } from '../../engine/lib/ar-setup';
import { CameraObjects } from './CameraObjects';
import { WaterObjects } from './WaterObjects';
import { BlastObjects } from './BlastObjects';
import { FireThings } from './FireThings';
import { SimThings } from './SimThings';
import { isLivePictureType } from '../../engine/lib/live-source';
import { CodecSelect, REGISTRY_PARAMS, hasFfmpegOptions } from './CodecSelect';
import { missingCapabilities } from '../lib/requirements';
import { ProjectSettingsPanel } from './ProjectSettings';
import { BakePanel } from './BakePanel';
import { DatamoshPanel } from './DatamoshPanel';
import { ModelerPanel } from './ModelerPanel';
import { SaveModelPanel } from './SaveModelPanel';
import { canSaveModel } from '../store/modelSave';
import { SculptPanel } from './SculptPanel';
import { ShapeDitherPanel } from './ShapeDitherPanel';
import { StabilizePanel } from './StabilizePanel';
import { MatchCutPanel } from './MatchCutPanel';
import { PlanarTrackPanel } from './PlanarTrackPanel';
import { FreezeMoments } from './FreezeMoments';
import { DrawPanel } from './DrawPanel';
import { CurveKeys } from './CurveKeys';
import { ProcessPanel } from './ProcessPanel';
import { SplatTrainPanel } from './SplatTrainPanel';
import { TrackCameraPanel } from './TrackCameraPanel';
import { ExportTerrainPanel } from './ExportTerrainPanel';
import { SplatExportPanel } from './SplatExportPanel';
import { isSplatExportNode } from '../store/splatExport';
import { DepthAiPanel } from './DepthAiPanel';
import { CLOTH_SOLVER_NODES, ClothSolverPanel, showsClothSolverDownload } from './ClothSolverPanel';
import { AiMaskPanel } from './AiMaskPanel';
import { FindObjectsPanel } from './FindObjectsPanel';
import { StyleAiPanel } from './StyleAiPanel';
import { GroupPanel } from './GroupPanel';
import { LoopFitLine } from './LoopFitLine';
import { defOf, GROUP_TYPE } from '../../engine/group';
import { ONLY_GROUP } from '../../engine/lib/only-affect';
import { drivenParams, patchIsNoop, resetPatch, transformOf, type ResetKind, type Transform3d } from '../lib/xform3d';
import { PIVOT_GROUP, PIVOT_KEYS, pivotChangePatch } from '../../engine/lib/gen-3d';
import { bottomPivotY, hasKnownBottom } from '../lib/pivotBounds';
import { requestGizmoMode } from '../viewer/gizmoBus';
import { GuidePanel } from './GuidePanel';
import { actionsFor, type ActionCtx } from './inspectorActions';
import { usePluginHost } from '../plugins/hooks';
import { PluginPanels } from '../plugins/panels';
import { MissingPluginNote } from '../plugins/missing';
import { GradePrecisionHint } from './HighPrecision';
import { InspectorPages } from './inspectorTabs';
import './inspector.css';
import { rateSwitch } from '../lib/rateSwitch';
import { IMPORT_EDIT_LIST_LABEL, pickEditList } from '../dialogs/openEditList';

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

/** Long node descriptions: one line, with a "More" toggle only when the text really is longer. */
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
        <button className="rs-insp__more" onClick={() => setOpen((o) => !o)} aria-expanded={open}>{open ? 'Less' : 'More'}</button>
      )}
    </div>
  );
}

function MultiPanel({ count }: { count: number }) {
  const app = useApp();
  useEd((s) => s.selection);
  const { ed } = app;
  return (
    <div className="rs-insp__scroll">
      <div className="rs-insp__sec">
        <div className="rs-insp__title">{count} nodes selected</div>
        <div className="rs-insp__actions">
          {splitMergeOffers(ed.level, ed.state.selection).filter((o) => o.merge).map((o) => (
            <button key={o.kind.type} className="rs-btn" onClick={() => ed.mergeSelected()} title={o.kind.mergeLabel}><Icon name="plug" /> {o.kind.mergeLabel}</button>
          ))}
          <button className="rs-btn" onClick={() => ed.groupNodes()} title="One node made of these nodes (Ctrl+G)"><Icon name="stack" /> Group</button>
          <button className="rs-btn" onClick={() => ed.groupNodes('repeat')} title="A Repeat group: the nodes applied several times">Repeat</button>
          <button className="rs-btn" onClick={() => ed.groupNodes('loop')} title="A Loop Group: these nodes get their own loop length and speed"><Icon name="loop" /> Loop Group</button>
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
  usePluginHost(); // buttons and panels from plugin packs come and go
  if (!node) return null;
  if (!def) {
    return (
      <div className="rs-insp__scroll">
        <div className="rs-insp__sec">
          <div className="rs-insp__title" style={{ color: 'var(--danger)' }}>Missing node type</div>
          <MissingPluginNote type={node.type} />
          <p className="rs-insp__hint">"{node.type}" is not installed (it probably comes from a plugin). Its connections are kept, so installing the plugin restores the graph.</p>
          <button className="rs-btn" onClick={() => ed.openDialog('plugins')}><Icon name="plug" /> Plugins…</button>
        </div>
      </div>
    );
  }
  const cat = menuSection(def);
  const palPort = paletteInputPort(def);
  const project = useEd((s) => s.graph.project);
  const workNote = useWorkModeNote(node, def, fullId);
  const wired = new Map(edges.filter((e) => e.to.node === id).map((e) => [e.to.port, e] as const));
  const legacyPins = useSelector(nodeViewStore, (s) => s.pins[id]);
  const pinned = node.pins ?? legacyPins ?? effectivePins(def, node);
  const showWheels = node.type === 'color-wheels' && (node.params.mode ?? 'lgg') === 'lgg';
  const ctx: ActionCtx = { node, def, id, fullId, wired, ed, app };
  const actions = actionsFor(ctx);
  return (
    <div className="rs-insp__scroll">
      <div className="rs-insp__sec">
        <div className="rs-insp__kind" title={`Node type: ${def.id}`}>
          <span className="rs-insp__chip" style={{ background: nodeColor(def) }} />
          <span className="rs-caps">{cat?.title}</span>
          <span className="rs-insp__id">{nodeDisplayName(node, def, libraryAssetName(io.library))}</span>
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
        <PresetActions node={node} />
        <div className="rs-insp__actions">
          <button className={`rs-btn${viewed ? ' is-on' : ''}`} onClick={() => ed.setViewed(fullId)} title="Show this node in the viewer">
            <Icon name={viewed ? 'eye' : 'eyeOff'} /> View
          </button>
          <button className={`rs-btn${node.bypass ? ' is-on' : ''}`} onClick={() => ed.toggleBypass(id)} title="Bypass (B)">
            <Icon name="power" /> Bypass
          </button>
          {splitMergeOffers(ed.level, [id]).filter((o) => o.split).map((o) => (
            <button key={o.kind.type} className="rs-btn" onClick={() => ed.splitSelected()} title={o.kind.splitLabel}>
              <Icon name="swap" /> {o.kind.splitLabel}
            </button>
          ))}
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
        {workNote?.kind === 'madefor' && <p className="rs-insp__livewarn" role="note"><Icon name="warn" size={14} /> {workNote.text}</p>}
        {workNote?.kind === 'madefor' && workNote.addLive && <button className="rs-btn" data-add-golive onClick={() => { if (ed.addLiveRowFor(id)) ed.toast('Go live added to the Output. Nothing goes out until you press Go live.', 'info'); else ed.toast('Add an Output first.', 'info'); }}>Add Go live to the Output</button>}
        {workNote?.kind === 'live' && <p className="rs-insp__livewarn" role="note"><Icon name="warn" size={14} /> {workNote.text}</p>}
        {workNote?.kind === 'best' && <p className="rs-insp__hint" role="note">{workNote.text}</p>}
        <GradePrecisionHint node={node} />
        {def.cpu && <p className="rs-insp__warn">Heavy CPU node: may be slow on large images.</p>}
      </div>
      <InspectorPages ctx={ctx} actions={actions} settings={<>
      {node.type === 'freeze-to-points' && <FreezeMoments node={node} />}
      {node.type === 'keyframes-curve' && <CurveKeys node={node} />}
      {node.type === 'screen-in' && <ScreenPanel node={node} />}
      {node.type === 'webpage-in' && <WebPagePanel node={node} />}
      {node.type === 'room-set' && <RoomLooks nodeId={node.id} />}
      {node.type === MEDIA_TIMELINE_ID && (
        <div className="rs-insp__sec">
          <div className="rs-caps">Edit</div>
          <div className="rs-insp__actions">
            <button className="rs-btn rs-btn--primary" onClick={() => ed.openTimeline(id)}>Open editor</button>
            <button className="rs-btn" onClick={() => pickEditList(app, id)} title="Bring an edit from another editor (EDL, Final Cut XML or OTIO) onto this timeline">{IMPORT_EDIT_LIST_LABEL}</button>
            {edges.some((e) => e.to.node === id && e.to.port === 'clips' && nodes.find((n) => n.id === e.from.node)?.type === 'stop-motion') && (
              <button className="rs-btn" title="Add a cut for every Stop Motion shot that has none yet and remove the cuts of deleted shots. Cuts you trimmed or moved stay as they are." onClick={() => ed.editLevel((g) => updateStopMotionCuts(g, id))}>
                Update cuts from Stop Motion
              </button>
            )}
          </div>
          <p className="rs-insp__hint">Wire pictures into Clips and sounds into Sounds: each new wire is added at the end. Arrange, trim, fade and layer them in the editor (Open editor).</p>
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
      {(node.type === 'repeat' || (node.type === GROUP_TYPE && node.params.kind === 'loop')) && <LoopFitLine id={id} />}
      {node.type === GROUP_TYPE ? (presetMark(node) ? null : <GroupPanel node={node} />) : node.type === 'cache' ? <BakePanel node={node} /> : node.type === 'depth-ai' ? <DepthAiPanel node={node} /> : node.type === 'ai-mask' ? <AiMaskPanel node={node} /> : node.type === 'find-objects' ? <FindObjectsPanel node={node} /> : node.type === 'splat-train' ? <SplatTrainPanel node={node} /> : node.type === 'datamosh-real' ? <DatamoshPanel node={node} /> : node.type === 'stabilize' ? <StabilizePanel node={node} /> : node.type === 'match-cut' ? <MatchCutPanel node={node} /> : node.type === 'planar-track' ? <PlanarTrackPanel node={node} /> : node.type === 'track-camera' ? <TrackCameraPanel node={node} /> : node.type === 'style-transfer-ai' ? <StyleAiPanel node={node} /> : def.process && node.type !== 'scan-3d' && !CLOTH_SOLVER_NODES.includes(node.type) ? <ProcessPanel node={node} /> : null}
      {showsClothSolverDownload(node) && <ClothSolverPanel node={node} />}
      {node.type === 'shape-dither' && <ShapeDitherPanel node={node} wired={new Set(wired.keys())} />}
      {isSplatExportNode(node.type) && <SplatExportPanel node={node} />}
      {node.type === 'terrain-export' && <ExportTerrainPanel node={node} />}
      {node.type === 'modeler-3d' && <ModelerPanel node={node} />}
      {canSaveModel(app, node) && <SaveModelPanel key={id} node={node} />}
      {node.type === 'sculpt-3d' && <SculptPanel node={node} />}
      {hasSessionParam(def) && !missing.length && node.params.device !== 'this' && <PhonePanel node={node} link={node.type === 'phone-link'} />}
      {node.type === CROWD_NODE && !missing.length && <CrowdPanel node={node} />}
      {(node.type === 'phone-motion' || node.type === 'phone-link' || node.type === 'ar-camera') && !missing.length && <PhoneMotionPanel node={node} />}
      {node.type === 'camera' && <CameraObjects node={node} title="Objects of this camera" empty="No 3D objects yet. Add a 3D Object and tick it here: a camera only affects the objects wired to it." />}
      {node.type === 'water-surface' && <WaterObjects node={node} />}
      {node.type === 'explosion-3d' && <BlastObjects node={node} />}
      {(node.type === 'smoke-fire-3d' || node.type === 'explosion-3d') && <FireThings node={node} />}
      {node.type === 'simulate-materials' && <SimThings node={node} />}
      {node.type === 'draw' && <DrawPanel node={node} fullId={fullId} />}
      {node.type === 'world-ar' && <WorldArPanel node={node} fullId={fullId} />}
      {node.type === 'scan-3d' && <ScanPanel node={node} />}
      {node.type === 'marker-camera' && <MarkerCameraPanel node={node} />}
      {node.type === 'camera-in' && <CameraPermissionPanel />}
      {node.type === 'camera-in' && !missing.length && <CameraControlsPanel node={node} wired={new Set(wired.keys())} />}
      {node.type === 'media-in' && <FastCopyPanel node={node} />}
      {isLivePictureType(node.type) && !missing.length && <LiveRecordPanel fullId={fullId} />}
      {node.type === 'transition' && <ViewerFaderPanel id={id} param="progress" what="the fade" />}
      {node.type === 'recorder' && <RecorderPanel fullId={fullId} params={node.params} />}
      {node.type === 'stop-motion' && <StopMotionPanel id={id} params={node.params} />}
      {node.type === 'ragdoll' && <RagdollPanel node={node} />}
      {node.type === 'physics' && <PhysicsPanel node={node} />}
      {showWheels && <ColorWheelsPanel node={node} def={def} wired={new Set(wired.keys())} />}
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
      {Object.entries(def.inputs as InputSchema).filter(([, d]) => d.multi && d.type !== 'part').map(([port, d]) => (
        <div key={port} className="rs-insp__sec">
          <div className="rs-caps">{/^layers/i.test(d.label ?? '') ? d.label : `${isLayerType(d.type) ? 'Layers' : 'Inputs'}: ${d.label ?? port}`}</div>
          <p className="rs-insp__hint">{d.order === 'top-first' ? 'The top row is drawn on top, the bottom row sits underneath. Drag rows or use the arrows to reorder.' : 'Drag rows or use the arrows to reorder.'}</p>
          {node.type === STACK_ID && <button className="rs-btn rs-insp__openlayers" onClick={() => openLayers(app, id, viewportStore.snapshot().cls)}><Icon name="stack" /> Open layers</button>}
          <LayerList nodeId={id} port={port} type={d.type} variant="inspector" topFirst={d.order === 'top-first'} firstNote={d.firstNote} addLabel={d.addLabel} controls={node.type === STACK_ID ? stackRowControls(node) : undefined} />
        </div>
      ))}
      {node.type === 'image-out' && <SendToPanel node={node} />}
      {node.type === 'page' && <PagePanel node={node} />}
      <PartsPanel node={node} />
      {node.type === 'project-list' && <ProjectListPanel node={node} />}
      {node.type === 'media-pick' && <DepthMapsPanel node={node} />}
      {node.type === 'projection-map' && <SurfacesPanel node={node} />}
      {node.type === 'projector-camera' && <ProjectorPointsPanel node={node} wired={new Set(wired.keys())} />}
      {node.type === WALL_NODE && <ScreenWallPanel node={node} />}
      {node.type === TOUCH_NODE && <ScreenTouchPanel node={node} />}
      {node.type === 'walk-controls' && <WalkPanel node={node} />}
      <PluginPanels node={node} />
      {paramVisitor(def) && !wired.has('visitor') && ed.registry.get('page-input') && (
        <div className="rs-insp__sec">
          <button className="rs-btn rs-insp__follow" title="Wires Page Input into this node's Visitor input, and adds a Page Input if there is none" onClick={() => { if (ed.followVisitor(id)) frameGraph(app); }}><Icon name="plug" /> Follow the visitor</button>
        </div>
      )}
      <TransformReset node={node} def={def} wired={wired} />
      {node.type !== 'project-list' && <ParamGroups
        node={node}
        def={def}
        wired={wired}
        pinned={pinned}
        omit={showWheels ? new Set([...WHEEL_PARAM_KEYS, 'sendTo'].filter((k) => !wired.has(k))) : node.type === 'image-out' ? new Set(['sendTo']) : node.type === 'projection-map' ? new Set(['surfaces', 'selected']) : node.type === WALL_NODE ? new Set(['screens']) : node.type === STACK_ID ? new Set(['layers']) : node.type === 'draw' ? new Set(['items']) : undefined}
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
      />}
      </>} />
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
      {t.kind === 'object' && <p className="rs-insp__hint">You can also drag the object on the picture: select this node and use Move, Rotate and Scale in the viewer.</p>}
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

/** What the user opened or shut by hand, per `${node.type}:${group}`: kept while another node is selected. */
const FOLD_MEMORY = new Map<string, boolean>();

/** The light settings the room light overrides while it is in control. */
const OVERRIDDEN = ['lightAzimuth', 'lightElevation', 'ambient'];

function ParamGroups({
  node,
  def,
  wired,
  pinned,
  omit,
  onSelectSource,
  label,
  onDisconnect,
}: {
  node: NodeInstance;
  def: AnyNodeDef;
  wired: Map<string, unknown>;
  pinned: string[];
  /** Settings another panel above already shows (they keep their sockets on the node). */
  omit?: ReadonlySet<string>;
  onSelectSource: (port: string) => void;
  label: (port: string) => string;
  onDisconnect: (port: string) => void;
}) {
  const [, bump] = useState(0);
  const { ed } = useApp();
  const level = useEd((s) => s.level);
  // a setting marked `desktopOnly` (3D Scene's Raytraced) is not offered on a phone: the phone layout with a finger, the same test as `Host.canRaytrace`
  const vp = useViewport();
  const phone = vp.cls === 'phone' && vp.coarse;
  // the room light (from the AR camera) is in control of the light: the node's own light settings are overridden, said and greyed out
  const room = roomLightFor(level, ed.registry, node.id) === 'on';
  const roomAr = cameraSource(level, ed.registry, node.id).camera?.type === 'world-ar';
  // `part:<type>`: a wired part decides its settings (lib/part.ts)
  const partKeys = level.edges.filter((e) => e.to.node === node.id && e.to.port === PARTS_PORT).map((e) => `part:${level.nodes.find((n) => n.id === e.from.node)?.type}`);
  const wiredKey = [...wired.keys(), ...partKeys].sort().join(',');
  const wiredIn = useMemo(() => new Set(wiredKey ? wiredKey.split(',') : []), [wiredKey]);
  const groups = useMemo(() => {
    const out: { name: string; items: [string, ParamDef][] }[] = [];
    const kindMap = hasKind(def) ? KIND_GROUPS[String(node.params.kind ?? 'auto')] : undefined;
    for (const [key, p] of visibleParamsFor(def, node.params, wiredIn, phone)) {
      if (hasKind(def) && key === 'kind') continue; // shown as the picker at the top
      if (omit?.has(key)) continue;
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
      if (p.type !== 'json' || omit?.has(key)) continue;
      if (node.type === 'ragdoll' && key === 'hitDir') continue; // the picture on the Ragdoll panel sets it
      try { if (p.visibleIf && !p.visibleIf(node.params)) continue; } catch { /* keep it */ }
      if (!node.showAdvanced && isAdvancedParam(p) && !wired.has(key) && !pinned.includes(key)) continue;
      let g = out.find((x) => x.name === (p.group ?? ''));
      if (!g) out.push((g = { name: p.group ?? '', items: [] }));
      g.items.push([key, p]);
    }
    return out;
  }, [def, node.params, node.showAdvanced, wired, pinned, wiredIn, omit, phone]);

  const bundles = useMemo(() => paramBundles(def), [def]);
  // the Motion socket behaves like a bundle for the display: it drives Move and Rotate, and shows "from <node>" on each of them
  const motion = useMemo<ParamBundle | null>(() => {
    const m = paramMotion(def);
    return m ? { port: m.port, stem: '', label: m.label, members: [...m.pos, ...m.rot] } : null;
  }, [def]);
  // the Visitor wire likewise: its settings show "from <node>"
  const visitor = paramVisitor(def);
  const visibleKeys = useMemo(() => new Set(groups.flatMap((g) => g.items.map(([k]) => k))), [groups]);
  const advanced = hasAdvanced(def);
  const changed = advanced ? changedAdvanced(def, node.params).length : 0;
  if (!groups.length && !advanced) return <div className="rs-insp__sec"><p className="rs-insp__hint">This node has no parameters.</p></div>;
  // A node with a very long inspector (SDF 3D has about a hundred settings) starts with its groups closed, except the shape slots that are switched on.
  const big = groups.reduce((n, g) => n + g.items.length, 0) > 60;
  const autoClosed = (name: string): boolean => {
    if (hasKind(def) && String(node.params.kind ?? 'auto') === 'auto' && AUTO_COLLAPSED.includes(name)) return true;
    // the Pivot numbers stay shut until a pivot is set: the Turn around point section above has the quick choices
    if (name === PIVOT_GROUP) return PIVOT_KEYS.every((k) => !Number(node.params[k]));
    // Only affect (channels, brightness range, mask) is on every picture effect and starts folded; the node face says when it is in use
    if (name === ONLY_GROUP) return true;
    if (!big || !name) return false;
    const slot = /^Shape (\d+)$/.exec(name);
    return slot ? node.params[`shape${slot[1]}`] === 'off' : true;
  };
  // a big settings page (more than 14 rows in 3 or more named groups) starts with every named group but the first folded
  const rows = groups.reduce((n, g) => n + g.items.length, 0);
  const named = groups.filter((g) => g.name);
  const longPage = rows > 14 && named.length >= 3;
  const startsFolded = (name: string): boolean => longPage && name !== '' && name !== named[0].name;
  const foldKey = (name: string) => `${node.type}:${name}`;
  const isClosed = (name: string): boolean => FOLD_MEMORY.get(foldKey(name)) ?? (autoClosed(name) || startsFolded(name));
  return (
    <>
      {groups.map((g) => (
        <div key={g.name} className="rs-insp__sec">
          {g.name && (
            <button className="rs-insp__group" aria-expanded={!isClosed(g.name)} onClick={() => { FOLD_MEMORY.set(foldKey(g.name), !isClosed(g.name)); bump((n) => n + 1); }}>
              <Icon name={isClosed(g.name) ? 'chevronRight' : 'chevronDown'} size={12} />
              <span className="rs-caps">{g.name}</span>
            </button>
          )}
          {!isClosed(g.name) &&
            g.items.map(([key, p]) => {
              if (room && key === 'lightFromCamera') return null; // the note above the light settings carries this switch
              if (def.onlyAffect && (key === 'onlyG' || key === 'onlyB' || key === 'onlyA')) return null; // the four toggles are one row, drawn at Red
              if (def.onlyAffect && key === 'onlyR') return <ChannelToggles key={key} node={node} />;
              // a bundle socket sits right above its first setting; a vector wire on it also drives the settings without a wire of their own
              const starts = bundles.find((b) => b.members[0] === key);
              // Position / Rotation as one row of three fields with one dot, on nodes that ask for it (def.compactBundles)
              const compact = def.compactBundles ? bundles.find((b) => b.members.includes(key) && b.members.length === 3 && b.members.every((m) => visibleKeys.has(m) && !wired.has(m) && !(motion && wired.has(motion.port) && motion.members.includes(m)))) : undefined;
              if (compact && compact.members[0] !== key) return null;
              if (compact) {
                return (
                  <Fragment key={key}>
                    {motion && motion.members[0] === key && <BundleRow node={node} bundle={motion} kind="motion" isWired={wired.has(motion.port)} wiredFrom={label(motion.port)} onSelectSource={() => onSelectSource(motion.port)} onDisconnect={() => onDisconnect(motion.port)} />}
                    <TripleRow node={node} def={def} bundle={compact} isWired={wired.has(compact.port)} wiredFrom={label(compact.port)} pinned={pinned.includes(compact.port)} onPin={(on) => setPin(ed, node.id, compact.port, on, pinned)} onSelectSource={() => onSelectSource(compact.port)} onDisconnect={() => onDisconnect(compact.port)} />
                  </Fragment>
                );
              }
              const via = wired.has(key) ? undefined : bundles.find((b) => wired.has(b.port) && b.members.includes(key)) ?? (motion && wired.has(motion.port) && motion.members.includes(key) ? motion : undefined) ?? (visitor && wired.has(visitor.port) && visitor.members.includes(key) ? visitor : undefined);
              return (
                <Fragment key={key}>
                  {room && g.name === 'Lighting' && key === g.items.find(([k]) => k !== 'lightFromCamera')?.[0] && <RoomLightNote node={node} ar={roomAr} />}
                  {motion && motion.members[0] === key && <BundleRow node={node} bundle={motion} kind="motion" isWired={wired.has(motion.port)} wiredFrom={label(motion.port)} onSelectSource={() => onSelectSource(motion.port)} onDisconnect={() => onDisconnect(motion.port)} />}
                  {starts && <BundleRow node={node} bundle={starts} isWired={wired.has(starts.port)} wiredFrom={label(starts.port)} onSelectSource={() => onSelectSource(starts.port)} onDisconnect={() => onDisconnect(starts.port)} />}
                  {room && OVERRIDDEN.includes(key) ? <div className="rs-insp__overridden" aria-disabled="true" title="The room light is in control: switch it off above to use this."><ParamControl node={node} def={def} keyName={key} p={p} isWired={wired.has(key) && !(key in def.inputs)} via={via} wiredFrom={label(via ? via.port : key)} pinned={pinned.includes(key)} onPin={(on) => setPin(ed, node.id, key, on, pinned)} onSelectSource={() => onSelectSource(via ? via.port : key)} onDisconnect={() => onDisconnect(key)} /></div> : <ParamControl node={node} def={def} keyName={key} p={p} isWired={wired.has(key) && !(key in def.inputs)} via={via} wiredFrom={label(via ? via.port : key)} pinned={pinned.includes(key)} onPin={(on) => setPin(ed, node.id, key, on, pinned)} onSelectSource={() => onSelectSource(via ? via.port : key)} onDisconnect={() => onDisconnect(key)} />}
                </Fragment>
              );
            })}
          {def.onlyAffect && g.name === ONLY_GROUP && !isClosed(g.name) && <MaskRow node={node} isWired={wired.has('mask')} wiredFrom={label('mask')} onSelectSource={() => onSelectSource('mask')} onDisconnect={() => onDisconnect('mask')} />}
        </div>
      ))}
      {(node.showAll || visibleParamsFor(def, node.params, wiredIn, phone).some(([k, q]) => paramSocketType(def, k) !== null && (node.showAdvanced || !isAdvancedParam(q)) && !pinned.includes(k))) && (
        <div className="rs-insp__sec rs-insp__showall" data-showall-box={node.id}>
          <CheckField
            value={node.showAll ?? false}
            onChange={(v) => setShowAll(ed, node.id, v)}
            label="Show all inputs on the node"
            title="Every setting gets its own dot on the node, ready for a wire. Off: only the basic ones show; a dot opens when you drag a wire near, or from a setting's pin."
          />
        </div>
      )}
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

/** Only affect: Red, Green, Blue and Alpha as one row of four buttons (all on = the effect changes everything). */
const CHANNELS = [
  ['onlyR', 'Red'],
  ['onlyG', 'Green'],
  ['onlyB', 'Blue'],
  ['onlyA', 'Alpha'],
] as const;
function ChannelToggles({ node }: { node: NodeInstance }) {
  const { ed } = useApp();
  const on = (k: string) => node.params[k] !== false;
  return (
    <div className="rs-insp__row is-stacked rs-insp__chans" data-only-channels title="Pick the colors the effect may change. Switch some off to leave them as they were.">
      <label className="rs-insp__label"><span className="rs-insp__lt">Only change these colors</span></label>
      <div className="rs-insp__chanbtns" role="group" aria-label="Colors the effect may change">
        {CHANNELS.map(([k, name]) => (
          <button key={k} type="button" className={`rs-insp__chan rs-insp__chan--${k}${on(k) ? ' is-on' : ''}`} aria-pressed={on(k)} onClick={() => ed.setParam(node.id, k, !on(k))}>{name}</button>
        ))}
      </div>
    </div>
  );
}

/** Only affect: the Mask socket as a row of the section (the dot on the node stays out of sight until it is wired or asked for). Drop a mask wire on it. */
function MaskRow({ node, isWired, wiredFrom, onSelectSource, onDisconnect }: { node: NodeInstance; isWired: boolean; wiredFrom: string; onSelectSource: () => void; onDisconnect: () => void }) {
  return (
    <div className="rs-insp__row" data-only-mask data-insp-sock="" data-node={node.id} data-port="mask" data-dir="in" data-type="mask" title="Only the white part of a mask is changed by the effect. Drag a mask wire onto this row.">
      <label className="rs-insp__label">
        <span className="rs-insp__dot rs-sock--mask" />
        <span className="rs-insp__lt">Mask</span>
      </label>
      <div className="rs-insp__ctl">
        {isWired ? (
          <div className="rs-insp__wired">
            <Icon name="plug" size={13} />
            <button className="rs-insp__chip2" onClick={onSelectSource} title="Select the mask">driven by {wiredFrom || 'a mask'}</button>
            <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={onDisconnect} title="Take the mask out" aria-label="Take the mask out"><Icon name="close" size={12} /></button>
          </div>
        ) : (
          <div className="rs-insp__bundlehint">drop a mask wire here</div>
        )}
      </div>
    </div>
  );
}

/**
 * Position, Rotation and similar: ONE row with three number fields (X, Y, Z) and one dot that takes a whole vector wire.
 * The fields write the same three settings as before (posX, posY, posZ ...), so nothing saved changes.
 */
function TripleRow({ node, def, bundle, isWired, wiredFrom, pinned, onPin, onSelectSource, onDisconnect }: { node: NodeInstance; def: AnyNodeDef; bundle: ParamBundle; isWired: boolean; wiredFrom: string; pinned: boolean; onPin: (on: boolean) => void; onSelectSource: () => void; onDisconnect: () => void }) {
  const { ed } = useApp();
  const defs = bundle.members.map((m) => def.params[m] as ParamDef & { type: 'number' });
  const axes = bundleAxes(bundle);
  return (
    <div className="rs-insp__row is-stacked rs-insp__triple" data-triple={bundle.port} data-insp-sock="" data-node={node.id} data-port={bundle.port} data-dir="in" data-type="vector" title={`One vector wire sets ${bundle.label} ${axes.split('').join(', ')} together.`}>
      <label className="rs-insp__label">
        <button className={`rs-insp__pin${pinned ? ' is-on' : ''}`} aria-pressed={pinned} title={pinned ? 'Shown on the node: click to hide' : 'Show on the node'} onClick={() => onPin(!pinned)}><Icon name="pin" size={12} /></button>
        <span className="rs-insp__dot rs-sock--vector" title="Drag a wire from a node's output onto this row to drive all three" />
        <span className="rs-insp__lt">{bundle.label}</span>
      </label>
      <div className="rs-insp__ctl">
        {isWired ? (
          <div className="rs-insp__wired">
            <Icon name="plug" size={13} />
            <button className="rs-insp__chip2" onClick={onSelectSource} title="Select the driving node">driven by {wiredFrom || 'a node'}</button>
            <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={onDisconnect} title="Disconnect and use the values here" aria-label="Disconnect"><Icon name="close" size={12} /></button>
          </div>
        ) : (
          <div className="rs-insp__triplefields">
            {bundle.members.map((m, i) => {
              const q = defs[i];
              return <NumberField key={m} label={axes[i] ?? 'XYZ'[i]} name={`${bundle.label} ${axes[i] ?? 'XYZ'[i]}`} askKey={`${node.id}:${m}`} softMax={q.softMax} scrubSpan={q.scrubSpan} value={Number(node.params[m] ?? q.default)} min={q.min} max={q.max} step={q.step} unit={q.unit} integer={q.integer} defaultValue={q.default} onChange={(v) => ed.setParam(node.id, m, v)} />;
            })}
          </div>
        )}
      </div>
    </div>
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
  const [hintOpen, setHintOpen] = useState(false); // touch: the setting's hint, behind the small "i" (on a mouse it is the row's tooltip)
  const sockType = paramSocketType(def, keyName);
  const app = useApp();
  const { ed, io } = app;
  const level = useEd((st) => st.level);
  const label = p.label ?? keyName;
  // the sockets of this node that have a wire, as a stable text (a code editor's problem line can depend on them)
  const wiredText = useEd((st) => (p.type === 'string' && p.kind === 'code' ? st.level.edges.filter((e) => e.to.node === node.id).map((e) => e.to.port).sort().join('|') : ''));
  const wiredSet = useMemo(() => new Set(wiredText ? wiredText.split('|') : []), [wiredText]);
  // a number that counts the items of a wired value (the parts of a model) shows their names once that wire is read
  const namesFrom = p.type === 'number' ? p.namesFrom : undefined;
  const wiredValue = useWiredValue(node.id, namesFrom?.input ?? null);
  const itemNames = namesFrom && wiredValue ? namesFrom.list(wiredValue) : [];
  // Key button: a setting that a Keyframes node feeds shows (and edits) what the keys give at the play head
  const keyKind = keyKindOf(def.id, p);
  const keying = keyKind ? findKeying(level, node.id, keyName) : null;
  const keySeconds = useSyncExternalStore(
    (fn) => (keying ? io.player.subscribe(fn) : () => {}),
    () => (keying ? io.player.getState().seconds : 0),
  );
  const kState = useSyncExternalStore(
    (fn) => {
      if (!keyKind) return () => {};
      const a = io.player.subscribe(fn);
      const b = ed.store.subscribe(fn);
      return () => { a(); b(); };
    },
    () => (keyKind ? keyState(ed.level, node.id, keyName, ed.keyClock()) : 'none'),
  );
  const value = keying ? keyedValueAt(level, node.id, keyName, keyClockOf(level.project, keySeconds), level.project.loop) : node.params[keyName] ?? p.absent ?? p.default;
  const rate = rateSwitch(def, node, keyName, () => ed.level.project);
  const set = (v: unknown) => (keying ? void ed.keySetting(node.id, keyName, v, { quiet: true, coalesce: `k:${node.id}:${keyName}` }) : ed.setParam(node.id, keyName, v));
  const isCode = p.type === 'string' && p.kind === 'code';
  // a color list with a dot on every stop: the rows say what is wired into each one, and unwire it
  const stopSig = useEd((st) => (p.type === 'palette' && p.stopSockets ? JSON.stringify([...stopWires(st.level.nodes, st.level.edges, node.id, p.stopSockets.prefix, ed.registry, libraryAssetName(io.library)).entries()]) : ''));
  const stopInfo = useMemo<StopRowsInfo | undefined>(() => (p.type === 'palette' && p.stopSockets ? { nodeId: node.id, max: p.stopSockets.max, wires: new Map(JSON.parse(stopSig) as [number, StopWire][]), onSelect: (id) => ed.select([id]), onUnwire: (id) => ed.disconnect(id) } : undefined), [p, node.id, stopSig, ed]);
  // one way to put ANY setting back, the same on every node: a small button beside the name once the value differs (and a double-click on the name)
  const changed = !isWired && !keying && canResetParam(p) && JSON.stringify(value) !== JSON.stringify(p.default);
  const resetParam = () => { if (changed) set(p.default); };
  const stacked = (p.type === 'vec2' && p.range) || p.type === 'curve' || p.type === 'palette' || p.type === 'assets' || p.type === 'json' || (p.type === 'string' && (p.multiline || p.kind === 'code'));

  let control: React.ReactNode;
  if (via && !isWired) {
    control = (
      <div className="rs-insp__wired" title={via.port === 'visitor' ? 'Driven by the Visitor wire. Wire a number onto this row to set this one yourself.' : 'Driven by the vector wire of this group. Wire a number onto this row to set this one yourself.'}>
        <Icon name="plug" size={13} />
        <button className="rs-insp__chip2" onClick={onSelectSource} title="Select the driving node">from {wiredFrom || 'a node'} {via.port !== 'visitor' && <span className="rs-insp__via">{'XYZXYZ'[via.members.indexOf(keyName)]}</span>}</button>
      </div>
    );
  } else if (isWired && !keying) {
    // A picture wired into a color: say in plain words what the picture does there.
    const srcEdge = p.type === 'color' ? level.edges.find((e) => e.to.node === node.id && e.to.port === keyName) : undefined;
    const srcType = srcEdge ? outputType(level, ed.registry, srcEdge.from.node, srcEdge.from.port) : null;
    const fromPicture = srcType === 'image' || srcType === 'mask';
    const perPixel = p.type === 'color' && fromPicture && readsPerPixel(p.perPixel, conversionWay(srcType!, 'color', srcEdge!.convert)?.id);
    // a picture on a per-pixel number setting
    const numEdge = p.type === 'number' && p.perPixel ? level.edges.find((e) => e.to.node === node.id && e.to.port === keyName) : undefined;
    const numType = numEdge ? outputType(level, ed.registry, numEdge.from.node, numEdge.from.port) : null;
    const byPicture = numType === 'image' || numType === 'mask';
    const chipText = byPicture ? `painted by ${wiredFrom || 'a picture'}` : fromPicture ? (perPixel ? `painted by ${wiredFrom || 'a picture'}` : `average color of ${wiredFrom || 'a picture'}`) : `driven by ${wiredFrom || 'a node'}`;
    const chipTip = byPicture ? 'Each pixel takes its value from the brightness of the picture under it: black = lowest, white = highest. Select the picture node.' : fromPicture ? (perPixel ? 'Each pixel takes the color of the picture under it. Select the picture node.' : 'This setting uses the average color of the whole picture. Select the picture node.') : 'Select the driving node';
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
        control = itemNames.length ? <SelectField large value={clampChoice(Number(value), itemNames.length)} options={numberChoices(itemNames)} onChange={(v) => set(Number(v))} label={label} /> : p.unit === 'cycles' ? <LoopSyncField large rate={rate ? { perSecond: rate.perSecond, onSwitch: () => ed.setParams(node.id, rate.patch(!rate.perSecond) ?? {}, `rate:${node.id}:${keyName}:${!rate.perSecond}`) } : undefined} name={label} askKey={`${node.id}:${keyName}`} softMax={p.softMax} scrubSpan={p.scrubSpan} value={value as number} min={p.min} max={p.max} step={p.step} integer={p.integer} autoUnder={p.autoUnder} defaultValue={p.default} onChange={set} /> : <NumberField large name={label} askKey={`${node.id}:${keyName}`} softMax={p.softMax} scrubSpan={p.scrubSpan} value={value as number} min={p.min} max={p.max} step={p.step} unit={p.unit} integer={p.integer} autoUnder={p.autoUnder} defaultValue={p.default} onChange={set} />;
        if (p.unit === 'cycles' && !itemNames.length && canGiveOwnLoop(ed.registry, node)) {
          control = (
            <div className="rs-insp__nowrap">
              {control}
              <button className="rs-btn rs-btn--icon rs-btn--ghost rs-insp__loopmenu" aria-label={`More about ${label}`} title="More: per loop or per second, give it its own loop" onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); showMenu({ x: r.left, y: r.bottom }, settingItems(app, node.id, keyName, { at: { x: r.left, y: r.bottom } })); }}><Icon name="more" size={16} /></button>
            </div>
          );
        }
        if (p.type === 'number' && p.moment) {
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
        control = p.kind === 'font' ? <FontField large value={String(value ?? '')} onChange={set} /> : p.kind === 'code' ? <CodeEditor value={String(value ?? '')} onChange={set} examples={p.examples} examplesLabel={p.examplesLabel} chips={p.chips} help={p.hint} defaultValue={p.default} problem={p.problem} wired={wiredSet} title={p.editorTitle ?? label} /> : <TextField large multiline={p.multiline} value={String(value ?? '')} onChange={set} />;
        break;
      case 'vec2':
        control = p.range ? <RangeField nodeId={node.id} keyName={keyName} value={value as [number, number]} defaultValue={p.default} /> : <Vec2Field large value={value as [number, number]} min={p.min} max={p.max} step={p.step} unit={p.unit} defaultValue={p.default} onChange={set} />;
        break;
      case 'palette':
        control = <PaletteEditor value={value as number[][]} onChange={(v, map) => (p.stopSockets ? ed.setStopList(node.id, keyName, v, map) : set(v))} stops={stopInfo} onStudio={() => { ed.studioTarget = { nodeId: node.id, key: keyName }; ed.openDialog('palette'); }} />;
        break;
      case 'assets':
        control = <AssetsEditor value={value as string[]} accept={p.accept} batch={p.batch !== false} onChange={set} />;
        break;
      case 'curve':
        control = <CurveField large nodeId={node.id} keyName={keyName} label={label} value={value} min={p.min} max={p.max} axis={p.axis} onChange={set} />;
        break;
      case 'device':
        control = <DeviceField large value={String(value ?? '')} kind={p.device} onChange={set} />;
        break;
      case 'json':
        control = keyName === 'pattern' && looksLikeDrumPattern(value) ? <DrumGrid nodeId={node.id} keyName={keyName} value={value} /> : <JsonEditor value={value} onChange={set} empty={JSON_EMPTY[keyName] ?? 'Empty'} />;
        break;
    }
  }
  if (keying) {
    control = (
      <>
        {control}
        <div className="rs-insp__wired rs-insp__keyed">
          <Icon name="plug" size={13} />
          <button className="rs-insp__chip2" onClick={onSelectSource} title="Select the Keyframes node">keyed by {wiredFrom || 'Keyframes'}</button>
          <button className="rs-btn rs-btn--icon rs-btn--ghost" onClick={() => ed.unkeySetting(node.id, keyName)} title="Stop animating: use one fixed value here again" aria-label="Remove keys, use a fixed value"><Icon name="close" size={12} /></button>
        </div>
        <div className="rs-insp__phint">Changing this sets the key at the play head.</div>
      </>
    );
  }
  const showKey = !!keyKind && (!isWired || !!keying) && !via;
  const keyTip = kState === 'here' ? 'A key is here. Change the value to update it.' : kState === 'keyed' ? 'Add a key here' : 'Add a key here';
  return (
    <div className={`rs-insp__row${stacked ? ' is-stacked' : ''}${keying ? ' is-keyed' : ''}`} title={isCode ? undefined : paramHintText(p)} data-param-node={node.id} data-param-key={keyName} {...(sockType ? { 'data-insp-sock': '', 'data-node': node.id, 'data-port': keyName, 'data-dir': 'in', 'data-type': sockType } : {})}>
      <label className="rs-insp__label">
        <button className={`rs-insp__pin${pinned ? ' is-on' : ''}`} aria-pressed={pinned} title={pinned ? 'Shown on the node: click to hide' : 'Show on the node'} onClick={() => onPin(!pinned)}><Icon name="pin" size={12} /></button>
        {sockType && <span className={`rs-insp__dot rs-sock--${sockType}`} title="Drag a wire from a node's output onto this row to drive it" />}
        <span className="rs-insp__lt" onDoubleClick={resetParam}>{label}</span>
        {paramHintText(p) && !isCode && <button type="button" className={`rs-insp__i${hintOpen ? ' is-on' : ''}`} aria-expanded={hintOpen} aria-label={`What is ${label}?`} title="What is this setting?" onClick={(e) => { e.preventDefault(); setHintOpen((o) => !o); }}>i</button>}
        {changed && <button type="button" className="rs-insp__reset" title="Back to the default value" aria-label={`Reset ${label} to its default`} onClick={(e) => { e.preventDefault(); resetParam(); }}><Icon name="undo" size={12} /></button>}
      </label>
      {showKey ? (
        <div className="rs-insp__ctl rs-insp__ctl--key">
          <div className="rs-insp__ctlmain">{control}</div>
          <button type="button" className={`rs-insp__key is-${kState}`} title={keyTip} aria-label={`${keyTip}: ${label}`} data-key-state={kState} onClick={(e) => { e.preventDefault(); ed.keySetting(node.id, keyName); }}><Icon name="diamond" size={13} /></button>
        </div>
      ) : (
        <div className="rs-insp__ctl">{control}</div>
      )}
      {p.type === 'number' && !!(p as { artPixel?: unknown }).artPixel && <PixelSizePick node={node} def={def} keyName={keyName} />}
      {paramHintText(p) && !isCode && hintOpen && <div className="rs-insp__phint">{paramHintText(p)}</div>}
      {p.type === 'enum' && p.optionHints?.[String(value)] && <div className="rs-insp__phint rs-insp__ohint">{p.optionHints[String(value)]}</div>}
    </div>
  );
}
