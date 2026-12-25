import { canSaveModel, modelSaveBlocker, movementChoice, ownSizeChoice, saveModelFile } from '../store/modelSave';
import { canGrade } from '../../engine/lib/grade-setup';
import { canFollowSurface, canPutPictureOn, offerTrackSurface } from '../../engine/lib/planar-setup';
import { canPaintOutArea, canPaintPersonOut } from '../../engine/lib/paint-out-setup';
import { gradeThisAndShow } from '../inspector/gradeThis';
import { EXPORT_LUT_LABEL, exportLut, lutChainFor } from '../store/gradeLut';
import { cacheThisShot, cacheShotLabel, canCacheShot } from '../store/cacheShot';
import { ragdollOf } from '../../engine/lib/ragdoll/setup';
import { canSplitIntoChannels } from '../store/split-channels-wire';
import { opensWorkspace } from '../workspace3d/model';
import { openWorkspace3d } from '../workspace3d/workspaceStore';
import { splitMergeOffers } from '../store/split-merge';
import { animationOf } from '../../engine/lib/anim-setup';
import { MenuPopup, type MenuItem } from '../components/Menu';
import { canShowInAr } from '../../engine/lib/ar-setup';
import { canCutWithShape, canFitToLoop, canMoveResult } from '../../engine/lib/boolean-setup';
import { inNoScene } from '../../engine/lib/light-setup';
import { canPutInScene } from '../../engine/lib/scene-setup';
import { canSetOnFire, fireOf } from '../../engine/lib/fire-setup';
import { canPlantTrees } from '../../engine/lib/environment/plant-setup';
import { canBePhysical } from '../../engine/lib/physics/objects';
import { waterOf } from '../../engine/lib/water-setup';
import { canAddCape } from '../../engine/lib/cape-setup';
import { canMoveAlongPath, canAddFromPath } from '../../engine/lib/path-setup';
import { canUseOnePixelSize } from '../../engine/lib/art-pixel';
import { useApp, useEd } from '../store/context';
import { frameGraph } from '../graph/gestures';
import { setPin, setShowAll } from '../store/nodeView';
import { effectivePins } from '../lib/layout';
import { bakeGroup, bakeSelection, bakeSelectionWithCacheNodes } from '../store/bake';
import { defOf, GROUP_TYPE, groupDefOf, isBoundaryNode } from '../../engine/group';
import { downloadText, nodeFileName } from '../dialogs/GroupDialogs';
import { processSelection } from '../store/processes';
import { bindingsOf } from '../keymap';
import { familyMembers } from '../lib/convert';
import { isSplatExportNode, saveSplatFile, splatExportBlocker } from '../store/splatExport';
import { saveTerrainFiles, terrainExportBlocker, TERRAIN_EXPORT_TYPE } from '../store/terrainExport';
import { saveTrackFile, trackBlocker, TRACK_CAMERA_TYPE } from '../store/cameraTrack';
import { openHelp } from '../help/openHelp';
import { setupRow } from './menuModel';
import { canRainOnPicture } from '../../engine/lib/rain-setup';
import { canTurnByScrolling } from '../../engine/lib/turn-setup';
import { canMakeProjectList } from '../../engine/lib/projects-setup';
import { depthMapsState } from '../../engine/lib/depth-maps-setup';
import { startDepthMaps } from '../store/depthMaps';
import { partsToSplit } from '../lib/parts-setup';
import { canFollowVisitor } from '../../engine/lib/visitor-setup';
import { canMakeCoverKit } from '../../engine/lib/cover-kit-setup';
import { canRainInScene } from '../../engine/lib/rain-depth-setup';
import { canTurnIntoFireSmoke, canTurnIntoSmoke } from '../../engine/lib/smoke-depth-setup';
import { canRelight } from '../../engine/lib/relight-setup';
import { canFormFromParticles } from '../../engine/lib/particle-reveal-setup';
import { canFlowThroughPicture } from '../../engine/lib/flow-setup';
import { settingItems } from './settingMenu';
import { liveParamItems } from '../live/LiveHost';
import { getLive } from '../store/live';
import { inputType, outputType } from '../../engine/graph';
import { chipFor, wayMenuItems } from '../graph/wireChipModel';
import { slotPerPixel } from '../lib/colorSlot';
import { openDataSheet } from '../data-view/dataStore';
import { openLayers } from '../layers-panel/layersStore';
import { STACK_ID } from '../../engine/lib/stack-layers';
import { setPanelOpen } from '../store/panels';
import { useViewportClass } from '../responsive/viewport';
import { REGIONS_SETUPS, regionsSetupAvailable } from '../lib/regions-setup';

function inputTypeOf(ed: { level: import('../../engine/types').GraphDoc; registry: import('../../engine/define').Registry }, nodeId: string, port: string): string | null {
  return inputType(ed.level, ed.registry, nodeId, port) as string | null;
}

export function NodeContextMenu() {
  const app = useApp();
  const { ed, graphCtl } = app;
  const req = useEd((s) => s.contextMenu);
  const sel = useEd((s) => s.selection);
  const path = useEd((s) => s.path);
  const cls = useViewportClass();
  if (!req) return null;
  const close = () => ed.openContextMenu(null);
  const at = { x: req.clientX, y: req.clientY };
  if (req.empty) {
    const world = graphCtl.toWorld(req.clientX, req.clientY);
    const hasNodes = ed.level.nodes.length > 0;
    const items: MenuItem[] = [
      { label: 'Add a node…', icon: 'plus', onClick: () => ed.openAddMenu({ clientX: req.clientX, clientY: req.clientY, world }) },
      { label: 'Paste', icon: 'copy', shortcut: 'Ctrl+V', onClick: () => ed.paste(world), disabled: !ed.hasClipboard(), reason: 'Copy some nodes first' },
      { sep: true },
      { label: 'Select all', icon: 'selectAll', shortcut: 'Ctrl+A', onClick: () => ed.selectAll(), disabled: !hasNodes, reason: 'There are no nodes yet' },
      { label: 'Show everything', icon: 'fit', onClick: () => frameGraph(app), disabled: !hasNodes, reason: 'There are no nodes yet' },
      { label: 'Tidy up the layout', icon: 'layout', shortcut: 'L', onClick: () => ed.autoLayout(true), disabled: !hasNodes, reason: 'There are no nodes yet' },
      { sep: true },
      { label: 'Put the selected nodes in a frame', icon: 'frame', onClick: () => ed.groupSelection(), disabled: !sel.length, reason: 'Select some nodes first' },
      ...(path.length ? [{ sep: true } as MenuItem, { label: 'Close group', icon: 'chevronLeft' as const, shortcut: 'Esc', onClick: () => ed.exitGroup() } as MenuItem] : []),
    ];
    return <MenuPopup x={req.clientX} y={req.clientY} items={items} title="Graph" onClose={close} />;
  }
  if (req.socket) {
    const { node: sn, port, dir } = req.socket;
    const sNode = ed.level.nodes.find((n) => n.id === sn);
    const wires = ed.level.edges.filter((x) => (dir === 'in' ? x.to.node === sn && x.to.port === port : x.from.node === sn && x.from.port === port));
    const items: MenuItem[] = [
      { label: wires.length > 1 ? `Take out all ${wires.length} wires` : 'Take the wire out', icon: 'close', onClick: () => ed.editLevel((g) => ({ ...g, edges: g.edges.filter((x) => !wires.some((w) => w.id === x.id)) })), disabled: !wires.length, reason: 'Nothing is wired to this' },
      { label: dir === 'in' ? 'Wire a node into this…' : 'Wire this into a new node…', icon: 'plug', onClick: () => ed.openAddMenu({ clientX: req.clientX, clientY: req.clientY, world: graphCtl.toWorld(req.clientX, req.clientY), ...(sNode ? { link: { side: dir === 'in' ? 'in' : 'out', node: sn, port, type: (dir === 'in' ? inputTypeOf(ed, sn, port) : outputType(ed.level, ed.registry, sn, port)) as never } } : {}) }) },
      { sep: true },
      { label: "What's this?", icon: 'help', onClick: () => sNode && openHelp({ kind: 'socket', type: sNode.type, port }) },
    ];
    return <MenuPopup x={req.clientX} y={req.clientY} items={items} title="Socket" onClose={close} />;
  }
  if (req.edgeId) {
    const edgeId = req.edgeId;
    const e = ed.state.level.edges.find((x) => x.id === edgeId);
    const wireType = e ? (outputType(ed.level, ed.registry, e.from.node, e.from.port) as string | null) : null;
    const toType = e ? (inputTypeOf(ed, e.to.node, e.to.port) as never) : null;
    const chip = e && wireType && toType ? chipFor(wireType as never, toType, e.convert, toType === 'color' && wireType !== 'color' ? slotPerPixel(ed.level, ed.registry, e.to) : undefined) : null;
    const items: MenuItem[] = [
      ...(chip && e
        ? [
            { label: 'Change conversion', icon: 'plug' as const, items: wayMenuItems(chip, edgeId, graphCtl.toWorld(req.clientX, req.clientY), { setWay: (id, w) => ed.setWireConversion(id, w), insertNode: (id, t, p) => ed.insertNodeOnWire(id, t, p), titleOf: (t) => ed.registry.get(t)?.title }) } as MenuItem,
            { sep: true } as MenuItem,
          ]
        : []),
      { label: 'Insert node…', icon: 'plus', onClick: () => e && ed.openAddMenu({ clientX: req.clientX, clientY: req.clientY, world: graphCtl.toWorld(req.clientX, req.clientY), insertEdge: edgeId }) },
      ...(canSplitIntoChannels(ed.level, ed.registry, edgeId) ? [{ label: 'Split into channels', icon: 'layout' as const, onClick: () => { ed.splitWireIntoChannels(edgeId); } } as MenuItem] : []),
      { sep: true },
      { label: 'Delete wire', icon: 'trash', onClick: () => ed.disconnect(edgeId) },
      { sep: true },
      { label: "What's this?", icon: 'help', onClick: () => wireType && openHelp({ kind: 'wire', wireType }), disabled: !wireType, reason: 'This wire has no explanation yet' },
    ];
    return <MenuPopup x={req.clientX} y={req.clientY} items={items} title="Wire" onClose={close} />;
  }
  const node = ed.state.level.nodes.find((n) => n.id === req.nodeId);
  const def = defOf(ed.registry, node);
  const isGroup = node?.type === GROUP_TYPE;
  const boundary = isBoundaryNode(node);
  const multi = sel.length > 1;
  const family = node && !multi ? familyMembers(ed.registry, node.type) : [];
  // the selected 3D objects: all of them are wired to one World AR Camera in one undo step
  const arIds = sel.filter((id) => canShowInAr(ed.level.nodes.find((n) => n.id === id), ed.registry));
  const mi = (x: MenuItem | false | null | undefined): MenuItem[] => (x ? [x] : []);
  // "Export LUT": on a node of a Grade frame (a refusal is told on use), on a selection only when it makes one straight colour line
  const lut = node && !boundary ? lutChainFor(app, node.id, multi ? sel : []) : null;
  // "Make depth maps" on a Media Switcher with pictures
  const depth = node && !multi && !boundary && node.type === 'media-pick' ? depthMapsState(ed.level, ed.registry, node.id, (a) => !!ed.io.library.assetInfo(a)) : null;
  // node-specific one-step setups: they all go under ONE row, "Set up in one step…" (a submenu on desktop, a second sheet page on a phone)
  const setups: MenuItem[] = [
    ...(node && !multi && !boundary && canFlowThroughPicture(node, ed.registry) ? [{ label: 'Flow through this picture', onClick: () => { if (ed.flowThroughPicture(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canRainInScene(node, ed.registry) ? [{ label: 'Rain in this scene', onClick: () => { if (ed.rainInScene(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canTurnIntoSmoke(node, ed.registry) ? [{ label: 'Turn into smoke', onClick: () => { if (ed.turnIntoSmoke(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canTurnIntoFireSmoke(node, ed.registry) ? [{ label: 'Turn into fire and smoke', onClick: () => { if (ed.turnIntoFireSmoke(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canFormFromParticles(node, ed.registry) ? [{ label: 'Form from particles', onClick: () => { if (ed.formFromParticles(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canRelight(node, ed.registry) ? [{ label: 'Relight this', onClick: () => { if (ed.relightThis(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canFollowVisitor(ed.level, node, ed.registry) ? [{ label: 'Follow the visitor', onClick: () => { if (ed.followVisitor(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && partsToSplit(ed.level, node, ed.registry).length ? [{ label: 'Split into parts', onClick: () => { if (ed.splitIntoParts(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canMakeProjectList(ed.level, node, ed.registry) ? [{ label: 'Make a project list', onClick: () => { if (ed.makeProjectList(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && depth ? [{ label: depth.have.size ? 'Update depth maps' : 'Make depth maps', onClick: () => { if (depth.upToDate) ed.toast('Depth maps are up to date.', 'info'); else void startDepthMaps(app, node.id); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canTurnByScrolling(ed.level, node, ed.registry) ? [{ label: 'Turn by scrolling', onClick: () => { if (ed.turnByScrolling(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canRainOnPicture(node, ed.registry) ? [{ label: 'Rain onto this picture', onClick: () => { if (ed.rainOnPicture(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canMakeCoverKit(node, ed.registry) ? [{ label: 'Make a cover kit', onClick: () => { if (ed.makeCoverKit(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && canMoveAlongPath(node) && !multi && ed.registry.get('follow-path') ? [{ label: 'Move along a path', onClick: () => { if (ed.moveAlongPath(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && node.type === 'object-3d' && !multi && ed.registry.get('camera') ? [{ label: 'Point the camera at this', onClick: () => { if (ed.pointCameraAt(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && canAddFromPath(node) && !multi && ed.registry.get('polygon-mask')
      ? [
          { label: 'Make a mask from it', onClick: () => { if (ed.addFromPath(node.id, 'mask')) frameGraph(app); } } as MenuItem,
          { label: 'Put text on it', onClick: () => { if (ed.addFromPath(node.id, 'text')) frameGraph(app); } } as MenuItem,
          { label: 'Make a tube', onClick: () => { if (ed.addFromPath(node.id, 'tube')) frameGraph(app); } } as MenuItem,
        ]
      : []),
    ...(node && canPlantTrees(node) && !multi && ed.registry.get('scatter-terrain') ? [{ label: 'Plant trees', onClick: () => { if (ed.plantTrees(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && canSetOnFire(ed.registry, node) && !multi && ed.registry.get('smoke-fire-3d') ? [{ label: fireOf(ed.level, node.id) ? 'Show the fire' : 'Set on fire', onClick: () => { if (ed.setOnFire(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canCacheShot(app, node) ? [{ label: cacheShotLabel(app, node), onClick: () => void cacheThisShot(app, node) } as MenuItem] : []),
    ...(node && canAddCape(node) && !multi && ed.registry.get('cape') ? [{ label: 'Add a cape', onClick: () => { if (ed.addCape(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node?.type === 'object-3d' && !multi && canBePhysical(node, ed.registry) && ed.registry.get('water-surface') ? [{ label: waterOf(ed.level, node.id) ? 'Take out of water' : 'Put in water', onClick: () => { if (waterOf(ed.level, node.id)) ed.setObjectWater(node.id, null); else if (ed.putObjectInWater(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canPutPictureOn(ed.registry, ed.level, node) ? [{ label: 'Put a picture on it', onClick: () => { if (ed.putPictureOnSurface(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canPaintPersonOut(ed.registry, ed.level, node) ? [{ label: 'Paint a person out', onClick: () => { if (ed.paintPersonOut(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !boundary && sel.length <= 2 && canPaintOutArea(ed.registry, node) ? [{ label: 'Paint out this area', onClick: () => { if (ed.paintOutArea(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !boundary && sel.length <= 2 && canFollowSurface(ed.registry, node) ? [{ label: 'Follow a surface', onClick: () => { if (ed.followSurface(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && offerTrackSurface(ed.registry, ed.level, node, (n) => ed.isVideoNode(n)) ? [{ label: 'Track a surface', onClick: () => { if (ed.trackSurface(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && !multi && !boundary && canGrade(ed.registry, node, ed.level) ? [{ label: 'Add grade', onClick: () => gradeThisAndShow(ed, app, node.id) } as MenuItem] : []),
    ...(lut && (!multi || lut.ok) ? [{ label: EXPORT_LUT_LABEL, onClick: () => void exportLut(app, lut) } as MenuItem] : []),
    ...(node && !multi && !boundary && canFitToLoop(ed.registry, node, (a) => ed.io.library.assetInfo(a)) ? [{ label: 'Fit to the loop', onClick: () => { if (ed.fitToLoop(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && canMoveResult(node) && !multi ? [{ label: 'Move / spin the result as one', onClick: () => ed.moveResultAsOne(node.id) } as MenuItem] : []),
    ...(node && canPutInScene(node) && !multi && ed.registry.get('scene-3d') ? [{ label: 'Put in a 3D Scene', onClick: () => { if (ed.putInScene(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && canPutInScene(node) && !multi && inNoScene(ed.level, node.id) && ed.registry.get('light-3d') ? [{ label: 'Light with lamps', onClick: () => { if (ed.lightWithLamps(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node?.type === 'scene-3d' && !multi && ed.registry.get('dither') ? [{ label: 'Retro 3D look', onClick: () => { if (ed.psxLook(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node?.type === 'character-3d' && !multi && ed.registry.get('animation') ? [{ label: animationOf(ed.level, node.id) ? 'Show its Animation' : 'Add an animation', onClick: () => { if (ed.addAnimation(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node?.type === 'character-3d' && !multi && ed.registry.get('ragdoll') ? [{ label: ragdollOf(ed.level, node.id) ? 'Show its Ragdoll' : 'Make it a ragdoll', onClick: () => { if (ed.makeRagdoll(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && canCutWithShape(node) && !multi ? [{ label: 'Cut with another shape', onClick: () => ed.cutWithShape(node.id) } as MenuItem] : []),
    ...(node?.type === 'sdf-3d' && !multi
      ? [
          { label: 'Convert to SDF Scene', onClick: () => ed.convertToSdfScene(node.id) } as MenuItem,
          { label: 'Convert a copy to SDF Scene', onClick: () => ed.convertToSdfScene(node.id, true) } as MenuItem,
        ]
      : []),
    ...(multi && canUseOnePixelSize(ed.level, ed.registry, sel) ? [{ label: 'Use one pixel size', onClick: () => ed.useOnePixelSize(sel) } as MenuItem] : []),
    ...(arIds.length ? [{ label: 'AR: show this in the room', onClick: () => ed.showInAr(arIds) } as MenuItem] : []),
    ...(!multi && node?.type === 'droste' && !boundary && !ed.level.edges.some((e) => e.to.node === node.id && e.to.port === 'edge')
      ? [{ label: 'Wobble the edges with a sound', onClick: () => { if (ed.addEdgeWobbleSetup(node.id)) frameGraph(app); } } as MenuItem]
      : []),
    ...(!multi && node?.type === 'body-pose' && !boundary && ed.registry.get('character-3d')
      ? [{ label: 'Move a 3D character with this', onClick: () => { if (ed.addBodyCharacterSetup(node.id)) frameGraph(app); } } as MenuItem]
      : []),
    ...(!multi && node?.type === 'animal-pose' && !boundary && ed.registry.get('animal-3d')
      ? [{ label: 'Make a 3D animal', onClick: () => { if (ed.addAnimalSetup(node.id)) frameGraph(app); } } as MenuItem]
      : []),
    ...(!multi && node?.type === 'face-capture' && !boundary && ed.registry.get('character-3d')?.inputs.face
      ? [{ label: "Move a 3D character's face with this", onClick: () => { if (ed.addFaceCharacterSetup(node.id)) frameGraph(app); } } as MenuItem]
      : []),
    ...(!multi && node && !boundary && !isGroup && regionsSetupAvailable(ed.level, ed.registry, node.id)
      ? [{ sep: true } as MenuItem, { head: 'Regions' } as MenuItem, ...REGIONS_SETUPS.map((r): MenuItem => ({ label: r.label, onClick: () => ed.addRegionsSetup(node.id, r.id) }))]
      : []),
  ];
  // files the node can save
  const saves: MenuItem[] = [
    ...(node && isSplatExportNode(node.type) && !multi
      ? [{ label: 'Save splat file (.ply)', icon: 'save' as const, disabled: !!splatExportBlocker(app, node), onClick: () => void saveSplatFile(app, node, { type: 'ply', apply: true }, () => {}, new AbortController().signal) } as MenuItem]
      : []),
    ...(node?.type === TERRAIN_EXPORT_TYPE && !multi
      ? [{ label: 'Save files (.zip)', icon: 'save' as const, disabled: !!terrainExportBlocker(app, node), onClick: () => void saveTerrainFiles(app, node, () => {}, new AbortController().signal) } as MenuItem]
      : []),
    ...(node?.type === TRACK_CAMERA_TYPE && !multi
      ? [{ label: 'Save for Blender (.glb)', icon: 'save' as const, disabled: !!trackBlocker(app, node), onClick: () => void saveTrackFile(app, node) } as MenuItem]
      : []),
    ...(node && !multi && !boundary && canSaveModel(app, node)
      ? [{ label: 'Save as .glb', icon: 'save' as const, disabled: !!modelSaveBlocker(app, node), reason: modelSaveBlocker(app, node) ?? undefined, onClick: () => void saveModelFile(app, node, new AbortController().signal, { movement: movementChoice.on, ownSize: ownSizeChoice.on }) } as MenuItem]
      : []),
  ];
  const hasProcess = sel.some((id) => !!defOf(ed.registry, ed.state.level.nodes.find((n) => n.id === id))?.process);
  const items: MenuItem[] = [
    ...(req.paramKey && node && def
      ? [
          ...settingItems(app, node.id, req.paramKey, { at, nodeFace: true }),
          ...(liveParamItems(getLive(app), node.id, req.paramKey).length ? [{ label: 'Live controls', icon: 'play' as const, items: liveParamItems(getLive(app), node.id, req.paramKey) } as MenuItem] : []),
          { sep: true } as MenuItem,
          { label: 'Hide from node', onClick: () => setPin(ed, node.id, req.paramKey!, false, effectivePins(def, node)) },
          ...(path.length && !boundary ? [{ label: 'Expose on group', icon: 'stack' as const, onClick: () => ed.exposeParam(node.id, req.paramKey!) }] : []),
          { sep: true } as MenuItem,
        ]
      : []),
    // 1. what people most often want
    ...(isGroup && !multi && node ? [{ label: 'Open group', icon: 'stack' as const, onClick: () => ed.enterGroup(node.id), shortcut: 'Tab' } as MenuItem] : []),
    ...(node && !multi && opensWorkspace(node) ? [{ label: 'Open 3D workspace', icon: 'cube' as const, onClick: () => openWorkspace3d(node.id, ed.state.path), shortcut: 'Double-click' } as MenuItem] : []),
    ...(node?.type === STACK_ID && !multi ? [{ label: 'Open layers', icon: 'stack' as const, onClick: () => { ed.select([node.id]); openLayers(app, node.id, cls); } } as MenuItem] : []),
    { label: 'View this node', icon: 'monitor', onClick: () => node && ed.setViewed(ed.fullId(node.id)), shortcut: 'Ctrl+Shift+Click', disabled: multi || boundary },
    { label: 'Show its data', icon: 'menu', onClick: () => { if (!node) return; ed.select([node.id]); if (cls === 'phone') openDataSheet(node.id); else setPanelOpen('data', true); }, disabled: multi || boundary },
    { label: 'Rename', icon: 'rename', onClick: () => node && window.dispatchEvent(new CustomEvent('rsmps:rename', { detail: node.id })), shortcut: 'Double-click', disabled: multi },
    { label: 'Duplicate', icon: 'copy', onClick: () => ed.duplicate(), shortcut: 'Ctrl+D' },
    { label: 'Delete', icon: 'trash', onClick: () => ed.deleteSelection(), shortcut: 'Del' },
    { label: node?.bypass ? 'Enable' : 'Bypass', icon: 'bypass', onClick: () => sel.forEach((id) => ed.toggleBypass(id)), shortcut: 'B' },
    ...splitMergeOffers(ed.level, sel).flatMap((o): MenuItem[] => [
      ...(o.split ? [{ label: o.kind.splitLabel, icon: 'swap' as const, onClick: () => ed.splitSelected() }] : []),
      ...(o.merge ? [{ label: o.kind.mergeLabel, icon: 'plug' as const, onClick: () => ed.mergeSelected() }] : []),
    ]),
    { label: node?.collapsed ? 'Expand' : 'Collapse', icon: 'chevronDown', onClick: () => ed.toggleCollapse(sel), shortcut: 'H' },
    // 2. node-specific one-step setups, one row
    ...setupRow(setups),
    // 3. the rest
    { sep: true },
    ...(family.length
      ? [{ label: 'Convert to…', page: true, items: family.map((m): MenuItem => ({ label: m.title, disabled: m.id === node!.type, reason: 'It already is this', onClick: () => ed.convertNodeType(node!.id, m.id) })) } as MenuItem]
      : []),
    { label: 'Copy', icon: 'copy', onClick: () => ed.copy(), shortcut: 'Ctrl+C' },
    { label: 'Paste', icon: 'copy', onClick: () => ed.paste(), shortcut: 'Ctrl+V', disabled: !ed.hasClipboard() },
    ...(multi && !boundary ? [{ label: 'Make it a node…', icon: 'puzzle' as const, onClick: () => ed.openMakeNode() } as MenuItem] : []),
    { label: 'Group', icon: 'stack', onClick: () => ed.groupNodes(), shortcut: bindingsOf('graph.makeGroup')[0], disabled: boundary },
    { label: 'Repeat', onClick: () => ed.groupNodes('repeat'), shortcut: bindingsOf('graph.repeat')[0], disabled: boundary },
    { label: 'Loop Group', icon: 'loop', onClick: () => ed.groupNodes('loop'), shortcut: bindingsOf('graph.loopGroup')[0], disabled: boundary },
    ...(node && def && !multi ? [{ label: node.showAll ? 'Show fewer inputs' : 'Show all inputs', icon: 'plug' as const, onClick: () => setShowAll(ed, node.id, !node.showAll) } as MenuItem] : []),
    ...(path.length ? [{ label: 'Close group', icon: 'chevronLeft' as const, onClick: () => ed.exitGroup(), shortcut: 'Esc' } as MenuItem] : []),
    ...(isGroup && !multi && node
      ? [
          { label: 'Ungroup', onClick: () => ed.ungroupNodes(), shortcut: bindingsOf('graph.ungroup')[0] } as MenuItem,
          { label: 'Save as node…', onClick: () => ed.openSaveNode(ed.fullId(node.id)) } as MenuItem,
          { label: 'Export node file…', icon: 'export' as const, onClick: () => downloadText(nodeFileName(node.label || groupDefOf(node).title), app.io.nodePresets.toFile(node)) } as MenuItem,
          { label: 'Bake group', icon: 'save' as const, onClick: () => void bakeGroup(app, node.id) } as MenuItem,
        ]
      : []),
    ...saves,
    {
      label: 'More…',
      page: true,
      items: [
        { label: 'Put in a frame', icon: 'frame', onClick: () => ed.groupSelection(), shortcut: bindingsOf('graph.group')[0] },
        { label: 'Remove from frame', onClick: () => ed.removeFromFrame(sel), disabled: !node?.frame, reason: 'It is not in a frame', shortcut: 'Ctrl+Alt+G' },
        { label: 'Bake selection', icon: 'save', onClick: () => void bakeSelection(app), shortcut: bindingsOf('graph.bake')[0] },
        ...(!path.length ? [{ label: 'Bake with Cache nodes', onClick: () => void bakeSelectionWithCacheNodes(app) } as MenuItem] : []),
        ...(hasProcess ? [{ label: 'Process selected nodes', icon: 'play' as const, onClick: () => void processSelection(app), shortcut: bindingsOf('graph.process')[0] } as MenuItem] : []),
      ],
    },
    ...mi(node && !multi && !boundary && ({ label: "What's this?", icon: 'help', onClick: () => openHelp({ kind: 'node', type: node.type }) } as MenuItem)),
  ];
  return <MenuPopup x={req.clientX} y={req.clientY} items={items} onClose={() => ed.openContextMenu(null)} />;
}
