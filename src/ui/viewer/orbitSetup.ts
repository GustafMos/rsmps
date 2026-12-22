/**
 * Orbit view, the parts that talk to the editor: where a fresh view starts, and "Use as scene camera" (real nodes, one undo step).
 */
import { sculptKey, sculptLive } from '../../engine/nodes/mesh3d/sculpt-3d.node';
import { getLive } from '../store/live';
import { readGoingOut } from './goingOut';
import { defaultParams } from '../../engine/engine';
import { defOf } from '../../engine/group';
import { liveViews, reaim } from '../../engine/lib/live-view';
import type { CameraValue } from '../../engine/types';
import type { Editor } from '../store/editor';
import type { Io } from '../../io/api';
import { sdfPictureScene } from '../lib/sdf-view';
import { cameraOf } from '../lib/xform3d';
import { gizmoTarget } from './gizmoTarget';
import { orbitStore, turnOrbit } from './orbitStore';
import { DEFAULT_WORK_CAMERA, cameraPortOf, orbitScope, overriddenNodes, showsContent, viewAsSceneCamera } from './orbitView';
import { loadSdfView } from './sdfView';

const finite = (c: CameraValue): boolean => [...c.position, ...c.target, ...c.shift, c.fov, c.orthoSize, c.roll].every((n) => Number.isFinite(n));

/**
 * The camera the picture has right now, so Orbit view starts exactly where the scene is looking from (the picture does not jump).
 * From the 3D object the handles belong to, else the first 3D node feeding the viewed picture on this level, else a plain default view.
 */
export async function sceneCameraNow(io: Io, ed: Editor, width: number, height: number): Promise<CameraValue> {
  const s = ed.state;
  try {
    const seconds = io.player.getState().seconds;
    const scene = sdfPictureScene(s.graph, s.viewedNodeId, io.registry);
    if (scene) {
      const v = await loadSdfView(io, s.graph, scene, { seconds, item: s.item, width, height });
      if (v && finite(v.camera)) return v.camera;
    }
    const viewedSculpt = s.level.nodes.find((n) => n.type === 'sculpt-3d' && s.viewedNodeId === [...s.path, n.id].join('/'))?.id;
    const turned = overriddenNodes(s.graph, s.viewedNodeId, io.registry, orbitScope(s.graph, s.path, s.selection, io.registry)).filter((o) => o.path.join('/') === s.path.join('/'));
    const handles = gizmoTarget(s.level, s.selection, s.viewedNodeId, s.path, io.registry, s.graph);
    // a content node is turned and the handles belong to something wired into it (which stays as it is): start from the content node
    const content = turned.find((o) => s.level.nodes.some((n) => n.id === o.id && showsContent(n)));
    const id = viewedSculpt ?? (content && !turned.some((o) => o.id === handles) ? content.id : handles ?? turned[0]?.id);
    const node = id ? s.level.nodes.find((n) => n.id === id) : undefined;
    // Sculpt 3D draws with its own camera and publishes it: start from exactly that so the picture does not jump
    if (node?.type === 'sculpt-3d') {
      const wired = s.level.edges.some((e) => e.to.node === node.id && e.to.port === 'camera');
      const L = wired ? undefined : sculptLive.get(sculptKey(s.path, node.id));
      if (L && finite(L.camera)) return L.camera;
    }
    const def = node && defOf(io.registry, node);
    if (node && def) {
      const params = { ...defaultParams(def), ...node.params };
      const into = (port: string) => s.level.edges.find((e) => e.to.node === node.id && e.to.port === port);
      // looked at through `view` when that is wired, else through the camera wire
      const wire = (cameraPortOf(def) === 'view' ? into('view') : undefined) ?? into('camera');
      let wired: CameraValue | null = null;
      if (wire) {
        const v = await io.evaluate(s.graph, [...s.path, wire.from.node].join('/'), { port: wire.from.port, seconds, item: s.item });
        if (v && typeof v === 'object' && (v as { kind?: string }).kind === 'camera') wired = v as CameraValue;
      }
      // a node that draws through its own camera published it: start there, and turn around what it drew
      const live = liveViews.get([...s.path, node.id].join('/'));
      const cam = !wired && live?.camera ? live.camera : cameraOf(params, wired, width, height);
      if (finite(cam)) return live ? reaim(cam, live.centre) : cam;
    }
  } catch {
    /* fall through to the default view */
  }
  return orbitStore.get().cam ?? DEFAULT_WORK_CAMERA;
}

/** Turn Orbit view on from where the scene looks now. */
export async function beginOrbitView(io: Io, ed: Editor, width: number, height: number): Promise<void> {
  if (orbitStore.get().on || readGoingOut(getLive({ io, ed }))) return;
  const cam = await sceneCameraNow(io, ed, width, height);
  orbitStore.set({ on: true, cam: { ...orbitStore.get().cam, ...cam, kind: 'camera' } });
}

/** "Use as scene camera": make the view real on the level on screen (a 3D Camera node), in one undo step, then leave Orbit view. */
export function keepOrbitView(io: Io, ed: Editor): void {
  const { cam } = orbitStore.get();
  const s = ed.state;
  // groups ids on the way to the viewed node are not "this level": only what is on the level on screen is changed
  const scope = orbitScope(s.graph, s.path, s.selection, io.registry);
  const all = overriddenNodes(s.graph, s.viewedNodeId, io.registry, scope);
  const here = all.filter((o) => o.path.join('/') === s.path.join('/'));
  const outside = all.length - here.length;
  if (!here.length) {
    ed.toast(outside ? 'The 3D objects here are inside a group. Open the group, then use this view as its camera.' : 'There is no 3D object here to give this view to.', 'info');
    return;
  }
  let message = '';
  let changed = false;
  ed.editLevel((g) => {
    const r = viewAsSceneCamera(g, io.registry, here.map((o) => o.id), cam);
    message = r.message;
    changed = r.changed;
    return r.graph;
  });
  turnOrbit(false);
  ed.toast(message + (outside ? `. ${outside} more inside groups keep their own camera.` : '.'), changed ? 'ok' : 'info');
}

