/**
 * Camera Tracker's buttons: "Save for Blender" (the .glb of the solved camera and points) and "Put a 3D object in this shot" (one undo step of
 * real wires). The maths and the writer are in engine/lib (camera-track.ts, camera-track-gltf.ts, track-setup.ts); this file only gathers the
 * stored result and the node's Adjust settings and reports in plain words.
 */
import { defOf } from '../../engine/group';
import { resolveNodeParams } from '../../engine/engine';
import type { NodeInstance } from '../../engine/types';
import { adjustOf, floorSpotAt, type TrackRecord } from '../../engine/lib/camera-track';
import { buildGltf, gltfFileName } from '../../engine/lib/camera-track-gltf';
import { add3dToShot, putObjectInShot, shotSetupBlocker } from '../../engine/lib/track-setup';
import { formatBytes } from '../lib/bake';
import { download } from '../palette/formats';
import type { AppCtx } from './context';

type Ctx = Pick<AppCtx, 'io' | 'ed'>;

export const TRACK_CAMERA_TYPE = 'track-camera';

/** The stored track item of a node (null until it has been tracked). */
function trackItem(app: Ctx, node: NodeInstance) {
  return app.io.processes.status(app.ed.state.graph, app.ed.fullId(node.id))?.result?.items.track ?? null;
}

/** Why there is nothing to save or set up yet (null = there is). Cheap: reads only the document and the process state. */
export function trackBlocker(app: Ctx, node: NodeInstance): string | null {
  return shotSetupBlocker(!!trackItem(app, node));
}

/** Same, for the one-step set-up, which also needs a clip wired in (the clean footage goes under the object). */
export function shotBlocker(app: Ctx, node: NodeInstance): string | null {
  return shotSetupBlocker(!!trackItem(app, node), app.ed.level.edges.some((e) => e.to.node === node.id && e.to.port === 'image'));
}

/** The stored solve of a node. Throws a plain Error when it is missing. */
export async function loadTrackRecord(app: Ctx, node: NodeInstance): Promise<TrackRecord> {
  const item = trackItem(app, node);
  const bytes = item ? await app.io.library.assetBytes?.(item.id) : null;
  if (!bytes) throw new Error('The tracked camera is missing from this project (cleared storage or another computer). Press Track again.');
  const rec = JSON.parse(new TextDecoder().decode(bytes)) as TrackRecord;
  if (rec?.version !== 1 || !Array.isArray(rec.path?.keys)) throw new Error('The stored track is not readable. Press Track again.');
  return rec;
}

const adjustFor = (app: Ctx, node: NodeInstance) => {
  const def = defOf(app.ed.registry, node);
  return adjustOf(def ? resolveNodeParams(def, node.params) : node.params);
};

export interface BuiltTrackFile {
  blob: Blob;
  fileName: string;
  frames: number;
  fps: number;
  points: number;
  bytes: number;
}

/** The .glb for a node (nothing is downloaded here). */
export async function buildTrackFile(app: Ctx, node: NodeInstance): Promise<BuiltTrackFile> {
  const blocked = trackBlocker(app, node);
  if (blocked) throw new Error(blocked);
  const rec = await loadTrackRecord(app, node);
  const fileName = gltfFileName(node.label || 'track-camera');
  const bytes = buildGltf(rec, { fileName, adjust: adjustFor(app, node) });
  return { blob: new Blob([bytes as BlobPart], { type: 'model/gltf-binary' }), fileName, frames: rec.tracked, fps: rec.fps, points: rec.points.length / 3, bytes: bytes.byteLength };
}

/** Build the file and hand it to the browser. Returns it, or null when it failed (a toast says why). */
export async function saveTrackFile(app: Ctx, node: NodeInstance): Promise<BuiltTrackFile | null> {
  try {
    const f = await buildTrackFile(app, node);
    download(f.fileName, f.blob, 'model/gltf-binary');
    app.ed.toast(`Saved ${f.fileName}: the camera (${f.frames} frames) and ${f.points.toLocaleString('en-US')} tracked points, ${formatBytes(f.bytes)}. In Blender: set the scene frame rate to ${f.fps} first, then File > Import > glTF 2.0.`, 'ok');
    return f;
  } catch (err) {
    app.ed.toast(`The Blender file could not be saved: ${err instanceof Error ? err.message : String(err)}`, 'error');
    return null;
  }
}

/** "Put a 3D object in this shot": ONE undo step. Returns the new Stack Layers node's id (viewed afterwards), or null (a toast says why). */
export async function putObjectInThisShot(app: Ctx, node: NodeInstance): Promise<string | null> {
  const { ed } = app;
  try {
    const blocked = shotBlocker(app, node);
    if (blocked) throw new Error(blocked);
    const rec = await loadTrackRecord(app, node);
    const spot = floorSpotAt(rec, adjustFor(app, node), rec.path.keys[0].seconds);
    if (!spot) throw new Error('The tracked camera has no frames.');
    let stackId: string | null = null;
    ed.editLevel((g) => {
      const r = putObjectInShot(g, ed.registry, node.id, { x: spot[0], z: spot[2] });
      stackId = r.stackId;
      return r.graph;
    });
    if (stackId) {
      ed.select([stackId]);
      ed.setViewed(ed.fullId(stackId));
    }
    return stackId;
  } catch (err) {
    ed.toast(err instanceof Error ? err.message : 'Could not put an object in the shot.', 'error');
    return null;
  }
}

/** "Add 3D to this shot": a 3D Scene on this camera, a floor that catches light and shadows, and a Light Wrap over the footage: ONE undo step of real wires. Returns the Light Wrap's id (viewed afterwards), or null (a toast says why). */
export async function add3dToThisShot(app: Ctx, node: NodeInstance): Promise<string | null> {
  const { ed } = app;
  try {
    const blocked = shotBlocker(app, node);
    if (blocked) throw new Error(blocked);
    const rec = await loadTrackRecord(app, node);
    const spot = floorSpotAt(rec, adjustFor(app, node), rec.path.keys[0].seconds);
    if (!spot) throw new Error('The tracked camera has no frames.');
    let wrapId: string | null = null;
    ed.editLevel((g) => {
      const r = add3dToShot(g, ed.registry, node.id, { x: spot[0], z: spot[2] });
      wrapId = r.wrapId;
      return r.graph;
    });
    if (wrapId) {
      ed.select([wrapId]);
      ed.setViewed(ed.fullId(wrapId));
      ed.toast('Added a 3D Scene on this camera, a floor that catches light and shadows, and a Light Wrap over your footage. Now add an Explosion 3D or a 3D Object and wire its 3D Model into the 3D Scene.', 'ok');
    }
    return wrapId;
  } catch (err) {
    ed.toast(err instanceof Error ? err.message : 'Could not add 3D to the shot.', 'error');
    return null;
  }
}
