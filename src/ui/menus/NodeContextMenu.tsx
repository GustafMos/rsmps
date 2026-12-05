import { ragdollOf } from '../../engine/lib/ragdoll/setup';
import { animationOf } from '../../engine/lib/anim-setup';
import { MenuPopup, type MenuItem } from '../components/Menu';
import { canShowInAr } from '../../engine/lib/ar-setup';
import { canCutWithShape, canMoveResult } from '../../engine/lib/boolean-setup';
import { canPutInScene } from '../../engine/lib/scene-setup';
import { canPlantTrees } from '../../engine/lib/environment/plant-setup';
import { canBePhysical } from '../../engine/lib/physics/objects';
import { waterOf } from '../../engine/lib/water-setup';
import { canAddCape } from '../../engine/lib/cape-setup';
import { canMoveAlongPath, canAddFromPath } from '../../engine/lib/path-setup';
import { canUseOnePixelSize } from '../../engine/lib/art-pixel';
import { useApp, useEd } from '../store/context';
import { frameGraph } from '../graph/gestures';
import { setPin } from '../store/nodeView';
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
import { REGIONS_SETUPS, regionsSetupAvailable } from '../lib/regions-setup';

export function NodeContextMenu() {
  const app = useApp();
  const { ed, graphCtl } = app;
  const req = useEd((s) => s.contextMenu);
  const sel = useEd((s) => s.selection);
  if (!req) return null;
  if (req.edgeId) {
    const edgeId = req.edgeId;
    const e = ed.state.level.edges.find((x) => x.id === edgeId);
    // the selected 3D objects: all of them are wired to one World AR Camera in one undo step
  const arIds = sel.filter((id) => canShowInAr(ed.level.nodes.find((n) => n.id === id), ed.registry));
  const items: MenuItem[] = [
      { label: 'Insert node…', icon: 'plus', onClick: () => e && ed.openAddMenu({ clientX: req.clientX, clientY: req.clientY, world: graphCtl.toWorld(req.clientX, req.clientY), insertEdge: edgeId }) },
      { sep: true },
      { label: 'Delete wire', icon: 'trash', onClick: () => ed.disconnect(edgeId) },
    ];
    return <MenuPopup x={req.clientX} y={req.clientY} items={items} onClose={() => ed.openContextMenu(null)} />;
  }
  const node = ed.state.level.nodes.find((n) => n.id === req.nodeId);
  const def = defOf(ed.registry, node);
  const path = ed.state.path;
  const isGroup = node?.type === GROUP_TYPE;
  const boundary = isBoundaryNode(node);
  const multi = sel.length > 1;
  const family = node && !multi ? familyMembers(ed.registry, node.type) : [];
  // the selected 3D objects: all of them are wired to one World AR Camera in one undo step
  const arIds = sel.filter((id) => canShowInAr(ed.level.nodes.find((n) => n.id === id), ed.registry));
  const items: MenuItem[] = [
    ...(req.paramKey && node && def
      ? [
          { label: 'Hide from node', onClick: () => setPin(node.id, req.paramKey!, false, effectivePins(def, node)) },
          ...(path.length && !boundary ? [{ label: 'Expose on group', icon: 'stack' as const, onClick: () => ed.exposeParam(node.id, req.paramKey!) }] : []),
          { sep: true } as MenuItem,
        ]
      : []),
    ...(node && canMoveAlongPath(node) && !multi && ed.registry.get('follow-path') ? [{ label: 'Move along a path', onClick: () => { if (ed.moveAlongPath(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && node.type === 'object-3d' && !multi && ed.registry.get('camera') ? [{ label: 'Point the camera at this', onClick: () => { if (ed.pointCameraAt(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && canAddFromPath(node) && !multi && ed.registry.get('polygon-mask')
      ? [
          { label: 'Make a mask from it', onClick: () => { if (ed.addFromPath(node.id, 'mask')) frameGraph(app); } } as MenuItem,
          { label: 'Put text on it', onClick: () => { if (ed.addFromPath(node.id, 'text')) frameGraph(app); } } as MenuItem,
          { label: 'Make a tube', onClick: () => { if (ed.addFromPath(node.id, 'tube')) frameGraph(app); } } as MenuItem,
          { sep: true } as MenuItem,
        ]
      : []),
    ...(node && canPlantTrees(node) && !multi && ed.registry.get('scatter-terrain') ? [{ label: 'Plant trees', onClick: () => { if (ed.plantTrees(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node && canAddCape(node) && !multi && ed.registry.get('cape') ? [{ label: 'Add a cape', onClick: () => { if (ed.addCape(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node?.type === 'object-3d' && !multi && canBePhysical(node, ed.registry) && ed.registry.get('water-surface') ? [{ label: waterOf(ed.level, node.id) ? 'Take out of water' : 'Put in water', onClick: () => { if (waterOf(ed.level, node.id)) ed.setObjectWater(node.id, null); else if (ed.putObjectInWater(node.id)) frameGraph(app); } }, { sep: true } as MenuItem] : []),
    ...(node && canMoveResult(node) && !multi ? [{ label: 'Move / spin the result as one', onClick: () => ed.moveResultAsOne(node.id) }, { sep: true } as MenuItem] : []),
    ...(node && canPutInScene(node) && !multi && ed.registry.get('scene-3d') ? [{ label: 'Put in a 3D Scene', onClick: () => { if (ed.putInScene(node.id)) frameGraph(app); } }, { sep: true } as MenuItem] : []),
    ...(node?.type === 'character-3d' && !multi && ed.registry.get('animation') ? [{ label: animationOf(ed.level, node.id) ? 'Show its Animation' : 'Add an animation', onClick: () => { if (ed.addAnimation(node.id)) frameGraph(app); } } as MenuItem] : []),
    ...(node?.type === 'character-3d' && !multi && ed.registry.get('ragdoll') ? [{ label: ragdollOf(ed.level, node.id) ? 'Show its Ragdoll' : 'Make it a ragdoll', onClick: () => { if (ed.makeRagdoll(node.id)) frameGraph(app); } }, { sep: true } as MenuItem] : []),
    ...(node && canCutWithShape(node) && !multi ? [{ label: 'Cut with another shape', onClick: () => ed.cutWithShape(node.id) }, { sep: true } as MenuItem] : []),
    ...(node?.type === 'sdf-3d' && !multi
      ? [
          { label: 'Convert to SDF Scene', onClick: () => ed.convertToSdfScene(node.id) },
          { label: 'Convert a copy to SDF Scene', onClick: () => ed.convertToSdfScene(node.id, true) },
          { sep: true } as MenuItem,
        ]
      : []),
    ...(node && isSplatExportNode(node.type) && !multi
      ? [
          {
            label: 'Save splat file (.ply)',
            icon: 'save' as const,
            disabled: !!splatExportBlocker(app, node),
            onClick: () => void saveSplatFile(app, node, { type: 'ply', apply: true }, () => {}, new AbortController().signal),
          },
          { sep: true } as MenuItem,
        ]
      : []),
    ...(node?.type === TERRAIN_EXPORT_TYPE && !multi
      ? [
          { label: 'Save files (.zip)', icon: 'save' as const, disabled: !!terrainExportBlocker(app, node), onClick: () => void saveTerrainFiles(app, node, () => {}, new AbortController().signal) },
          { sep: true } as MenuItem,
        ]
      : []),
    ...(node?.type === TRACK_CAMERA_TYPE && !multi
      ? [
          { label: 'Save for Blender (.glb)', icon: 'save' as const, disabled: !!trackBlocker(app, node), onClick: () => void saveTrackFile(app, node) },
          { sep: true } as MenuItem,
        ]
      : []),
    ...(isGroup && !multi
      ? [
          { label: 'Open group', icon: 'stack' as const, onClick: () => ed.enterGroup(node!.id), shortcut: 'Tab' },
          { label: 'Ungroup', onClick: () => ed.ungroupNodes(), shortcut: bindingsOf('graph.ungroup')[0] },
          { label: 'Save as node…', onClick: () => ed.openSaveNode(ed.fullId(node!.id)) },
          { label: 'Export node file…', icon: 'export' as const, onClick: () => downloadText(nodeFileName(node!.label || groupDefOf(node!).title), app.io.nodePresets.toFile(node!)) },
          { label: 'Bake group', icon: 'save' as const, onClick: () => void bakeGroup(app, node!.id) },
          { sep: true } as MenuItem,
        ]
      : []),
    ...(path.length ? [{ label: 'Close group', icon: 'chevronLeft' as const, onClick: () => ed.exitGroup(), shortcut: 'Esc' }] : []),
    { label: 'View this node', icon: 'monitor', onClick: () => node && ed.setViewed(ed.fullId(node.id)), shortcut: 'Ctrl+Shift+Click', disabled: multi || boundary },
    { label: node?.bypass ? 'Enable' : 'Bypass', icon: 'bypass', onClick: () => sel.forEach((id) => ed.toggleBypass(id)), shortcut: 'B' },
    { label: node?.collapsed ? 'Expand' : 'Collapse', icon: 'chevronDown', onClick: () => ed.toggleCollapse(sel), shortcut: 'H' },
    { label: 'Rename', icon: 'rename', onClick: () => node && window.dispatchEvent(new CustomEvent('rsmps:rename', { detail: node.id })), shortcut: 'Double-click', disabled: multi },
    ...(family.length
      ? [
          { sep: true } as MenuItem,
          { head: 'Convert to…' } as MenuItem,
          ...family.map((m): MenuItem => ({ label: m.title, disabled: m.id === node!.type, onClick: () => ed.convertNodeType(node!.id, m.id) })),
        ]
      : []),
    ...(multi && canUseOnePixelSize(ed.level, ed.registry, sel)
      ? [{ sep: true } as MenuItem, { label: 'Use one pixel size', onClick: () => ed.useOnePixelSize(sel) } as MenuItem]
      : []),
    ...(arIds.length
      ? [{ sep: true } as MenuItem, { head: 'AR' } as MenuItem, { label: 'AR: show this in the room', onClick: () => ed.showInAr(arIds) } as MenuItem]
      : []),
    ...(!multi && node?.type === 'droste' && !boundary && !ed.level.edges.some((e) => e.to.node === node.id && e.to.port === 'edge')
      ? [{ sep: true } as MenuItem, { label: 'Wobble the edges with a sound', onClick: () => { if (ed.addEdgeWobbleSetup(node.id)) frameGraph(app); } } as MenuItem]
      : []),
    ...(!multi && node?.type === 'body-pose' && !boundary && ed.registry.get('character-3d')
      ? [{ sep: true } as MenuItem, { label: 'Move a 3D character with this', onClick: () => { if (ed.addBodyCharacterSetup(node.id)) frameGraph(app); } } as MenuItem]
      : []),
    ...(!multi && node?.type === 'animal-pose' && !boundary && ed.registry.get('animal-3d')
      ? [{ sep: true } as MenuItem, { label: 'Make a 3D animal', onClick: () => { if (ed.addAnimalSetup(node.id)) frameGraph(app); } } as MenuItem]
      : []),
    ...(!multi && node?.type === 'face-capture' && !boundary && ed.registry.get('character-3d')?.inputs.face
      ? [{ sep: true } as MenuItem, { label: "Move a 3D character's face with this", onClick: () => { if (ed.addFaceCharacterSetup(node.id)) frameGraph(app); } } as MenuItem]
      : []),
    ...(!multi && node && !boundary && !isGroup && regionsSetupAvailable(ed.level, ed.registry, node.id)
      ? [
          { sep: true } as MenuItem,
          { head: 'Regions: set up in one step' } as MenuItem,
          ...REGIONS_SETUPS.map((s): MenuItem => ({ label: s.label, onClick: () => ed.addRegionsSetup(node.id, s.id) })),
        ]
      : []),
    { sep: true },
    { label: 'Duplicate', icon: 'copy', onClick: () => ed.duplicate(), shortcut: 'Ctrl+D' },
    { label: 'Copy', icon: 'copy', onClick: () => ed.copy(), shortcut: 'Ctrl+C' },
    { label: 'Paste', icon: 'copy', onClick: () => ed.paste(), shortcut: 'Ctrl+V', disabled: !ed.hasClipboard() },
    { label: 'Group', icon: 'stack', onClick: () => ed.groupNodes(), shortcut: bindingsOf('graph.makeGroup')[0], disabled: boundary },
    { label: 'Repeat', onClick: () => ed.groupNodes('repeat'), shortcut: bindingsOf('graph.repeat')[0], disabled: boundary },
    { label: 'Put in a frame', icon: 'frame', onClick: () => ed.groupSelection(), shortcut: bindingsOf('graph.group')[0] },
    { label: 'Bake selection', icon: 'save', onClick: () => void bakeSelection(app), shortcut: bindingsOf('graph.bake')[0] },
    ...(!path.length ? [{ label: 'Bake with Cache nodes', onClick: () => void bakeSelectionWithCacheNodes(app) }] : []),
    ...(sel.some((id) => !!defOf(ed.registry, ed.state.level.nodes.find((n) => n.id === id))?.process)
      ? [{ label: 'Process selected nodes', icon: 'play' as const, onClick: () => void processSelection(app), shortcut: bindingsOf('graph.process')[0] }]
      : []),
    { label: 'Remove from frame', onClick: () => ed.removeFromFrame(sel), disabled: !node?.frame, shortcut: 'Ctrl+Alt+G' },
    { sep: true },
    { label: 'Delete', icon: 'trash', onClick: () => ed.deleteSelection(), shortcut: 'Del' },
  ];
  return <MenuPopup x={req.clientX} y={req.clientY} items={items} onClose={() => ed.openContextMenu(null)} />;
}
