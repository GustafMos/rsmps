import { describe, expect, it, vi } from 'vitest';

// the store modules read localStorage at construction
const mem = new Map<string, string>();
vi.stubGlobal('localStorage', {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
});

const { Editor } = await import('./editor');
const { Registry } = await import('../../engine/define');
const { registerBuiltins } = await import('../../engine/nodes');
const { addNode, createGraph, connect } = await import('../../engine/graph');
const { solveTrack } = await import('../../engine/lib/camera-track');
const { arcModel } = await import('../../engine/lib/camera-track-testutil');
const { add3dToThisShot, buildTrackFile, putObjectInThisShot, trackBlocker } = await import('./cameraTrack');
const { missingTrackAddons, trackFacts, trackStateText } = await import('../inspector/TrackCameraPanel');
import type { Io } from '../../io/api';

const registry = new Registry();
registerBuiltins(registry);

function setup(tracked: boolean) {
  const rec = solveTrack(arcModel(24).model, { fps: 24, start: 0, end: 1, step: 1, sent: 24 });
  const bytes = new TextEncoder().encode(JSON.stringify(rec));
  const io = {
    registry,
    library: { list: () => [], assetBytes: async () => bytes.buffer },
    processes: { status: () => (tracked ? { result: { items: { track: { kind: 'blob', id: 'a1', bytes: bytes.length } } } } : { result: null }) },
  } as unknown as Io;
  const ed = new Editor(io);
  ed.loadGraph(createGraph('t'));
  const id = ed.addNodeAt('track-camera', { x: 300, y: 0 })!;
  return { ed, io, id, node: () => ed.level.nodes.find((n) => n.id === id)! };
}

describe('Camera Tracker buttons', () => {
  it('are off with a plain reason until the clip has been tracked', async () => {
    const { ed, io, node } = setup(false);
    expect(trackBlocker({ ed, io }, node())).toMatch(/Press Track first/);
    expect(await putObjectInThisShot({ ed, io }, node())).toBeNull();
    expect(ed.level.nodes.map((n) => n.type)).toEqual(['track-camera']);
    await expect(buildTrackFile({ ed, io }, node())).rejects.toThrow(/Press Track first/);
  });

  it('Put a 3D object in this shot is ONE undo step of real wires, and the stack is viewed', async () => {
    const { ed, io, id, node } = setup(true);
    await putObjectInThisShot({ ed, io }, node()); // no clip wired: nothing happens
    expect(ed.level.nodes).toHaveLength(1);
    let clipId = '';
    ed.editLevel((g) => {
      const c = addNode(g, registry, 'solid', { x: 0, y: 0 });
      clipId = c.node.id;
      return connect(c.graph, registry, { node: clipId, port: 'image' }, { node: id, port: 'image' });
    });
    const stack = await putObjectInThisShot({ ed, io }, node());
    expect(stack).toBeTruthy();
    expect(ed.level.nodes.map((n) => n.type).sort()).toEqual(['object-3d', 'solid', 'stack', 'track-camera']);
    expect(ed.level.edges).toHaveLength(5);
    expect(ed.level.edges.some((e) => e.from.node === id && e.from.port === 'image')).toBe(false); // the stack never gets the dots
    const obj = ed.level.nodes.find((n) => n.type === 'object-3d')!;
    expect(obj.params.posY).toBe(obj.params.objectScale);
    expect(Math.hypot(obj.params.posX as number, obj.params.posZ as number)).toBeGreaterThan(0.3); // in front of the camera, not at the origin
    expect(ed.state.viewedNodeId).toBe(stack);
    ed.undo();
    expect(ed.level.nodes.map((n) => n.id)).toEqual([id, clipId]);
    expect(ed.level.edges).toHaveLength(1);
  });

  it('Add 3D to this shot is ONE undo step: a 3D Scene on this camera, a catcher floor and a Light Wrap over the footage', async () => {
    const { ed, io, id, node } = setup(true);
    expect(await add3dToThisShot({ ed, io }, node())).toBeNull(); // no clip wired: nothing happens
    expect(ed.level.nodes).toHaveLength(1);
    let clipId = '';
    ed.editLevel((g) => {
      const c = addNode(g, registry, 'solid', { x: 0, y: 0 });
      clipId = c.node.id;
      return connect(c.graph, registry, { node: clipId, port: 'image' }, { node: id, port: 'image' });
    });
    const wrap = await add3dToThisShot({ ed, io }, node());
    expect(wrap).toBeTruthy();
    expect(ed.level.nodes.map((n) => n.type).sort()).toEqual(['light-wrap', 'object-3d', 'scene-3d', 'solid', 'track-camera']);
    const scene = ed.level.nodes.find((n) => n.type === 'scene-3d')!;
    const floor = ed.level.nodes.find((n) => n.type === 'object-3d')!;
    expect(floor.params.catcher).toBe(true);
    const wired = (from: string, fp: string, to: string, tp: string) => ed.level.edges.some((e) => e.from.node === from && e.from.port === fp && e.to.node === to && e.to.port === tp);
    expect(wired(id, 'camera', scene.id, 'camera')).toBe(true);
    expect(wired(floor.id, 'model', scene.id, 'models')).toBe(true);
    expect(wired(scene.id, 'image', wrap!, 'foreground')).toBe(true);
    expect(wired(clipId, 'image', wrap!, 'background')).toBe(true);
    expect(ed.state.viewedNodeId).toBe(wrap);
    ed.undo();
    expect(ed.level.nodes.map((n) => n.id)).toEqual([id, clipId]);
    expect(ed.level.edges).toHaveLength(1);
  });

  it('Save for Blender builds a .glb with the node name and the Adjust settings', async () => {
    const { ed, io, id, node } = setup(true);
    ed.commitLevel({ ...ed.level, nodes: ed.level.nodes.map((n) => (n.id === id ? { ...n, label: 'My shot' } : n)) });
    ed.setParams(id, { scale: 2, turn: 10, floorHeight: 0.2 });
    const f = await buildTrackFile({ ed, io }, node());
    expect(f.fileName).toBe('My-shot.glb');
    expect(f.frames).toBe(24);
    const b = new Uint8Array(await f.blob.arrayBuffer());
    expect(new TextDecoder().decode(b.subarray(0, 4))).toBe('glTF');
    const json = JSON.parse(new TextDecoder().decode(b.subarray(20, 20 + new DataView(b.buffer).getUint32(12, true))));
    expect(json.asset.extras.adjust).toEqual({ floorHeight: 0.2, turn: 10, scale: 2 });
    expect(json.asset.extras.fps).toBe(24);
  });
});

describe('Camera Tracker panel words', () => {
  it('says what the node does in each state', () => {
    expect(trackStateText('none', null)).toMatch(/Not tracked yet.*Press Track/);
    expect(trackStateText('done', null)).toMatch(/Changing Adjust needs no new track/);
    expect(trackStateText('stale', null)).toMatch(/never restarts by itself/);
    expect(trackStateText('missing', null)).toMatch(/Press Track to make it again/);
    expect(trackStateText('none', { state: 'failed', error: 'No two frames share detail.' })).toMatch(/Tracking failed: No two frames share detail\. Nothing was stored/);
    expect(trackStateText('done', { state: 'failed', error: 'x' }, true)).toMatch(/last track is still used/);
    expect(trackStateText('none', { state: 'running' } as never)).toBeNull();
  });
  it('reports frames, error, the seconds that failed and a missing floor', () => {
    expect(trackFacts({ tracked: 250, sent: 300, error: 0.44, gaps: '2.4 s to 3.1 s', floor: false })).toBe('250 of 300 frames tracked · error 0.4 px · could not place 2.4 s to 3.1 s (filled in from the frames around) · no floor found: set Floor height by eye');
    expect(trackFacts({})).toBeNull();
  });
  it('asks for COLMAP only, either build', () => {
    const a = (id: string, state = 'installed') => ({ id, state }) as never;
    expect(missingTrackAddons([a('colmap')])).toEqual([]);
    expect(missingTrackAddons([a('colmap-cuda')])).toEqual([]);
    expect(missingTrackAddons([a('brush'), a('colmap', 'available')])).toEqual(['COLMAP']);
    expect(missingTrackAddons(null)).toEqual([]);
  });
});
