/**
 * The editor store: one document, selection, view and UI prefs, with undo/redo as a stack of
 * GraphDoc references (the pure helpers in engine/graph share structure, so this is cheap).
 */
import { PAGE_TYPE, addBlocksForNewWires, mediaPort } from '../../engine/lib/page-blocks';
import { buildWebsiteZip, ioBakeDeps, type BakeDeps } from '../../io/site/bake';
import { buildLiveZip } from '../../io/site/live-export-app';
import { persistPatches, withPersisted } from '../../engine/lib/persist-state';
import { statefulNow } from '../../engine/engine';
import { storedFloatViewer } from '../graph/floatViewer';
import { splitIntoChannels } from './split-channels-wire';
import { hideSupportLinks } from '../../io/android';
import { setAllFor, setCameraFor, showInAr, walkAround } from '../../engine/lib/ar-setup';
import { setThings } from '../../engine/lib/materials-things';
import { bestQualityGraph } from '../../engine/lib/work-mode';
import { drawOnScope } from '../../engine/lib/scope-setup';
import { rainOnPicture } from '../../engine/lib/rain-setup';
import { turnByScrolling } from '../../engine/lib/turn-setup';
import { makeProjectList } from '../../engine/lib/projects-setup';
import { addPart, adoptPart, splitIntoParts } from '../lib/parts-setup';
import { followVisitor } from '../../engine/lib/visitor-setup';
import { makeCoverKit } from '../../engine/lib/cover-kit-setup';
import { rainInScene } from '../../engine/lib/rain-depth-setup';
import { setSmokeOnFire, turnIntoFireSmoke, turnIntoSmoke } from '../../engine/lib/smoke-depth-setup';
import { relightThis } from '../../engine/lib/relight-setup';
import { formFromParticles } from '../../engine/lib/particle-reveal-setup';
import { freezeIntoSpace } from '../../engine/lib/freeze-setup';
import { freezeOneObject, giveEachThingItsOwnLook, nameTagsOnThings, type FindObjectsSetup } from '../../engine/lib/find-objects-setup';
import { flowThroughPicture } from '../../engine/lib/flow-setup';
import { cutWithShape, fitToLoop, giveOwnLoop, moveResult3d } from '../../engine/lib/boolean-setup';
import { gradeThis } from '../../engine/lib/grade-setup';
import { followSurface, footageFor, putPictureOn, trackSurface } from '../../engine/lib/planar-setup';
import { paintOutArea, paintPersonOut } from '../../engine/lib/paint-out-setup';
import { addTransitionWires, canAddTransition, placeTransition, withTransitionLength, withoutTransition } from '../../engine/lib/transition-setup';
import { putInScene } from '../../engine/lib/scene-setup';
import { psxSetup } from '../../engine/lib/psx-setup';
import { addLight, lightWithLamps, stageOf, threePointLight, type Stage } from '../../engine/lib/light-setup';
import { plantTrees } from '../../engine/lib/environment/plant-setup';
import { setOnFire as setNodeOnFire } from '../../engine/lib/fire-setup';
import { addTouchInput as addNodeTouchInput, autoWireTouch, TOUCH, WALL, wireTouches } from '../../engine/lib/touch-setup';
import { colorLand } from '../../engine/lib/terrain-land-colors-setup';
import { addCape } from '../../engine/lib/cape-setup';
import { moveAlongPath, pointCameraAt, addFromPath, type PathUse } from '../../engine/lib/path-setup';
import { makeRagdoll } from '../../engine/lib/ragdoll/setup';
import { addAnimation } from '../../engine/lib/anim-setup';
import { onePixelSizeFor, setPixelSizeSource } from '../../engine/lib/art-pixel';
import { driveWires } from '../../engine/lib/physics/wiring';
import { PIVOT_KEYS, pivotChangePatch } from '../../engine/lib/gen-3d';
import { drivenParams } from '../lib/xform3d';
import { cutWater, dropIntoWater, putInWater, setSinks, takeOutOfWater } from '../../engine/lib/water-setup';
import { boundsOfModels, putInLiquid, rainOn, rainTargets, takeOutOfLiquid, type LiquidMode } from '../../engine/lib/liquid-setup';
import { turnInto, type TurnInto } from '../../engine/lib/materials-setup';
import { softModel } from '../../engine/lib/jelly-setup';
import { addObjectTo, physicsOf, makePhysical, matchArFloor, wireArCamera, removeBodyAt, removeBodyOf, startHere, tidyWiring, updateBody } from '../../engine/lib/physics/objects';
import type { BodySpec } from '../../engine/lib/physics/types';
import { createStore, type Store } from './createStore';
import { withProcessResult } from '../../engine/process';
import { fadeBetweenSources } from '../../engine/lib/viewer-faders';
import {
  addNode,
  batchCount,
  connect,
  connectError,
  disconnect,
  outputNodes,
  removeNodes,
  reconnect,
  moveWire,
  wiresInto,
  setParam,
  uid,
  updateNode,
  createGraph,
  withEffectiveDuration,
  effectiveDuration,
} from '../../engine/graph';
import { patchLoop } from '../transport/clockFields';
import { canConnect, canConnectPort, paramBundle, type Registry } from '../../engine/define';
import { abilitiesOf } from '../../engine/lib/project-abilities';
import { addPickLayer } from '../../engine/lib/layer-setup';
import { imageOutOf } from '../../engine/lib/facing-setup';
import { projectorSlices } from '../../engine/lib/projector-slices';
import type { AssetInfo, CameraValue, Edge, FrameBox, GraphDoc, InputSchema, LayerName, ModelPart, ModelValue, NodeInstance, OutputSchema, ParamDef, ProjectSettings, SocketType } from '../../engine/types';
import type { Io, OpenProject } from '../../io/api';
import { autoLayout, needsLayout } from '../lib/autolayout';
import { pushBelow, separateMoved } from '../lib/separate';
import { inputType, outputType, upstream, setWireConversion } from '../../engine/graph';
import { PIXEL_WAYS } from '../../engine/conversions';
import { AVERAGE_COLOR, slotPerPixel } from '../lib/colorSlot';
import { hasLiveRowOn, pickProgramOutput, withLiveRow, type LiveKind, type ProgramKind } from '../../engine/lib/output-destinations';
import { createScanProject } from '../scan/session';
import { starterGameGraph } from '../../io/templates';
import { isOlder, previewUpgrade, runUpgrade, withCurrentEdition } from '../../io/project-upgrade';
import { buildLayeredScanGraph, guideRemovalStep } from '../scan/scanGraph';
import { cageFromMesh, cageToParam, type Cage } from '../../engine/lib/warp3d';
import { meshFor } from '../../engine/lib/warp';
import { PICTURE_WIDTH } from '../../engine/lib/points';
import { reconcileMediaEdits, type DescribeSource } from '../../engine/lib/media-edit-graph';
import { isDefaultProjectName } from '../lib/projectName';
import { clipMap } from '../../engine/lib/media-time';
import { DEFAULT_CLIP_SECONDS, MEDIA_TIMELINE_ID as MEDIA_TIMELINE, formatTime, moveClip, normalizeEdit as normalizeMediaEdit, updateClip as updateMediaClip, type EditKind, type MediaEdit } from '../../engine/lib/media-edit';
import { applyTake, normalizeTimeline, type LoopRecordMode } from '../../engine/audio/timeline';
import { rateForFirstVideo } from '../lib/firstVideoRate';
import { buildEditListImport, chooseTimeline, importSummary, prepareEditList, type EditListBuild } from '../lib/edit-list-import';
import type { EditList } from '../../io/edit-lists';
import { retimeForFps, retimeMessage, type RetimeMemo } from '../../engine/lib/fps-retime';
import { soundToWire } from '../lib/exportSound';
import { dropError, idleFollower, isSoundToNumber, makeWire } from '../lib/wireConvert';
import { wireWhy } from '../lib/wireWhy';
import { bridgeFor, bridgeInput } from '../../engine/bridges';
import { cameraNodeFor, isHandheld, motionNodeParams } from '../lib/handheld';
import { firstImagePort, inputsAccepting, outputsFeeding, paletteInputPort, sourceDefFor } from '../lib/sockets';
import { effectivePins, isParamPort, layoutFor } from '../lib/layout';
import { nodeViewStore } from './nodeView';
import { remapStopEdges } from '../../engine/lib/stop-pictures';
import { frameRects, nodeRects } from '../lib/geometry';
import { convertNode, describeDropped } from '../lib/convert';
import {
  addBoundaryPort,
  defOf,
  editExposed,
  exposeParam,
  GROUP_IN,
  GROUP_OUT,
  GROUP_TYPE,
  groupProblem,
  addThroughPorts,
  groupData,
  isGroupNode,
  isBoundaryNode,
  isPathId,
  levelGraph,
  makeGroup,
  NEW_PORT,
  nodeAtPath,
  PATH_SEP,
  removeBoundaryPort,
  retypeVariants,
  renameGroupPort,
  ungroupNode,
  unexposeParam,
  updateNodeAtPath,
  validateGroupNode,
  validPath,
  withLevel,
  withoutProcessResults,
  type GroupKind,
} from '../../engine/group';
import { findPreset, presetGroup, presetMark } from '../../engine/presets';
import { makeNode, makeNodeProblem, type MakeNodeSpec } from '../../engine/make-node';
import { catchesOf, MAX_CATCHES, type CatchEntry } from '../../engine/lib/freeze-catch-list';
import { applySdfConversion, SDF_CONVERT_HINT } from '../../engine/lib/sdf-convert';
import { buildRegionsSetup, type RegionsSetupId } from '../lib/regions-setup';
import { applyGuideFix, type GuideFix } from '../lib/guide';
import { inSdfScene, isSdfSceneNode, newSdfScene, sdfPlacementProblem, SDF_SCENE_TYPE } from '../../engine/sdf-scene-group';
import { processParamsPatch } from '../../engine/process';
import type { AnyNodeDef } from '../../engine/types';
import { withoutRoom } from './crowdRooms';
import { holdRemoteNodes, releaseHeld, type HeldNode } from '../../io/remote-hold';
import { setRemoteHold } from './features';
import { buildWebGameZip, gameOutputId, packGame, webGameLiveNodes } from '../../io/web-game';
import { setWallpaper, stopWallpaper } from '../../io/wallpaper';
import { download } from '../palette/formats';
import { applyNewProjectDefaults, appSettingsStore } from '../settings/prefs';
import './keyframes-split';
import { splitMergeOffers } from './split-merge';
import { deleteMeshKeyHere, findMeshKeying, keyCage as keyCageGraph, keyMesh as keyMeshGraph, resizeCageKeys, resizeMeshKeys } from '../lib/meshKeying';
import { cageKeysToJson, validMeshKeys } from '../../engine/lib/mesh-keys';
import { findKeying, keyKindOf, keySetting as keyGraphSetting, keyClockOf, valueAt as keyedValueAt, type Clock } from '../lib/keying';

/** A port name from the socket it was made from. */
function portName(def: AnyNodeDef | undefined, port: string, dir: 'in' | 'out'): string {
  if (!def) return port;
  const d = dir === 'out' ? (def.outputs as Record<string, { label?: string }>)[port] : ((def.inputs as Record<string, { label?: string }>)[port] ?? (def.params as Record<string, { label?: string }>)[port]);
  return d?.label ?? port;
}

export interface PresetBrowse {
  kind: string;
  nodeId?: string;
  at?: { x: number; y: number };
  link?: AddMenuRequest['link'];
}

export type DialogId = 'export' | 'blankSheets' | 'backups' | 'about' | 'plugins' | 'presets' | 'savePreset' | 'saveNode' | 'makeNode' | 'shortcuts' | 'keymap' | 'palette' | 'thanks' | 'settings' | 'upgrade' | 'editList' | 'nodePresets' | 'depthMaps' | null;

/** A question shown in the app's own dialog (`Editor.ask`), never a browser `confirm`. */
export interface ConfirmRequest {
  title: string;
  text: string;
  /** Optional bullet list under the text. */
  items?: string[];
  ok: string;
  cancel?: string;
}

export interface AddMenuRequest {
  clientX: number;
  clientY: number;
  world: { x: number; y: number };
  /** Opened with Shift+Space: focus lands on the recent nodes so Enter adds one at once. */
  quick?: boolean;
  /** Set when a wire was dropped on empty space. side = which end is fixed. */
  link?: { side: 'out' | 'in'; node: string; port: string; type: SocketType };
  /** The new node is spliced into this wire. */
  insertEdge?: string;
  /** Opened by right-click / long-press on empty graph: adds Paste and Select all. */
  context?: boolean;
  /** Search only: list the nodes `accepts` lets through and hand the chosen type back instead of adding it. */
  pick?: { title: string; accepts: (def: AnyNodeDef) => boolean; onPick: (type: string) => void };
}

export interface ContextMenuRequest {
  clientX: number;
  clientY: number;
  nodeId: string | null;
  /** Right-click on a parameter row of the node. */
  paramKey?: string;
  /** Right-click on a wire (nodeId is then null). */
  edgeId?: string;
  /** Right-click on a socket (nodeId is then null). */
  socket?: { node: string; port: string; dir: 'in' | 'out' };
  /** Right-click on empty graph space (nodeId is then null). */
  empty?: boolean;
}

export interface Toast {
  id: number;
  kind: 'info' | 'error' | 'ok';
  text: string;
  actions?: { label: string; run: () => void }[];
  /** How many times the same message arrived while it was still on screen (shown as ×N). */
  count?: number;
  /** Stays until the user closes it. */
  sticky?: boolean;
}

export interface UiPrefs {
  leftOpen: boolean;
  rightOpen: boolean;
  /** Viewer height as a fraction of the centre column. */
  split: number;
  maximized: null | 'viewer' | 'graph';
  /** Size of the viewer card floating over the graph (look "Floating cards", desktop), as fractions of the centre column. */
  floatViewer?: { w: number; h: number };
  debug: boolean;
  /** Inspector width in px on desktop (unset: 320), set by dragging its left edge. */
  rightWidth?: number;
  /** Snap dragged nodes to an 8 px grid on drop (default on). */
  gridSnap?: boolean;
  /** Graph over picture (true) or side by side (false). Unset: over the picture on touch screens, side by side with a mouse. */
  graphOver?: boolean;
  /** In graph-over-picture mode: nodes hidden so only the picture shows (not remembered between sessions). */
  nodesHidden?: boolean;
}

export interface EditorState {
  /** The document (top level, with groups): what is evaluated, saved and undone. */
  graph: GraphDoc;
  /** Open groups, outermost first (ids from the top level down). Empty = the top level is shown. */
  path: readonly string[];
  /**
   * What the node editor shows and edits: the document itself at the top level, or the inside of the open group (with its boundary nodes
   * `@in` / `@out`). Selection and node ids in the graph view are ids of this level; `viewedNodeId` is a full path.
   */
  level: GraphDoc;
  selection: readonly string[];
  selectedFrame: string | null;
  viewedNodeId: string | null;
  item: number;
  prefs: UiPrefs;
  canUndo: boolean;
  canRedo: boolean;
  addMenu: AddMenuRequest | null;
  contextMenu: ContextMenuRequest | null;
  dialog: DialogId;
  toasts: readonly Toast[];
  /** Bumped when a different document is loaded (views re-frame). */
  docRev: number;
  /** Output node whose frame non-output previews use (the last selected output). */
  activeOutput: string | null;
  /** Open projects (tabs): metadata only. Only the active one has a graph in memory. */
  projects: OpenProject[];
  activeProject: string | null;
  /** Name of the project being loaded (editing is blocked meanwhile). */
  switching: string | null;
  /** The edit list the "Import edit list" dialog is showing (its file, read as text). */
  editList: { name: string; text: string; target?: string } | null;
  /** After a conversion: what changed, shown once in the "older version" dialog. Null = the dialog asks. */
  upgradeResult: { title: string; changes: string[] }[] | null;
  /** Id of a just-created project that is offering its name field (skippable; cleared on rename, skip or tab switch). */
  namePrompt: string | null;
  /** Socket picker for a dragged wire dropped on a node (or "drive a parameter"). */
  socketPicker: { node: string; from: { node: string; port: string; type: SocketType }; x: number; y: number } | null;
  /** One-time support prompt currently visible. */
  supportPrompt: 'export' | 'close' | null;
  /** Running export (progress shown in a floating bar). */
  exportJob: { label: string; fraction: number } | null;
  /** Timeline node whose editor panel is open. */
  timelineNode: string | null;
  /** The track armed for recording. */
  armed: { nodeId: string; track: string; kind: 'audio' | 'midi' } | null;
  /** Stage of a scan tab: 1 = photos, 2 = clean up & export (the node editor). */
  scanStage: 1 | 2;
  /** Top-level tab: the node editor or the print-scan-back tool. */
  mode: 'edit' | 'scan';
  /** The question `ask` is waiting on (rendered by the dialog host). */
  confirm: ConfirmRequest | null;
  /** "Save group as node…": the group (full path id) the dialog saves. */
  saveNodeTarget: string | null;
  /** The nodes the "Make it a node" sheet is about (ids of the shown level when it was opened). */
  makeNodeIds: string[] | null;
  /** What the Presets browser is for: swap `nodeId`, or add a node at `at` (wired to the dragged `link`). */
  presetBrowse: PresetBrowse | null;
}

interface Clip {
  nodes: NodeInstance[];
  edges: Edge[];
}

const PREFS_KEY = 'rsmps.ui.prefs';
const RECENT_KEY = 'rsmps.ui.recent';

function loadPrefs(): UiPrefs {
  const base: UiPrefs = { leftOpen: true, rightOpen: true, split: 0.46, maximized: null, debug: false };
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (raw) return { ...base, ...JSON.parse(raw), floatViewer: storedFloatViewer(JSON.parse(raw)?.floatViewer), maximized: null, nodesHidden: false };
  } catch {
    /* storage unavailable */
  }
  return base;
}

export function getRecent(): string[] {
  try {
    return JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]');
  } catch {
    return [];
  }
}

/** The output whose frame previews use: the last selected output, else the first output node. */
/** True for a scan tab (kind comes from the newer project storage). */
function kindOf(p: object | undefined | null): boolean {
  return (p as { kind?: string } | undefined)?.kind === 'scan';
}

/** The graph without the file-level `kind` mark (a tab's kind is kept in the session, never in the stored graph). */
function withoutKind(g: GraphDoc): GraphDoc {
  const { kind: _kind, ...rest } = g;
  void _kind;
  return rest;
}

/**
 * True when the project can be played: the open tab is a game, or its graph has a game controller / game node (the graph decides,
 * see engine/lib/project-abilities.ts). Shows the Play bar and the game tools.
 */
export function isGameProject(s: Pick<EditorState, 'projects' | 'activeProject' | 'graph'>, registry: Pick<Registry, 'get'>): boolean {
  return isGameTab(s) || abilitiesOf(s.graph, registry).game;
}

/** True when the open tab is a game (its bar has Play game / Stop instead of the timeline controls). */
export function isGameTab(s: Pick<EditorState, 'projects' | 'activeProject'>): boolean {
  return (s.projects.find((p) => p.id === s.activeProject) as { kind?: string } | undefined)?.kind === 'game';
}

export function resolveActiveOutput(s: EditorState, registry: Registry): string | null {
  const isOut = (id: string | null) => !!id && registry.get(s.graph.nodes.find((n) => n.id === id)?.type ?? '')?.category === 'output';
  if (isOut(s.activeOutput)) return s.activeOutput;
  return s.graph.nodes.find((n) => registry.get(n.type)?.category === 'output')?.id ?? null;
}

/**
 * THE one place that chooses the program Output: the Output the stream, the virtual camera and the Recorder's "As seen" read (Root hands
 * it to the player as the view's `activeOutput`; the viewer's ON AIR label and the Recorder ask here too). It is the active Output
 * (`resolveActiveOutput`) unless Go live / Virtual camera rows say otherwise: see `pickProgramOutput`. With `kind`, only rows of that kind count.
 */
export function resolveProgramOutput(s: EditorState, registry: Registry, kind?: ProgramKind): { id: string | null; several: boolean } {
  const r = pickProgramOutput(s.graph.nodes, resolveActiveOutput(s, registry), kind);
  return { id: r.id, several: r.several };
}

export class Editor {
  readonly store: Store<EditorState>;
  private past: GraphDoc[] = [];
  private future: GraphDoc[] = [];
  private lastKey = '';
  private lastTime = 0;
  private clip: Clip | null = null;
  private toastId = 0;
  private holds = 0;
  private holdPushed = false;
  /** Palette studio target (node + palette param) when opened from an inspector. */
  studioTarget: { nodeId: string; key: string } | null = null;

  constructor(readonly io: Io) {
    const first = createGraph();
    this.store = createStore<EditorState>({
      graph: first,
      path: [],
      level: first,
      selection: [],
      selectedFrame: null,
      viewedNodeId: null,
      item: 0,
      prefs: loadPrefs(),
      canUndo: false,
      canRedo: false,
      addMenu: null,
      contextMenu: null,
      dialog: null,
      toasts: [],
      docRev: 0,
      mode: 'edit',
      activeOutput: null,
      projects: [],
      activeProject: null,
      switching: null,
      namePrompt: null,
      upgradeResult: null,
      editList: null,
      exportJob: null,
      scanStage: 1,
      timelineNode: null,
      armed: null,
      supportPrompt: null,
      socketPicker: null,
      confirm: null,
      saveNodeTarget: null,
      makeNodeIds: null,
      presetBrowse: null,
    });
    // live catches of Freeze into Points come back from storage as one entry each: one undo step
    if (io.freezeCatches) io.freezeCatches.onCatch = (path, entry) => this.addFreezeCatch(path, entry);
  }

  /** A live catch was stored: add it to the node's `catches` (ONE undo step; undo takes it out again). */
  addFreezeCatch(nodePath: string, entry: CatchEntry): void {
    const here = nodeAtPath(this.state.graph, nodePath);
    if (here && catchesOf(here.params.catches).length >= MAX_CATCHES) this.toast(`A Freeze into Points keeps ${MAX_CATCHES} live freezes: the oldest one was dropped.`, 'info');
    this.edit((g) =>
      updateNodeAtPath(g, nodePath, (n) => {
        if (n.type !== 'freeze-to-points') return n;
        const before = catchesOf(n.params.catches);
        // a first catch is made with today's front camera, so a node of an older project must stop reading its list as old ones
        return { ...n, params: { ...n.params, ...(before.length ? {} : { standAt: 'middle' }), catches: catchesOf([...before, entry]) } };
      }),
    );
  }

  /**
   * "Freeze now" on a live camera: asks each of these Freeze into Points nodes (full path ids) to catch the frame they draw next. The press is
   * only the time, written WITHOUT an undo step (the catch itself is the one step, once it is stored). The host remembers the press in
   * memory until it is stored (`Host.catchPending`), so a saved project never holds a press that could catch later.
   */
  pressFreezeNow(nodePaths: readonly string[], at = Date.now()): void {
    if (!nodePaths.length) return;
    for (const id of nodePaths) this.io.freezeCatches?.press(id, at);
    this.quietEdit((g) => nodePaths.reduce((acc, id) => updateNodeAtPath(acc, id, (n) => (n.type === 'freeze-to-points' ? { ...n, params: { ...n.params, catchTick: at } } : n)), g));
  }

  get registry(): Registry {
    return this.io.registry;
  }
  get state(): EditorState {
    return this.store.get();
  }
  /** True when the shown level is inside an SDF Scene: the only place SDF nodes can be added. */
  inSdfScene(): boolean {
    return inSdfScene(this.state.graph, this.state.path);
  }
  /** The graph shown in the node editor (top level, or the inside of the open group). */
  get level(): GraphDoc {
    return this.state.level;
  }
  /** Full path id of a node of the shown level (what the engine, the viewer and processes use). */
  fullId(levelId: string): string {
    return this.state.path.length ? [...this.state.path, levelId].join(PATH_SEP) : levelId;
  }
  private patch(p: Partial<EditorState>) {
    if (p.graph !== undefined || p.path !== undefined) {
      const root = p.graph ?? this.state.graph;
      const path = validPath(root, p.path ?? this.state.path);
      p = { ...p, path: path.length === this.state.path.length && path.every((x, i) => x === this.state.path[i]) && p.path === undefined ? this.state.path : path, level: levelGraph(root, path) };
    }
    if (p.selection && !(p.path ?? this.state.path).length) {
      const g = p.graph ?? this.state.graph;
      const outs = p.selection.filter((id) => this.registry.get(g.nodes.find((n) => n.id === id)?.type ?? '')?.category === 'output');
      if (outs.length) p = { ...p, activeOutput: outs[outs.length - 1] };
    }
    this.store.set((s) => ({ ...s, ...p }));
  }

  /* ------------------------------ documents ------------------------------ */

  loadGraph(doc: GraphDoc, keepHistory = false): void {
    let g: GraphDoc = { ...doc, nodes: doc.nodes ?? [], edges: doc.edges ?? [], frames: doc.frames ?? [] };
    g.nodes = g.nodes.map((n) => ({ ...n, x: Number.isFinite(n.x) ? n.x : 0, y: Number.isFinite(n.y) ? n.y : 0, params: n.params ?? {} }));
    if (needsLayout(g)) g = autoLayout(g, this.registry);
    g = withEffectiveDuration(g, this.registry);
    if (keepHistory) this.past.push(this.state.graph);
    else this.past = [];
    this.future = [];
    this.lastKey = '';
    this.retimeMemo.clear();
    this.patch({
      graph: g,
      path: [],
      selection: [],
      selectedFrame: null,
      viewedNodeId: this.defaultView(g),
      item: 0,
      canUndo: this.past.length > 0,
      canRedo: false,
      docRev: this.state.docRev + 1,
    });
    this.syncHeights();
  }

  /** First-run / "New": Source → Output, viewed at the output. Found through the registry, no ids hard-coded. */
  newGraph(name = 'Untitled', keepHistory = false): void {
    this.loadGraph(this.makeStarterGraph(name), keepHistory);
  }

  /** Set by project switching: the next graph change is a load, not an edit (do not save / mark dirty). */
  skipSave = false;

  private makeStarterGraph(name: string): GraphDoc {
    let g = withCurrentEdition(createGraph(name));
    g = { ...g, project: applyNewProjectDefaults(g.project) }; // Settings: what a brand-new project starts with (never an opened file or a template)
    const src = sourceDefFor(this.registry, 'image');
    const out = this.registry.list().find((d) => d.category === 'output' && Object.values(d.inputs as InputSchema).some((i) => i.type === 'image'));
    if (src && out) {
      const a = addNode(g, this.registry, src.def.id, { x: 0, y: 0 });
      const b = addNode(a.graph, this.registry, out.id, { x: 330, y: 0 });
      g = b.graph;
      const from = Object.keys(src.def.outputs).find((k) => (src.def.outputs as OutputSchema)[k].type === 'image');
      const to = Object.keys(out.inputs).find((k) => (out.inputs as InputSchema)[k].type === 'image');
      if (from && to) g = connect(g, this.registry, { node: a.node.id, port: from }, { node: b.node.id, port: to });
    }
    return g;
  }

  private defaultView(g: GraphDoc): string | null {
    return outputNodes(g, this.registry)[0]?.id ?? g.nodes[g.nodes.length - 1]?.id ?? null;
  }

  /* ------------------------------- history -------------------------------- */

  /** What a newly wired source is, for the Media Timeline: label and natural length (Media In knows its file). */
  private describeSource: DescribeSource = ({ node, port }, to) => {
    const def = defOf(this.registry, node);
    const name = node.label || def?.title || node.type;
    const ids = node.params.assets;
    const id = Array.isArray(ids) && typeof ids[0] === 'string' ? ids[0] : null;
    const info = id ? this.io.library.list().find((a) => a.id === id) : null;
    const file = info && id ? { id, hasAudio: info.hasAudio === true && node.params.mute !== true } : undefined;
    if (node.type === 'media-in' && (port === 'image' || port === 'audio')) {
      if (info && id) {
        if (info.kind !== 'video') return { name: info.name || name, duration: DEFAULT_CLIP_SECONDS, file };
        const p = { trim: Array.isArray(node.params.trim) ? (node.params.trim as number[]) : [0, 1], fps: Number(node.params.fps) || 0, offset: 0, loopVideo: true };
        const m = clipMap({ duration: info.duration, fps: info.fps }, p);
        const hasAudio = info.hasAudio && node.params.mute !== true;
        return { name: info.name || name, duration: m.span / m.rate, asset: hasAudio || to === 'sounds' ? id : undefined, assetIn: m.a, hasAudio, file };
      }
    }
    return { name, duration: 0, file };
  };

  /** Set while an edit list is being imported: that timeline's edit is written as a whole, and the list decides the frame rate. */
  private listImport: { timeline?: string } | null = null;

  /** What a change of FPS wrote into frame-counted settings (lib/fps-retime.ts); never saved. */
  private retimeMemo: RetimeMemo = new Map();
  /** `next` with its frame-counted settings rewritten for its frame rate (they were made for `fromFps`), and one message about it. */
  private retimed(next: GraphDoc, fromFps: number): GraphDoc {
    const r = retimeForFps(next, this.registry, fromFps, next.project.fps, this.retimeMemo);
    const said = retimeMessage(r);
    if (said) this.toast(said, 'info');
    return r.doc;
  }

  /** Replace the document. `key` coalesces rapid edits (slider drags) into one undo step. */
  commit(next: GraphDoc, key?: string): void {
    const s = this.state;
    if (next === s.graph) return;
    // The first video in a project that still has the default frame rate: the project takes the clip's rate (same undo step).
    const clipRate = this.listImport ? null : rateForFirstVideo(s.graph, next, (id) => this.io.library.assetInfo(id) ?? undefined);
    if (clipRate) {
      next = { ...next, project: { ...next.project, fps: clipRate } };
      this.toast(`Project frame rate set to ${clipRate} fps to match the clip.`, 'info');
      next = this.retimed(next, s.graph.project.fps);
    }
    // Media Timeline bookkeeping: new / removed / reordered wires update its edit, and a node that sets the project length sets it.
    next = withEffectiveDuration(reconcileMediaEdits(s.graph, next, this.describeSource, this.listImport?.timeline), this.registry);
    if (next === s.graph) return;
    const now = performance.now();
    const coalesce = key && key === this.lastKey && (this.holds > 0 ? this.holdPushed : now - this.lastTime < 900) && this.past.length > 0;
    if (!coalesce) {
      if (this.holds > 0) this.holdPushed = true;
      this.past.push(s.graph);
      if (this.past.length > 300) this.past.shift();
    }
    this.future = [];
    this.lastKey = key ?? '';
    this.lastTime = now;
    this.applyGraph(next);
    this.reflow();
  }

  /** Heights the layout had when last looked at (to see which nodes grew or shrank), and what each growth pushed. */
  private heights = new Map<string, number>();
  private pushed = new Map<string, Map<string, number>>();

  /** Start over from the current graph without moving anything (after load / undo / redo). */
  syncHeights(): void {
    const g = this.level;
    this.heights = this.heightsOf(g);
    this.pushed.clear();
  }

  /** Layout heights per node, redone only for nodes whose own object, wires, view settings or definition changed (a layout reads nothing else). */
  private heightCache = new Map<string, { node: NodeInstance; def: unknown; view: unknown; h: number }>();
  private heightEdges: readonly Edge[] | null = null;
  private heightsOf(g: GraphDoc): Map<string, number> {
    const view = nodeViewStore.get();
    if (this.heightEdges !== g.edges) {
      // the nodes at either end of an added or removed wire (a layout reads the wires of its own node only)
      const old = new Set(this.heightEdges ?? []);
      const now = new Set(g.edges);
      const touched = new Set<string>();
      for (const e of g.edges) if (!old.has(e)) (touched.add(e.from.node), touched.add(e.to.node));
      for (const e of old) if (!now.has(e)) (touched.add(e.from.node), touched.add(e.to.node));
      for (const id of touched) this.heightCache.delete(id);
      this.heightEdges = g.edges;
    }
    const out = new Map<string, number>();
    const seen = new Set<string>();
    for (const n of g.nodes) {
      const def = defOf(this.registry, n);
      const c = this.heightCache.get(n.id);
      let h: number;
      if (c && c.node === n && c.def === def && c.view === view) h = c.h;
      else {
        h = layoutFor(g, n, def).height;
        this.heightCache.set(n.id, { node: n, def, view, h });
      }
      out.set(n.id, h);
      seen.add(n.id);
    }
    if (this.heightCache.size > seen.size) for (const id of this.heightCache.keys()) if (!seen.has(id)) this.heightCache.delete(id);
    return out;
  }

  /** Briefly animate node moves that the app made (not the user): see `.rs-slide` in node.css. */
  private slide(): void {
    if (typeof document === 'undefined') return;
    document.body.classList.add('rs-slide');
    window.setTimeout(() => document.body.classList.remove('rs-slide'), 220);
  }

  /**
   * A node got taller (a param wired, "N more…" expanded, a layer list grew): push the nodes below it down. It got shorter:
   * pull back only what its own growth pushed. Positions change without a history entry of their own.
   */
  reflow(): void {
    const g0 = this.level;
    let g = g0;
    const cur = this.heightsOf(g0);
    for (const [id, h] of cur) {
      const prev = this.heights.get(id);
      if (prev === undefined) continue;
      const d = h - prev;
      if (d > 0.5) {
        const res = pushBelow(g, this.registry, id);
        g = res.graph;
        const rec = this.pushed.get(id) ?? new Map<string, number>();
        for (const [k, v] of res.moved) rec.set(k, (rec.get(k) ?? 0) + v);
        this.pushed.set(id, rec);
      } else if (d < -0.5) {
        const rec = this.pushed.get(id);
        if (rec) {
          let left = -d;
          const up = new Map<string, number>();
          for (const [k, v] of rec) {
            const take = Math.min(v, left);
            if (take > 0) {
              up.set(k, take);
              rec.set(k, v - take);
            }
          }
          if (up.size) g = { ...g, nodes: g.nodes.map((n) => (up.has(n.id) ? { ...n, y: Math.round(n.y - up.get(n.id)!) } : n)) };
        }
      }
    }
    this.heights = cur;
    if (g !== g0) {
      this.slide();
      this.applyGraph(this.state.path.length ? withLevel(this.state.graph, this.state.path, g) : g);
    }
  }

  /** While held, edits sharing a key form ONE undo step (a whole drag or popover session). */
  beginHold(): void {
    if (this.holds++ === 0) {
      this.holdPushed = false;
      this.lastKey = '';
    }
  }
  /** cancel = drop the edits made during the hold (Esc in a picker). */
  endHold(cancel = false): void {
    if (this.holds === 0) return;
    this.holds--;
    if (this.holds > 0) return;
    if (cancel && this.holdPushed) {
      const prev = this.past.pop();
      if (prev) this.applyGraph(prev);
    }
    this.holdPushed = false;
    this.lastKey = '';
  }

  /**
   * Run `fn` (any number of edits of any kind) and leave ONE undo step behind: undo goes back to the graph as it was before `fn`.
   * `beginHold` / `endHold` only merge edits that share a key; a plugin pack's one-step setup mixes adding nodes, wires and settings.
   */
  asOneStep<T>(fn: () => T): T {
    const before = this.past.length;
    this.beginHold();
    try {
      return fn();
    } finally {
      this.endHold();
      if (this.past.length > before + 1) {
        this.past.splice(before + 1); // keep the first entry: the graph from before the first edit
        this.lastKey = '';
        this.patch({ canUndo: this.past.length > 0 });
      }
    }
  }

  /**
   * Change the document WITHOUT an undo step: `fn` runs on the current graph and on every remembered undo / redo state, so undo and redo
   * never take the change back. Only for bookkeeping that is not part of what the user did (the media panel's per-project file list).
   * `fn` must be safe to run on older states too (adding ids to a list is).
   */
  quietEdit(fn: (g: GraphDoc) => GraphDoc): void {
    this.past = this.past.map(fn);
    this.future = this.future.map(fn);
    const cur = fn(this.state.graph);
    if (cur !== this.state.graph) this.applyGraph(cur);
  }

  edit(fn: (g: GraphDoc) => GraphDoc, key?: string): void {
    try {
      const g0 = this.state.graph;
      // nothing may end up on top of another node: slide added / moved nodes to free space, push neighbours down for growth
      const made = fn(g0);
      const separated = separateMoved(g0, made, this.registry);
      if (separated !== made) this.slide();
      this.commit(separated, key);
    } catch (err) {
      this.toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  /**
   * Replace the shown level (the top level, or the inside of the open group): the edited level is written back into its group, then
   * committed like any edit (one undo step; `key` coalesces). Media Timeline bookkeeping runs on the level that was edited.
   */
  commitLevel(next: GraphDoc, key?: string): void {
    const path = this.state.path;
    if (!path.length) return this.commit(next, key);
    const level = this.level;
    if (next === level) return;
    next = reconcileMediaEdits(level, next, this.describeSource, this.listImport?.timeline);
    this.commit(withLevel(this.state.graph, path, next), key);
  }

  /** `edit` for the shown level: `fn` gets the level's graph and returns it edited (errors become a toast). */
  editLevel(fn: (g: GraphDoc) => GraphDoc, key?: string): void {
    // a wire onto a Page's media socket brings its Media block in the same undo step
    if (!this.state.path.length) return this.edit((g) => addBlocksForNewWires(g, fn(g)), key);
    try {
      const g0 = this.level;
      const made = fn(g0);
      const separated = separateMoved(g0, made, this.registry);
      if (separated !== made) this.slide();
      this.commitLevel(separated, key);
    } catch (err) {
      this.toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  private applyGraph(g: GraphDoc) {
    const s = this.state;
    // undoing "Place on node graph" turns the group back into a preset: step out of it
    const valid = validPath(g, s.path);
    const shut = valid.findIndex((_, i) => presetMark(nodeAtPath(g, valid.slice(0, i + 1).join('/'))));
    const path = shut < 0 ? valid : valid.slice(0, shut);
    const ids = new Set(levelGraph(g, path).nodes.map((n) => n.id));
    const selection = path.length === s.path.length ? s.selection.filter((id) => ids.has(id)) : [];
    const viewed = s.viewedNodeId && (g.nodes.some((n) => n.id === s.viewedNodeId) || (isPathId(s.viewedNodeId) && nodeAtPath(g, s.viewedNodeId))) ? s.viewedNodeId : this.defaultView(g);
    const count = batchCount(g, this.registry);
    const frames = g.frames ?? [];
    this.patch({
      graph: g,
      selection: selection.length === s.selection.length ? s.selection : selection,
      selectedFrame: s.selectedFrame && frames.some((f) => f.id === s.selectedFrame) ? s.selectedFrame : null,
      viewedNodeId: viewed,
      item: Math.min(s.item, count - 1),
      canUndo: this.past.length > 0,
      canRedo: this.future.length > 0,
    });
  }

  undo(): void {
    const prev = this.past.pop();
    if (!prev) return;
    this.future.push(this.state.graph);
    this.lastKey = '';
    this.applyGraph(prev);
    this.syncHeights();
  }
  redo(): void {
    const next = this.future.pop();
    if (!next) return;
    this.past.push(this.state.graph);
    this.lastKey = '';
    this.applyGraph(next);
    this.syncHeights();
  }

  /* ------------------------------ selection -------------------------------- */

  select(ids: readonly string[], mode: 'replace' | 'add' | 'toggle' = 'replace'): void {
    const cur = this.state.selection;
    let next: string[];
    if (mode === 'replace') next = [...ids];
    else if (mode === 'add') next = [...new Set([...cur, ...ids])];
    else {
      const set = new Set(cur);
      for (const id of ids) set.has(id) ? set.delete(id) : set.add(id);
      next = [...set];
    }
    if (next.length === cur.length && next.every((id, i) => id === cur[i])) {
      if (mode === 'replace' && this.state.selectedFrame) this.patch({ selectedFrame: null });
      return;
    }
    this.patch({ selection: next, selectedFrame: null });
  }
  selectAll(): void {
    this.patch({ selection: this.level.nodes.map((n) => n.id), selectedFrame: null });
  }
  selectFrame(id: string | null): void {
    this.patch({ selectedFrame: id, selection: [] });
  }
  setActiveOutput(id: string): void {
    this.patch({ activeOutput: id });
  }
  setViewed(id: string | null): void {
    this.patch({ viewedNodeId: id });
  }
  setItem(i: number): void {
    const count = batchCount(this.state.graph, this.registry);
    this.patch({ item: ((i % count) + count) % count });
  }

  /* -------------------------------- editing ------------------------------- */

  setParam(nodeId: string, key: string, value: unknown): void {
    this.rememberPending(nodeId, key, value);
    // Columns / Rows of a keyed Mesh Warp: every key is resampled and the Mesh Keyframes node follows, in the same undo step
    if ((key === 'cols' || key === 'rows') && this.level.nodes.find((n) => n.id === nodeId)?.type === 'mesh-warp') {
      const node = this.level.nodes.find((n) => n.id === nodeId)!;
      const cols = key === 'cols' ? Number(value) : Number(node.params.cols ?? 4);
      const rows = key === 'rows' ? Number(value) : Number(node.params.rows ?? 4);
      const synced = resizeMeshKeys(setParam(this.level, nodeId, key, value), nodeId, Math.round(cols), Math.round(rows));
      return this.commitLevel(synced, `p:${nodeId}:${key}`);
    }
    // Columns / Rows / Layers of a keyed Mesh Warp 3D: the same
    if ((key === 'cols' || key === 'rows' || key === 'layers') && this.level.nodes.find((n) => n.id === nodeId)?.type === 'mesh-warp-3d') {
      const node = this.level.nodes.find((n) => n.id === nodeId)!;
      const num = (k: string, d: number) => Math.round(Number(k === key ? value : node.params[k] ?? d));
      const synced = resizeCageKeys(setParam(this.level, nodeId, key, value), nodeId, Math.max(2, Math.min(12, num('cols', 4))), Math.max(2, Math.min(12, num('rows', 4))), num('layers', 3));
      return this.commitLevel(synced, `p:${nodeId}:${key}`);
    }
    const keep = this.pivotKeepInPlace(nodeId, key, value);
    if (keep) return this.setParams(nodeId, keep, `p:${nodeId}:${key}`);
    this.commitLevel(setParam(this.level, nodeId, key, value), `p:${nodeId}:${key}`);
  }
  /**
   * Change a color list that has a dot on every stop (`stopSockets`) and move the wires with its stops, in ONE undo step.
   * `map[newIndex]` = where that stop was before (null = new stop). Without a map the stops keep their places (wires past the new length go).
   */
  setStopList(nodeId: string, key: string, value: number[][], map?: (number | null)[]): void {
    const node = this.level.nodes.find((n) => n.id === nodeId);
    const def = node && defOf(this.registry, node);
    const sockets = (def?.params[key] as { stopSockets?: { prefix: string } } | undefined)?.stopSockets;
    if (!node || !def) return;
    const before = (Array.isArray(node.params[key]) ? node.params[key] : (def.params[key] as { default?: unknown }).default) as unknown[];
    const m = map ?? value.map((_, i) => (i < before.length ? i : null));
    this.editLevel((g) => {
      const g2 = setParam(g, nodeId, key, value);
      return sockets ? { ...g2, edges: remapStopEdges(g2.edges, nodeId, m, sockets.prefix) } : g2;
    });
  }
  /** The play-head time and the project length, for the Key button. */
  keyClock(): Clock {
    const p = this.state.graph.project;
    return keyClockOf(p, this.io.player.getState().seconds);
  }

  /**
   * The Key button on a setting. First time: a Keyframes node (Color Keyframes for a color, Motion Path for a vector) is made beside the object,
   * wired into the setting, and holds the value as its first key at the play-head time: ONE undo step. After that: adds or updates a key at the
   * play-head time. `value` is what to store (default: what the setting shows now). `quiet` = no message (a drag on a keyed setting).
   * Returns the node that holds the keys, or null.
   */
  keySetting(nodeId: string, key: string, value?: unknown, opts: { quiet?: boolean; coalesce?: string } = {}): string | null {
    const g = this.level;
    const node = g.nodes.find((n) => n.id === nodeId);
    const def = node && defOf(this.registry, node);
    const p = def?.params[key];
    const kind = def && p ? keyKindOf(def.id, p) : null;
    if (!node || !def || !p || !kind) return null;
    const clock = this.keyClock();
    const shown = findKeying(g, nodeId, key) ? keyedValueAt(g, nodeId, key, clock, this.state.graph.project.loop) : (node.params[key] ?? (p as { absent?: unknown }).absent ?? (p as { default?: unknown }).default);
    let result: ReturnType<typeof keyGraphSetting> = null;
    try {
      result = keyGraphSetting(g, this.registry, nodeId, key, kind, value === undefined ? shown : value, { share: appSettingsStore.get().keyAddToExisting, clock });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : String(err), 'error');
      return null;
    }
    if (!result) {
      if (g.edges.some((e) => e.to.node === nodeId && e.to.port === key)) this.toast('Something else is already wired into this setting. Disconnect it first to key the setting.', 'info');
      return null;
    }
    this.commitLevel(result.graph, opts.coalesce);
    if (!opts.quiet) this.toast(result.said, 'ok');
    return result.keyNode;
  }

  /**
   * The Key button of a Mesh Warp: add a key holding `mesh` (the shape shown now) at the play-head time. The first time a Mesh Keyframes node is
   * made left of the Mesh Warp and wired into its Mesh input: ONE undo step. After that it adds a key, or replaces the one at this time.
   * `aspect` = picture height / width. `quiet` = no message (a drag on a keyed mesh); `coalesce` makes a whole drag one undo step.
   * Returns the node that holds the keys, or null.
   */
  keyMesh(nodeId: string, mesh: [number, number][][], aspect: number, opts: { quiet?: boolean; coalesce?: string } = {}): string | null {
    const g = this.level;
    let result: ReturnType<typeof keyMeshGraph> = null;
    try {
      result = keyMeshGraph(g, this.registry, nodeId, mesh, { clock: this.keyClock(), aspect });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : String(err), 'error');
      return null;
    }
    if (!result) {
      this.toast('Something else is already wired into Mesh. Disconnect it first to key the mesh.', 'info');
      return null;
    }
    this.commitLevel(result.graph, opts.coalesce);
    if (!opts.quiet) this.toast(result.said, 'ok');
    return result.keyNode;
  }

  /**
   * The Key button of a Mesh Warp 3D: like `keyMesh`, for a cage (x y z in scene units). The first time a Mesh Keyframes node is made left of the
   * node and wired into its Cage input; after that it adds a key, or replaces the one at this time. Same `quiet` / `coalesce` as `keyMesh`.
   */
  keyCage(nodeId: string, cage: Cage, opts: { quiet?: boolean; coalesce?: string } = {}): string | null {
    const result = keyCageGraph(this.level, this.registry, nodeId, cage, { clock: this.keyClock() });
    if (!result) {
      this.toast('Something else is already wired into Cage. Disconnect it first to key the cage.', 'info');
      return null;
    }
    this.commitLevel(result.graph, opts.coalesce);
    if (!opts.quiet) this.toast(result.said, 'ok');
    return result.keyNode;
  }

  /** Delete the mesh key at the play head (the Mesh Keyframes node stays). Returns true when a key was deleted. */
  deleteMeshKey(nodeId: string): boolean {
    const next = deleteMeshKeyHere(this.level, nodeId, this.keyClock());
    if (!next) return false;
    this.commitLevel(next);
    return true;
  }

  /** Split / merge for the selection (any node kind registered in split-merge.ts): one undo step each. Returns true when something changed. */
  splitSelected(): boolean {
    const g = this.level;
    const offers = splitMergeOffers(g, this.state.selection).filter((o) => o.split);
    if (!offers.length) return false;
    let next = g;
    for (const o of offers) for (const id of o.ids) {
      const n = next.nodes.find((x) => x.id === id);
      if (n && o.kind.canSplit(n)) next = o.kind.split(next, this.registry, id);
    }
    if (next === g) return false;
    this.commitLevel(next);
    this.toast('Split into one node per setting. Every wire kept.', 'ok');
    return true;
  }

  mergeSelected(): boolean {
    const g = this.level;
    const offer = splitMergeOffers(g, this.state.selection).find((o) => o.merge);
    if (!offer) return false;
    const nodes = offer.ids.map((id) => g.nodes.find((n) => n.id === id)!);
    const why = offer.kind.mergeBlocker(g, nodes);
    if (why) { this.toast(why, 'info'); return false; }
    this.commitLevel(offer.kind.merge(g, this.registry, offer.ids));
    this.patch({ selection: [offer.ids[0]] });
    this.toast('Merged into one node. Every wire kept.', 'ok');
    return true;
  }

  /** Cut the keyframe wire of a setting so it uses its own value again (the Keyframes node stays; undo brings the wire back). */
  unkeySetting(nodeId: string, key: string): void {
    const e = this.level.edges.find((x) => x.to.node === nodeId && x.to.port === key);
    if (e) this.disconnect(e.id);
  }

  /**
   * Changing a Pivot number by hand also moves Move X / Y / Z, so the object stays where it is (the pivot is the point that stays at Move; the raw
   * formula alone would make the object jump). Null for any other param, or when Move is driven by a wire (then the wire decides, the object may move).
   */
  private pivotKeepInPlace(nodeId: string, key: string, value: unknown): Record<string, number> | null {
    const i = (PIVOT_KEYS as readonly string[]).indexOf(key);
    const node = this.level.nodes.find((n) => n.id === nodeId);
    if (i < 0 || typeof value !== 'number' || !Number.isFinite(value) || !node) return null;
    const def = defOf(this.registry, node);
    const dp = def?.params as Record<string, { type: string; default: unknown }> | undefined;
    if (!def || !dp || !['posX', 'posY', 'posZ', ...PIVOT_KEYS].every((k) => dp[k]?.type === 'number')) return null;
    const driven = drivenParams(def, this.level.edges.filter((e) => e.to.node === nodeId).map((e) => e.to.port));
    if (['posX', 'posY', 'posZ', 'rotX', 'rotY', 'rotZ', 'objectScale'].some((k) => driven.has(k))) return null;
    const params: Record<string, unknown> = {};
    for (const [k, p] of Object.entries(dp)) params[k] = node.params[k] ?? p.default;
    const pivot = PIVOT_KEYS.map((k) => (k === key ? value : Number(params[k]) || 0));
    const patch = pivotChangePatch(params, pivot);
    return Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, Math.round(v * 10000) / 10000]));
  }
  /**
   * Several params of one node in ONE edit: one undo step, one render (the Reset buttons, the on-picture handles for 3D objects,
   * which move X, Y and Z together). `key` coalesces like any edit; inside beginHold / endHold a whole drag is one step.
   */
  setParams(nodeId: string, patch: Record<string, unknown>, key?: string): void {
    const keys = Object.keys(patch);
    if (!keys.length) return;
    const g = this.level;
    if (!g.nodes.some((n) => n.id === nodeId)) return;
    this.commitLevel({ ...g, nodes: g.nodes.map((n) => (n.id === nodeId ? { ...n, params: { ...n.params, ...patch } } : n)) }, key ?? `ps:${nodeId}:${keys.join(',')}`);
  }
  /** `setParams` for a node of another level (a shape inside an SDF Scene, say) without opening it. Coalesces like `setParams` inside a hold. */
  setParamsAt(path: readonly string[], nodeId: string, patch: Record<string, unknown>, key?: string): void {
    const here = this.state.path;
    if (path.length === here.length && path.every((p, i) => p === here[i])) return this.setParams(nodeId, patch, key);
    this.editAt(path, (g) => (g.nodes.some((n) => n.id === nodeId) ? { ...g, nodes: g.nodes.map((n) => (n.id === nodeId ? { ...n, params: { ...n.params, ...patch } } : n)) } : g), key);
  }
  /** Remember the in-flight edit so a reload after a render that never finished can offer to revert it. */
  private rememberPending(nodeId: string, key: string, value: unknown): void {
    try {
      const node = this.level.nodes.find((n) => n.id === nodeId);
      if (!node || JSON.stringify(value).length > 300) return;
      const prevRaw = localStorage.getItem('rsmps.pendingEdit');
      const prev = prevRaw ? JSON.parse(prevRaw) : null;
      const same = prev && prev.nodeId === nodeId && prev.key === key && Date.now() - prev.at < 15000;
      const def = defOf(this.registry, node);
      const label = `${node.label || def?.title || node.type} · ${(def?.params as Record<string, { label?: string }> | undefined)?.[key]?.label ?? key}`;
      localStorage.setItem('rsmps.pendingEdit', JSON.stringify({ nodeId, key, label, oldValue: same ? prev.oldValue : node.params[key], newValue: value, at: Date.now() }));
    } catch {
      /* storage unavailable */
    }
  }
  setNode(nodeId: string, patch: Partial<NodeInstance>, key?: string): void {
    this.commitLevel(updateNode(this.level, nodeId, patch), key);
  }
  setProject(patch: Partial<ProjectSettings>): void {
    const g = this.state.graph;
    const project = { ...g.project, ...patch };
    if (project.loopLength === undefined) delete project.loopLength; // absent = the same as the length (never store an empty key)
    const next = { ...g, project };
    this.commit(project.fps === g.project.fps ? next : this.retimed(next, g.project.fps), 'project:' + Object.keys(patch).join(','));
  }
  /** "Set to 12 s" (LoopFitLine): the Loop length of the project (null) or of a Repeat / Loop Group of the open level. One undo step. */
  setOuterLoop(id: string | null, seconds: number): void {
    this.lastKey = ''; // a step of its own, even right after the Loop field was typed in
    if (id === null) {
      const lengthSet = effectiveDuration(this.state.graph, this.registry) !== null;
      this.setProject(patchLoop(this.state.graph.project, seconds, lengthSet));
      return;
    }
    const node = this.level.nodes.find((n) => n.id === id);
    if (node) this.editLevel((g) => setParam(g, id, node.type === GROUP_TYPE ? 'loopSeconds' : 'length', seconds));
  }
  /** The High precision switch: on stores precision 'high', off removes the field. One undo step. */
  setHighPrecision(on: boolean): void {
    const g = this.state.graph;
    const project = { ...g.project };
    if (on) project.precision = 'high';
    else delete project.precision; // absent = 8-bit: never store 'standard' or false
    this.commit({ ...g, project }); // no key: every flip is its own undo step
  }
  setName(name: string): void {
    this.commit({ ...this.state.graph, name }, 'name');
  }

  moveNodes(deltas: ReadonlyMap<string, { dx: number; dy: number }>): void {
    const g = this.level;
    this.commitLevel({
      ...g,
      nodes: g.nodes.map((n) => {
        const d = deltas.get(n.id);
        return d ? { ...n, x: Math.round(n.x + d.dx), y: Math.round(n.y + d.dy) } : n;
      }),
    });
  }

  /**
   * A wire now ends on a setting that had no dot on the node face: turn its dot on for good (it stays when the wire is taken out).
   * Part of the same edit as the wire, so one undo step. Settings already shown, wired or in "Show all inputs" are left alone.
   */
  pinPort(g: GraphDoc, to: Edge['to']): GraphDoc {
    const node = g.nodes.find((n) => n.id === to.node);
    const def = node && defOf(this.registry, node);
    if (!node || !def || node.showAll || !isParamPort(def, to.port)) return g;
    const pins = effectivePins(def, node);
    return pins.includes(to.port) ? g : updateNode(g, node.id, { pins: [...pins, to.port] });
  }

  /** Connect, then (for multi inputs) place the new wire at layer position `slot`. */
  connectSlot(g: GraphDoc, from: Edge['from'], to: Edge['to'], slot?: number, moved?: Edge): GraphDoc {
    // a picture dropped on a mask input goes through an Image to Mask node (lib/wireConvert.ts); everything else is a plain wire
    const made = makeWire(g, this.registry, from, to);
    let next = made ? made.graph : connect(g, this.registry, from, to);
    if (slot !== undefined) {
      const group = wiresInto(next, to.node, to.port);
      const mine = group[group.length - 1];
      if (mine) next = moveWire(next, mine.id, slot - (group.length - 1));
    }
    return this.maskWay(g, next, from, to, moved);
  }
  /**
   * The wire just made from `from` to `to` (in `after`, not in `before`) by the person. The new meaning is written on the wire, because an
   * absent `convert` must keep meaning what it did in saved projects:
   *  - a picture into a mask: 'picture-auto' (see-through parts first; absent = brightness);
   *  - a picture or mask into a color setting that can read it pixel by pixel: 'picture-pixels' / 'mask-pixels' (absent = average on the
   *    settings that learned it later);
   *  - a picture or mask into a color that takes ONE color: an Average Color node goes between them, with real wires.
   * A wire that was only moved (`moved`, or the same two ends as before) onto the same kind of socket keeps what it had, unless it now
   * ends on a color that takes one color: then it gets the node too.
   */
  private maskWay(before: GraphDoc, after: GraphDoc, from: Edge['from'], to: Edge['to'], moved?: Edge): GraphDoc {
    const same = (e: Edge) => e.from.node === from.node && e.from.port === from.port && e.to.node === to.node && e.to.port === to.port;
    const had = new Set(before.edges.map((e) => e.id));
    const made = after.edges.find((e) => same(e) && !had.has(e.id));
    const kind = inputType(after, this.registry, to.node, to.port)?.type;
    if (!made || !kind) return after;
    const old = moved ?? before.edges.find(same);
    // `before` may already lack the moved wire, but its end node is still there
    const kept = !!old && inputType(before, this.registry, old.to.node, old.to.port)?.type === kind;
    const source = outputType(after, this.registry, from.node, from.port);
    if (kind === 'color' && (source === 'image' || source === 'mask')) {
      if (old && same(old)) return setWireConversion(after, made.id, old.convert);
      if (!slotPerPixel(after, this.registry, to)) return this.averageBetween(after, made, from, to);
      return setWireConversion(after, made.id, kept ? old.convert : PIXEL_WAYS[source]);
    }
    if (kept) return setWireConversion(after, made.id, old.convert);
    if (kind !== 'mask' || source !== 'image') return after;
    return setWireConversion(after, made.id, 'picture-auto');
  }
  /** Replace the wire `made` by from -> Average Color -> to (an Average Color already fed by this picture is reused). Part of the same undo step. */
  private averageBetween(g: GraphDoc, made: Edge, from: Edge['from'], to: Edge['to']): GraphDoc {
    const def = this.registry.get(AVERAGE_COLOR);
    if (!def) return g;
    const cut = disconnect(g, made.id);
    const have = cut.nodes.find(
      (n) => n.type === AVERAGE_COLOR && !n.bypass && cut.edges.some((e) => e.to.node === n.id && e.from.node === from.node && e.from.port === from.port) && !connectError(cut, this.registry, { node: n.id, port: 'color' }, to),
    );
    let next = cut;
    let mid = have?.id;
    if (!mid) {
      const a = cut.nodes.find((n) => n.id === from.node);
      const b = cut.nodes.find((n) => n.id === to.node);
      if (!a || !b) return g;
      const added = addNode(cut, this.registry, AVERAGE_COLOR, { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2 + 60) });
      mid = added.node.id;
      // (the new node's id and the loop check: a picture cannot go round)
      if (connectError(added.graph, this.registry, from, { node: mid, port: 'image' })) return g;
      next = connect(added.graph, this.registry, from, { node: mid, port: 'image' });
    }
    if (connectError(next, this.registry, { node: mid, port: 'color' }, to)) return g;
    this.toast(have ? 'Wired from your Average Color: this setting takes one color.' : 'Average Color added: this setting takes one color.', 'info');
    return connect(next, this.registry, { node: mid, port: 'color' }, to);
  }
  moveLayerPure(g: GraphDoc, edgeId: string, delta: number): GraphDoc {
    return moveWire(g, edgeId, delta);
  }
  connect(from: Edge['from'], to: Edge['to'], slot?: number): boolean {
    // Inside an open group: a wire onto the "+" socket of a boundary node adds a group port of the wire's type.
    if (from.node === GROUP_IN && from.port === NEW_PORT) {
      const it = inputType(this.level, this.registry, to.node, to.port);
      if (!it) return false;
      const name = portName(defOf(this.registry, this.level.nodes.find((n) => n.id === to.node)), to.port, 'in');
      this.editLevel((g) => {
        const added = addBoundaryPort(g, 'in', it.type, name);
        return this.connectSlot(added.graph, { node: GROUP_IN, port: added.port }, to, slot);
      });
      return true;
    }
    if (to.node === GROUP_OUT && to.port === NEW_PORT) {
      const ot = outputType(this.level, this.registry, from.node, from.port);
      if (!ot) return false;
      const name = portName(defOf(this.registry, this.level.nodes.find((n) => n.id === from.node)), from.port, 'out');
      this.editLevel((g) => {
        const added = addBoundaryPort(g, 'out', ot, name);
        return this.connectSlot(added.graph, from, { node: GROUP_OUT, port: added.port });
      });
      return true;
    }
    if (isSoundToNumber(this.level, this.registry, from, to)) return this.driveFromSound(from, to);
    const err = dropError(this.level, this.registry, from, to);
    if (err) {
      this.toast(err, 'error');
      return false;
    }
    const converts = !!connectError(this.level, this.registry, from, to);
    this.editLevel((g) => this.pinPort(this.connectSlot(g, from, to, slot), to));
    if (converts) this.toast('Image to Mask added: the picture\'s brightness is the mask. Select it to use its alpha or one color instead.', 'info');
    return true;
  }
  /**
   * A wire that cannot be made because the kinds differ: ONE line that says why in plain words and, when a node exists that turns
   * one kind into the other, a button that adds it between the two ends with both wires, as one undo step.
   */
  explainBadWire(from: Edge['from'], to: Edge['to']): void {
    const info = this.badWireInfo(from, to);
    if (info) this.toast(info.text, 'error', info.action ? [info.action] : undefined);
  }
  /** What explainBadWire says, as data: the one line and the optional "Add ... between" action (the tap-to-wire bar shows it itself). */
  badWireInfo(from: Edge['from'], to: Edge['to']): { text: string; action?: { label: string; run: () => void } } | null {
    const ft = outputType(this.level, this.registry, from.node, from.port);
    const tt = inputType(this.level, this.registry, to.node, to.port);
    if (!ft || !tt) return null;
    const err = connectError(this.level, this.registry, from, to);
    if (!err) return null;
    if (canConnectPort(ft, tt.type, defOf(this.registry, this.level.nodes.find((n) => n.id === to.node)), to.port)) return { text: err };
    // a sound onto a number connects through a follower; when even that is refused (a loop) there is nothing to offer
    const refused = isSoundToNumber(this.level, this.registry, from, to) ? dropError(this.level, this.registry, from, to) : null;
    if (refused) return { text: refused };
    const id = bridgeFor(this.registry, ft, tt.type);
    const def = id ? this.registry.get(id) : undefined;
    return { text: wireWhy(ft, tt.type), action: def ? { label: `Add ${def.title} between`, run: () => this.addBridgeBetween(from, to, def.id) } : undefined };
  }
  /**
   * A sound dropped on a number: an Envelope Follower (one that is already there and untouched, else a new one) is wired between,
   * with its first output (Loudness) driving the number. ONE undo step; `moved` is the wire being re-dropped, taken out with it.
   */
  driveFromSound(from: Edge['from'], to: Edge['to'], moved?: string): boolean {
    const without = (g: GraphDoc) => (moved ? disconnect(g, moved) : g);
    const g0 = without(this.level);
    const err = dropError(g0, this.registry, from, to);
    const def = this.registry.get(bridgeFor(this.registry, 'audio', 'number') ?? '');
    const node = g0.nodes.find((n) => n.id === to.node);
    const tdef = node && defOf(this.registry, node);
    if (err || !def || !tdef) {
      if (err) this.toast(err, 'error');
      return false;
    }
    const what = isParamPort(tdef, to.port) ? 'this setting' : 'this input';
    const have = idleFollower(g0, this.registry, from, to, def.id);
    if (have) this.editLevel((g) => this.pinPort(this.connectSlot(without(g), { node: have, port: Object.keys(def.outputs)[0] }, to), to));
    else this.addBridgeBetween(from, to, def.id, moved);
    this.toast(`${have ? `Wired from your ${def.title}` : `${def.title} added`}: the loudness drives ${what}.`, 'info');
    return true;
  }
  /** Add `type` between two sockets and wire both ends, ONE undo step (`moved`: a wire to take out in the same step). */
  addBridgeBetween(from: Edge['from'], to: Edge['to'], type: string, moved?: string): void {
    const def = this.registry.get(type);
    const a = this.level.nodes.find((n) => n.id === from.node);
    const b = this.level.nodes.find((n) => n.id === to.node);
    const ft = outputType(this.level, this.registry, from.node, from.port);
    if (!def || !a || !b || !ft) return;
    const inPort = bridgeInput(def, ft);
    const outPort = Object.keys(def.outputs)[0];
    if (!inPort || !outPort) return;
    this.editLevel((g) => {
      const made = addNode(moved ? disconnect(g, moved) : g, this.registry, type, { x: Math.round((a.x + b.x) / 2), y: Math.round((a.y + b.y) / 2 + 60) });
      const mid = made.node.id;
      const first = connect(made.graph, this.registry, from, { node: mid, port: inPort });
      return this.pinPort(this.connectSlot(first, { node: mid, port: outPort }, to), to);
    });
  }
  disconnect(edgeId: string): void {
    this.editLevel((g) => disconnect(g, edgeId));
  }

  deleteSelection(): void {
    const { selection, selectedFrame, graph } = this.state;
    if (selectedFrame) {
      this.ungroup(selectedFrame);
      return;
    }
    // the boundary of an open group stays (remove a port from the group's inspector instead)
    const ids = selection.filter((id) => !isBoundaryNode(this.level.nodes.find((n) => n.id === id)));
    if (!ids.length) return;
    this.editLevel((g) => removeNodes(g, this.registry, ids, true));
    void graph;
  }

  toggleBypass(id: string): void {
    const n = this.level.nodes.find((x) => x.id === id);
    if (n) this.setNode(id, { bypass: !n.bypass });
  }
  toggleCollapse(ids: readonly string[]): void {
    const g = this.level;
    const first = g.nodes.find((n) => n.id === ids[0]);
    if (!first) return;
    const collapsed = !first.collapsed;
    this.commitLevel({ ...g, nodes: g.nodes.map((n) => (ids.includes(n.id) ? { ...n, collapsed } : n)) });
  }

  /** Add a node (optionally wired). Returns its id. */
  addNodeAt(type: string, at: { x: number; y: number }, link?: AddMenuRequest['link'], params?: Record<string, unknown>): string | null {
    // On a phone or tablet the camera is the device itself: the Camera In starts on the back camera, and Phone Camera (a second
    // phone streamed to a computer) becomes the Camera In where the phone link does not exist (lib/handheld.ts).
    if ((type === 'camera-in' || type === 'phone-camera') && isHandheld()) {
      const cam = cameraNodeFor(type, true, this.io.capabilities().has('local-server'), params);
      if (this.registry.get(cam.type)) {
        if (cam.swapped) this.toast("Added a Camera In: on this device it opens the phone's own camera (back camera; change Side for the front one). Phone Camera links a second phone to a computer.", 'info');
        type = cam.type;
        params = cam.params;
      }
    }
    params = motionNodeParams(type, isHandheld(), params); // motion nodes read this device's own sensors on a phone
    const def = this.registry.get(type);
    if (!def) return null;
    // SDF nodes live inside an SDF Scene only; the SDF Scene itself is added as a group, pre-filled with one sphere
    const sdfProblem = sdfPlacementProblem(this.state.graph, this.state.path, [{ type, params: {} }], this.registry);
    if (sdfProblem) {
      this.toast(sdfProblem, 'info');
      return null;
    }
    if (type === SDF_SCENE_TYPE) return this.addGroupNode(newSdfScene(this.registry, 'new', at), at, link);
    let id = '';
    this.editLevel((g) => {
      const { graph, node } = addNode(g, this.registry, type, at, params);
      id = node.id;
      let next = graph;
      const tryConnect = (from: Edge['from'], to: Edge['to']) => {
        if (!connectError(next, this.registry, from, to)) {
          const before = next;
          next = connect(next, this.registry, from, to);
          if (link) next = this.maskWay(before, next, from, to); // the wire the person pulled out
          return true;
        }
        return false;
      };
      if (link) {
        // a node that retypes by a setting (Previous Value): when its default type does not fit the wire, switch it to one that does
        let cdef: AnyNodeDef = def;
        if (def.retypeBy) {
          const fits = (d: AnyNodeDef) => (link.side === 'out' ? inputsAccepting(d, link.type).length > 0 : outputsFeeding(d, link.type).length > 0);
          const v = retypeVariants(def).find((x) => fits(x.def));
          if (v && v.value !== 'number' && !fits(def)) {
            next = { ...next, nodes: next.nodes.map((n) => (n.id === node.id ? { ...n, params: { ...n.params, [def.retypeBy!]: v.value } } : n)) };
            cdef = v.def;
          }
        }
        if (link.side === 'out') {
          for (const port of inputsAccepting(cdef, link.type)) if (tryConnect({ node: link.node, port: link.port }, { node: node.id, port })) break;
        } else {
          for (const port of outputsFeeding(cdef, link.type)) if (tryConnect({ node: node.id, port }, { node: link.node, port: link.port })) break;
        }
      } else if (this.state.selection.length === 1 && !def.partOf) {
        const src = next.nodes.find((n) => n.id === this.state.selection[0]);
        const sdef = src && defOf(this.registry, src);
        // a Screen Touch never takes a Screen Wall's picture: it is wired to the wall's Touches below, which goes round
        if (src && sdef && !(type === TOUCH && src.type === WALL)) next = this.insertInChain(next, src.id, node.id);
      }
      if (type === TOUCH) next = autoWireTouch(next, this.registry, node.id);
      if (def.partOf) next = adoptPart(next, this.registry, node.id);
      return this.withPalette(next, node.id, false) ?? next;
    });
    // a new Page is shown right away: the page is what there is to see
    if (id) this.patch({ selection: [id], selectedFrame: null, ...(type === PAGE_TYPE && !this.state.path.length ? { viewedNodeId: id } : {}) });
    this.pushRecent(type);
    return id || null;
  }

  /**
   * Pulling a wire out of a setting and letting go on empty space: add the matching constant node, wired in, holding the setting's current
   * value (color -> Color, number -> Value, position / vector or a bundle -> Vector). One undo step. Returns the new node's id, or null when
   * this kind of setting has no such node (the caller then opens the add menu as before). `at` is where the pointer was released (world).
   */
  pullOutNode(nodeId: string, port: string, at: { x: number; y: number }): string | null {
    const node = this.level.nodes.find((n) => n.id === nodeId);
    const def = node && defOf(this.registry, node);
    if (!node || !def) return null;
    const val = (k: string) => {
      const q = def.params[k] as ParamDef | undefined;
      return node.params[k] ?? q?.absent ?? q?.default;
    };
    const p = def.params[port] as ParamDef | undefined;
    const bundle = paramBundle(def, port);
    let type: string;
    let params: Record<string, unknown>;
    let out: string;
    if (p?.type === 'color') {
      [type, out, params] = ['color', 'color', { color: val(port) }];
    } else if (p?.type === 'number') {
      [type, out, params] = ['value', 'value', { value: val(port) }];
    } else if (p?.type === 'vec2') {
      const v = (val(port) as number[] | undefined) ?? [0, 0];
      [type, out, params] = ['vector', 'vector', { x: v[0] ?? 0, y: v[1] ?? 0 }];
    } else if (bundle && bundle.members.length >= 2) {
      const [x, y, z] = bundle.members.map((k) => Number(val(k)) || 0);
      [type, out, params] = ['vector', 'vector', { x, y, z: z ?? 0 }];
    } else return null;
    if (!this.registry.get(type)) return null;
    let id = '';
    this.editLevel((g) => {
      const made = addNode(g, this.registry, type, { x: Math.round(at.x - 216 - 24), y: Math.round(at.y - 15) }, params);
      id = made.node.id;
      if (connectError(made.graph, this.registry, { node: id, port: out }, { node: nodeId, port })) return g;
      return this.pinPort(connect(made.graph, this.registry, { node: id, port: out }, { node: nodeId, port }), { node: nodeId, port });
    });
    if (!id) return null;
    this.patch({ selection: [id], selectedFrame: null });
    return id;
  }

  /**
   * "Enable audio": when the picture comes from a video with sound (or a Media Timeline) and no Audio Output plays anything,
   * add an Audio Output and wire that sound into it, so what is heard is what is exported. One undo step. Returns the new
   * node's id, or null when nothing was needed.
   */
  /**
   * Before Go live / the Virtual camera starts: the program Output for that kind gets its row (added, or switched on), in ONE undo step,
   * visible on the node. A row alone never starts anything. Returns the Output used (and whether several Outputs have such a row), or null
   * when the project has no Output. Does nothing when the Output used already has the row switched on.
   */
  ensureLiveRow(kind: ProgramKind): { id: string; several: boolean } | null {
    const { id, several } = resolveProgramOutput(this.state, this.registry, kind);
    if (!id) return null;
    const node = this.level.nodes.find((n) => n.id === id);
    if (!node) return { id, several };
    if (node.type === 'image-out' && !hasLiveRowOn(node.params, kind)) this.setParam(id, 'sendTo', withLiveRow(node.params, kind));
    return { id, several };
  }

  /**
   * "Add Go live to the Output" (the Made for note): the row goes on the Output the node feeds (following real wires downstream); a
   * node that feeds none gets the program Output. One undo step. Returns the Output's id, or null.
   */
  addLiveRowFor(nodeId: string | null, kind: ProgramKind = 'stream'): string | null {
    const g = this.level;
    const outs = g.nodes.filter((n) => n.type === 'image-out');
    let target = nodeId ? outs.find((o) => o.id !== nodeId && upstream(g, o.id).has(nodeId)) : undefined;
    if (!target) {
      const pid = resolveProgramOutput(this.state, this.registry).id;
      target = outs.find((o) => o.id === pid) ?? outs[0];
    }
    if (!target) return null;
    if (!hasLiveRowOn(target.params, kind)) this.setParam(target.id, 'sendTo', withLiveRow(target.params, kind));
    return target.id;
  }

  ensureAudioOutput(): string | null {
    const g0 = this.state.graph;
    const src = soundToWire(g0, this.registry, (id) => this.io.library.assetInfo(id), this.state.item);
    const out = this.registry.list().find((d) => d.category === 'output' && !!d.audio);
    if (!src || !out || !this.level.nodes.some((n) => n.id === src.node.id)) return null; // the source sits inside a group: leave the graph alone
    const inPort = Object.keys(out.inputs).find((k) => (out.inputs as InputSchema)[k].type === 'audio');
    if (!inPort) return null;
    let id = '';
    this.editLevel((g) => {
      const srcNode = g.nodes.find((n) => n.id === src.node.id)!;
      // under the picture output this sound belongs to, else to the right of the source
      const picture = g.nodes.find((n) => this.registry.get(n.type)?.category === 'output' && upstream(g, n.id).has(srcNode.id));
      const at = picture ? { x: picture.x, y: picture.y + layoutFor(g, picture, defOf(this.registry, picture)).height + 40 } : { x: srcNode.x + layoutFor(g, srcNode, defOf(this.registry, srcNode)).width + 60, y: srcNode.y + 200 };
      const added = addNode(g, this.registry, out.id, at);
      if (connectError(added.graph, this.registry, { node: srcNode.id, port: src.port }, { node: added.node.id, port: inPort })) return g;
      id = added.node.id;
      return connect(added.graph, this.registry, { node: srcNode.id, port: src.port }, { node: added.node.id, port: inPort });
    });
    if (!id) return null;
    this.toast('Audio Output added and wired: this is the sound you hear and the sound that is exported.', 'info');
    return id;
  }

  /**
   * "Fade between sources with a fader" on a Switch: one undo step (see lib/viewer-faders.ts). Returns the new Transition's id, or null.
   */
  fadeBetweenSources(switchId: string): string | null {
    const made = fadeBetweenSources(this.level, this.registry, switchId, this.state.graph);
    if (!made) {
      this.toast('Wire at least two pictures into the Switch first.', 'info');
      return null;
    }
    const path = this.state.path;
    const base = path.length ? withLevel(this.state.graph, path, made.level) : made.level;
    const doc: GraphDoc = { ...base };
    if (made.root.faders) doc.faders = made.root.faders;
    this.commit(doc);
    this.toast('Added a Morph / Transition between the first two pictures. Drag the fader along the bottom of the viewer to fade. The Switch is still there, no longer wired to anything.', 'ok');
    return made.node;
  }

  /**
   * Insert a freshly added node into the chain after `srcId`: wire the source's first output into the new node's
   * first compatible input, then re-route every wire that left that output so it comes from the new node instead
   * (when the types fit), keeping layer order on multi inputs. Downstream nodes are pushed right when needed.
   */
  private insertInChain(g: GraphDoc, srcId: string, newId: string): GraphDoc {
    const src = g.nodes.find((n) => n.id === srcId)!;
    const nn = g.nodes.find((n) => n.id === newId)!;
    const sdef = defOf(this.registry, src)!;
    const ndef = defOf(this.registry, nn)!;
    // hidden outputs (e.g. the shaded preview of a Terrain node) are never chained into
    const shownOut = (o: { visibleIf?: (p: Record<string, unknown>) => boolean }): boolean => {
      try {
        return !o.visibleIf || o.visibleIf(src.params);
      } catch {
        return true;
      }
    };
    const srcOuts = Object.entries(sdef.outputs as OutputSchema).filter(([, o]) => shownOut(o));
    const GAP = 60;
    const srcW = layoutFor(g, src, sdef).width;
    const newW = layoutFor(g, nn, ndef).width;
    const move = (gr: GraphDoc, id: string, x: number, y: number): GraphDoc => ({ ...gr, nodes: gr.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) });
    if (!srcOuts.length) return g;
    // The first output the new node can take: an image effect joins the picture chain, a sound effect the sound chain
    // (Media In has both; the picture output comes first, so "the first output" alone left sound effects unwired).
    const accepting = (type: string) => inputsAccepting(ndef, type as never).find((p) => p in ndef.inputs);
    const [outPort, outDef] = srcOuts.find(([, o]) => accepting(o.type)) ?? srcOuts[0];
    const from = { node: srcId, port: outPort };
    const inPort = accepting(outDef.type);
    if (!inPort) return move(g, newId, src.x, src.y + layoutFor(g, src, sdef).height + 40); // a generator: just sits next to the selection
    // A picture generator (its first picture socket is only "Size from"): chaining the selection into it would just set its size. It becomes a
    // new layer instead: the selection is the background of a Stack Layers node, the new node the foreground, and the Stack takes over the
    // selection's downstream wires. The selection also feeds Size from, so the new layer matches it.
    const newOuts = Object.entries(ndef.outputs as OutputSchema);
    // the new layer's picture: its Image output (a Color's sized Picture output), else a plain color, which fills the frame
    const layerOut = newOuts.find(([, o]) => o.type === 'image') ?? newOuts.find(([, o]) => o.type === 'color');
    const stackDef = this.registry.get('stack');
    if (stackDef && layerOut && newOuts[0][1].type !== 'mask' && (outDef.type === 'image' || outDef.type === 'color') && (ndef.inputs as InputSchema)[inPort]?.label === 'Size from') {
      const at = { x: Math.round(Math.max(src.x + srcW, src.x + newW) + GAP + 10), y: src.y };
      const lowered = move(g, newId, src.x, src.y + layoutFor(g, src, sdef).height + 40);
      const joined = this.joinGraph(lowered, 'stack', stackDef, { node: newId, port: layerOut[0] }, from, at, 'image');
      return outDef.type === 'image' ? connect(joined.graph, this.registry, from, { node: newId, port: inPort }) : joined.graph;
    }
    const downstream = g.edges.filter((e) => e.from.node === srcId && e.from.port === outPort);
    let next = connect(g, this.registry, from, { node: newId, port: inPort });
    return this.takeOver(next, from, newId, downstream).graph;
  }

  /**
   * The new node `newId` takes over the downstream wires of output `from` (those in `downstream`) when its first output can
   * feed them, keeping their position among a multi input's wires; wires that do not fit stay. The node is then placed between
   * `from`'s node and its former consumers, pushing everything downstream right if there is no room.
   */
  private takeOver(g: GraphDoc, from: Edge['from'], newId: string, downstream: Edge[], place?: { x: number; y: number }): { graph: GraphDoc; rerouted: number } {
    const srcId = from.node;
    const src = g.nodes.find((n) => n.id === srcId)!;
    const nn = g.nodes.find((n) => n.id === newId)!;
    const ndef = defOf(this.registry, nn)!;
    const srcW = layoutFor(g, src, defOf(this.registry, src)).width;
    const newW = layoutFor(g, nn, ndef).width;
    const GAP = 60;
    const move = (gr: GraphDoc, id: string, x: number, y: number): GraphDoc => ({ ...gr, nodes: gr.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)) });
    let next = g;
    const newOut = Object.keys(ndef.outputs)[0];
    const rerouted: Edge[] = [];
    if (newOut) {
      for (const e of downstream) {
        const target = { node: newId, port: newOut };
        if (connectError(disconnect(next, e.id), this.registry, target, e.to)) continue;
        // two outputs joined into one node that fed the same consumer socket: it now gets the new node's output once
        if (next.edges.some((x) => x.from.node === newId && x.from.port === newOut && x.to.node === e.to.node && x.to.port === e.to.port)) {
          next = disconnect(next, e.id);
          rerouted.push(e);
          continue;
        }
        const tdef = defOf(this.registry, next.nodes.find((n) => n.id === e.to.node));
        const multi = !!(tdef?.inputs as Record<string, { multi?: boolean }> | undefined)?.[e.to.port]?.multi;
        const pos = wiresInto(next, e.to.node, e.to.port).findIndex((x) => x.id === e.id);
        next = reconnect(disconnect(next, e.id), this.registry, target, e);
        if (multi && pos >= 0) {
          const group = wiresInto(next, e.to.node, e.to.port);
          next = moveWire(next, group[group.length - 1].id, pos - (group.length - 1));
        }
        rerouted.push(e);
      }
    }
    // place the new node between the source and its former consumers, pushing everything downstream right if needed
    let x = place ? Math.max(place.x, src.x + srcW + GAP) : src.x + srcW + GAP;
    const y = place ? place.y : src.y;
    if (rerouted.length) {
      const consumers = new Set(rerouted.map((e) => e.to.node));
      const minX = Math.min(...[...consumers].map((id) => next.nodes.find((n) => n.id === id)!.x));
      const shift = x + newW + GAP - minX;
      if (shift > 0) {
        const down = new Set<string>();
        const stack = [...consumers];
        while (stack.length) {
          const id = stack.pop()!;
          if (down.has(id) || id === newId || id === srcId) continue;
          down.add(id);
          for (const e of next.edges) if (e.from.node === id) stack.push(e.to.node);
        }
        next = { ...next, nodes: next.nodes.map((n) => (down.has(n.id) ? { ...n, x: n.x + shift } : n)) };
      }
    }
    x = Math.round(x);
    return { graph: move(next, newId, x, Math.round(y)), rerouted: rerouted.length };
  }

  /**
   * "Keep this look": put a Render Scale node (scale = `percent`, Smooth) in front of the viewed Output, or right after the viewed node when
   * that is not an Output, so the export looks like the preview. One undo step; the new node is selected. A Render Scale that already sits
   * there is updated instead of stacking another. Returns the Render Scale node's id (null when nothing could be done; a toast says why).
   */
  keepPreviewLook(percent: number): string | null {
    const type = 'render-scale';
    const pct = Math.min(100, Math.max(5, Math.round(percent * 10) / 10));
    const g0 = this.state.graph;
    const viewed = g0.nodes.find((n) => n.id === this.state.viewedNodeId);
    const vdef = viewed && defOf(this.registry, viewed);
    if (!viewed || !vdef) {
      this.toast('Nothing is being viewed. Click the eye on a node first.', 'info');
      return null;
    }
    if (!this.registry.get(type)) {
      this.toast('The Render Scale node type is not available.', 'error');
      return null;
    }
    const done = (id: string, verb: string) => {
      this.patch({ selection: [id], selectedFrame: null });
      this.toast(`Render Scale ${pct}% ${verb}`, 'ok');
      return id;
    };
    const update = (id: string) => {
      this.setParam(id, 'scale', pct);
      return done(id, 'updated');
    };
    if (viewed.type === type) return update(viewed.id);

    let newId = '';
    if (vdef.category === 'output') {
      const inPort = Object.keys(vdef.inputs).find((k) => (vdef.inputs as Record<string, { type: string }>)[k].type === 'image');
      const wire = inPort ? g0.edges.find((e) => e.to.node === viewed.id && e.to.port === inPort) : undefined;
      if (!wire) {
        this.toast('Connect an image to the Output first.', 'info');
        return null;
      }
      const up = g0.nodes.find((n) => n.id === wire.from.node);
      if (up?.type === type) return update(up.id);
      this.edit((g) => {
        const added = addNode(g, this.registry, type, { x: 0, y: 0 }, { scale: pct, filter: 'smooth' });
        newId = added.node.id;
        const next = connect(added.graph, this.registry, wire.from, { node: newId, port: 'image' });
        return this.takeOver(next, wire.from, newId, [wire]).graph;
      });
    } else {
      const outPort = Object.entries(vdef.outputs as OutputSchema).find(([, o]) => o.type === 'image')?.[0];
      if (!outPort) {
        this.toast('Render Scale works on pictures: view a node that produces an image.', 'info');
        return null;
      }
      this.edit((g) => {
        const added = addNode(g, this.registry, type, { x: 0, y: 0 }, { scale: pct, filter: 'smooth' });
        newId = added.node.id;
        const from = { node: viewed.id, port: outPort };
        const inPort = 'image';
        let next = connect(added.graph, this.registry, from, { node: newId, port: inPort });
        next = this.takeOver(next, from, newId, g.edges.filter((e) => e.from.node === viewed.id && e.from.port === outPort)).graph;
        return next;
      });
    }
    return newId && this.state.graph.nodes.some((n) => n.id === newId) ? done(newId, 'added') : null;
  }

  /**
   * Generic palette wiring: when a node has an unwired palette input and an image feed, add a Palette node
   * (extracted once at the current time, not following) wired into it. Returns null when not applicable.
   */
  private withPalette(g: GraphDoc, nodeId: string, custom: boolean): GraphDoc | null {
    const node = g.nodes.find((n) => n.id === nodeId);
    const def = node && defOf(this.registry, node);
    const palDef = this.registry.get('palette');
    if (!node || !def || !palDef) return null;
    const pp = paletteInputPort(def);
    if (!pp || g.edges.some((e) => e.to.node === nodeId && e.to.port === pp)) return null;
    const ip = firstImagePort(def);
    const feed = ip ? g.edges.find((e) => e.to.node === nodeId && e.to.port === ip) : undefined;
    if (!custom && !feed) return null;
    const t = Math.round(this.io.player.getState().seconds * 100) / 100;
    const params = custom ? { source: 'custom' } : { source: 'extract', frame: t, follow: false };
    const at = { x: node.x - 250, y: node.y + 150 };
    const added = addNode(g, this.registry, 'palette', at, params);
    let next = added.graph;
    const palIn = Object.keys(palDef.inputs).find((k) => (palDef.inputs as Record<string, { type: string }>)[k].type === 'image');
    const palOut = Object.keys(palDef.outputs)[0];
    if (feed && palIn) next = connect(next, this.registry, feed.from, { node: added.node.id, port: palIn });
    next = connect(next, this.registry, { node: added.node.id, port: palOut }, { node: nodeId, port: pp });
    this.lastPaletteId = added.node.id;
    return next;
  }
  private lastPaletteId = '';

  /** "Extract from image" on a node with no palette: one undo step. */
  extractPaletteFor(nodeId: string): void {
    const next = this.withPalette(this.level, nodeId, false);
    if (!next) return this.toast('Connect an image to this node first, then extract a palette from it.', 'info');
    this.commitLevel(next);
    this.patch({ selection: [this.lastPaletteId], selectedFrame: null });
  }
  /** "Create palette…": a custom Palette node wired in, then Palette Studio on it. */
  createPaletteFor(nodeId: string): void {
    const next = this.withPalette(this.level, nodeId, true);
    if (!next) return this.toast('The Palette node type is not available.', 'error');
    this.commitLevel(next);
    this.patch({ selection: [this.lastPaletteId], selectedFrame: null });
    this.studioTarget = { nodeId: this.lastPaletteId, key: 'custom' };
    this.openDialog('palette');
  }

  /**
   * The multi-wire input of `nodeId` that `held` would be appended to when dropped on the node itself: the first multi input whose type accepts it
   * (preferring one that would not make a loop). `error` is why that wire is refused; `label` is the plain-words badge ("add layer").
   */
  multiTarget(held: Edge['from'], nodeId: string): { port: string; label: string; error: string | null } | null {
    const g = this.level;
    const node = g.nodes.find((n) => n.id === nodeId);
    const def = node && this.registry.get(node.type);
    const ft = outputType(g, this.registry, held.node, held.port);
    if (!node || !ft || held.node === nodeId) return null;
    if (isGroupNode(node) && (ft === 'audio' || ft === 'midi') && groupData(node).kind === 'loop') return this.loopSoundTarget(g, held, node, ft);
    if (!def) return null;
    let found: { port: string; label: string; error: string | null } | null = null;
    for (const [port, d] of Object.entries(def.inputs as InputSchema)) {
      if (!d.multi || !canConnect(ft, d.type)) continue;
      const error = connectError(g, this.registry, held, { node: nodeId, port });
      const label = d.addLabel?.replace(/^\+\s*/, '') ?? (d.order === 'top-first' ? 'add layer' : 'add input');
      if (!error) return { port, label, error };
      found ??= { port, label, error };
    }
    return found;
  }

  /** A sound dropped on a Loop Group: its free input of that kind, else (port '') a new input and output joined inside. */
  private loopSoundTarget(g: GraphDoc, held: Edge['from'], node: NodeInstance, type: 'audio' | 'midi'): { port: string; label: string; error: string | null } {
    const free = groupData(node).inputs.find((p) => p.type === type && !g.edges.some((e) => e.to.node === node.id && e.to.port === p.id));
    const trial = free ? { graph: g, input: free.id } : addThroughPorts(g, node.id, type);
    return { port: free?.id ?? '', label: type === 'audio' ? 'loop sound' : 'loop MIDI', error: connectError(trial.graph, this.registry, held, { node: node.id, port: trial.input }) };
  }

  /** Dropped on a node (not on a socket): the held output becomes one more wire of the node's first compatible multi input. One undo step. False when there is none (or a loop). */
  addToNode(held: Edge['from'], nodeId: string): boolean {
    const t = this.multiTarget(held, nodeId);
    if (!t) return false;
    if (t.error) {
      this.toast(t.error, 'error');
      return false;
    }
    if (!t.port) {
      // a Loop Group without a free sound input: the two ports, the wire inside and the wire to it, one undo step
      const type = outputType(this.level, this.registry, held.node, held.port) as 'audio' | 'midi';
      this.editLevel((g) => {
        const added = addThroughPorts(g, nodeId, type);
        return connect(added.graph, this.registry, held, { node: nodeId, port: added.input });
      });
      this.patch({ selection: [nodeId], selectedFrame: null });
      this.toast(`It loops with the group now: wire the group's ${type === 'audio' ? 'Sound output into Audio Output' : 'MIDI output into an instrument'}.`, 'info');
      return true;
    }
    const to = { node: nodeId, port: t.port };
    this.editLevel((g) => this.maskWay(g, connect(g, this.registry, held, to), held, to));
    const v = this.state.viewedNodeId;
    this.patch({ selection: [nodeId], selectedFrame: null, ...(v === held.node ? { viewedNodeId: nodeId } : {}) });
    return true;
  }

  /** Whether two outputs can be joined into a new combining node (Stack Layers / Mixer / SDF Boolean). */
  canJoin(held: Edge['from'], base: Edge['from']): boolean {
    const ta = outputType(this.level, this.registry, held.node, held.port);
    const tb = outputType(this.level, this.registry, base.node, base.port);
    const visual = (t: SocketType | null) => t === 'image' || t === 'mask' || t === 'color';
    return held.node !== base.node && ((visual(ta) && visual(tb)) || (ta === 'audio' && tb === 'audio') || (ta === 'sdf' && tb === 'sdf') || (ta === 'terrain' && tb === 'terrain'));
  }

  /** The graph part of `mergeOutputs`: a new joining node of type `kind`, base first, held second, spliced into the chain. No undo step of its own. */
  private joinGraph(g: GraphDoc, kind: string, def: AnyNodeDef, held: Edge['from'], base: Edge['from'], at: { x: number; y: number }, heldType: SocketType | null): { graph: GraphDoc; id: string } {
    const added = addNode(g, this.registry, kind, at);
    const newId = added.node.id;
    let next = added.graph;
    const ins = def.inputs as Record<string, { type: string; multi?: boolean }>;
    const keys = Object.keys(ins);
    const to = (port: string) => ({ node: newId, port });
    const multi = keys.find((k) => ins[k].multi);
    if (multi) {
      next = connect(next, this.registry, base, to(multi));
      next = connect(next, this.registry, held, to(multi));
    } else {
      // two separate sockets of the dragged type (Combine Terrains: Base, Add): the base goes in the first, the held output in the second
      const [first, second] = keys.filter((k) => ins[k].type === heldType);
      next = connect(next, this.registry, base, to(first));
      if (second) next = connect(next, this.registry, held, to(second));
    }
    // like chain insertion: the Merge is spliced into the chain. Every wire leaving EITHER joined output that the Merge can feed
    // follows the Merge (dropping a fresh node onto a wired one, or the other way round, both mean "insert it there"). Wires that
    // would make a loop stay where they are; a consumer that had both outputs on one socket gets the Merge once.
    // A Color's wires into colour sockets (a tint, a text colour) stay: the Stack is a picture, and those need the colour itself.
    const leaving = (o: Edge['from']) =>
      g.edges.filter((e) => {
        if (e.from.node !== o.node || e.from.port !== o.port) return false;
        if (outputType(g, this.registry, o.node, o.port) !== 'color') return true;
        const t = (defOf(this.registry, g.nodes.find((n) => n.id === e.to.node))?.inputs as Record<string, { type: string }> | undefined)?.[e.to.port]?.type;
        return t === 'image' || t === 'mask';
      });
    const res = this.takeOver(next, base, newId, [...leaving(base), ...leaving(held)], at);
    next = res.graph;
    if (!res.rerouted) next = { ...next, nodes: next.nodes.map((n) => (n.id === newId ? { ...n, x: at.x, y: at.y } : n)) };
    return { graph: next, id: newId };
  }

  /**
   * Two outputs joined: the one you HELD goes on top, the one you dropped ONTO is the base (bottom).
   * Images/masks make a Stack Layers node (base first wire, held second), audio makes a Mixer, SDF shapes make an SDF Boolean (same order; only inside an SDF Scene),
   * terrains make a Combine Terrains (base into Base, held into Add).
   * Always a NEW node, even when the base is itself a Stack / Mixer / Combine (they nest, so each step keeps its own settings). Adding to an existing
   * node is `addToNode`. One undo step. Returns false when the pair is not mergeable.
   */
  mergeOutputs(held: Edge['from'], base: Edge['from']): boolean {
    const g0 = this.level;
    const ta = outputType(g0, this.registry, held.node, held.port);
    const tb = outputType(g0, this.registry, base.node, base.port);
    // a Color joins pictures and masks as a flat full-frame layer (Color into a picture socket already means that)
    const visual = (t: SocketType | null) => t === 'image' || t === 'mask' || t === 'color';
    const kind = visual(ta) && visual(tb) ? 'stack' : ta === 'audio' && tb === 'audio' ? 'mixer' : ta === 'sdf' && tb === 'sdf' ? 'sdf-combine' : ta === 'terrain' && tb === 'terrain' ? 'terrain-combine' : null;
    const def = kind ? this.registry.get(kind) : undefined;
    if (!kind || !def || held.node === base.node) {
      if (kind && !def) this.toast(`The "${kind}" node type is not available.`, 'error');
      return false;
    }
    const nodeA = g0.nodes.find((n) => n.id === held.node)!;
    const nodeB = g0.nodes.find((n) => n.id === base.node)!;
    if (kind === 'sdf-combine') {
      // SDF nodes only exist inside an SDF Scene: refuse to create a stray Combine anywhere else
      const problem = sdfPlacementProblem(this.state.graph, this.state.path, [{ type: kind, params: {} }], this.registry);
      if (problem) {
        this.toast(problem, 'info');
        return false;
      }
    }
    const wA = layoutFor(g0, nodeA, defOf(this.registry, nodeA)).width;
    const at = { x: Math.round(Math.max(nodeA.x, nodeB.x) + wA + 70), y: Math.round((nodeA.y + nodeB.y) / 2) };
    let newId = '';
    const viewed = this.state.viewedNodeId;
    let viewMerge = false;
    this.editLevel((g) => {
      const res = this.joinGraph(g, kind, def, held, base, at, ta);
      newId = res.id;
      if (viewed === base.node || viewed === held.node) viewMerge = true;
      return res.graph;
    });
    if (!newId) return false;
    this.patch({ selection: [newId], selectedFrame: null, ...(viewMerge ? { viewedNodeId: newId } : {}) });
    return true;
  }

  /**
   * "Use a Browser Source node instead" on Stream In: the node becomes a Browser Source with the same address, in place. Its Image wires stay where they
   * are (both have an Image output), so whatever the picture fed keeps working. ONE undo step.
   */
  swapUrlForWebPage(id: string): boolean {
    const node = this.level.nodes.find((n) => n.id === id);
    if (!node || node.type !== 'url-in' || !this.registry.get('webpage-in')) return false;
    const url = String(node.params.url ?? '').trim();
    this.commitLevel({ ...this.level, nodes: this.level.nodes.map((n) => (n.id === id ? { ...n, type: 'webpage-in', params: url ? { url } : {} } : n)) });
    this.toast('Now a Browser Source node. It works in the desktop app.', 'info');
    return true;
  }

  /** "Type" dropdown / "Convert to…": turn a node into another member of its family in place. One undo step. */
  convertNodeType(id: string, newType: string): boolean {
    const res = convertNode(this.level, this.registry, id, newType);
    if (res.error) {
      this.toast(res.error, 'error');
      return false;
    }
    if (res.graph === this.level) return true;
    this.commitLevel(res.graph);
    const lost = describeDropped(res.dropped);
    if (lost) this.toast(`Converted to ${this.registry.get(newType)?.title ?? newType}: ${lost}.`, 'info');
    return true;
  }

  /**
   * "Convert to SDF Scene" on an SDF 3D node: it becomes an SDF Scene with one shape per slot (same picture), in place, as ONE undo step.
   * With `copy` the SDF 3D node stays and the scene is added beside it. What could not be carried over is listed in a dialog.
   */
  convertToSdfScene(id: string, copy = false): string | null {
    const res = applySdfConversion(this.level, this.registry, id, copy);
    if ('error' in res) {
      this.toast(res.error, 'error');
      return null;
    }
    this.commitLevel(res.graph);
    this.patch({ selection: [res.id], selectedFrame: null });
    if (res.notes.length) void this.ask({ title: 'Converted to an SDF Scene', text: `${SDF_CONVERT_HINT} Some things could not be carried over exactly:`, items: res.notes, ok: 'OK', cancel: 'Close' });
    else this.toast(`Converted to an SDF Scene. ${SDF_CONVERT_HINT}`, 'ok');
    return res.id;
  }

  /**
   * "Regions" setups: from the picture node `srcId`, add a detector, Track and Effects On Regions (or Region Overlay), wire them, splice the chain in
   * ahead of whatever the picture node fed, select the main node and view it. ONE undo step. Returns the main node's id (null when not possible).
   */
  addRegionsSetup(srcId: string, kind: RegionsSetupId): string | null {
    const res = buildRegionsSetup(this.level, this.registry, srcId, kind);
    if (!res) return null;
    const graph = this.takeOver(res.graph, res.from, res.main, res.downstream, res.place).graph;
    this.commitLevel(graph);
    this.patch({ selection: [res.main], selectedFrame: null });
    this.setViewed(this.fullId(res.main));
    return res.main;
  }

  /**
   * Droste "Wobble the edges with a sound": add an Oscilloscope beside the node and wire its Wave into Edge wobble, ONE undo step.
   * Nothing is wired into the Oscilloscope's sound: its own summary says it needs one. Returns the Oscilloscope's id (null when not possible).
   */
  addEdgeWobbleSetup(drosteId: string): string | null {
    const node = this.level.nodes.find((n) => n.id === drosteId);
    const def = this.registry.get('oscilloscope');
    if (!node || node.type !== 'droste' || !def || !this.registry.get('droste')?.inputs.edge) return null;
    if (this.level.edges.some((e) => e.to.node === drosteId && e.to.port === 'edge')) return null;
    const outPort = def.outputs.wave ? 'wave' : (Object.entries(def.outputs).find(([, o]) => (o as { type: string }).type === 'image')?.[0] ?? 'image');
    let id = '';
    this.editLevel((g) => {
      const added = addNode(g, this.registry, 'oscilloscope', { x: node.x - 300, y: node.y + 260 });
      id = added.node.id;
      return connect(added.graph, this.registry, { node: id, port: outPort }, { node: drosteId, port: 'edge' });
    });
    this.patch({ selection: [id], selectedFrame: null });
    this.toast('Added an Oscilloscope and wired its Wave into Edge wobble. Wire a sound into the Oscilloscope to make the edges move.', 'ok');
    return id;
  }

  /**
   * "Pick layer" on the viewer line of a picture that carries layers: a Pick Layer below the viewed node, wired from its picture output,
   * selected, ONE undo step. Returns the new node's id (null when the viewed node is not on this level or has no picture output).
   */
  addPickLayerForView(layer: LayerName): string | null {
    const id = this.state.viewedNodeId;
    const node = id ? this.level.nodes.find((n) => n.id === id) : undefined;
    const port = node ? imageOutOf(this.registry.get(node.type)) : null;
    if (!node || !port) return null;
    let made = '';
    this.editLevel((g) => {
      const r = addPickLayer(g, this.registry, node.id, port, layer);
      made = r.pickId;
      return r.graph;
    });
    this.patch({ selection: [made], selectedFrame: null });
    return made;
  }

  /** Is the node wired into this Output's Image a Corner Pin already? */
  hasCornerPinBefore(outId: string): boolean {
    const e = this.level.edges.find((x) => x.to.node === outId && x.to.port === 'image');
    return !!e && this.level.nodes.find((n) => n.id === e.from.node)?.type === 'corner-pin';
  }

  /**
   * Output "Add Corner Pin": a Corner Pin on the wire going into the Output's Image (or wired to it when nothing is), selected and viewed so its
   * handles show, ONE undo step. Returns the Corner Pin's id (null when not possible or one is already there).
   */
  addCornerPinBeforeOutput(outId: string): string | null {
    return this.addBeforeOutput(outId, 'corner-pin', 'Corner Pin', 'Drag its four corners on the picture.');
  }

  /** True when the picture wired into the Output's Image comes from a node of this type. */
  hasNodeBefore(outId: string, type: string): boolean {
    const e = this.level.edges.find((x) => x.to.node === outId && x.to.port === 'image');
    return !!e && this.level.nodes.find((n) => n.id === e.from.node)?.type === type;
  }

  /** Output "Add Projection Map": the same one-step setup as Corner Pin, with a Projection Map. */
  addProjectionMapBeforeOutput(outId: string): string | null {
    return this.addBeforeOutput(outId, 'projection-map', 'Projection Map', 'Tap + Surface, then drag the corners onto each real surface.');
  }

  /** A node of `type` (one picture in, one out) on the wire going into the Output's Image (or wired to it when nothing is), selected and viewed, ONE undo step. */
  addBeforeOutput(outId: string, type: string, title: string, next: string): string | null {
    const out = this.level.nodes.find((n) => n.id === outId);
    if (!out || out.type !== 'image-out' || !this.registry.get(type) || this.hasNodeBefore(outId, type)) return null;
    const old = this.level.edges.find((e) => e.to.node === outId && e.to.port === 'image');
    let id = '';
    this.editLevel((g) => {
      const added = addNode(g, this.registry, type, { x: out.x - 260, y: out.y });
      id = added.node.id;
      if (!old) return connect(added.graph, this.registry, { node: id, port: 'image' }, { node: outId, port: 'image' });
      const moved = this.insertInto(added.graph, id, old.id);
      return moved === added.graph ? g : moved;
    });
    if (!id || !this.level.nodes.some((n) => n.id === id)) return null;
    this.patch({ selection: [id], selectedFrame: null });
    this.setViewed(this.fullId(id));
    this.toast(old ? `Added a ${title} before the Output. ${next}` : `Added a ${title} wired to the Output. Wire a picture into it. ${next}`, 'ok');
    return id;
  }

  /**
   * Is the Output's picture already a projector chain (Edge Blend or Corner Pin fed by a Crop, or a Crop itself)? Then "Projectors side by side"
   * is not offered again.
   */
  hasProjectorChainBefore(outId: string): boolean {
    const from = (id: string, port = 'image') => {
      const e = this.level.edges.find((x) => x.to.node === id && x.to.port === port);
      return e ? this.level.nodes.find((n) => n.id === e.from.node) : undefined;
    };
    const first = from(outId);
    if (!first) return false;
    let n: NodeInstance | undefined = first;
    for (let i = 0; i < 2 && n && (n.type === 'corner-pin' || n.type === 'edge-blend'); i++) n = from(n.id);
    return !!n && n.type === 'crop' && (first.type === 'corner-pin' || first.type === 'edge-blend');
  }

  /** Can "Projectors side by side" run on this Output: it has a picture wired into Image and is not already set up. */
  canSetUpProjectors(outId: string): boolean {
    const out = this.level.nodes.find((n) => n.id === outId);
    if (!out || out.type !== 'image-out') return false;
    if (!this.level.edges.some((e) => e.to.node === outId && e.to.port === 'image')) return false;
    return !this.hasProjectorChainBefore(outId) && ['crop', 'edge-blend', 'corner-pin'].every((t) => !!this.registry.get(t));
  }

  /**
   * Output "Projectors side by side": for 2 to 4 projectors in a row showing one wide picture, make Crop -> Edge Blend -> Corner Pin -> Output
   * for each (real nodes and wires), ONE undo step. The Output itself becomes Projector 1; the others are new Outputs. Each Output is framed
   * to its slice's pixel size (a Custom size, Image fit Stretch) and gets a Display row. Returns the Output ids, left to right (null when not possible).
   */
  setUpProjectorsSideBySide(outId: string, count: number, overlapPct: number): string[] | null {
    const out = this.level.nodes.find((n) => n.id === outId);
    if (!out || !this.canSetUpProjectors(outId)) return null;
    const old = this.level.edges.find((e) => e.to.node === outId && e.to.port === 'image')!;
    const slices = projectorSlices(count, overlapPct);
    const pct = Math.min(40, Math.max(0, overlapPct));
    const canvas = this.level.project;
    const outs: string[] = [];
    const rowH = 330;
    // Rows go right of the picture source, one per projector, starting level with the Output and stepping down; a row never lands on a node.
    const src = this.level.nodes.find((n) => n.id === old.from.node);
    const x0 = Math.max(src ? src.x + 360 : 0, 0);
    const taken = (x: number, y: number) => this.level.nodes.some((n) => n.id !== outId && Math.abs(n.x - x) < 300 && Math.abs(n.y - y) < 200);
    let y0 = out.y;
    while (slices.some((_, i) => [0, 1, 2, 3].some((c) => taken(x0 + c * 300, y0 + i * rowH))) && y0 < out.y + 6000) y0 += rowH;
    this.editLevel((g0) => {
      let g = g0;
      slices.forEach((sl, i) => {
        const y = y0 + i * rowH;
        const crop = addNode(g, this.registry, 'crop', { x: x0, y }, { mode: 'rect', position: [sl.x, 0], size: [sl.w, 1] });
        const blend = addNode(crop.graph, this.registry, 'edge-blend', { x: x0 + 280, y }, { left: i > 0 ? pct : 0, right: i < slices.length - 1 ? pct : 0, top: 0, bottom: 0 });
        const pin = addNode(blend.graph, this.registry, 'corner-pin', { x: x0 + 560, y });
        g = pin.graph;
        let target = outId;
        const frameParams = { frame: 'custom', frameWidth: Math.max(1, Math.round(sl.w * canvas.width)), frameHeight: canvas.height, conform: 'stretch' };
        if (i === 0) {
          g = { ...g, nodes: g.nodes.map((n) => (n.id === outId ? { ...n, x: x0 + 840, y, label: 'Projector 1', params: { ...n.params, ...frameParams, sendTo: withLiveRow(n.params, 'display') } } : n)) };
        } else {
          const o = addNode(g, this.registry, 'image-out', { x: x0 + 840, y }, { ...frameParams, sendTo: withLiveRow({}, 'display') });
          target = o.node.id;
          g = { ...o.graph, nodes: o.graph.nodes.map((n) => (n.id === target ? { ...n, label: `Projector ${i + 1}` } : n)) };
        }
        outs.push(target);
        g = connect(g, this.registry, old.from, { node: crop.node.id, port: 'image' });
        g = connect(g, this.registry, { node: crop.node.id, port: 'image' }, { node: blend.node.id, port: 'image' });
        g = connect(g, this.registry, { node: blend.node.id, port: 'image' }, { node: pin.node.id, port: 'image' });
        g = connect(g, this.registry, { node: pin.node.id, port: 'image' }, { node: target, port: 'image' });
      });
      return g;
    });
    if (outs.some((id) => !this.level.nodes.some((n) => n.id === id))) return null;
    this.patch({ selection: [outs[0]], selectedFrame: null });
    this.toast(`Made ${count} projector outputs. Start their displays in the Outputs panel, then drag each Corner Pin's corners.`, 'ok');
    return outs;
  }

  /**
   * Projection Map: choose the surface being edited. Written WITHOUT an undo step (it is where you look, not work you did); it is a setting
   * of the node so the list, the picture and the Highlight agree.
   */
  selectSurface(nodeId: string, surfaceId: string): void {
    const path = this.fullId(nodeId);
    const here = nodeAtPath(this.state.graph, path);
    if (!here || here.type !== 'projection-map' || (here.params.selected ?? '') === surfaceId) return;
    this.quietEdit((g) => updateNodeAtPath(g, path, (n) => (n.type === 'projection-map' ? { ...n, params: { ...n.params, selected: surfaceId } } : n)));
  }

  /** Projector Camera: which point is selected (a setting of the node, where you look: no undo step). */
  selectProjectorPoint(nodeId: string, pointId: string): void {
    this.quietNodeParam(nodeId, 'projector-camera', 'selected', pointId);
  }

  /** Projector Camera: Pick or Aim (a setting of the node, where you look: no undo step). */
  setProjectorView(nodeId: string, view: 'pick' | 'aim'): void {
    this.quietNodeParam(nodeId, 'projector-camera', 'view', view);
  }

  private quietNodeParam(nodeId: string, type: string, key: string, value: unknown): void {
    const path = this.fullId(nodeId);
    const here = nodeAtPath(this.state.graph, path);
    if (!here || here.type !== type || here.params[key] === value) return;
    this.quietEdit((g) => updateNodeAtPath(g, path, (n) => (n.type === type ? { ...n, params: { ...n.params, [key]: value } } : n)));
  }

  /**
   * Mesh Warp "Continue in 3D": swaps the 2D Mesh Warp for a Mesh Warp 3D at the same place with the same Columns / Rows / Curve / Proportional
   * Edit settings and a cage made from the 2D mesh (a sheet, z = 0). The Image wire and every outgoing wire move onto the new node, the 2D node is
   * removed, the new node is selected and viewed. ONE undo step. A keyed Mesh Warp brings its Mesh Keyframes node along: the keys become 3D cages (z = 0) wired into Cage, same undo step; if that node feeds anything else too the swap is refused with a message.
   * Returns the new node's id (null when not possible).
   */
  continueMeshWarpIn3d(nodeId: string): string | null {
    const node = this.level.nodes.find((n) => n.id === nodeId);
    if (!node || node.type !== 'mesh-warp' || !this.registry.get('mesh-warp-3d')) return null;
    // a keyed Mesh Warp: its Mesh Keyframes node comes along (keys as 3D cages, z = 0) when it feeds only this Mesh Warp
    const keyEdge = this.level.edges.find((e) => e.to.node === nodeId && e.to.port === 'points');
    const keyNode = findMeshKeying(this.level, nodeId);
    if (keyEdge && (!keyNode || this.level.edges.some((e) => e.from.node === keyNode.id && e.id !== keyEdge.id))) {
      this.toast('This Mesh Warp is keyframed by something that feeds other nodes too, so it stays as it is.', 'info');
      return null;
    }
    const cols = Math.max(2, Math.min(12, Math.round(Number(node.params.cols) || 4)));
    const rows = Math.max(2, Math.min(12, Math.round(Number(node.params.rows) || 4)));
    const size = this.io.player.getState().imageSize;
    const aspect = size ? size.height / Math.max(1, size.width) : 9 / 16;
    const cage = cageFromMesh(meshFor(node.params.mesh, cols, rows), aspect);
    const radius = Math.min(6, Math.max(0.1, (Number(node.params.softRadius) || 0.6) * PICTURE_WIDTH));
    let id = '';
    this.editLevel((g0) => {
      const added = addNode(g0, this.registry, 'mesh-warp-3d', { x: node.x, y: node.y }, {
        cols, rows, smooth: node.params.smooth === 'linear' ? 'linear' : 'smooth', soft: node.params.soft === true, softShape: node.params.softShape ?? 'smooth', softRadius: Number(radius.toFixed(3)),
        guides: node.params.guides === true, cage: cageToParam(cage),
      });
      id = added.node.id;
      let g = added.graph;
      const into = g0.edges.filter((e) => e.to.node === nodeId && e.to.port === 'image');
      const out = g0.edges.filter((e) => e.from.node === nodeId);
      g = removeNodes(g, this.registry, [nodeId], false);
      if (keyNode) {
        const keys = validMeshKeys(keyNode.params.keys, cols, rows).map((k) => ({ t: k.t, cage: cageFromMesh(k.mesh, aspect) }));
        g = { ...g, nodes: g.nodes.map((n) => (n.id === keyNode.id ? { ...n, params: { ...n.params, cols, rows, layers: 1, keys: cageKeysToJson(keys) } } : n)) };
        g = connect(g, this.registry, { node: keyNode.id, port: 'points' }, { node: id, port: 'points' });
      }
      for (const e of into) g = connect(g, this.registry, e.from, { node: id, port: 'image' });
      for (const e of out) g = reconnect(g, this.registry, { node: id, port: 'image' }, e, 'image');
      return { ...g, nodes: g.nodes.map((n) => (n.id === id ? { ...n, label: node.label } : n)) };
    });
    if (!id || !this.level.nodes.some((n) => n.id === id)) return null;
    this.patch({ selection: [id], selectedFrame: null });
    this.setViewed(this.fullId(id));
    this.toast('Swapped in a Mesh Warp 3D with the same points. Drag a point, or turn on Orbit view to pull it in depth.', 'ok');
    return id;
  }

  /** Is a Projector Camera already wired into this 3D Scene's Camera? */
  hasProjectorCameraFor(sceneId: string): boolean {
    const e = this.level.edges.find((x) => x.to.node === sceneId && x.to.port === 'camera');
    return !!e && this.level.nodes.find((n) => n.id === e.from.node)?.type === 'projector-camera';
  }

  /**
   * 3D Scene "Calibrate Projector": a Projector Camera left of the scene with the scene's first wired 3D model wired into it, its Camera
   * wired into the scene's Camera (replacing a camera that was there; Undo brings it back), and its Guides laid over the scene's picture by a
   * Stack Layers (the scene is the ground, Guides on top) that takes over every wire the scene's picture went out on. The Projector Camera is
   * selected and the Stack's picture is viewed. ONE undo step. Returns the Projector Camera's id (null when not possible or already set up).
   */
  calibrateProjector(sceneId: string): string | null {
    const scene = this.level.nodes.find((n) => n.id === sceneId);
    if (!scene || scene.type !== 'scene-3d' || !this.registry.get('projector-camera') || !this.registry.get('stack') || this.hasProjectorCameraFor(sceneId)) return null;
    const model = this.level.edges.find((e) => e.to.node === sceneId && e.to.port === 'models');
    const goes = this.level.edges.filter((e) => e.from.node === sceneId && e.from.port === 'image');
    let projector = '';
    let stack = '';
    this.editLevel((g0) => {
      const pc = addNode(g0, this.registry, 'projector-camera', { x: scene.x - 380, y: scene.y + 320 });
      projector = pc.node.id;
      let g = pc.graph;
      if (model) g = connect(g, this.registry, model.from, { node: projector, port: 'model' });
      g = connect(g, this.registry, { node: projector, port: 'camera' }, { node: sceneId, port: 'camera' });
      const st = addNode(g, this.registry, 'stack', { x: scene.x + 340, y: scene.y });
      stack = st.node.id;
      g = st.graph;
      for (const e of goes) g = disconnect(g, e.id);
      g = connect(g, this.registry, { node: sceneId, port: 'image' }, { node: stack, port: 'images' });
      g = connect(g, this.registry, { node: projector, port: 'image' }, { node: stack, port: 'images' });
      for (const e of goes) g = reconnect(g, this.registry, { node: stack, port: 'image' }, e, 'image');
      return g;
    });
    if (!projector || !this.level.nodes.some((n) => n.id === projector)) return null;
    this.patch({ selection: [projector], selectedFrame: null });
    this.setViewed(this.fullId(stack));
    this.toast(model ? 'Added a Projector Camera. Tap a corner of the model in the picture to start.' : 'Added a Projector Camera. Wire the scene\'s 3D model into it.', 'ok');
    return projector;
  }

  /**
   * Text "Animate letters": add a Write On, Letter Offset or Letter Colors beside the Text and wire it into its Letter effects input, ONE undo step.
   * When effects are already wired in, the new one is added at the END of the chain (the old last effect is wired into the new one, the new
   * one into the Text). Returns the new node's id (null when not possible).
   */
  addLetterEffect(textId: string, type: 'write-on' | 'letter-offset' | 'letter-colors'): string | null {
    const node = this.level.nodes.find((n) => n.id === textId);
    if (!node || node.type !== 'text' || !this.registry.get(type)?.inputs.letters || !this.registry.get('text')?.inputs.letters) return null;
    const old = this.level.edges.find((e) => e.to.node === textId && e.to.port === 'letters');
    let id = '';
    this.editLevel((g) => {
      const depth = old ? 1 : 0;
      const added = addNode(g, this.registry, type, { x: node.x - 320, y: node.y + 380 + depth * 40 });
      id = added.node.id;
      let next = added.graph;
      if (old) next = connect(next, this.registry, old.from, { node: id, port: 'letters' });
      return connect(next, this.registry, { node: id, port: 'letters' }, { node: textId, port: 'letters' });
    });
    this.patch({ selection: [id], selectedFrame: null });
    this.toast(`Added ${this.registry.get(type)!.title} and wired it into the Text. Press play to see the letters move.`, 'ok');
    return id;
  }

  /**
   * Body Pose "Move a 3D character with this": add a 3D Character beside the node, wire Body pose into its Pose socket and view it, as ONE
   * undo step. Returns the character's id (null when the character node is not available).
   */
  addBodyCharacterSetup(bodyId: string): string | null {
    const node = this.level.nodes.find((n) => n.id === bodyId);
    const def = this.registry.get('character-3d');
    if (!node || node.type !== 'body-pose' || !def?.inputs.pose) return null;
    let id = '';
    this.editLevel((g) => {
      const added = addNode(g, this.registry, 'character-3d', { x: node.x + 340, y: node.y });
      id = added.node.id;
      return connect(added.graph, this.registry, { node: bodyId, port: 'body' }, { node: id, port: 'pose' });
    });
    this.patch({ selection: [id], selectedFrame: null });
    this.setViewed(this.fullId(id));
    this.toast('Added a 3D Character and wired Body pose into its Pose socket. Press play and move.', 'ok');
    return id;
  }

  /**
   * Animal Pose "Make a 3D animal": add a 3D Animal beside the node, wire Animal pose into its Animal pose socket and view it, as ONE
   * undo step. Returns the animal's id (null when the 3D Animal node is not available).
   */
  addAnimalSetup(poseId: string): string | null {
    const node = this.level.nodes.find((n) => n.id === poseId);
    const def = this.registry.get('animal-3d');
    if (!node || node.type !== 'animal-pose' || !def?.inputs.animal) return null;
    let id = '';
    this.editLevel((g) => {
      const added = addNode(g, this.registry, 'animal-3d', { x: node.x + 340, y: node.y });
      id = added.node.id;
      return connect(added.graph, this.registry, { node: poseId, port: 'animal' }, { node: id, port: 'animal' });
    });
    this.patch({ selection: [id], selectedFrame: null });
    this.setViewed(this.fullId(id));
    this.toast('Added a 3D Animal and wired Animal pose into it. Press play: the 3D animal copies the real one.', 'ok');
    return id;
  }

  /**
   * Face Capture "Move a 3D character's face with this", ONE undo step. When a 3D Character is already wired from a Body Pose that looks at
   * the same picture, Face Capture is wired into that character's Face socket (so one character gets body and face). Otherwise a 3D
   * Character is added beside the node and wired. Returns the character's id (null when the character node has no Face socket).
   */
  addFaceCharacterSetup(faceId: string): string | null {
    const node = this.level.nodes.find((n) => n.id === faceId);
    const def = this.registry.get('character-3d');
    if (!node || node.type !== 'face-capture' || !def?.inputs.face) return null;
    const edges = this.level.edges;
    const src = edges.find((e) => e.to.node === faceId && e.to.port === 'image')?.from;
    let id = '';
    if (src) {
      for (const e of edges) {
        if (e.to.port !== 'pose' || this.level.nodes.find((n) => n.id === e.to.node)?.type !== 'character-3d') continue;
        const body = this.level.nodes.find((n) => n.id === e.from.node);
        if (body?.type !== 'body-pose') continue;
        const same = edges.some((x) => x.to.node === body.id && x.to.port === 'image' && x.from.node === src.node && x.from.port === src.port);
        const taken = edges.some((x) => x.to.node === e.to.node && x.to.port === 'face');
        if (same && !taken) {
          id = e.to.node;
          break;
        }
      }
    }
    const reuse = !!id;
    this.editLevel((g) => {
      if (!reuse) {
        const added = addNode(g, this.registry, 'character-3d', { x: node.x + 340, y: node.y });
        id = added.node.id;
        g = added.graph;
      }
      return connect(g, this.registry, { node: faceId, port: 'face' }, { node: id, port: 'face' });
    });
    this.patch({ selection: [id], selectedFrame: null });
    this.setViewed(this.fullId(id));
    this.toast(reuse ? 'Wired Face into the Face socket of the 3D Character that copies your body. Press play and move.' : 'Added a 3D Character and wired Face into its Face socket. Press play and make faces.', 'ok');
    return id;
  }

  /**
   * A "How to use" fix: add the node / wire the picture that fills an empty input of `nodeId`, as ONE undo step. The 'menu' kind opens the
   * Add menu with only the nodes that can fill the input (near `at`, in screen coordinates). Returns true when something was done.
   */
  fixInput(nodeId: string, input: string, fix: GuideFix, at?: { clientX: number; clientY: number }): boolean {
    if (fix.kind === 'menu') {
      const n = this.level.nodes.find((x) => x.id === nodeId);
      const type = n && defOf(this.registry, n)?.inputs[input]?.type;
      if (!n || !type) return false;
      this.openAddMenu({ clientX: at?.clientX ?? 200, clientY: at?.clientY ?? 200, world: { x: n.x - 300, y: n.y }, link: { side: 'in', node: nodeId, port: input, type } });
      return true;
    }
    const res = applyGuideFix(this.level, this.registry, nodeId, input, fix);
    if (!res) {
      this.toast('That could not be wired automatically. Drag a wire into the socket instead.', 'info');
      return false;
    }
    this.commitLevel(res.graph);
    return true;
  }

  /** Physics node: wire body `index` to a 3D node (Position -> Move XYZ, Rotation -> Rotate XYZ) as ONE undo step. */
  driveWithBody(physId: string, index: number, targetId: string): void {
    try {
      this.editLevel((g) => driveWires(g, this.registry, physId, index, targetId));
      this.toast('Wired. The node now follows the body: press play.', 'ok');
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not wire that.', 'error');
    }
  }

  /**
   * Physics for one object, ONE undo step: 'falls' / 'fixed' (stays put) finds or creates the Physics node of this level, adds a body shaped
   * like the object that starts where it is and wires it with one Motion wire; 'off' removes the body and the wire.
   * Returns the Physics node's id (null for 'off' or on an error).
   */
  setObjectPhysics(objId: string, mode: 'off' | 'falls' | 'fixed'): string | null {
    let physId: string | null = null;
    try {
      this.editLevel((g) => {
        if (mode === 'off') return removeBodyOf(g, objId);
        const r = makePhysical(g, this.registry, objId, mode);
        physId = r.physId;
        return r.graph;
      }, undefined);
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set up physics.', 'error');
    }
    return physId;
  }

  /**
   * "Things in the water" / "Drop into water", ONE undo step: with a water id the object falls under Physics, the Water is wired into that
   * Physics node, the object is lifted above the surface and layered over the water; with null it leaves physics (and the water).
   */
  setObjectWater(objIds: string | readonly string[], waterId: string | null): void {
    const ids = typeof objIds === 'string' ? [objIds] : objIds;
    try {
      this.editLevel((g) => {
        let next = g;
        for (const id of ids) next = waterId ? dropIntoWater(next, this.registry, id, waterId) : takeOutOfWater(next, this.registry, id);
        return next;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not drop that into the water.', 'error');
    }
  }

  /**
   * "Put in liquid" on a 3D object, ONE undo step: 'floats' / 'sinks' make a floating thing in a Liquid 3D and wire its Motion into the object,
   * 'around' wires the object's 3D Model into the liquid's Things in the liquid, 'off' takes it out. `liquidId` picks which Liquid 3D (none: the only
   * one, or a new one is added). Returns the Liquid 3D's id (null for 'off' or on an error).
   */
  setObjectLiquid(objId: string, mode: 'off' | LiquidMode, liquidId: string | null = null): string | null {
    let id: string | null = null;
    let notes: string[] = [];
    try {
      this.editLevel((g) => {
        if (mode === 'off') return takeOutOfLiquid(g, objId);
        const r = putInLiquid(g, this.registry, objId, mode, liquidId);
        id = r.liquidId;
        notes = r.notes;
        return r.graph;
      });
      if (notes.length) this.toast(notes.join(' '), 'ok');
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not put that in the liquid.', 'error');
    }
    return id;
  }

  /**
   * "Rain on it" on a 3D Object, 3D Modeler or 3D Scene, ONE undo step: the models are measured, then a rain Liquid 3D is added and wired
   * to them and their 3D Scene (see engine/lib/liquid-setup `rainOn`). Returns the Liquid 3D's id (null on an error, which is a toast).
   */
  async rainOnIt(id: string): Promise<string | null> {
    const models: (ModelValue | null)[] = [];
    for (const s of rainTargets(this.level, id).sources) {
      try {
        const seconds = this.io.player.getState().seconds;
        models.push((await this.io.evaluate(this.state.graph, this.fullId(s.node), { port: s.port, seconds, item: this.state.item, proxy: 1 })) as ModelValue | null);
      } catch {
        /* a model that cannot be measured is guessed */
      }
    }
    let liquidId: string | null = null;
    let notes: string[] = [];
    try {
      this.editLevel((g) => {
        const r = rainOn(g, this.registry, id, boundsOfModels(models));
        liquidId = r.liquidId;
        notes = r.notes;
        return r.graph;
      });
      if (notes.length) this.toast(notes.join(' '), 'ok');
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not make it rain.', 'error');
    }
    return liquidId;
  }

  /** "Put in water" on one 3D Object, ONE undo step: adds a Water Surface when the level has none, then wires it exactly like the tick list. */
  putObjectInWater(objId: string): boolean {
    try {
      this.editLevel((g) => putInWater(g, this.registry, objId));
      return true;
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not put that in water.', 'error');
      return false;
    }
  }

  /** "Not in water" on an object that stays under Physics: the Water wire of its Physics node is cut, ONE undo step. */
  cutObjectWater(objId: string): void {
    this.editLevel((g) => cutWater(g, objId));
  }

  /**
   * "Show in AR" on one or several 3D objects, ONE undo step: a World AR Camera when the level has none (or the one named), the objects
   * wired to it with real Camera wires, their Ground shadow on, and the first object is the one the viewer shows (what the AR view puts
   * in the room). Returns the camera's id.
   */
  showInAr(objIds: string | readonly string[], camId?: string | null): string | null {
    const ids = typeof objIds === 'string' ? [objIds] : objIds;
    let arId: string | null = null;
    try {
      this.editLevel((g) => {
        const r = showInAr(g, this.registry, ids, camId);
        arId = r.arId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set up AR.', 'error');
      return null;
    }
    this.setViewed(this.fullId(ids[0]));
    return arId;
  }

  /**
   * "Draw on oscilloscope" on a 3D Object, Shape or Text: an Outlines to Audio node wired from its picture, an Oscilloscope and an Audio Out
   * wired from that sound (real wires, placed to the right), ONE undo step. Selects the new node and shows the oscilloscope in the viewer.
   * Returns the Outlines to Audio node's id.
   */
  drawOnScope(objId: string): string | null {
    let out: { outlinesId: string; scopeId: string | null } | null = null;
    try {
      this.editLevel((g) => {
        const r = drawOnScope(g, this.registry, objId);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { outlinesId: string; scopeId: string | null } | null;
    if (!r) return null;
    this.select([r.outlinesId]);
    if (r.scopeId) this.setViewed(this.fullId(r.scopeId));
    return r.outlinesId;
  }

  /**
   * "Turn into sand / liquid / snow / jelly" on a 3D Object, ONE undo step: To Points (Fill the inside), Set Material, Material Solver and
   * Draw Points, wired, and what took the object's picture takes the Draw Points picture. Pressed again it only changes the material.
   * The Draw Points is viewed. Returns its id (null on an error, which is a toast).
   */
  turnObjectInto(objId: string, what: TurnInto): string | null {
    let out: { drawId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = turnInto(g, this.registry, objId, what);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { drawId: string; created: boolean } | null;
    if (!r) return null;
    if (r.created) this.setViewed(this.fullId(r.drawId));
    return r.drawId;
  }

  /**
   * "Soft model" on a 3D Object, 3D Modeler or Sculpt 3D, ONE undo step: a Jelly 3D that takes over the object's 3D Model wires (or its
   * picture). Pressed again it selects the Jelly already there. Returns its id (null on an error, which is a toast).
   */
  softModel(objId: string): string | null {
    let out: { jellyId: string; created: boolean; shown: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = softModel(g, this.registry, objId);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { jellyId: string; created: boolean; shown: boolean } | null;
    if (!r) return null;
    this.select([r.jellyId]);
    if (r.shown) this.setViewed(this.fullId(r.jellyId));
    return r.jellyId;
  }

  /**
   * "Freeze into 3D" on a Person Mask, Camera Tracker or World AR Camera: a Freeze into Points (with the Person Mask and AI Depth it needs),
   * all wired, ONE undo step, first moment at the playhead. Shows the Freeze node in the viewer. Returns its id (null on an error, which is a toast).
   */
  freezeIntoSpace(nodeId: string): string | null {
    let out: { freezeId: string; created: boolean } | null = null;
    try {
      const seconds = this.io.player.getState().seconds;
      this.editLevel((g) => {
        const r = freezeIntoSpace(g, this.registry, nodeId, seconds);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { freezeId: string; created: boolean } | null;
    if (!r) return null;
    this.select([r.freezeId]);
    this.setViewed(this.fullId(r.freezeId));
    this.toast(r.created ? 'Added Freeze into Points, wired for you. The first freeze is made at the playhead: scrub on and press Freeze now for more.' : 'This is already set up: showing it.', 'ok');
    return r.freezeId;
  }

  /**
   * The one-step setups of Object Detection ("Give each thing its own look", "Name tags on things", "Freeze one object into 3D"): real wires, ONE undo step
   * each, pressing again adds nothing. Shows the last node made in the viewer. Returns its id (null on an error, which is a toast).
   */
  setUpFindObjects(nodeId: string, what: 'looks' | 'names' | 'freeze', name = 'person'): string | null {
    let out: FindObjectsSetup | null = null;
    try {
      const seconds = this.io.player.getState().seconds;
      this.editLevel((g) => {
        const r = what === 'looks' ? giveEachThingItsOwnLook(g, this.registry, nodeId) : what === 'names' ? nameTagsOnThings(g, this.registry, nodeId) : freezeOneObject(g, this.registry, nodeId, name, seconds);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as FindObjectsSetup | null;
    if (!r) return null;
    this.select([r.showId]);
    this.setViewed(this.fullId(r.showId));
    const done = what === 'looks' ? 'Each thing gets its own look, wired for you. Change the effects on Effects On Regions.' : what === 'names' ? 'Names are drawn on the things, wired for you.' : 'One object is frozen into 3D, wired for you. Change the name on Filter Regions.';
    this.toast(r.created ? done : 'This is already set up: showing it.', 'ok');
    return r.showId;
  }

  /**
   * "Rain in this scene": Live Depth fed by the source, and Rain with Picture and Depth wired, ONE undo step. Shows the Rain node.
   * Returns its id (null on an error, which is a toast).
   */
  rainInScene(picId: string): string | null {
    let out: { rainId: string } | null = null;
    try {
      this.editLevel((g) => {
        const r = rainInScene(g, this.registry, picId);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { rainId: string } | null;
    if (!r) return null;
    this.select([r.rainId]);
    this.setViewed(this.fullId(r.rainId));
    return r.rainId;
  }

  /**
   * "Turn into smoke": Live Depth fed by the source, and Depth Smoke with Picture and Depth wired, ONE undo step. Shows the smoke node.
   * Returns its id (null on an error, which is a toast).
   */
  turnIntoSmoke(picId: string): string | null {
    return this.setUpAndShow((g) => {
      const r = turnIntoSmoke(g, this.registry, picId);
      return { graph: r.graph, show: r.smokeId };
    });
  }

  /** "Turn into fire and smoke": the same with Depth Fire & Smoke. */
  turnIntoFireSmoke(picId: string): string | null {
    return this.setUpAndShow((g) => {
      const r = turnIntoFireSmoke(g, this.registry, picId);
      return { graph: r.graph, show: r.fireId };
    });
  }

  /** "Set it on fire": a Depth Fire & Smoke beside this Depth Smoke, fed by the same wires, ONE undo step. Shows it. */
  setSmokeOnFire(smokeId: string): string | null {
    return this.setUpAndShow((g) => {
      const r = setSmokeOnFire(g, this.registry, smokeId);
      return { graph: r.graph, show: r.fireId };
    });
  }

  /** One setup as one undo step, then select and view its node. Returns the node's id (null on an error, which is a toast). */
  private setUpAndShow(setup: (g: GraphDoc) => { graph: GraphDoc; show: string }): string | null {
    let show: string | null = null;
    try {
      this.editLevel((g) => {
        const r = setup(g);
        show = r.show;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const id = show as string | null;
    if (!id) return null;
    this.select([id]);
    this.setViewed(this.fullId(id));
    return id;
  }

  /**
   * "Form from particles": Particle Reveal after the picture and Keyframes into its Amount, ONE undo step. Shows the Particle Reveal.
   * Returns its id (null on an error, which is a toast).
   */
  formFromParticles(picId: string): string | null {
    let out: { revealId: string } | null = null;
    try {
      this.editLevel((g) => {
        const r = formFromParticles(g, this.registry, picId);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { revealId: string } | null;
    if (!r) return null;
    this.select([r.revealId]);
    this.setViewed(this.fullId(r.revealId));
    return r.revealId;
  }

  /**
   * "Relight this": Live Depth fed by the source, Relight with Image and Depth wired, and a Light wired into it, ONE undo step. Shows the
   * Relight and selects the Light (so it can be moved at once). Returns the Relight's id (null on an error, which is a toast).
   */
  relightThis(picId: string): string | null {
    let out: { relightId: string; lightId: string | null } | null = null;
    try {
      this.editLevel((g) => {
        const r = relightThis(g, this.registry, picId);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { relightId: string; lightId: string | null } | null;
    if (!r) return null;
    this.select([r.lightId ?? r.relightId]);
    this.setViewed(this.fullId(r.relightId));
    return r.relightId;
  }

  /**
   * "Rain onto this picture": To Points (Top edges) > Simulate Points (bumping into the same picture) > Draw Points, plus the dotted portrait
   * and a Stack Layers over it, all wired, ONE undo step. Shows the Stack Layers in the viewer. Returns its id (null on an error, which is a toast).
   */
  rainOnPicture(picId: string): string | null {
    let out: { stackId: string } | null = null;
    try {
      this.editLevel((g) => {
        const r = rainOnPicture(g, this.registry, picId);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { stackId: string } | null;
    if (!r) return null;
    this.select([r.stackId]);
    this.setViewed(this.fullId(r.stackId));
    return r.stackId;
  }

  /** "Turn by scrolling" on a Turning Discs node: a picture list, Page Input and the rest-then-turn curve, wired, ONE undo step. */
  turnByScrolling(nodeId: string): boolean {
    try {
      this.editLevel((g) => turnByScrolling(g, this.registry, nodeId).graph);
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return false;
    }
    this.select([nodeId]);
    this.setViewed(this.fullId(nodeId));
    return true;
  }

  /** "+ Car" under Parts: the part node, wired, holding the changed values it took over, ONE undo step. Returns its id. */
  addPart(targetId: string, type: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = addPart(g, this.registry, targetId, type);
        made = r.nodeId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    return made;
  }

  /** "Split into parts": a part for each kind of changed setting of this node, ONE undo step. */
  splitIntoParts(nodeId: string): boolean {
    try {
      this.editLevel((g) => splitIntoParts(g, this.registry, nodeId));
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return false;
    }
    this.select([nodeId]);
    return true;
  }

  /** "Follow the visitor" on a page world: its Visitor input wired to a Page Input (added if there is none), ONE undo step. */
  followVisitor(nodeId: string): boolean {
    try {
      this.editLevel((g) => followVisitor(g, this.registry, nodeId).graph);
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return false;
    }
    this.select([nodeId]);
    this.setViewed(this.fullId(nodeId));
    return true;
  }

  /** "Make a project list" on a Page: a Project List with its projects, wired to the Page, its world and Page Input, ONE undo step. */
  makeProjectList(pageId: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = makeProjectList(g, this.registry, pageId);
        made = r.nodeId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (made) this.select([made]);
    return made;
  }

  /**
   * "Make a cover kit": a 3000 px still Output, a 1080 px loop Output and a web Page, each wired from this picture, ONE undo step.
   * Selects the still Output and keeps the picture in the viewer. Returns the still Output's id (null on an error, which is a toast).
   */
  makeCoverKit(picId: string): string | null {
    let out: { stillId: string } | null = null;
    try {
      this.editLevel((g) => {
        const r = makeCoverKit(g, this.registry, picId);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { stillId: string } | null;
    if (!r) return null;
    this.select([r.stillId]);
    this.setViewed(this.fullId(picId));
    return r.stillId;
  }

  /**
   * "Flow through this picture": the picture as glowing dots with a never-ending flow of points running down through it and gathering on
   * its bright parts (Gradient Map, To Points, Simulate Points with Slow down on picture, Draw Points, a Stack Layers over black), all wired,
   * ONE undo step. Shows the Stack Layers in the viewer. Returns its id (null on an error, which is a toast).
   */
  flowThroughPicture(picId: string): string | null {
    let out: { stackId: string } | null = null;
    try {
      this.editLevel((g) => {
        const r = flowThroughPicture(g, this.registry, picId);
        out = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    const r = out as { stackId: string } | null;
    if (!r) return null;
    this.select([r.stackId]);
    this.setViewed(this.fullId(r.stackId));
    return r.stackId;
  }

  /**
   * "Cut with another shape" on a Shape or a 3D Object, ONE undo step: a second shape and a Combine Shapes (or 3D Boolean) node, wired, and
   * what the first fed now comes from the combined node. The new shape is selected so it can be moved straight away; the viewer shows the cut.
   * Returns the new shape's id (null on an error, which is a toast).
   */
  cutWithShape(id: string): string | null {
    let made: { secondId: string; combineId: string; kind: '2d' | '3d' } | null = null;
    try {
      this.editLevel((g) => {
        const r = cutWithShape(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { secondId: string; combineId: string; kind: '2d' | '3d' };
    this.patch({ selection: [m.secondId], selectedFrame: null });
    this.setViewed(this.fullId(m.combineId));
    this.toast(
      m.kind === '2d'
        ? 'Added a circle that cuts the shape. Move it to change the cut. Combine Shapes can also do Union or Intersect.'
        : 'Added a sphere that cuts the object. Move it to change the cut. 3D Boolean can also Join or Keep overlap.',
      'ok',
    );
    return m.secondId;
  }

  /**
   * "Move / spin the result as one" on a 3D Boolean: a Transform 3D wired from its Solid, viewed, in ONE undo step. Returns the new node's id.
   */
  moveResultAsOne(boolId: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = moveResult3d(g, this.registry, boolId);
        made = r.transformId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    this.patch({ selection: [made], selectedFrame: null });
    this.setViewed(this.fullId(made));
    this.toast('Added Transform 3D after the result. Move, turn, scale or spin it as one piece.', 'ok');
    return made;
  }

  /** "Give it its own loop": a Repeat wired right after this node, ONE undo step. Returns the Repeat's id. */
  giveOwnLoop(nodeId: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = giveOwnLoop(g, this.registry, nodeId);
        made = r.repeatId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    this.patch({ selection: [made], selectedFrame: null });
    this.setViewed(this.fullId(made));
    this.toast('Added a Repeat after it. Set its loop length and speed.', 'ok');
    return made;
  }

  /** The frame the play head shows (where new plane corners are placed). */
  playFrame(): number {
    return Math.max(0, Math.round(this.io.player.getState().frame) || 0);
  }

  /** "Put a picture on it" on a Planar Track: Test Pattern, Match Move and Merge wired in, the Merge viewed, ONE undo step. Returns the Test Pattern's id. */
  putPictureOnSurface(trackId: string): string | null {
    let made: { mergeId: string; pictureId: string } | null = null;
    try {
      this.editLevel((g) => {
        const r = putPictureOn(g, this.registry, trackId);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { mergeId: string; pictureId: string };
    this.patch({ selection: [m.pictureId], selectedFrame: null });
    this.setViewed(this.fullId(m.mergeId));
    this.toast('A test picture now sticks to the surface. Wire your own picture into Match Move in place of the Test Pattern.', 'ok');
    return m.pictureId;
  }

  /** A Media In with a video (or an image sequence) chosen. */
  isVideoNode(n: NodeInstance): boolean {
    const id = n.type === 'media-in' && Array.isArray(n.params.assets) ? n.params.assets[0] : null;
    return typeof id === 'string' && this.io.library.assetInfo(id)?.kind === 'video';
  }

  /** "Follow a surface" on a Shape or Paint Mask: Planar Track on the video and Match Move after the mask, ONE undo step. */
  followSurface(maskId: string): string | null {
    const footage = footageFor(this.level, this.registry, maskId, this.state.selection, (n) => this.isVideoNode(n));
    if (!footage) {
      this.toast('Which video should the mask follow? Select the mask and the video together, then choose Follow a surface again.', 'error');
      return null;
    }
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = followSurface(g, this.registry, maskId, footage, this.playFrame());
        made = r.trackId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    this.patch({ selection: [made], selectedFrame: null });
    this.setViewed(this.fullId(made));
    this.toast('Drag the four corners onto the surface under the mask, then press Track.', 'ok');
    return made;
  }

  /** "Paint out this area" on a mask: Paint Out on the video with the mask, ONE undo step. */
  paintOutArea(maskId: string): string | null {
    const footage = footageFor(this.level, this.registry, maskId, this.state.selection, (n) => this.isVideoNode(n));
    if (!footage) {
      this.toast('Which video is it in? Select the mask and the video together, then choose Paint out this area again.', 'error');
      return null;
    }
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = paintOutArea(g, this.registry, maskId, footage);
        made = r.paintId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    this.patch({ selection: [made], selectedFrame: null });
    this.setViewed(this.fullId(made));
    const still = ['shape-mask', 'paint-mask'].includes(this.level.nodes.find((n) => n.id === maskId)?.type ?? '');
    this.toast(still ? 'Added Paint Out. Key the mask so it moves with the thing: under a mask that stays still there is nothing to borrow, only a smudge.' : 'Added Paint Out. Moving camera? Track what is behind with Planar Track and wire its Plane into Surface behind.', 'ok');
    return made;
  }

  /** "Paint a person out" on a Planar Track: Person Mask and Paint Out wired in, the result viewed, ONE undo step. Returns the Paint Out's id. */
  paintPersonOut(trackId: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = paintPersonOut(g, this.registry, trackId);
        made = r.paintId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    this.patch({ selection: [made], selectedFrame: null });
    this.setViewed(this.fullId(made));
    this.toast('Added Paint Out for a person in front of the surface. Something else? Wire another mask that moves with it into Area to remove.', 'ok');
    return made;
  }

  /** "Track a surface" on a picture: a Planar Track wired after it, selected and viewed, ONE undo step. */
  trackSurface(nodeId: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = trackSurface(g, this.registry, nodeId, this.playFrame());
        made = r.trackId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    this.patch({ selection: [made], selectedFrame: null });
    this.setViewed(this.fullId(made));
    this.toast('Added Planar Track. Drag its four corners onto a flat surface, then press Track.', 'ok');
    return made;
  }

  /**
   * "Add grade": White Balance, Exposure, Color Wheels and Curves wired after a picture node, in a frame called Grade, ONE undo step.
   * Selects and views the Color Wheels node. Returns its id.
   */
  gradeThis(nodeId: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = gradeThis(g, this.registry, nodeId);
        made = r.focusId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    this.patch({ selection: [made], selectedFrame: null });
    this.setViewed(this.fullId(made));
    this.toast('Added a Grade: white balance, exposure, color wheels and curves. Nothing changes until you move something.', 'ok');
    return made;
  }

  /**
   * "Add transition" on the cut before a clip of a Media Timeline, ONE undo step. Without `useWire` it builds a new frame ("Transition", one
   * Morph / Transition node, real wires, see transition-setup.ts); with `useWire` (a wire of the Transitions input) the cut uses that frame
   * and nothing is built. Returns the id of the new transition, or null (a toast says why).
   */
  addTransition(timelineId: string, clipId: string, useWire?: number): string | null {
    const node = this.level.nodes.find((n) => n.id === timelineId && n.type === MEDIA_TIMELINE);
    if (!node || !canAddTransition(normalizeMediaEdit(node.params.edit), clipId)) {
      this.toast('A transition needs a clip before this one on the same track.', 'error');
      return null;
    }
    let made: string | null = null;
    this.asOneStep(() => {
      let wire = useWire ?? 0;
      // the wires first: the editor keeps the edit in step with them, so the transition goes in with a second commit
      if (useWire === undefined) this.editLevel((g) => { const r = addTransitionWires(g, this.registry, timelineId); wire = r.wire; return r.graph; });
      this.editLevel((g) => placeTransition(g, timelineId, clipId, wire));
      made = normalizeMediaEdit(this.level.nodes.find((n) => n.id === timelineId)?.params.edit).transitions?.find((t) => t.at === clipId)?.id ?? null;
    });
    if (made) this.toast(useWire === undefined ? 'Added a transition and its frame on the graph.' : 'This cut now uses the same transition.', 'ok');
    return made;
  }

  private setMediaEdit(timelineId: string, fn: (e: MediaEdit) => MediaEdit, key?: string): void {
    const node = this.level.nodes.find((n) => n.id === timelineId && n.type === MEDIA_TIMELINE);
    if (!node) return;
    const cur = normalizeMediaEdit(node.params.edit);
    const next = fn(cur);
    if (next === cur) return;
    this.commitLevel(setParam(this.level, timelineId, 'edit', next), key);
  }
  /** A transition's length in seconds, centred on its cut (clamped to what both clips allow). Calls inside one `beginHold` make one undo step. */
  setTransitionLength(timelineId: string, trId: string, seconds: number): void {
    this.setMediaEdit(timelineId, (e) => withTransitionLength(e, trId, seconds), `tr:${timelineId}:${trId}`);
  }
  /** Which frame draws a transition: wire `wire` of the Transitions input. */
  setTransitionSource(timelineId: string, trId: string, wire: number): void {
    this.setMediaEdit(timelineId, (e) => (e.transitions?.some((t) => t.id === trId && t.source !== wire) ? { ...e, transitions: e.transitions.map((t) => (t.id === trId ? { ...t, source: wire } : t)) } : e));
  }
  /** Take the transition off its cut. The frame and its wires stay on the graph (another cut may use them). */
  removeTransition(timelineId: string, trId: string): void {
    this.setMediaEdit(timelineId, (e) => withoutTransition(e, trId));
  }

  /** "Fit to the loop" on a Media In with a video: a Loop Sync wired right after it, Clip length filled in, ONE undo step. Returns the new node's id. */
  fitToLoop(nodeId: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = fitToLoop(g, this.registry, nodeId, (id) => this.io.library.assetInfo(id));
        made = r.syncId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    this.patch({ selection: [made], selectedFrame: null });
    this.setViewed(this.fullId(made));
    this.toast('Added Loop Sync after the video. It now plays once per loop. Set Cycles to change that.', 'ok');
    return made;
  }

  /**
   * "Put in a 3D Scene" on a 3D Object, 3D Character or 3D Modeler, ONE undo step: its 3D Model output is wired into a 3D Scene (a new one,
   * or the one already there) and what its picture fed now comes from the scene. Returns the scene's id (null on an error, which is a toast).
   */
  putInScene(id: string): string | null {
    let made: { sceneId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = putInScene(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { sceneId: string; created: boolean };
    this.patch({ selection: [m.sceneId], selectedFrame: null });
    this.setViewed(this.fullId(m.sceneId));
    this.toast(m.created ? 'Added a 3D Scene and wired this model into it. Put more models in it to draw them together.' : 'Wired this model into the 3D Scene.', 'ok');
    return m.sceneId;
  }

  /** "Retro 3D look" on a 3D Scene, ONE undo step (lib/psx-setup.ts). */
  psxLook(sceneId: string): boolean {
    let added = false;
    try {
      this.editLevel((g) => {
        const r = psxSetup(g, this.registry, sceneId);
        added = r.added;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return false;
    }
    this.toast(added ? 'Retro 3D look: the scene draws small and wobbly; Dither and Resize were added at the end.' : 'Retro 3D look: the scene settings are set again.', 'ok');
    return true;
  }

  /** "Add a light" on a 3D Scene or a Relight, ONE undo step: a Light wired into it, selected, so its handle is up on the picture. */
  addLight(hostId: string): string | null {
    let made: string | null = null;
    try {
      this.editLevel((g) => {
        const r = addLight(g, this.registry, hostId);
        made = r.lightId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not add a light.', 'error');
      return null;
    }
    if (made) this.showLamp(hostId, made);
    return made;
  }
  /** Select a new Light and make sure the viewer shows a picture it lights. */
  private showLamp(hostId: string, lightId: string): void {
    this.patch({ selection: [lightId], selectedFrame: null });
    // already looking at the host, or at something it feeds: stay
    const viewed = this.state.viewedNodeId;
    const seen = new Set<string>();
    const todo = this.level.nodes.filter((n) => this.fullId(n.id) === viewed).map((n) => n.id);
    while (todo.length) {
      const id = todo.pop()!;
      if (id === hostId) return;
      if (seen.has(id)) continue;
      seen.add(id);
      for (const e of this.level.edges) if (e.to.node === id) todo.push(e.from.node);
    }
    this.setViewed(this.fullId(hostId));
  }
  /**
   * "Three-point light" on a 3D Scene or a Relight, ONE undo step: Key, Fill and Rim lights wired in, sized and aimed from the models in the
   * scene (asked from the engine first). Returns the Key light's id (null on an error, which is a toast).
   */
  async threePointLight(hostId: string): Promise<string | null> {
    let stage: Stage | undefined;
    const host = this.level.nodes.find((n) => n.id === hostId);
    if (host?.type === 'scene-3d') {
      const parts: ModelPart[] = [];
      let forward: [number, number, number] = [0, 0, 1];
      const at = { seconds: this.io.player.getState().seconds, item: this.state.item, proxy: 0.1 };
      for (const e of this.level.edges.filter((x) => x.to.node === hostId && (x.to.port === 'models' || x.to.port === 'camera'))) {
        const v = (await this.io.evaluate(this.state.graph, this.fullId(e.from.node), { port: e.from.port, ...at }).catch(() => null)) as ModelValue | CameraValue | null;
        if (v?.kind === 'model') parts.push(...v.parts);
        else if (v?.kind === 'camera') forward = [v.target[0] - v.position[0], v.target[1] - v.position[1], v.target[2] - v.position[2]];
      }
      stage = stageOf(parts, forward);
    }
    let made: { keyId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = threePointLight(g, this.registry, hostId, stage);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { keyId: string; created: boolean };
    this.showLamp(hostId, m.keyId);
    this.toast(m.created ? 'Added Key, Fill and Rim light. Drag the lamps on the picture.' : 'The three lights are already here.', 'ok');
    return m.keyId;
  }
  /** "Light with lamps" on a model node, ONE undo step: it goes into a 3D Scene with one Light. Returns the light's id. */
  lightWithLamps(id: string): string | null {
    let made: { sceneId: string; lightId: string } | null = null;
    try {
      this.editLevel((g) => {
        const r = lightWithLamps(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { sceneId: string; lightId: string };
    this.patch({ selection: [m.lightId], selectedFrame: null });
    this.setViewed(this.fullId(m.sceneId));
    this.toast('Added a 3D Scene and a Light. Drag the lamp on the picture.', 'ok');
    return m.lightId;
  }
  /**
   * "Plant trees" on a Terrain 3D, ONE undo step: a Tree (5 variants) and a Scatter on Terrain are added and wired into the land's 3D Models.
   * Returns the Scatter's id (null on an error, which is a toast).
   */
  plantTrees(id: string): string | null {
    let made: { scatterId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = plantTrees(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { scatterId: string; created: boolean };
    this.patch({ selection: [m.scatterId], selectedFrame: null });
    this.toast(m.created ? 'Planted trees on the land. Change Amount, Seed or Spacing on the Scatter to change the forest.' : 'This land already has trees.', 'ok');
    return m.scatterId;
  }

  /** "Set on fire" on any node that makes points, ONE undo step: a Smoke & Fire 3D burns from its points (and joins its 3D Scene if it has one). Returns the fire's id (null on an error, which is a toast). */
  setOnFire(id: string): string | null {
    let made: { fireId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = setNodeOnFire(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that on fire.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { fireId: string; created: boolean };
    this.patch({ selection: [m.fireId], selectedFrame: null });
    this.toast(m.created ? 'Set on fire. Change the flames on the new Smoke & Fire 3D.' : 'This is already on fire.', 'ok');
    return m.fireId;
  }

  /**
   * "Add touch input" on a Screen Wall, ONE undo step: a Screen Touch set to this wall, and a glowing ring wired to follow the touch, layered over the
   * picture that feeds the wall (see engine/lib/touch-setup.ts). Returns the Screen Touch's id (null on an error, which is a toast).
   */
  addTouchInput(wallId: string): string | null {
    let made: { touchId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = addNodeTouchInput(g, this.registry, wallId);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not add touch input.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { touchId: string; created: boolean };
    this.patch({ selection: [m.touchId], selectedFrame: null });
    this.toast(m.created ? 'Added touch input. Touch any screen of the wall: a ring follows your finger.' : 'This wall already has touch input.', 'ok');
    return m.touchId;
  }

  /** Screen Touch panel: wire a Screen Wall's Touches into this Screen Touch (and drop its old room), ONE undo step. */
  wireScreenTouch(touchId: string, wallId: string): void {
    this.editLevel((g) => {
      try {
        return wireTouches(g, this.registry, wallId, touchId);
      } catch (err) {
        this.toast(err instanceof Error ? err.message : 'Could not wire that wall.', 'error');
        return g;
      }
    });
  }

  /** "Color the land" on a Terrain 3D, ONE undo step: a Terrain Colors fed by the same terrain is wired into Colors from above. Returns its id (null on an error, which is a toast). */
  colorLand(id: string): string | null {
    let made: { colorsId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = colorLand(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { colorsId: string; created: boolean };
    this.patch({ selection: [m.colorsId], selectedFrame: null });
    this.toast(m.created ? 'Colored the land. Pick a Look on Terrain Colors, or move the Snow line.' : 'This land already has Terrain Colors.', 'ok');
    return m.colorsId;
  }

  /**
   * "Add a cape" on a 3D Character, ONE undo step: a Cape is added and wired to the character's 3D Model (a 3D Scene that the character feeds gets
   * the caped character instead), and the Cape is selected and viewed. Returns the Cape's id (null on an error, which is a toast).
   */
  addCape(id: string): string | null {
    let made: { capeId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = addCape(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { capeId: string; created: boolean };
    this.patch({ selection: [m.capeId], selectedFrame: null });
    this.setViewed(this.fullId(m.capeId));
    this.toast(m.created ? 'Added a cape and wired the character into it. Press play to watch it move; wire a picture into Cape picture to print it.' : 'This character already has a cape.', 'ok');
    return m.capeId;
  }

  /**
   * "Move along a path" on a 3D Object or 3D Character, ONE undo step: a 3D Path (circle) and a Follow Path are added and wired into the
   * object's Motion input, and the Follow Path is selected. Returns its id (null on an error, which is a toast).
   */
  moveAlongPath(id: string): string | null {
    let made: { followId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = moveAlongPath(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { followId: string; created: boolean };
    this.patch({ selection: [m.followId], selectedFrame: null });
    this.toast(m.created ? 'Added a 3D Path and Follow Path. Press play: the object rides the path. Pick another shape on the 3D Path.' : 'This object already follows a path.', 'ok');
    return m.followId;
  }

  /**
   * "Point the camera at this" on a 3D Object, ONE undo step: wires the object's Motion source into the Look at of its camera (adding a 3D Camera
   * when it has none), or, when nothing moves the object, sets the camera's look-at numbers to where it is. Returns the camera's id (null on an error).
   */
  pointCameraAt(id: string): string | null {
    let made: { cameraId: string; created: boolean; moving: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = pointCameraAt(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { cameraId: string; created: boolean; moving: boolean };
    this.patch({ selection: [m.cameraId], selectedFrame: null });
    this.toast(!m.created ? 'The camera already looks at this.' : m.moving ? 'The camera now follows this object. Press play to watch it.' : "It doesn't move, so the camera just points at where it is now.", 'ok');
    return m.cameraId;
  }

  /**
   * "Use this path" on a Draw Path, ONE undo step: adds a Roto Shape ('mask'), a Text on Path ('text') or a 3D Path lifting it plus a Tube Along Path
   * ('tube') and wires the drawn path into it. The new node is selected. Returns its id (null on an error, which is a toast).
   */
  addFromPath(id: string, use: PathUse): string | null {
    let made: { nodeId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = addFromPath(g, this.registry, id, use);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { nodeId: string; created: boolean };
    this.patch({ selection: [m.nodeId], selectedFrame: null });
    const words = { mask: 'Added a Roto Shape wired to your path. Wire its Mask output into a node that takes a mask.', text: 'Added Text on Path. Wire its Image output over your picture, then type your words.', tube: 'Added a 3D Path and a Tube Along Path. The tube shows as a picture; wire a number into How much to draw it on.' }[use];
    this.toast(m.created ? words : 'That is already set up: selected it.', 'ok');
    return m.nodeId;
  }

  /**
   * "Make it a ragdoll" on a 3D Character, ONE undo step: a Ragdoll node is added next to it and wired into its Ragdoll input (or, when one is
   * already wired, that one is selected). Returns the Ragdoll node's id (null on an error, which is a toast).
   */
  makeRagdoll(id: string): string | null {
    let made: { ragdollId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = makeRagdoll(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { ragdollId: string; created: boolean };
    this.patch({ selection: [m.ragdollId], selectedFrame: null });
    if (m.created) this.toast('Added a Ragdoll and wired it into this character. Set Start at, then press play.', 'ok');
    return m.ragdollId;
  }

  /**
   * "Add an animation" on a 3D Character, ONE undo step: an Animation node is added next to it and wired into its Body pose input (or, when one
   * is already wired, that one is selected). Returns the Animation node's id (null on an error, which is a toast).
   */
  addAnimation(id: string): string | null {
    let made: { animationId: string; created: boolean } | null = null;
    try {
      this.editLevel((g) => {
        const r = addAnimation(g, this.registry, id);
        made = r;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
      return null;
    }
    if (!made) return null;
    const m = made as { animationId: string; created: boolean };
    this.patch({ selection: [m.animationId], selectedFrame: null });
    if (m.created) this.toast('Added an Animation and wired it into this character. Pick the move in "Move", then press play.', 'ok');
    return m.animationId;
  }

  /** "Walk around" on a splat: a Walk Controls node wired between the object and its camera, real wires, ONE undo step. Returns the Walk node's id. */
  walkAround(objId: string): string | null {
    let id: string | null = null;
    try {
      this.editLevel((g) => {
        const r = walkAround(g, this.registry, objId);
        id = r.walkId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not set that up.', 'error');
    }
    return id;
  }

  /**
   * "Things in the way" on a Material Solver, ONE undo step: wire (or unwire) these 3D Objects' 3D Model outputs into its Things in the way
   * socket. Real wires; the material only meets what is wired in.
   */
  setThingsInWay(simId: string, objIds: readonly string[], on: boolean): void {
    try {
      this.editLevel((g) => setThings(g, this.registry, simId, objIds, on));
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not wire that.', 'error');
    }
  }

  /** Give these nodes a camera (null: their built-in one): real Camera wires, replacing the old ones, ONE undo step. */
  setCameraOf(objIds: readonly string[], camId: string | null): void {
    try {
      this.editLevel((g) => setCameraFor(g, this.registry, objIds, camId));
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not wire that.', 'error');
    }
  }

  /**
   * "Same pixel size as..." in the inspector: wire the Pixel size of `sourceId` into the pixel size setting `key` of `nodeId` (a real wire; the
   * node's grid-aligned mode is switched on with it), or with null cut that wire and keep the number. ONE undo step.
   */
  setPixelSizeSource(nodeId: string, key: string, sourceId: string | null): void {
    try {
      this.editLevel((g) => setPixelSizeSource(g, this.registry, nodeId, key, sourceId));
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not wire that.', 'error');
    }
  }

  /**
   * "Use one pixel size" on a selection: every selected pixel effect is wired to the first selected Pixelate / Mosaic, or, when none is selected,
   * to a new Value node named "Pixel size" that holds the first effect's size. ONE undo step. Returns the id of the node they now share.
   */
  useOnePixelSize(ids: readonly string[] = this.state.selection): string | null {
    let source: string | null = null;
    try {
      this.editLevel((g) => {
        const r = onePixelSizeFor(g, this.registry, ids);
        source = r.sourceId;
        return r.graph;
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not use one pixel size.', 'error');
    }
    return source;
  }

  /** The "All" / "None" buttons of a camera's list of objects. */
  setCameraAll(camId: string, on: boolean): void {
    this.editLevel((g) => setAllFor(g, this.registry, camId, on));
  }

  /**
   * The on-picture handles write an object's Move / Rotate here. For an object a Physics body moves, the same edit also moves the body's
   * start pose (so dragging at the start puts it where it starts). Otherwise it is `setParams`.
   */
  setObjectPose(nodeId: string, patch: Record<string, unknown>, key?: string): void {
    const g = this.level;
    if (!g.nodes.some((n) => n.id === nodeId)) return;
    let next: GraphDoc = { ...g, nodes: g.nodes.map((n) => (n.id === nodeId ? { ...n, params: { ...n.params, ...patch } } : n)) };
    if (physicsOf(next, nodeId)) next = startHere(next, nodeId);
    this.commitLevel(next, key ?? `ps:${nodeId}:${Object.keys(patch).join(',')}`);
  }

  /** Change settings of one Physics body (Bounciness, Grip, Weight, shape, size, start pose...) as one edit that coalesces while typing. */
  setBody(physId: string, index: number, patch: Partial<BodySpec>): void {
    this.editLevel((g) => updateBody(g, physId, index, patch), `body:${physId}:${index}:${Object.keys(patch).join(',')}`);
  }

  /** "Floats / Sinks" of one object in water: one undo step. */
  setObjectSinks(objId: string, sinks: boolean): void {
    this.editLevel((g) => setSinks(g, objId, sinks));
  }

  /** Physics panel: add an existing object to this Physics node. */
  addObjectToPhysics(physId: string, objId: string): void {
    try {
      this.editLevel((g) => addObjectTo(g, this.registry, physId, objId));
    } catch (err) {
      this.toast(err instanceof Error ? err.message : 'Could not add that object.', 'error');
    }
  }

  /** Physics panel: remove a body (and its wire); the wires of the bodies after it move down one place. */
  removePhysicsBody(physId: string, index: number): void {
    this.editLevel((g) => removeBodyAt(g, physId, index));
  }

  /** "Start here": the object's current Move / Rotate become the start pose of its body. */
  startPhysicsHere(objId: string): void {
    this.editLevel((g) => startHere(g, objId));
  }

  /** "Tidy wiring": 0.54 style Position + Rotation wires of each body become one Motion wire. Returns how many bodies changed. */
  tidyPhysicsWiring(physId: string): number {
    let count = 0;
    this.editLevel((g) => {
      const r = tidyWiring(g, this.registry, physId);
      count = r.converted;
      return r.graph;
    });
    return count;
  }

  /** "Use the AR camera": wire the World AR Camera into the Physics node's Camera input, so the real floor is used and the objects it moves are drawn with that camera. */
  useArCameraForPhysics(physId: string): boolean {
    let ok = false;
    this.editLevel((g) => {
      const r = wireArCamera(g, this.registry, physId);
      ok = !!r;
      return r ?? g;
    });
    return ok;
  }

  /** "Match AR floor" (Floor: Custom height): Floor height = minus the World AR Camera's Lift. False when this level has no World AR Camera. */
  matchPhysicsArFloor(physId: string): boolean {
    let ok = false;
    this.editLevel((g) => {
      const r = matchArFloor(g, physId);
      ok = !!r;
      return r ?? g;
    });
    return ok;
  }

  /** Create a source node holding imported assets (all of one kind) at a position. */
  addAssetNode(assetIds: string[], at: { x: number; y: number }): string | null {
    const info = this.io.library.list().find((a) => a.id === assetIds[0]);
    if (!info) return null;
    const src = sourceDefFor(this.registry, info.kind);
    if (!src) {
      this.toast(`No node can load ${info.kind} files yet.`, 'error');
      return null;
    }
    return this.addNodeAt(src.def.id, at, undefined, { [src.key]: assetIds });
  }

  /**
   * Put media files on a Media Timeline, in ONE undo step: each gets its own source node (Media In for pictures and videos, the sound
   * file node for sounds) wired into Clips or Sounds, so the edit stays in step with real wires. Without `start` the clips go on the end;
   * with it they are laid one after another from there (pictures and sounds each in their own row of time) on `track`. `kind` says which
   * kind of lane `track` belongs to: clips of the other kind use the first track. Returns the ids of the new clips.
   */
  addClipsToTimeline(timelineId: string, assetIds: readonly string[], opts: { start?: number; track?: number; kind?: EditKind } = {}): string[] {
    const isTimeline = (n: NodeInstance) => n.id === timelineId && n.type === MEDIA_TIMELINE;
    if (!this.level.nodes.some(isTimeline)) return [];
    const lib = this.io.library.list();
    const clips = () => normalizeMediaEdit(this.level.nodes.find(isTimeline)?.params.edit).clips;
    const made: string[] = [];
    const added: { name: string; title: string; port: 'clips' | 'sounds' }[] = [];
    const skipped: string[] = [];
    const cursor = { video: opts.start ?? 0, audio: opts.start ?? 0 };
    this.asOneStep(() => {
      for (const assetId of assetIds) {
        const info = lib.find((a) => a.id === assetId);
        const src = info && (info.kind === 'image' || info.kind === 'video' || info.kind === 'audio') ? sourceDefFor(this.registry, info.kind) : null;
        if (!info || !src) {
          skipped.push(info?.name ?? 'a missing file');
          continue;
        }
        const port = info.kind === 'audio' ? 'sounds' : 'clips';
        // left of the timeline, under the sources already wired into it (anything else in the way: the node slides to free space)
        const tl = this.level.nodes.find(isTimeline)!;
        const rects = nodeRects(this.level, this.registry);
        const wired = [...wiresInto(this.level, timelineId, 'clips'), ...wiresInto(this.level, timelineId, 'sounds')];
        const bottoms = wired.map((e) => rects.get(e.from.node)).filter((r): r is NonNullable<typeof r> => !!r).map((r) => r.y + r.h + 24);
        const at = { x: Math.round(tl.x - 300), y: Math.round(bottoms.length ? Math.max(...bottoms) : tl.y) };
        const before = new Set(clips().map((c) => c.id));
        if (!this.addNodeAt(src.def.id, at, { side: 'in', node: timelineId, port, type: port === 'clips' ? 'image' : 'audio' }, { [src.key]: [assetId] })) continue;
        const fresh = clips().filter((c) => !before.has(c.id));
        if (!fresh.length) continue;
        const main = fresh.find((c) => c.kind === (port === 'clips' ? 'video' : 'audio')) ?? fresh[0];
        this.setMediaEdit(timelineId, (e) => {
          // a sound file's clip plays the file itself, so it starts from its beginning wherever it is put, and is as long as the file
          let next = port === 'sounds' ? updateMediaClip(e, main.id, { asset: assetId, name: info.name, in: 0, duration: info.duration > 0 ? info.duration : DEFAULT_CLIP_SECONDS }) : e;
          if (opts.start !== undefined) {
            const track = opts.track !== undefined && (opts.kind === undefined || opts.kind === main.kind) ? opts.track : 0;
            next = moveClip(next, main.id, cursor[main.kind], track);
          }
          return next;
        });
        const placed = clips().find((c) => c.id === main.id);
        if (placed) cursor[main.kind] = placed.start + placed.duration;
        made.push(...fresh.map((c) => c.id));
        added.push({ name: info.name, title: src.def.title, port });
      }
    });
    const where = opts.start === undefined ? 'at the end of the edit' : `at ${formatTime(Math.max(0, opts.start))}`;
    const one = added.length === 1 ? added[0] : null;
    const said = [
      one ? `Added "${one.name}" ${where} (${/^[aeiou]/i.test(one.title) ? 'an' : 'a'} ${one.title} node wired into ${one.port === 'clips' ? 'Clips' : 'Sounds'}).` : added.length ? `Added ${added.length} files ${where}, each through its own node wired into the timeline.` : '',
      skipped.length ? `Skipped ${skipped.join(', ')}: only pictures, videos and sounds go on a timeline.` : '',
    ].filter(Boolean).join(' ');
    if (said) this.toast(said, added.length ? 'ok' : 'info');
    return made;
  }

  /** Show the "Import edit list" dialog for a file that was read (ui/dialogs/openEditList.ts). `target`: the timeline it was dropped on. */
  openEditList(list: { name: string; text: string; target?: string }): void {
    this.patch({ editList: list, dialog: 'editList', addMenu: null, contextMenu: null });
  }

  /**
   * Put an edit list from another editor on a Media Timeline, in ONE undo step (lib/edit-list-import.ts): its files are matched with the
   * media by name, each gets a source node wired in (empty and named when the file is missing), and the list's cuts become the clips.
   * `fps` also sets the project frame rate. Returns the timeline's id, or null (a toast says why).
   */
  importEditList(list: EditList, opts: { target?: string; fps?: number } = {}): string | null {
    const prepared = prepareEditList(list, this.io.library.list());
    if (!prepared.clips.length) {
      this.toast('Nothing in this edit list can go on a timeline.', 'error');
      return null;
    }
    const problem = sdfPlacementProblem(this.state.graph, this.state.path, [{ type: MEDIA_TIMELINE, params: {} }], this.registry);
    if (problem) {
      this.toast(problem, 'info');
      return null;
    }
    let made: EditListBuild | null = null;
    try {
      this.asOneStep(() => {
        this.listImport = {};
        if (opts.fps && opts.fps !== this.state.graph.project.fps) this.setProject({ fps: opts.fps });
        const target = chooseTimeline(this.level, this.state.selection, opts.target);
        made = buildEditListImport(this.level, this.registry, prepared, target);
        this.listImport = { timeline: made.timelineId };
        this.commitLevel(made.graph);
      });
    } catch (err) {
      this.toast(err instanceof Error ? err.message : String(err), 'error');
      return null;
    } finally {
      this.listImport = null;
    }
    const built = made as EditListBuild | null;
    if (!built) return null;
    this.patch({ dialog: null, editList: null, selection: [built.timelineId], selectedFrame: null });
    this.openTimeline(built.timelineId);
    this.toast(importSummary(prepared, built), 'ok');
    return built.timelineId;
  }

  /** Commit a finished node drag: positions, frame membership and optional insertion on a wire, as ONE undo step. */
  finishDrag(deltas: ReadonlyMap<string, { dx: number; dy: number }>, insertEdge: string | null, detachId?: string): void {
    this.editLevel((g0) => {
      // Shift-drag: lift the node out of its chain first (its source feeds its former consumers, like delete-with-heal)
      let g = g0;
      const lifted = detachId ? g0.nodes.find((n) => n.id === detachId) : undefined;
      if (lifted) {
        const healed = removeNodes(g0, this.registry, [lifted.id], true);
        g = { ...healed, nodes: [...healed.nodes, lifted] };
      }
      let next: GraphDoc = {
        ...g,
        nodes: g.nodes.map((n) => {
          const d = deltas.get(n.id);
          if (!d) return n;
          const q = (v: number) => (this.state.prefs.gridSnap === false ? Math.round(v) : Math.round(v / 8) * 8);
          return { ...n, x: q(n.x + d.dx), y: q(n.y + d.dy) };
        }),
      };
      const moved = new Set(deltas.keys());
      const rects = frameRects(next, this.registry, moved);
      const nrects = nodeRects(next, this.registry);
      next = {
        ...next,
        nodes: next.nodes.map((n) => {
          if (!moved.has(n.id)) return n;
          if (n.frame && !rects.has(n.frame)) return n; // every member moved: keep the frame
          const r = nrects.get(n.id)!;
          const cx = r.x + r.w / 2;
          const cy = r.y + r.h / 2;
          let best: string | undefined;
          let area = Infinity;
          for (const [fid, fr] of rects) {
            if (cx >= fr.x && cx <= fr.x + fr.w && cy >= fr.y && cy <= fr.y + fr.h && fr.w * fr.h < area) {
              best = fid;
              area = fr.w * fr.h;
            }
          }
          return best === n.frame ? n : { ...n, frame: best };
        }),
      };
      next = this.pruneFrames(next);
      if (insertEdge && moved.size === 1) next = this.insertInto(next, [...moved][0], insertEdge);
      return next;
    });
  }

  /** Pick how a wire converts between two kinds (undefined = the default way). One undo step. */
  setWireConversion(edgeId: string, wayId: string | undefined): void {
    this.editLevel((g) => setWireConversion(g, edgeId, wayId));
  }

  /** Replace a wire with source -> new node of `type` -> target, the node placed at `at` (world), as ONE undo step. */
  insertNodeOnWire(edgeId: string, type: string, at: { x: number; y: number }): void {
    this.editLevel((g) => {
      if (!this.registry.get(type)) return g;
      const made = addNode(g, this.registry, type, { x: Math.round(at.x - 108), y: Math.round(at.y - 15) });
      const next = this.insertInto(made.graph, made.node.id, edgeId);
      return next === made.graph ? g : next;
    });
  }

  /** "Split into channels" on a picture wire: Split Channels + Join Channels with four wires between them, ONE undo step. */
  splitWireIntoChannels(edgeId: string): void {
    this.editLevel((g) => splitIntoChannels(g, this.registry, edgeId));
  }

  insertOnEdge(nodeId: string, edgeId: string): void {
    this.editLevel((g) => this.insertInto(g, nodeId, edgeId));
  }

  private insertInto(g: GraphDoc, nodeId: string, edgeId: string): GraphDoc {
    const e = g.edges.find((x) => x.id === edgeId);
    const node = g.nodes.find((n) => n.id === nodeId);
    const def = node && defOf(this.registry, node);
    if (!e || !node || !def) return g;
    const ft = defOf(this.registry, g.nodes.find((n) => n.id === e.from.node))?.outputs[e.from.port]?.type;
    if (!ft) return g;
    const inPort = inputsAccepting(def, ft).find((p) => p in def.inputs);
    if (!inPort) return g;
    let next = disconnect(g, e.id);
    const outPort = Object.keys(def.outputs).find((p) => !connectError(next, this.registry, { node: nodeId, port: p }, e.to));
    if (!outPort || connectError(next, this.registry, e.from, { node: nodeId, port: inPort })) return g;
    next = connect(next, this.registry, e.from, { node: nodeId, port: inPort });
    return reconnect(next, this.registry, { node: nodeId, port: outPort }, e);
  }

  addReroute(edgeId: string, at: { x: number; y: number }): void {
    const def = this.registry.get('reroute');
    if (!def) return;
    this.editLevel((g) => {
      const e = g.edges.find((x) => x.id === edgeId);
      if (!e) return g;
      const inPort = Object.keys(def.inputs)[0];
      const outPort = Object.keys(def.outputs)[0];
      const { graph, node } = addNode(disconnect(g, e.id), this.registry, 'reroute', { x: Math.round(at.x - 20), y: Math.round(at.y - 12) });
      let next = graph;
      next = connect(next, this.registry, e.from, { node: node.id, port: inPort });
      return reconnect(next, this.registry, { node: node.id, port: outPort }, e);
    });
  }

  /* ----------------------------- clipboard -------------------------------- */

  copy(): void {
    const { selection } = this.state;
    const graph = this.level;
    // the boundary of an open group is not a node that can be copied
    const set = new Set(selection.filter((id) => !isBoundaryNode(graph.nodes.find((n) => n.id === id))));
    if (!set.size) return;
    this.clip = {
      nodes: graph.nodes.filter((n) => set.has(n.id)).map((n) => structuredClone(n)),
      edges: graph.edges.filter((e) => set.has(e.from.node) && set.has(e.to.node)).map((e) => structuredClone(e)),
    };
    this.toast(`Copied ${selection.length} node${selection.length > 1 ? 's' : ''}`, 'info');
  }

  paste(at?: { x: number; y: number }): void {
    const clip = this.clip;
    if (!clip || !clip.nodes.length) return;
    const sdfProblem = sdfPlacementProblem(this.state.graph, this.state.path, clip.nodes, this.registry);
    if (sdfProblem) {
      this.toast(sdfProblem, 'info');
      return;
    }
    const minX = Math.min(...clip.nodes.map((n) => n.x));
    const minY = Math.min(...clip.nodes.map((n) => n.y));
    const off = at ? { x: at.x - minX, y: at.y - minY } : { x: 32, y: 32 };
    const map = new Map<string, string>();
    const nodes = clip.nodes.map((n) => {
      const id = uid('n');
      map.set(n.id, id);
      // a copy never shares a stored process result (bake, analysis) with the original: it starts unprocessed
      return { ...withoutRoom(withoutProcessResults(structuredClone(n), this.clearOf)), id, x: Math.round(n.x + off.x), y: Math.round(n.y + off.y), frame: undefined };
    });
    const edges = clip.edges.map((e) => ({ id: uid('e'), from: { ...e.from, node: map.get(e.from.node)! }, to: { ...e.to, node: map.get(e.to.node)! }, ...(e.convert ? { convert: e.convert } : {}) }));
    this.editLevel((g) => ({ ...g, nodes: [...g.nodes, ...nodes], edges: [...g.edges, ...edges] }));
    this.patch({ selection: nodes.map((n) => n.id), selectedFrame: null });
    if (!at) this.clip = { nodes: nodes.map((n) => ({ ...n })), edges };
  }

  hasClipboard(): boolean {
    return !!this.clip && this.clip.nodes.length > 0;
  }

  cut(): void {
    if (!this.state.selection.length) return;
    this.copy();
    this.deleteSelection();
  }

  duplicate(): void {
    const saved = this.clip;
    this.copy();
    this.paste();
    this.clip = saved ?? this.clip;
  }

  /* -------------------------------- groups -------------------------------- */

  /** Params patch that clears a node's stored process result (for copies), or null. */
  private clearOf = (n: NodeInstance): Record<string, unknown> | null => {
    if (n.type === GROUP_TYPE) return null; // withoutProcessResults drops a group's own handle
    const def = this.registry.get(n.type);
    return def?.process ? processParamsPatch(def, null) : null;
  };

  /**
   * Ctrl+G: the selected nodes become one group node wired exactly like them (`kind` 'repeat': a Repeat group). One undo step. Returns the
   * group's id, or null (a toast says why). The viewer keeps showing what it showed (a viewed node that went inside is followed by path).
   */
  groupNodes(kind: GroupKind = 'group', ids: readonly string[] = this.state.selection): string | null {
    const sel = [...ids];
    const problem = groupProblem(this.level, this.registry, sel);
    if (problem) {
      this.toast(problem, 'info');
      return null;
    }
    let gid = '';
    const v = this.state.viewedNodeId;
    this.editLevel((g) => {
      const r = makeGroup(g, this.registry, sel, { kind });
      gid = r.group.id;
      return r.graph;
    });
    if (!gid || !this.level.nodes.some((n) => n.id === gid)) return null;
    const moved = v ? sel.find((id) => this.fullId(id) === v) : undefined;
    this.patch({ selection: [gid], selectedFrame: null, ...(moved ? { viewedNodeId: this.fullId(gid) + PATH_SEP + moved } : {}) });
    return gid;
  }

  /**
   * "Make it a node": the selection becomes one group node in place (named, coloured, with its chosen settings and "How to use"), one undo
   * step. Returns the new node's id, or null (a toast says why). The picture does not change: inner ids and values are kept.
   */
  makeNode(spec: MakeNodeSpec, ids: readonly string[] = this.state.selection): string | null {
    const sel = [...ids];
    const problem = makeNodeProblem(this.level, this.registry, sel);
    if (problem) {
      this.toast(problem, 'info');
      return null;
    }
    let gid = '';
    const v = this.state.viewedNodeId;
    this.editLevel((g) => {
      const r = makeNode(g, this.registry, sel, spec);
      gid = r.group.id;
      return r.graph;
    });
    if (!gid || !this.level.nodes.some((n) => n.id === gid)) return null;
    const moved = v ? sel.find((id) => this.fullId(id) === v) : undefined;
    this.patch({ selection: [gid], selectedFrame: null, ...(moved ? { viewedNodeId: this.fullId(gid) + PATH_SEP + moved } : {}) });
    return gid;
  }

  /** Open the "Make it a node" sheet for the selected nodes. */
  openMakeNode(ids: readonly string[] = this.state.selection): void {
    const problem = makeNodeProblem(this.level, this.registry, ids);
    if (problem) return this.toast(problem, 'info');
    this.patch({ makeNodeIds: [...ids], dialog: 'makeNode', addMenu: null, contextMenu: null });
  }

  /** Ctrl+Shift+G: put the selected groups' insides back in place (exposed values and wires kept). One undo step. */
  ungroupNodes(ids: readonly string[] = this.state.selection): string[] {
    const groups = ids.filter((id) => this.level.nodes.find((n) => n.id === id)?.type === GROUP_TYPE);
    if (!groups.length) {
      if (this.state.selectedFrame) this.ungroup(this.state.selectedFrame);
      else this.toast('Select a group node to ungroup it.', 'info');
      return [];
    }
    if (!inSdfScene(this.state.graph, this.state.path) && groups.some((gid) => isSdfSceneNode(this.level.nodes.find((n) => n.id === gid)))) {
      this.toast('An SDF Scene cannot be ungrouped: SDF shapes can only live inside an SDF Scene.', 'info');
      return [];
    }
    const out: string[] = [];
    const v = this.state.viewedNodeId;
    let viewed: string | null = null;
    this.editLevel((g) => {
      let next = g;
      for (const gid of groups) {
        const r = ungroupNode(next, gid);
        next = r.graph;
        out.push(...r.ids);
        // the viewer was showing a node inside: it is now a node of this level
        const prefix = this.fullId(gid) + PATH_SEP;
        const inner = v && v.startsWith(prefix) ? v.slice(prefix.length) : '';
        if (inner && !inner.includes(PATH_SEP) && r.ids.includes(inner)) viewed = this.fullId(inner);
      }
      return next;
    });
    this.patch({ selection: out, selectedFrame: null, ...(viewed ? { viewedNodeId: viewed } : {}) });
    return out;
  }

  /** Show the level at `path` (group ids from the top) and select `nodes` there. Used by tapping a shape in the viewer's picture. */
  selectIn(path: readonly string[], nodes: readonly string[]): void {
    const same = path.length === this.state.path.length && path.every((id, i) => id === this.state.path[i]);
    this.patch({ path: [...path], selection: [...nodes], selectedFrame: null, addMenu: null, contextMenu: null, socketPicker: null });
    if (!same) this.syncHeights();
  }

  /** Open a group node of the shown level (double-click, Tab): the graph view shows its inside. */
  private wholeFitUntil = 0;
  /** True just after a preset was opened: the framing then shows all of its nodes, however small. */
  takeWholeFit(): boolean {
    return performance.now() < this.wholeFitUntil;
  }

  enterGroup(id: string): void {
    const n = this.level.nodes.find((x) => x.id === id);
    if (n?.type !== GROUP_TYPE) return;
    // opening a preset makes it an ordinary group (its title stays)
    if (presetMark(n)) {
      this.wholeFitUntil = performance.now() + 1500;
      this.editLevel((g) => ({ ...g, nodes: g.nodes.map((x) => (x.id === id ? { ...x, params: Object.fromEntries(Object.entries(x.params).filter(([k]) => k !== 'preset')) } : x)) }));
    }
    this.patch({ path: [...this.state.path, id], selection: [], selectedFrame: null, addMenu: null, contextMenu: null, socketPicker: null });
    this.syncHeights();
  }

  /** Close open groups (Esc, the breadcrumb). `depth` = how many levels stay open (0 = the top level). The group left is selected. */
  exitGroup(depth = this.state.path.length - 1): void {
    const path = this.state.path;
    if (!path.length) return;
    const keep = Math.max(0, Math.min(path.length - 1, depth));
    const left = path[keep];
    this.patch({ path: path.slice(0, keep), selection: left ? [left] : [], selectedFrame: null, addMenu: null, contextMenu: null, socketPicker: null });
    this.syncHeights();
  }

  /** `editLevel` for the level at `path`, which may not be the one shown any more (a long job finishing). One undo step. */
  editAtPath(path: readonly string[], fn: (g: GraphDoc) => GraphDoc): void {
    if (path.join('\n') === this.state.path.join('\n')) this.editLevel(fn);
    else this.editAt(path, fn);
  }

  /** Edit the level at `path` (not necessarily the shown one) as one undo step. */
  private editAt(path: readonly string[], fn: (g: GraphDoc) => GraphDoc, key?: string): void {
    try {
      const root = this.state.graph;
      const level = levelGraph(root, path);
      const next = fn(level);
      if (next !== level) this.commit(withLevel(root, path, next), key);
    } catch (err) {
      this.toast(err instanceof Error ? err.message : String(err), 'error');
    }
  }

  /**
   * Show an inner param on its group ("Expose on group"). `groupPath` = the full path of the group (default: the open group, for a node
   * of the shown level). The group's value starts as the inner value.
   */
  exposeParam(innerId: string, param: string, label?: string, groupPath: readonly string[] = this.state.path): void {
    if (!groupPath.length) return this.toast('Open a group (double-click it) to expose its parameters.', 'info');
    const gid = groupPath[groupPath.length - 1];
    this.editAt(groupPath.slice(0, -1), (g) => exposeParam(g, gid, innerId, param, this.registry, label));
  }

  /** Stop showing an exposed param (`groupId` is a node of the shown level). Its value goes back inside. */
  unexposeParam(groupId: string, exposedId: string): void {
    this.editLevel((g) => unexposeParam(g, groupId, exposedId));
  }

  /** Rename or reorder the exposed params of a group of the shown level. */
  editExposed(groupId: string, patch: { rename?: Record<string, string>; order?: string[]; advanced?: Record<string, boolean> }): void {
    this.editLevel((g) => editExposed(g, groupId, patch), `exposed:${groupId}`);
  }

  /** Rename a port of a group of the shown level. */
  renameGroupPort(groupId: string, dir: 'in' | 'out', port: string, name: string): void {
    this.editLevel((g) => renameGroupPort(g, groupId, dir, port, name), `port:${groupId}:${port}`);
  }

  /** Title, colour stripe (a category key), icon and description of a group of the shown level. */
  setGroupInfo(groupId: string, patch: { title?: string; color?: string; icon?: string; description?: string; guide?: { does: string; steps: string[] } }): void {
    this.editLevel(
      (g) => ({ ...g, nodes: g.nodes.map((n) => (n.id === groupId && n.type === GROUP_TYPE ? { ...n, params: { ...n.params, ...patch } } : n)) }),
      `groupinfo:${groupId}:${Object.keys(patch).join(',')}`,
    );
  }

  /** Remove a port of a group (`groupId` of the shown level; default: the open group) and the wires that used it, inside and outside. */
  removeGroupPort(side: 'in' | 'out', port: string, groupId?: string): void {
    if (groupId) return this.editAt([...this.state.path, groupId], (g) => removeBoundaryPort(g, side, port));
    if (!this.state.path.length) return;
    this.editLevel((g) => removeBoundaryPort(g, side, port));
  }

  /** Add a group node made elsewhere (a saved node, an imported file) at a position: an editable copy, never a live link. */
  addGroupNode(group: NodeInstance, at: { x: number; y: number }, link?: AddMenuRequest['link']): string | null {
    const problems = validateGroupNode(group, this.registry);
    if (problems.length) {
      this.toast(`This group cannot be added: ${problems[0]}.`, 'error');
      return null;
    }
    const sdfProblem = sdfPlacementProblem(this.state.graph, this.state.path, [group], this.registry);
    if (sdfProblem) {
      this.toast(sdfProblem, 'info');
      return null;
    }
    const id = uid('g');
    const node: NodeInstance = { ...withoutProcessResults(structuredClone(group), this.clearOf), id, x: Math.round(at.x), y: Math.round(at.y), frame: undefined };
    this.editLevel((g) => {
      let next: GraphDoc = { ...g, nodes: [...g.nodes, node] };
      const def = defOf(this.registry, node);
      if (link && def) {
        // opened from a dragged wire: connect it to the first socket that fits, like any added node
        const ports = link.side === 'out' ? inputsAccepting(def, link.type) : outputsFeeding(def, link.type);
        for (const port of ports) {
          const from = link.side === 'out' ? { node: link.node, port: link.port } : { node: id, port };
          const to = link.side === 'out' ? { node: id, port } : { node: link.node, port: link.port };
          if (!connectError(next, this.registry, from, to)) {
            next = this.maskWay(next, connect(next, this.registry, from, to), from, to);
            break;
          }
        }
      }
      return next;
    });
    this.patch({ selection: [id], selectedFrame: null });
    return id;
  }

  /* -------------------------------- node presets -------------------------------- */

  openPresets(browse: PresetBrowse): void {
    this.patch({ presetBrowse: browse, dialog: 'nodePresets', addMenu: null, contextMenu: null });
  }

  /** The picked preset: swap the node the browser was opened on, or add it. */
  pickPreset(id: string): void {
    const b = this.state.presetBrowse;
    this.patch({ dialog: null, presetBrowse: null });
    const def = b && findPreset(b.kind, id);
    if (!b || !def) return;
    if (b.nodeId) return this.applyPreset(b.nodeId, b.kind, id);
    this.addGroupNode(presetGroup(def, this.registry), b.at ?? { x: 0, y: 0 }, b.link);
  }

  /**
   * Replace a node by a preset in one undo step: same place, same outgoing wires. A wire into a setting moves to the setting of the same
   * name; wires with no place are dropped and said.
   */
  applyPreset(nodeId: string, kind: string, id: string): void {
    const def = findPreset(kind, id);
    const old = this.level.nodes.find((n) => n.id === nodeId);
    if (!def || !old) return;
    const oldDef = defOf(this.registry, old);
    const group = presetGroup(def, this.registry);
    const settings = groupData(group).exposed;
    let dropped = 0;
    this.editLevel((g) => {
      const edges: Edge[] = [];
      for (const e of g.edges) {
        if (e.from.node === nodeId) edges.push({ ...e, from: { node: nodeId, port: 'out1' } });
        else if (e.to.node === nodeId) {
          const label = (oldDef?.params as Record<string, { label?: string }> | undefined)?.[e.to.port]?.label;
          const to = settings.find((x) => x.label === label);
          if (to) edges.push({ ...e, to: { node: nodeId, port: to.id } });
          else dropped++;
        } else edges.push(e);
      }
      const node: NodeInstance = { ...old, type: GROUP_TYPE, params: group.params };
      return { ...g, nodes: g.nodes.map((n) => (n.id === nodeId ? node : n)), edges };
    });
    this.patch({ selection: [nodeId], selectedFrame: null });
    if (dropped) this.toast(`${def.title} has no place for ${dropped} incoming wire${dropped === 1 ? '' : 's'}: removed.`, 'info', [{ label: 'Undo', run: () => this.undo() }]);
  }

  /* -------------------------------- frames -------------------------------- */

  groupSelection(): void {
    const { selection } = this.state;
    if (!selection.length) return;
    const palette = ['#5b8def', '#c77dff', '#4dd6a8', '#f2c14e', '#ef6f9c', '#58c4dd'];
    const id = uid('f');
    this.editLevel((g) => {
      const frames = g.frames ?? [];
      const frame: FrameBox = { id, label: 'Frame', color: palette[frames.length % palette.length] };
      return { ...g, frames: [...frames, frame], nodes: g.nodes.map((n) => (selection.includes(n.id) ? { ...n, frame: id } : n)) };
    });
    this.patch({ selectedFrame: id, selection: [] });
  }
  ungroup(frameId: string): void {
    this.editLevel((g) => ({
      ...g,
      frames: (g.frames ?? []).filter((f) => f.id !== frameId),
      nodes: g.nodes.map((n) => (n.frame === frameId ? { ...n, frame: undefined } : n)),
    }));
  }
  removeFromFrame(ids: readonly string[]): void {
    this.editLevel((g) => this.pruneFrames({ ...g, nodes: g.nodes.map((n) => (ids.includes(n.id) ? { ...n, frame: undefined } : n)) }));
  }
  setNodeFrame(ids: readonly string[], frame: string): void {
    this.editLevel((g) => ({ ...g, nodes: g.nodes.map((n) => (ids.includes(n.id) ? { ...n, frame } : n)) }));
  }
  updateFrame(id: string, patch: Partial<FrameBox>): void {
    this.commitLevel({ ...this.level, frames: (this.level.frames ?? []).map((f) => (f.id === id ? { ...f, ...patch } : f)) }, `frame:${id}:${Object.keys(patch)}`);
  }
  private pruneFrames(g: GraphDoc): GraphDoc {
    const used = new Set(g.nodes.map((n) => n.frame).filter(Boolean));
    return { ...g, frames: (g.frames ?? []).filter((f) => used.has(f.id)) };
  }

  autoLayout(onlySelection = false): void {
    const sel = this.state.selection;
    this.editLevel((g) => autoLayout(g, this.registry, onlySelection && sel.length > 1 ? new Set(sel) : undefined));
    void layoutFor;
  }

  /* ----------------------------------- ui --------------------------------- */

  setPrefs(p: Partial<UiPrefs>): void {
    const prefs = { ...this.state.prefs, ...p };
    this.patch({ prefs });
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ ...prefs, maximized: null }));
    } catch {
      /* ignore */
    }
  }
  /* ------------------------------ project tabs ------------------------------ */

  /** Boot: restore the tab list and load ONLY the active project. */
  async initProjects(): Promise<void> {
    const list = await this.io.projects.listOpen();
    let active = await this.io.projects.activeId();
    if (!active || !list.some((p) => p.id === active)) active = list[0]?.id ?? null;
    if (active && kindOf(list.find((p) => p.id === active))) {
      const sg = await this.io.projects.loadProject(active).catch(() => null);
      this.skipSave = true;
      this.loadGraph(sg ?? createGraph());
      await this.io.projects.setActive(active);
      this.patch({ projects: list, activeProject: active, mode: 'scan', scanStage: sg && sg.nodes.length ? 2 : 1 });
      return;
    }
    const g = active ? await this.io.projects.loadProject(active).catch(() => null) : null;
    if (active && g && g.schema === 'rsmps/graph' && g.version === 2) {
      this.skipSave = true;
      this.loadGraph(g);
      // stored process results (bakes, analyses) that no node of this project references any more: copies, undone bakes
      void this.io.processes.prune(active, g, { unreferenced: true }).catch(() => undefined);
      void this.io.freezeCatches?.prune(active, g).catch(() => undefined); // live catches nothing names any more (undone ones)
      await this.io.projects.setActive(active);
      this.patch({ projects: list, activeProject: active });
      this.offerUpgrade();
      return;
    }
    this.newGraph();
    const p = await this.io.projects.createProject(this.state.graph, this.state.graph.name);
    this.patch({ projects: await this.io.projects.listOpen(), activeProject: p.id });
  }

  async refreshProjects(): Promise<void> {
    const list = await this.io.projects.listOpen();
    const active = this.state.activeProject;
    this.patch({ projects: list.map((p) => (p.id === active ? { ...p, dirty: this.state.projects.find((x) => x.id === p.id)?.dirty || p.dirty } : p)) });
  }

  /** The active tab was edited: show its name and a dirty dot without waiting for storage. */
  touchActive(): void {
    const { activeProject, projects, graph } = this.state;
    if (!activeProject) return;
    const cur = projects.find((p) => p.id === activeProject);
    if (!cur || (cur.name === graph.name && cur.dirty)) return;
    this.patch({ projects: projects.map((p) => (p.id === activeProject ? { ...p, name: graph.name, dirty: true, updatedAt: Date.now() } : p)) });
  }

  /**
   * Saved state for live nodes (`NodeDef.persistState`): write what each such node last kept into its params, with NO undo step (the undo
   * history is left as it is: undoing an edit never takes the saved state back). Does nothing when the params already say the same.
   * Called on a timer, when the page is hidden and before a file is saved. Returns true when the graph changed.
   */
  persistLiveState(): boolean {
    const g = this.state.graph;
    const patches = persistPatches(g, this.registry, (id) => this.io.engine.lastStateOf(id), statefulNow);
    if (!patches.size) return false;
    this.applyGraph(withPersisted(g, patches));
    return true;
  }

  /**
   * Set one param WITHOUT an undo step (quietEdit: undo and redo never take it back). For values that are not something the user did:
   * a page's momentary taps and bookkeeping (a plugin's GM Screen). Top-level nodes only; an unknown node or a value already there does nothing.
   */
  setParamQuiet(nodeId: string, key: string, value: unknown): void {
    this.quietEdit((g) => {
      const n = g.nodes.find((x) => x.id === nodeId);
      if (!n || JSON.stringify(n.params[key]) === JSON.stringify(value)) return g;
      return { ...g, nodes: g.nodes.map((x) => (x.id === nodeId ? { ...x, params: { ...x.params, [key]: value } } : x)) };
    });
  }

  /** A read-only copy of what a live node (`keepsState`) last kept, or null. For plugin overlays that draw live positions. */
  liveStateOf(nodeId: string): unknown {
    return this.io.engine.lastStateOf(nodeId);
  }

  /** Save the live project with a fresh thumbnail (when leaving it) and wait until it is written. */
  private async saveWithThumb(): Promise<void> {
    this.persistLiveState();
    const id = this.state.activeProject;
    if (!id) return;
    const blob = await this.io.player.snapshot().catch(() => null);
    this.io.projects.saveProject(id, this.state.graph, blob ?? undefined);
    await this.io.projects.flush();
  }

  /** Make a tab live: only one graph is ever in memory. Undo history is cleared (per tab session). */
  async switchTo(id: string): Promise<void> {
    const s = this.state;
    if (id === s.activeProject || s.switching) return;
    const target = s.projects.find((p) => p.id === id);
    this.patch({ switching: target?.name ?? 'project', addMenu: null, contextMenu: null, namePrompt: null });
    try {
      await this.saveWithThumb();
      const g = await this.io.switchProject(id);
      this.skipSave = true;
      const scan = kindOf(target);
      if (g) this.loadGraph(g);
      else if (scan) this.loadGraph(createGraph());
      else this.newGraph();
      this.patch({ activeProject: id, switching: null, mode: scan ? 'scan' : 'edit', scanStage: scan && g && g.nodes.length ? 2 : 1 });
      await this.refreshProjects();
      if (!scan) this.offerUpgrade();
      try {
        if (!localStorage.getItem('rsmps.ui.tabUndoNote')) {
          localStorage.setItem('rsmps.ui.tabUndoNote', '1');
          this.toast('Undo history belongs to this session of a tab: switching tabs clears it, so background tabs use no memory.', 'info');
        }
      } catch {
        /* ignore */
      }
    } catch (err) {
      this.patch({ switching: null });
      this.toast(`Could not switch tab: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /* ------------------------- older-version projects ------------------------- */

  /** Projects (by id) already asked about in this session: "Keep as it was" is remembered, the top-bar chip reopens the question. */
  private upgradeAsked = new Set<string>();

  /** True when the open project was made for an older edition than this build. */
  get isOldEdition(): boolean {
    return isOlder(this.state.graph);
  }

  /** Ask what to do with the open project when it is from an older edition (once per project per session, unless `force`). */
  offerUpgrade(force = false): void {
    const id = this.state.activeProject;
    if (!id || !isOlder(this.state.graph)) return;
    if (!force && this.upgradeAsked.has(id)) return;
    this.upgradeAsked.add(id);
    this.patch({ dialog: 'upgrade', upgradeResult: null, addMenu: null, contextMenu: null });
  }

  /** What converting the open project would change (plain-word lines per step). */
  upgradePreview(): { title: string; changes: string[] }[] {
    try {
      return previewUpgrade(this.state.graph);
    } catch {
      return [];
    }
  }

  closeUpgrade(): void {
    this.patch({ dialog: null, upgradeResult: null });
  }

  /** "Convert a copy": the original stays as it is; the converted copy opens in a new tab. */
  async convertCopy(): Promise<void> {
    try {
      const { doc, report } = runUpgrade(this.state.graph);
      this.patch({ dialog: null });
      await this.newProjectTab({ ...doc, name: `${doc.name} (converted)` });
      this.patch({ dialog: 'upgrade', upgradeResult: report });
    } catch (err) {
      this.toast(`Could not convert: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** "Convert": a backup first, then the open project is converted in one undo step. */
  async convertInPlace(): Promise<void> {
    const id = this.state.activeProject;
    try {
      if (id) await this.io.projects.recordBackup(id, this.state.graph);
      const { doc, report } = runUpgrade(this.state.graph);
      this.commit(doc);
      this.patch({ dialog: 'upgrade', upgradeResult: report });
    } catch (err) {
      this.toast(`Could not convert: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** New tab (starter graph, or the given document) and switch to it. */
  async newProjectTab(graph?: GraphDoc, kind?: 'graph' | 'game'): Promise<void> {
    if (this.state.switching) return;
    kind ??= graph?.kind === 'game' ? 'game' : 'graph'; // a game file opens as a game tab
    if (graph?.kind) graph = withoutKind(graph); // the tab's own kind lives in the session meta, not in the stored graph
    this.patch({ switching: graph?.name ?? 'new project' });
    try {
      await this.saveWithThumb();
      const doc = graph ?? this.makeStarterGraph('Untitled');
      const p = await this.io.projects.createProject(doc, doc.name, kind);
      const g = (await this.io.switchProject(p.id)) ?? doc;
      this.skipSave = true;
      this.loadGraph(g);
      this.patch({ activeProject: p.id, switching: null, mode: 'edit', namePrompt: isDefaultProjectName(doc.name) ? p.id : null });
      await this.refreshProjects();
      this.offerUpgrade();
    } catch (err) {
      this.patch({ switching: null });
      this.toast(`Could not create the tab: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** A game is an ordinary graph tab with a Play button (kind 'game'); it starts with a car you can drive. */
  async newGameTab(): Promise<void> {
    await this.newProjectTab(starterGameGraph(), 'game');
  }

  /** A scan is a tab of its own kind (needs the newer project storage). */
  async newScanTab(): Promise<void> {
    if (this.state.switching) return;
    this.patch({ switching: 'new scan' });
    try {
      await this.saveWithThumb();
      const p = await createScanProject(this.io, 'Scan');
      await this.io.switchProject(p.id);
      this.skipSave = true;
      this.loadGraph(createGraph());
      this.patch({ activeProject: p.id, switching: null, mode: 'scan', scanStage: 1 });
      await this.refreshProjects();
    } catch (err) {
      this.patch({ switching: null });
      this.toast(`Could not create the scan tab: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  openTimeline(id: string | null): void {
    this.patch({ timelineNode: id });
  }

  /* ------------------------------- recording ------------------------------- */

  armTrack(nodeId: string, target: { track: string; kind: 'audio' | 'midi' } | null): void {
    this.io.audio.arm(nodeId, target);
    this.patch({ armed: target ? { nodeId, ...target } : null });
  }

  /** Record from a click: starts audio if needed, then capture (count-in and transport are handled by the IO layer). */
  async startRecording(): Promise<void> {
    try {
      await this.io.audio.record();
    } catch (err) {
      this.toast(`Could not start recording: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** Stop, store the audio and put the take on the armed track (one undo step). */
  async stopRecording(): Promise<void> {
    const armed = this.state.armed;
    try {
      const r = await this.io.audio.stop();
      if (!r) {
        if (armed) this.toast('Nothing was recorded. Play a note or some sound after pressing Record.', 'info');
        return;
      }
      if (!armed) return;
      const node = this.state.graph.nodes.find((n) => n.id === armed.nodeId);
      if (!node) return;
      const tl = normalizeTimeline(node.params.clips);
      const trackName = tl.tracks.find((t) => t.id === armed.track)?.name ?? 'Take';
      const mode = (String(node.params.loopRecordMode ?? 'overdub') as LoopRecordMode);
      const res = applyTake(tl, r.take, { mode, assetIds: r.assets.map((a) => a.id), name: trackName });
      this.setParam(armed.nodeId, 'clips', res.timeline);
      this.toast(`Recorded ${r.take.kind === 'midi' ? 'MIDI' : 'audio'} on "${trackName}"`, 'ok');
    } catch (err) {
      this.toast(`Recording failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** One-click record source for a Timeline node: Microphone -> recordAudio or MIDI Keyboard -> recordMidi (guarded by the registry). */
  addRecordSource(nodeId: string, kind: 'audio' | 'midi'): void {
    const node = this.level.nodes.find((n) => n.id === nodeId);
    const type = kind === 'audio' ? 'microphone' : 'midi-keyboard';
    const def = this.registry.get(type);
    if (!node || !def) return this.toast(`The "${type}" node is not available.`, 'error');
    const outPort = kind === 'audio' ? 'tap' : Object.keys(def.outputs)[0];
    this.editLevel((g) => {
      const added = addNode(g, this.registry, type, { x: node.x - 260, y: node.y + (kind === 'audio' ? 0 : 160) });
      return connect(added.graph, this.registry, { node: added.node.id, port: outPort }, { node: nodeId, port: kind === 'audio' ? 'recordAudio' : 'recordMidi' });
    });
  }

  /** The hidden working sequence owned by the active scan tab (created by `io.scan.attach`). */
  scanAsset(): AssetInfo | undefined {
    const id = this.state.activeProject;
    return this.io.library.list({ includeHidden: true }).find((a) => (a as { owner?: string }).owner === id);
  }

  /** Every hidden working sequence of the active scan tab (one per paper layer). */
  scanAssets(): AssetInfo[] {
    const id = this.state.activeProject;
    return this.io.library.list({ includeHidden: true }).filter((a) => (a as { owner?: string }).owner === id);
  }

  setScanStage(stage: 1 | 2): void {
    if (stage === 2 && !this.ensureScanGraph()) return;
    this.patch({ scanStage: stage });
  }

  /**
   * First visit to stage 2: build the scan project's own clean-up chain from the node types that exist right now.
   * Nodes carry labels so the Quick settings strip can find them.
   */
  ensureScanGraph(): boolean {
    if (this.state.graph.nodes.length) return true;
    const asset = this.scanAsset();
    if (!asset) {
      this.toast('Add photos first: the clean-up graph works on the recovered frames.', 'info');
      return false;
    }
    const layers = this.scanAssets();
    if (layers.length > 1) {
      // sheets with several paper layers: one source per layer, stacked with alpha
      const lg = buildLayeredScanGraph(this.registry, this.state.projects.find((p) => p.id === this.state.activeProject)?.name ?? 'Scan', layers);
      if (lg) {
        this.loadGraph(lg);
        return true;
      }
    }
    const src = sourceDefFor(this.registry, asset.kind === 'image' ? 'image' : 'video');
    const out = this.registry.list().find((d) => d.category === 'output' && (d.params as Record<string, { type: string }>).kind?.type === 'enum' && 'codec' in d.params);
    if (!src || !out) {
      this.toast('The Media In or Output node type is not available.', 'error');
      return false;
    }
    let g = createGraph(this.state.projects.find((p) => p.id === this.state.activeProject)?.name ?? 'Scan');
    g = { ...g, project: { ...g.project, width: asset.width, height: asset.height, fps: asset.fps || 12, duration: asset.duration || g.project.duration, loop: false } };
    const chain: { id: string; label: string; params: Record<string, unknown> }[] = [{ id: src.def.id, label: 'Scanned frames', params: { [src.key]: [asset.id] } }];
    // rotoscope sheets: take the printed guide out first ("Keep only what I drew")
    const removal = guideRemovalStep(this.registry, asset);
    if (removal) chain.push(removal);
    // newer chain: paper-clean -> levels -> upscale-smart; older registries fall back to levels -> resize
    if (this.registry.get('paper-clean')) chain.push({ id: 'paper-clean', label: 'Clean paper', params: {} });
    if (this.registry.get('levels')) chain.push({ id: 'levels', label: 'Contrast', params: {} });
    if (this.registry.get('upscale-smart')) chain.push({ id: 'upscale-smart', label: 'Upscale', params: { mode: 'lineart', by: 'height', height: asset.height } });
    else if (this.registry.get('resize')) chain.push({ id: 'resize', label: 'Upscale', params: { mode: 'height', height: asset.height, filter: 'area' } });
    chain.push({ id: out.id, label: 'Export', params: { kind: 'video', name: 'scan' } });
    let prev: { node: string; port: string } | null = null;
    let x = 0;
    for (const c of chain) {
      const added = addNode(g, this.registry, c.id, { x, y: 0 }, c.params);
      g = { ...added.graph, nodes: added.graph.nodes.map((n) => (n.id === added.node.id ? { ...n, label: c.label } : n)) };
      const d = this.registry.get(c.id)!;
      if (prev) {
        const to = Object.keys(d.inputs).find((k) => (d.inputs as InputSchema)[k].type === 'image');
        if (to) g = connect(g, this.registry, prev, { node: added.node.id, port: to });
      }
      const o = Object.keys(d.outputs)[0];
      prev = o ? { node: added.node.id, port: o } : null;
      x += 280;
    }
    this.loadGraph(g);
    return true;
  }

  /** A graph project with Media In (this asset) -> Output, opened in a new tab. */
  async openAssetInNewProject(assetId: string, name: string): Promise<void> {
    const info = this.io.library.list().find((a) => a.id === assetId);
    const src = info && sourceDefFor(this.registry, info.kind === 'image' ? 'image' : 'video');
    if (!info || !src) return this.toast('That media is not available.', 'error');
    let g = withCurrentEdition(createGraph(name));
    g = { ...g, project: { ...g.project, width: info.width, height: info.height, fps: info.fps || 12, duration: info.duration || g.project.duration } };
    const a = addNode(g, this.registry, src.def.id, { x: 0, y: 0 }, { [src.key]: [assetId] });
    const out = this.registry.list().find((d) => d.category === 'output' && Object.values(d.inputs as InputSchema).some((i) => i.type === 'image'));
    let doc = a.graph;
    if (out) {
      const b = addNode(doc, this.registry, out.id, { x: 330, y: 0 });
      doc = connect(b.graph, this.registry, { node: a.node.id, port: Object.keys(src.def.outputs)[0] }, { node: b.node.id, port: Object.keys(out.inputs).find((k) => (out.inputs as InputSchema)[k].type === 'image')! });
    }
    await this.newProjectTab(doc);
  }

  /** `quiet`: no "Closed …" note (Close all says it once). The project stays saved either way and can be reopened. */
  async closeTab(id: string, quiet = false, support = true): Promise<void> {
    const s = this.state;
    if (s.switching) return;
    const closing = s.projects.find((p) => p.id === id);
    try {
      if (id === s.activeProject) await this.saveWithThumb();
      else await this.io.projects.flush();
      const next = await this.io.projects.closeProject(id);
      if (id === s.activeProject) {
        if (next) {
          this.patch({ activeProject: null });
          await this.switchTo(next);
        } else {
          this.patch({ activeProject: null, projects: [] });
          await this.newProjectTab();
        }
      } else await this.refreshProjects();
      if (!quiet) this.toast(`Closed "${closing?.name ?? 'project'}"`, 'info', [{ label: 'Reopen', run: () => void this.reopenProject(id) }]);
      if (support) setTimeout(() => this.maybeSupport('close'), 600);
    } catch (err) {
      this.toast(`Could not close the tab: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  async reopenProject(id: string): Promise<void> {
    if (this.state.switching) return;
    try {
      await this.saveWithThumb();
      const p = await this.io.projects.reopen(id);
      if (!p) return this.toast('That project is no longer available.', 'error');
      this.patch({ switching: p.name });
      const g = await this.io.switchProject(p.id);
      this.skipSave = true;
      const scan = kindOf(p);
      if (g) this.loadGraph(g);
      else if (scan) this.loadGraph(createGraph());
      this.patch({ activeProject: p.id, switching: null, mode: scan ? 'scan' : 'edit', scanStage: scan && g && g.nodes.length ? 2 : 1 });
      await this.refreshProjects();
      if (!scan) this.offerUpgrade();
    } catch (err) {
      this.patch({ switching: null });
      this.toast(`Could not reopen: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** The "name it" offer on a new project was answered or skipped. */
  dismissNamePrompt(): void {
    if (this.state.namePrompt) this.patch({ namePrompt: null });
  }

  async renameTab(id: string, name: string): Promise<void> {
    if (this.state.namePrompt === id) this.patch({ namePrompt: null });
    const n = name.trim() || 'Untitled';
    const isScan = kindOf(this.state.projects.find((p) => p.id === id));
    if (id === this.state.activeProject && !isScan) this.setName(n);
    else await this.io.projects.renameProject(id, n);
    this.patch({ projects: this.state.projects.map((p) => (p.id === id ? { ...p, name: n } : p)) });
  }

  async duplicateTab(id: string): Promise<void> {
    if (id === this.state.activeProject) await this.saveWithThumb();
    await this.io.projects.duplicateProject(id);
    await this.refreshProjects();
  }

  async reorderTabs(ids: string[]): Promise<void> {
    this.patch({ projects: ids.map((i) => this.state.projects.find((p) => p.id === i)!).filter(Boolean) });
    await this.io.projects.reorderOpen(ids);
  }

  /** Export the open game as a playable web game (.zip with an index.html). Resolves to a plain-words problem, or null when the file was handed to the browser. */
  async exportWebGame(): Promise<string | null> {
    if (!isGameProject(this.state, this.registry)) return 'Open a game to export it as a web game.';
    const g = this.state.graph;
    const title = g.name || 'My game';
    try {
      const { zip, missing } = await buildWebGameZip(g, this.registry, this.io.library, title, document.baseURI);
      const file = `${title.trim().replace(/[^\w\- ]+/g, '').replace(/\s+/g, '-').toLowerCase() || 'game'}-web.zip`;
      download(file, zip, 'application/zip');
      const mb = (zip.size / 1048576).toFixed(1);
      this.toast(missing.length ? `Web game saved (${mb} MB), but ${missing.length} picture or sound file${missing.length === 1 ? ' was' : 's were'} missing from Media and left out.` : `Web game saved (${mb} MB). Upload it to itch.io as an HTML5 game, or unzip it onto any web server.`, missing.length ? 'info' : 'ok');
      return null;
    } catch (err) {
      const m = err instanceof Error ? err.message : String(err);
      this.toast(m, 'error');
      return m;
    }
  }

  private settingWallpaper = false;

  /** File → Set as wallpaper (Windows desktop app): the open project runs behind the desktop icons (docs/WALLPAPER.md). */
  async setAsWallpaper(): Promise<void> {
    if (this.settingWallpaper) return;
    const g = this.state.graph;
    const output = gameOutputId(g, this.registry);
    const nothing = 'There is no picture to show yet. Connect a picture to an Output node, then try again.';
    if (!output) {
      this.toast(nothing, 'error');
      return;
    }
    const preparing = 'Preparing the wallpaper…';
    this.settingWallpaper = true;
    this.toast(preparing, 'info', undefined, true);
    const done = () => {
      for (const t of this.state.toasts) if (t.text === preparing) this.dismissToast(t.id);
    };
    try {
      // an Output with nothing to show (an empty Media In) would leave the wallpaper waiting for a first picture for ever
      if (!(await this.io.player.grabNode(output, undefined, 64))) {
        done();
        this.toast(nothing, 'error');
        return;
      }
      const { game, media, missing } = await packGame(g, this.registry, this.io.library, g.name || 'My wallpaper');
      await setWallpaper(game, media);
      done();
      const live = webGameLiveNodes(g, this.registry);
      const notes = [
        'This is now your wallpaper. Pause or stop it from the RSMPS icon near the clock.',
        ...(live.length ? [`These nodes will not work in a wallpaper: ${live.join(', ')}.`] : []),
        ...(missing.length ? [`${missing.length} picture or sound file${missing.length === 1 ? ' was' : 's were'} missing from Media and left out.`] : []),
      ];
      // a warning stays until it is read
      this.toast(notes.join(' '), notes.length > 1 ? 'info' : 'ok', undefined, notes.length > 1);
    } catch (err) {
      done();
      this.toast(`Could not set the wallpaper: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      this.settingWallpaper = false;
    }
  }

  async stopLiveWallpaper(): Promise<void> {
    try {
      await stopWallpaper();
      this.toast('Wallpaper stopped.', 'ok');
    } catch (err) {
      this.toast(`Could not stop the wallpaper: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** Write the active project to a file; the tab's dirty dot clears when that succeeds. */
  async saveFile(): Promise<void> {
    const id = this.state.activeProject;
    this.persistLiveState();
    try {
      await this.io.projects.saveToFile(isGameTab(this.state) ? { ...withoutKind(this.state.graph), kind: 'game' } : withoutKind(this.state.graph));
      if (id) {
        await this.io.projects.markSaved(id);
        this.patch({ projects: this.state.projects.map((p) => (p.id === id ? { ...p, dirty: false } : p)) });
      }
      this.toast('Project saved', 'ok');
    } catch (err) {
      if (!(err instanceof DOMException && err.name === 'AbortError')) this.toast(`Could not save: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** File → Save with media: the project and every file it uses as one `.rsmps.zip` download. Clears the dirty dot like Save. */
  async saveWithMedia(): Promise<void> {
    if (this.exportBusy) {
      this.toast(this.exportBusy, 'info');
      return;
    }
    const id = this.state.activeProject;
    this.persistLiveState();
    const graph: GraphDoc = isGameTab(this.state) ? { ...withoutKind(this.state.graph), kind: 'game' } : withoutKind(this.state.graph);
    const ac = new AbortController();
    this.exportAbort = ac;
    this.patch({ exportJob: { label: 'Packing…', fraction: 0 } });
    try {
      const { packProject } = await import('../../io/project-package');
      const res = await packProject(
        graph,
        this.registry,
        async (asset) => {
          const rec = this.io.library.assetRecord(asset);
          return rec && { name: rec.info.name, kind: rec.info.kind, blob: rec.blob, frames: rec.frames, fps: rec.info.fps };
        },
        { signal: ac.signal, onProgress: (fraction, label) => this.patch({ exportJob: { label, fraction } }) },
      );
      const name = (graph.name || 'project').replace(/[\\/:*?"<>|]/g, '_').trim() || 'project';
      download(`${name}.rsmps.zip`, res.blob, 'application/zip');
      if (id) {
        await this.io.projects.markSaved(id);
        this.patch({ projects: this.state.projects.map((p) => (p.id === id ? { ...p, dirty: false } : p)) });
      }
      const left = res.missing ? ` ${res.missing} file${res.missing === 1 ? ' was' : 's were'} missing and left out.` : '';
      this.toast(`Project saved with ${res.files} file${res.files === 1 ? '' : 's'} (${(res.blob.size / 1048576).toFixed(1)} MB).${left}`, res.missing ? 'info' : 'ok');
    } catch (err) {
      if (!ac.signal.aborted) this.toast(`Could not save: ${err instanceof Error ? err.message : String(err)}`, 'error');
    } finally {
      this.exportAbort = null;
      this.patch({ exportJob: null });
    }
  }

  /** File → Open: the file becomes a NEW tab. */
  async openFileTab(): Promise<void> {
    try {
      const opened = await this.io.projects.openFromFile();
      if (!opened) return;
      // somebody else's file: nodes that would load from the internet start switched off until the user says yes
      const { graph: g, held } = holdRemoteNodes(opened, this.registry);
      await this.newProjectTab(g);
      if (held.length) setRemoteHold({ held, projectId: this.state.activeProject });
      const lost = this.io.projects.lastOpenMissing;
      if (lost) this.toast(`${lost} file${lost === 1 ? ' was' : 's were'} not in the package, so ${lost === 1 ? 'its node is' : 'their nodes are'} empty.`, 'info');
    } catch (err) {
      this.toast(`Could not open: ${err instanceof Error ? err.message : String(err)}`, 'error');
    }
  }

  /** "Turn them on" after opening a file: switches exactly the held nodes back on, one undo step. */
  releaseRemote(held: readonly HeldNode[]): void {
    this.commit(releaseHeld(this.state.graph, held));
  }

  /* -------------------------------- export --------------------------------- */

  private exportAbort: AbortController | null = null;
  /**
   * Set while something else renders through the exporter (the Recorder rendering a take): an Export started then would render at
   * the same time on the same GPU, so it is refused with this message.
   */
  exportBlocked: string | null = null;
  /** Why nothing else may render through the exporter right now (an export or a take is running), or null. */
  get exportBusy(): string | null {
    return this.exportAbort ? 'An export is already running.' : this.exportBlocked;
  }
  private supportShown = new Set<string>();

  /** Each trigger shows its prompt at most once EVER (flag set when shown), never in safe mode or over another prompt. */
  maybeSupport(kind: 'export' | 'close'): void {
    if (hideSupportLinks() || /[?&]safe/.test(location.search) || this.state.supportPrompt || this.supportShown.has(kind)) return;
    const key = 'rsmps.ui.support.' + kind;
    try {
      if (localStorage.getItem(key)) return;
      localStorage.setItem(key, '1');
    } catch {
      /* storage unavailable: the per-session guard above still limits it to once */
    }
    this.supportShown.add(kind);
    this.patch({ supportPrompt: kind });
  }
  dismissSupport(): void {
    if (this.state.supportPrompt) this.patch({ supportPrompt: null });
  }

  exportPrefs(projectId: string | null): { items: 'current' | 'all'; zip: boolean; renderQuality: 'proxy' | 'high' } {
    try {
      const all = JSON.parse(localStorage.getItem('rsmps.ui.exportPrefs') ?? '{}');
      return { items: 'current', zip: true, renderQuality: 'high', ...(all[projectId ?? ''] ?? {}) };
    } catch {
      return { items: 'current', zip: true, renderQuality: 'high' };
    }
  }
  setExportPrefs(projectId: string | null, p: Partial<{ items: 'current' | 'all'; zip: boolean; renderQuality: 'proxy' | 'high' }>): void {
    try {
      const all = JSON.parse(localStorage.getItem('rsmps.ui.exportPrefs') ?? '{}');
      all[projectId ?? ''] = { ...this.exportPrefs(projectId), ...p };
      localStorage.setItem('rsmps.ui.exportPrefs', JSON.stringify(all));
    } catch {
      /* ignore */
    }
    this.patch({ toasts: this.state.toasts }); // re-render subscribers that read prefs
  }

  /** Render and download. `outputs: []` means every enabled output. No dialog: progress is a floating bar. */
  async runExport(outputs: string[], items: 'current' | 'all', zip?: boolean, audioFormat?: 'wav' | 'm4a' | 'webm'): Promise<void> {
    const prefs = this.exportPrefs(this.state.activeProject);
    await this.runExportGraph(this.state.graph, outputs, items, this.state.item, zip ?? prefs.zip, audioFormat, prefs.renderQuality);
  }

  /** Export any graph (e.g. a throwaway one) through the floating progress bar. Resolves true on success. */
  async runExportGraph(graph: GraphDoc, outputs: string[], items: 'current' | 'all', item: number, zip: boolean, audioFormat?: 'wav' | 'm4a' | 'webm', renderQuality?: 'proxy' | 'high'): Promise<boolean> {
    if (this.exportAbort) {
      this.toast('An export is already running.', 'info');
      return false;
    }
    if (this.exportBlocked) {
      this.toast(this.exportBlocked, 'info');
      return false;
    }
    const s = { graph, item };
    // Process mode: an export must never silently contain a stand-in (a placeholder card, an unanalysed Track...).
    let runProcesses = false;
    // A High quality render runs on a copy with the best settings: what it needs to run first is judged on that copy.
    const pending = this.io.processes.pending(renderQuality === 'high' ? bestQualityGraph(graph, this.registry).graph : graph, outputs);
    if (pending.length) {
      // the app's own dialog (Esc or a click outside = no), not the browser's confirm
      const ok = await this.ask({
        title: 'Run processes first?',
        text: `Before exporting, ${pending.length === 1 ? 'a process has' : `${pending.length} processes have`} to run, otherwise the export would contain a stand-in instead of the real result:`,
        items: pending.map((p) => `${p.label}: ${p.title}, ${p.state}`),
        ok: `Run ${pending.length === 1 ? 'it' : 'them'}, then export`,
        cancel: 'Cancel',
      });
      if (!ok) {
        this.toast('Export canceled: run the processes first (Process button in the inspector).', 'info');
        return false;
      }
      runProcesses = true;
    }
    const ac = new AbortController();
    this.exportAbort = ac;
    this.patch({ exportJob: { label: 'Starting…', fraction: 0 } });
    try {
      const files = await this.io.exporter.run({
        graph: s.graph,
        outputs,
        items,
        item: s.item,
        zip,
        ...(audioFormat ? { audioFormat } : {}),
        ...(renderQuality ? { renderQuality } : {}),
        signal: ac.signal,
        runProcesses,
        // Results go into the nodes too (one undo step each), so the next export does not run them again. Throwaway graphs are not edited.
        onProcessResult: (nodeId, result) => {
          if (graph === this.state.graph) this.edit((g) => withProcessResult(g, this.registry, nodeId, result));
        },
        onProgress: (p) => this.patch({ exportJob: { label: p.label, fraction: p.fraction } }),
      });
      if (ac.signal.aborted) throw new DOMException('Aborted', 'AbortError');
      this.io.exporter.download(files);
      const saved = files.filter((f) => f.savedPath).map((f) => f.savedPath as string); // FFmpeg formats are saved by the desktop app's Save dialog
      this.toast(saved.length === 1 && files.length === 1 ? `Saved ${saved[0]}` : `Exported ${files.length} file${files.length === 1 ? '' : 's'}${saved.length ? ` (${saved.length} saved to the places you chose)` : ''}`, 'ok');
      setTimeout(() => this.maybeSupport('export'), 1200);
      return true;
    } catch (err) {
      if (ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) this.toast('Export canceled', 'info');
      else this.toast(`Export failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
      return false;
    } finally {
      this.exportAbort = null;
      this.patch({ exportJob: null });
    }
  }
  /**
   * "Export website": the Page node's site as a .zip (HTML, CSS and the wired pictures and videos), through the same progress bar and
   * Cancel as any export. The pictures are rendered from a temporary graph (io/site/bake.ts); the project is not changed.
   */
  async exportWebsite(nodeId: string): Promise<boolean> {
    if (this.exportBusy) {
      this.toast(this.exportBusy, 'info');
      return false;
    }
    const graph = this.state.graph;
    const ac = new AbortController();
    this.exportAbort = ac;
    this.patch({ exportJob: { label: 'Starting…', fraction: 0 } });
    try {
      const deps: BakeDeps = {
        ...ioBakeDeps(this.io),
        prepare: async (temp, outputs, signal) => {
          const pending = this.io.processes.pending(temp, outputs);
          if (!pending.length) return temp;
          const ok = await this.ask({
            title: 'Run processes first?',
            text: `Before exporting, ${pending.length === 1 ? 'a process has' : `${pending.length} processes have`} to run, otherwise the website would show a stand-in instead of the real result:`,
            items: pending.map((p) => `${p.label}: ${p.title}, ${p.state}`),
            ok: `Run ${pending.length === 1 ? 'it' : 'them'}, then export`,
            cancel: 'Cancel',
          });
          if (!ok) throw new DOMException('Aborted', 'AbortError');
          return this.io.processes.runPending(temp, outputs, {
            signal,
            item: this.state.item,
            onResult: (id, result) => this.edit((g) => withProcessResult(g, this.registry, id, result)),
            onProgress: (p) => this.patch({ exportJob: { label: p.label, fraction: 0 } }),
          });
        },
      };
      if (graph.nodes.find((n) => n.id === nodeId)?.params.layout === 'live') {
        const live = await buildLiveZip(this.io, deps, graph, nodeId, {
          item: this.state.item,
          signal: ac.signal,
          renderQuality: this.exportPrefs(this.state.activeProject).renderQuality,
          onProgress: (p) => this.patch({ exportJob: p }),
        });
        if (ac.signal.aborted) throw new DOMException('Aborted', 'AbortError');
        download(live.fileName, live.zip, 'application/zip');
        const said = [
          `Website saved: ${Math.round(live.programBytes / 1024)} KB before media, ${(live.zip.size / 1048576).toFixed(1)} MB in total. Put the unzipped folder on a web host.`,
          ...(live.baked.length ? [`Turned into video or picture, because they cannot run live: ${live.baked.join(', ')}.`] : []),
          ...live.notes,
        ];
        this.toast(said.join(' '), live.notes.length || live.baked.length ? 'info' : 'ok');
        setTimeout(() => this.maybeSupport('export'), 1200);
        return true;
      }
      const { zip, fileName, loopSeconds } = await buildWebsiteZip(deps, graph, nodeId, {
        item: this.state.item,
        signal: ac.signal,
        renderQuality: this.exportPrefs(this.state.activeProject).renderQuality,
        onProgress: (p) => this.patch({ exportJob: p }),
      });
      download(fileName, zip, 'application/zip');
      const mb = zip.size / 1048576;
      const warn = mb > 50 ? ' That is a big website: a smaller Media size or a shorter loop makes it lighter.' : loopSeconds > 30 ? ' The loop is over 30 s, so the page may load slowly.' : '';
      this.toast(`Website saved (${mb < 0.1 ? '<0.1' : mb.toFixed(1)} MB). Unzip it and open index.html.${warn}`, warn ? 'info' : 'ok');
      setTimeout(() => this.maybeSupport('export'), 1200);
      return true;
    } catch (err) {
      if (ac.signal.aborted || (err instanceof DOMException && err.name === 'AbortError')) this.toast('Export canceled', 'info');
      else this.toast(`Export failed: ${err instanceof Error ? err.message : String(err)}`, 'error');
      return false;
    } finally {
      this.exportAbort = null;
      this.patch({ exportJob: null });
    }
  }

  /**
   * "Add a destination > Web page": a new Page node with the Output's picture wired into its first media slot, selected so the viewer
   * shows the page. One undo step. Returns the Page's id, or null when nothing is wired into the Output.
   */
  addWebPageFrom(outputId: string): string | null {
    const out = this.state.graph.nodes.find((n) => n.id === outputId);
    const wire = this.state.graph.edges.find((e) => e.to.node === outputId && e.to.port === 'image');
    if (!out || !wire) {
      this.toast('Wire a picture into this Output first, then add the web page.', 'info');
      return null;
    }
    let id: string | null = null;
    this.edit((g) => {
      const added = addNode(g, this.registry, PAGE_TYPE, { x: out.x, y: out.y + 260 });
      id = added.node.id;
      return addBlocksForNewWires(g, connect(added.graph, this.registry, wire.from, { node: id, port: mediaPort(1) }));
    });
    if (id) {
      this.select([id]);
      this.setViewed(id); // the viewer shows the page right away
    }
    return id;
  }

  /** Set the active output's export type (undoable) and export just that output now. */
  exportAs(kind: string): void {
    const id = resolveActiveOutput(this.state, this.registry);
    if (!id) return this.toast('There is no output node.', 'error');
    this.setParam(id, 'kind', kind);
    void this.runExport([id], 'current');
  }
  cancelExport(): void {
    this.exportAbort?.abort();
  }

  private confirmResolve: ((ok: boolean) => void) | null = null;

  /** Ask a yes / no question in the app's dialog. Resolves false when dismissed (Esc, the scrim) or when another question replaces it. */
  ask(req: ConfirmRequest): Promise<boolean> {
    this.confirmResolve?.(false);
    return new Promise<boolean>((resolve) => {
      this.confirmResolve = resolve;
      this.patch({ confirm: req });
    });
  }
  /** The dialog's answer. */
  answer(ok: boolean): void {
    const r = this.confirmResolve;
    this.confirmResolve = null;
    this.patch({ confirm: null });
    r?.(ok);
  }

  /** "Save group as node…" for a group node (full path id). */
  openSaveNode(groupFullId: string): void {
    this.patch({ saveNodeTarget: groupFullId, dialog: 'saveNode', addMenu: null, contextMenu: null });
  }

  openSocketPicker(req: EditorState['socketPicker']): void {
    this.patch({ socketPicker: req, addMenu: null, contextMenu: null });
  }
  setMode(mode: 'edit' | 'scan'): void {
    this.patch({ mode, addMenu: null, contextMenu: null });
  }
  openAddMenu(req: AddMenuRequest | null): void {
    this.patch({ addMenu: req, contextMenu: null });
  }
  openContextMenu(req: ContextMenuRequest | null): void {
    this.patch({ contextMenu: req, addMenu: null });
  }
  openDialog(d: DialogId): void {
    this.patch({ dialog: d, addMenu: null, contextMenu: null });
  }
  toast(text: string, kind: Toast['kind'] = 'info', actions?: Toast['actions'], sticky?: boolean): void {
    const id = ++this.toastId;
    // the same message never stacks: it replaces the one on screen with a ×N counter (and a fresh timer)
    const dup = actions ? undefined : this.state.toasts.find((t) => t.text === text && t.kind === kind && !t.actions);
    const rest = this.state.toasts.filter((t) => t !== dup);
    // a sticky one is never pushed out by later messages
    const held = rest.filter((t) => t.sticky);
    this.patch({ toasts: [...held, ...rest.filter((t) => !t.sticky).slice(-3), { id, kind, text, actions, sticky, count: dup ? (dup.count ?? 1) + 1 : undefined }] });
    if (sticky) return;
    // a phone shows one message at a time over the project bar: a plain offer (Reopen) does not sit there as long
    const phone = typeof document !== 'undefined' && document.documentElement?.dataset.vp === 'phone';
    setTimeout(() => this.dismissToast(id), actions ? (phone && kind === 'info' ? 5000 : 20000) : kind === 'error' ? 7000 : 3000);
  }
  dismissToast(id: number): void {
    this.patch({ toasts: this.state.toasts.filter((t) => t.id !== id) });
  }
  private pushRecent(type: string) {
    try {
      const list = [type, ...getRecent().filter((t) => t !== type)].slice(0, 8);
      localStorage.setItem(RECENT_KEY, JSON.stringify(list));
    } catch {
      /* ignore */
    }
  }
}
