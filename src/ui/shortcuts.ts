/**
 * ONE table of every keyboard command: id, label, group, default bindings and handler.
 * It drives the key handling, the cheat-sheet and the key-binding editor. Node hotkeys
 * ("add:<node id>") are generated from the user's assignments and the registry.
 */
import { useEffect } from 'react';
import { frameGraph } from './graph/gestures';
import { isTypingTarget } from './lib/drag';
import { NODE_DEFAULTS, NODE_PREFIX, bindingsOf, eventToBinding, overrideIds, setDefaultsLookup } from './keymap';
import type { AppCtx } from './store/context';
import { pickAndImportFiles } from './sidebar/pickImport';
import { bakeSelection } from './store/bake';
import { processSelection } from './store/processes';
import { focusMediaSearch, toggleMediaPanel } from './store/media';
import { isPaused, togglePaused } from './safety';
import { compareStore, patchCompare, takeSnapshot } from './store/compare';
import { getLive } from './store/live';
import { requestKeyOp, type KeyOpKind } from './viewer/gizmoBus';
import { selectNote } from './viewer/xformKeys';
import { newBlankTab } from './store/features';
import { IMPORT_EDIT_LIST_LABEL, pickEditList } from './dialogs/openEditList';

export interface KeyCtx {
  app: AppCtx;
  e: KeyboardEvent;
  /** The pointer is over the node graph. */
  hover: boolean;
  binding: string;
}

export interface Command {
  id: string;
  label: string;
  group: 'Add nodes' | 'Edit' | 'Objects' | 'Graph' | 'Playback' | 'View' | 'File';
  defaults: string[];
  run: (c: KeyCtx) => void;
  /** Fires on key release (used by Space, which pans the graph while held). */
  up?: (c: { app: AppCtx; e: KeyboardEvent }) => void;
}

const sel = (a: AppCtx) => a.ed.state.selection;

function openAdd(c: KeyCtx, quick: boolean) {
  const { ed, graphCtl: ctl } = c.app;
  const r = ctl.rect();
  const cx = c.hover ? ctl.pointer.x : r.left + r.width / 2;
  const cy = c.hover ? ctl.pointer.y : r.top + r.height / 2;
  ed.openAddMenu({ clientX: cx, clientY: cy, world: ctl.toWorld(cx, cy), quick });
}

/** G / M, R, S: start a Blender-style operation on the selected object; its own keys (X Y Z, numbers, Enter, Esc) are handled while it runs (viewer/keyOp.ts). */
const keyOp = (kind: KeyOpKind) => ({ app }: KeyCtx) => {
  if (!requestKeyOp(kind)) app.ed.toast(selectNote(kind), 'info');
};

export const COMMANDS: Command[] = [
  { id: 'add.menu', label: 'Add node menu', group: 'Add nodes', defaults: ['Shift+A'], run: (c) => openAdd(c, false) },
  { id: 'add.quick', label: 'Quick add: search and add a node', group: 'Add nodes', defaults: ['Shift+Space'], run: (c) => openAdd(c, true) },

  { id: 'edit.undo', label: 'Undo', group: 'Edit', defaults: ['Ctrl+Z'], run: (c) => c.app.ed.undo() },
  { id: 'edit.redo', label: 'Redo', group: 'Edit', defaults: ['Ctrl+Y', 'Ctrl+Shift+Z'], run: (c) => c.app.ed.redo() },
  { id: 'edit.copy', label: 'Copy nodes', group: 'Edit', defaults: ['Ctrl+C'], run: (c) => c.app.ed.copy() },
  {
    id: 'edit.paste',
    label: 'Paste nodes',
    group: 'Edit',
    defaults: ['Ctrl+V'],
    run: (c) => c.app.ed.paste(c.hover ? c.app.graphCtl.toWorld(c.app.graphCtl.pointer.x, c.app.graphCtl.pointer.y) : undefined),
  },
  { id: 'edit.duplicate', label: 'Duplicate nodes', group: 'Edit', defaults: ['Ctrl+D'], run: (c) => c.app.ed.duplicate() },
  { id: 'edit.selectAll', label: 'Select all', group: 'Edit', defaults: ['Ctrl+A'], run: (c) => c.app.ed.selectAll() },
  { id: 'edit.delete', label: 'Delete selection (heals the chain)', group: 'Edit', defaults: ['Delete', 'Backspace'], run: (c) => c.app.ed.deleteSelection() },
  {
    id: 'edit.deselect',
    label: 'Close menus / clear selection',
    group: 'Edit',
    defaults: ['Escape'],
    run: ({ app }) => {
      const open = !!app.ed.state.addMenu || !!app.ed.state.contextMenu;
      app.ed.openAddMenu(null);
      app.ed.openContextMenu(null);
      if (sel(app).length) app.ed.select([]);
      else if (!open && app.ed.state.path.length) app.ed.exitGroup(); // nothing selected inside a group: Esc goes one level up
    },
  },

  { id: 'xform.move', label: 'Move the selected object (then X Y Z to lock an axis, type a number, Enter to finish, Esc to cancel)', group: 'Objects', defaults: ['G', 'M'], run: keyOp('move') },
  { id: 'xform.turn', label: 'Turn the selected object (then X Y Z, a number, Enter / Esc)', group: 'Objects', defaults: ['R'], run: keyOp('turn') },
  { id: 'xform.size', label: 'Resize the selected object (then a number, Enter / Esc)', group: 'Objects', defaults: ['S'], run: keyOp('size') },

  { id: 'graph.makeGroup', label: 'Group the selected nodes into one node', group: 'Graph', defaults: ['Ctrl+G'], run: (c) => c.app.ed.groupNodes('group') },
  { id: 'graph.repeat', label: 'Repeat the selected nodes (a Repeat group)', group: 'Graph', defaults: [], run: (c) => c.app.ed.groupNodes('repeat') },
  { id: 'graph.loopGroup', label: 'Put the selected nodes on their own loop (a Loop Group)', group: 'Graph', defaults: [], run: (c) => c.app.ed.groupNodes('loop') },
  {
    id: 'graph.ungroup',
    label: 'Ungroup the selected group node (or frame)',
    group: 'Graph',
    defaults: ['Ctrl+Shift+G'],
    run: ({ app }) => app.ed.ungroupNodes(),
  },
  {
    id: 'graph.enterGroup',
    label: 'Open the selected group',
    group: 'Graph',
    defaults: ['Tab'],
    run: ({ app }) => {
      const s = sel(app);
      if (s.length === 1) app.ed.enterGroup(s[0]);
    },
  },
  { id: 'graph.exitGroup', label: 'Close the open group (one level up)', group: 'Graph', defaults: [], run: ({ app }) => app.ed.exitGroup() },
  { id: 'graph.group', label: 'Put the selection in a frame', group: 'Graph', defaults: ['Shift+G'], run: (c) => c.app.ed.groupSelection() },
  { id: 'graph.unframe', label: 'Remove selection from its frame', group: 'Graph', defaults: ['Ctrl+Alt+G'], run: (c) => c.app.ed.removeFromFrame(sel(c.app)) },
  { id: 'graph.frame', label: 'Frame all (or selection)', group: 'Graph', defaults: ['F', 'Home'], run: ({ app }) => frameGraph(app, sel(app).length > 0) },
  { id: 'graph.bake', label: 'Bake selection (group it and store the group outputs)', group: 'Graph', defaults: ['Ctrl+Shift+B'], run: ({ app }) => void bakeSelection(app) },
  { id: 'graph.process', label: 'Process selected nodes (run their long jobs: bake, clip analysis...)', group: 'Graph', defaults: ['Ctrl+Alt+P'], run: ({ app }) => void processSelection(app) },
  { id: 'graph.bypass', label: 'Bypass selected nodes', group: 'Graph', defaults: ['B'], run: ({ app }) => sel(app).forEach((id) => app.ed.toggleBypass(id)) },
  { id: 'graph.collapse', label: 'Collapse / expand selected nodes', group: 'Graph', defaults: ['H'], run: ({ app }) => sel(app).length && app.ed.toggleCollapse(sel(app)) },
  { id: 'graph.layout', label: 'Auto-layout', group: 'Graph', defaults: ['L'], run: (c) => c.app.ed.autoLayout(true) },

  {
    id: 'play.toggle',
    label: 'Play / pause (hold over the graph to pan)',
    group: 'Playback',
    defaults: ['Space'],
    run: ({ app, e, hover, binding }) => {
      const { io, graphCtl: ctl } = app;
      if (io.audio.recordingState().recording) {
        void app.ed.stopRecording();
        return;
      }
      if (hover) {
        ctl.spaceDown = true;
        ctl.spaceUsed = false;
        ctl.spaceKey = binding;
        ctl.spaceCode = e.code;
        ctl.root?.classList.add('is-space');
      } else io.player.toggle();
    },
    up: ({ app }) => {
      const ctl = app.graphCtl;
      if (!ctl.spaceDown) return;
      ctl.spaceDown = false;
      ctl.root?.classList.remove('is-space');
      if (!ctl.spaceUsed) app.io.player.toggle();
    },
  },
  { id: 'play.pauseRender', label: 'Pause / resume rendering (edits still apply, nothing is evaluated)', group: 'Playback', defaults: ['Ctrl+Shift+P'], run: ({ app }) => togglePaused(app) },
  { id: 'play.back', label: 'Previous frame', group: 'Playback', defaults: ['ArrowLeft'], run: (c) => c.app.io.player.step(-1) },
  { id: 'play.fwd', label: 'Next frame', group: 'Playback', defaults: ['ArrowRight'], run: (c) => c.app.io.player.step(1) },
  { id: 'play.itemPrev', label: 'Previous batch item', group: 'Playback', defaults: ['Ctrl+ArrowLeft'], run: ({ app }) => app.ed.setItem(app.ed.state.item - 1) },
  { id: 'play.itemNext', label: 'Next batch item', group: 'Playback', defaults: ['Ctrl+ArrowRight'], run: ({ app }) => app.ed.setItem(app.ed.state.item + 1) },

  {
    id: 'view.maximise',
    label: 'Maximize the panel under the cursor',
    group: 'View',
    defaults: ['`'],
    run: ({ app }) => {
      const m = app.ed.state.prefs.maximized;
      if (m) return app.ed.setPrefs({ maximized: null });
      const el = document.elementFromPoint(lastMouse.x, lastMouse.y) as HTMLElement | null;
      const panel = el?.closest<HTMLElement>('[data-panel]')?.dataset.panel;
      if (panel === 'viewer' || panel === 'graph') app.ed.setPrefs({ maximized: panel });
    },
  },
  {
    id: 'view.nodes',
    label: 'Hide / show the nodes when the graph is over the picture',
    group: 'View',
    defaults: ['Shift+H'],
    run: ({ app }) => app.ed.setPrefs({ nodesHidden: !app.ed.state.prefs.nodesHidden }),
  },
  {
    id: 'view.fullFrame',
    label: 'Render this frame at full resolution (final quality, until you change frame or play)',
    group: 'View',
    defaults: ['Shift+R'],
    run: ({ app }) => {
      if (isPaused()) return app.ed.toast('Rendering is paused: resume it first.', 'info');
      if (!app.io.player.renderFullFrame()) app.ed.toast('Nothing is being viewed.', 'info');
    },
  },
  { id: 'view.output', label: 'Open or close the output window (second monitor)', group: 'View', defaults: ['Ctrl+Shift+O'], run: ({ app }) => getLive(app).output.toggle() },
  { id: 'view.blackout', label: 'Blackout the output window', group: 'View', defaults: ['Alt+B'], run: ({ app }) => getLive(app).output.setBlackout() },
  { id: 'view.freeze', label: 'Freeze the output window', group: 'View', defaults: ['Alt+F'], run: ({ app }) => getLive(app).output.setFreeze() },
  { id: 'view.snapshot', label: 'Snapshot of the viewer (for A/B compare)', group: 'View', defaults: ['Shift+S'], run: ({ app }) => void takeSnapshot(app) },
  {
    id: 'view.compareHold',
    label: 'Hold to flip between the snapshot and the live image (A/B toggle)',
    group: 'View',
    defaults: ['Q'],
    run: () => { if (compareStore.get().mode === 'toggle') patchCompare({ flipped: true }); },
  },
  { id: 'view.mediaPanel', label: 'Toggle the media panel (open / fold to the side rail)', group: 'View', defaults: ['Alt+M'], run: () => toggleMediaPanel() },
  { id: 'view.mediaSearch', label: 'Focus the media search', group: 'View', defaults: ['Ctrl+Shift+F'], run: () => focusMediaSearch() },
  { id: 'view.shortcuts', label: 'Show the shortcut cheat-sheet', group: 'View', defaults: ['?'], run: (c) => c.app.ed.openDialog('shortcuts') },
  { id: 'view.settings', label: 'Open the Settings page', group: 'View', defaults: ['Ctrl+,'], run: (c) => c.app.ed.openDialog('settings') },
  { id: 'view.keymap', label: 'Edit keyboard shortcuts', group: 'View', defaults: [], run: (c) => c.app.ed.openDialog('keymap') },
  { id: 'view.palette', label: 'Palette Studio', group: 'View', defaults: [], run: ({ app }) => { app.ed.studioTarget = null; app.ed.openDialog('palette'); } },

  { id: 'file.export', label: 'Export…', group: 'File', defaults: ['Ctrl+E'], run: (c) => c.app.ed.openDialog('export') },
  { id: 'tab.new', label: 'New project tab', group: 'File', defaults: ['Ctrl+Alt+T'], run: (c) => void newBlankTab(c.app.ed) },
  {
    id: 'tab.close',
    label: 'Close project tab',
    group: 'File',
    defaults: ['Ctrl+Alt+W'],
    run: ({ app }) => app.ed.state.activeProject && void app.ed.closeTab(app.ed.state.activeProject),
  },
  { id: 'tab.next', label: 'Next project tab', group: 'File', defaults: ['Ctrl+Tab', 'Ctrl+Alt+ArrowRight'], run: ({ app }) => stepTab(app, 1) },
  { id: 'tab.prev', label: 'Previous project tab', group: 'File', defaults: ['Ctrl+Shift+Tab', 'Ctrl+Alt+ArrowLeft'], run: ({ app }) => stepTab(app, -1) },
  {
    id: 'file.save',
    label: 'Save project…',
    group: 'File',
    defaults: ['Ctrl+S'],
    run: ({ app }) => void app.ed.saveFile(),
  },
  { id: 'file.saveMedia', label: 'Save with media…', group: 'File', defaults: [], run: ({ app }) => void app.ed.saveWithMedia() },
  {
    id: 'file.open',
    label: 'Open project in a new tab…',
    group: 'File',
    defaults: ['Ctrl+O'],
    run: ({ app }) => void app.ed.openFileTab(),
  },
  { id: 'file.import', label: 'Import files into Media…', group: 'File', defaults: ['Ctrl+I'], run: ({ app }) => pickAndImportFiles(app) },
  { id: 'file.importEditList', label: IMPORT_EDIT_LIST_LABEL, group: 'File', defaults: [], run: ({ app }) => pickEditList(app) },
];

function stepTab(app: AppCtx, d: 1 | -1) {
  const { projects, activeProject } = app.ed.state;
  if (projects.length < 2) return;
  const i = projects.findIndex((p) => p.id === activeProject);
  void app.ed.switchTo(projects[(i + d + projects.length) % projects.length].id);
}

const lastMouse = { x: 0, y: 0 };
const BY_ID = new Map(COMMANDS.map((c) => [c.id, c]));
setDefaultsLookup((id) => BY_ID.get(id)?.defaults);

export function nodeTypeOf(id: string): string | null {
  return id.startsWith(NODE_PREFIX) ? id.slice(NODE_PREFIX.length) : null;
}
export const nodeCommandId = (type: string) => NODE_PREFIX + type;

/** Ids of node-hotkey commands: shipped defaults plus anything the user assigned. */
export function nodeCommandIds(): string[] {
  return [...new Set([...Object.keys(NODE_DEFAULTS), ...overrideIds().filter((i) => i.startsWith(NODE_PREFIX))])];
}
export function allCommandIds(): string[] {
  return [...COMMANDS.map((c) => c.id), ...nodeCommandIds()];
}
export function commandLabel(id: string, titleOf?: (type: string) => string | undefined): string {
  const t = nodeTypeOf(id);
  if (t) return `Add ${titleOf?.(t) ?? t}`;
  return BY_ID.get(id)?.label ?? id;
}
export function commandGroup(id: string): string {
  return nodeTypeOf(id) ? 'Add nodes' : (BY_ID.get(id)?.group ?? 'Other');
}

/** binding -> command id, built from the current key map. */
function buildIndex(app: AppCtx): Map<string, string> {
  const m = new Map<string, string>();
  for (const id of allCommandIds()) {
    const t = nodeTypeOf(id);
    if (t && !app.io.registry.get(t)) continue;
    for (const b of bindingsOf(id)) if (!m.has(b)) m.set(b, id);
  }
  return m;
}

/** Global keyboard handling. Typing in any field is never intercepted. */
export function useShortcuts(app: AppCtx): void {
  useEffect(() => {
    const { ed, graphCtl: ctl } = app;
    const track = (e: PointerEvent) => {
      lastMouse.x = e.clientX;
      lastMouse.y = e.clientY;
    };
    const keydown = (e: KeyboardEvent) => {
      ctl.keysDown.add(e.code);
      if (isTypingTarget(e.target) || document.querySelector('.rs-dlg')) return;
      const binding = eventToBinding(e);
      if (!binding) return;
      const id = buildIndex(app).get(binding);
      if (!id) return;
      // Tab opens a group only when one group node is selected; otherwise it keeps moving the keyboard focus
      if (id === 'graph.enterGroup' && !(ed.state.selection.length === 1 && ed.state.level.nodes.find((n) => n.id === ed.state.selection[0])?.type === 'group')) return;
      e.preventDefault();
      if (e.repeat && id !== 'play.back' && id !== 'play.fwd') return;
      const nodeType = nodeTypeOf(id);
      if (nodeType) {
        const r = ctl.rect();
        const x = ctl.hovering ? ctl.pointer.x : r.left + r.width / 2;
        const y = ctl.hovering ? ctl.pointer.y : r.top + r.height / 2;
        const w = ctl.toWorld(x, y);
        ed.addNodeAt(nodeType, { x: Math.round(w.x), y: Math.round(w.y - 14) });
        return;
      }
      BY_ID.get(id)?.run({ app, e, hover: ctl.hovering, binding });
    };
    const keyup = (e: KeyboardEvent) => {
      ctl.keysDown.delete(e.code);
      if (!ctl.spaceDown) return;
      const base = (ctl.spaceKey ?? '').split('+').pop();
      const k = e.key === ' ' ? 'Space' : e.key.toUpperCase();
      if (k === base?.toUpperCase()) BY_ID.get('play.toggle')?.up?.({ app, e });
    };
    window.addEventListener('pointermove', track);
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    const blur = () => ctl.keysDown.clear();
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('blur', blur);
      window.removeEventListener('pointermove', track);
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
    };
  }, [app]);
}
